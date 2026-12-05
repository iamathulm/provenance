"""Load driver: N virtual users search and ask against a running API, then a latency report.

Dependency-free (httpx and asyncio), so it runs the same against localhost and the live site. Each
virtual user signs in on its own client, but all of them as the same demo account, so the app's own
per-user question limit (HTTP 429) is shared between them. Questions come from the golden sets and
are never written to the report. Refusals by that limit (`rate_limited`) and by the model's free
quota (`quota`, the `llm_rate_limited` event) are counted apart from real failures and stay out of
the latency percentiles, because they measure a limit, not the system's speed.
"""

import asyncio
import json
import math
import time
from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

import httpx

Kind = Literal["search", "answer"]
Status = Literal["ok", "rate_limited", "quota", "failed"]

SEARCH_P95_TARGET_MS = 3_000.0
FIRST_TOKEN_P95_TARGET_MS = 8_000.0
_TIMEOUT_S = 90.0


@dataclass(frozen=True)
class Sample:
    kind: Kind
    status: Status
    total_ms: float
    first_token_ms: float | None  # None unless the answer streamed tokens
    rerank_mode: str | None  # searches only
    rerank_ms: float | None


@dataclass(frozen=True)
class LoadSummary:
    kind: Kind
    count: int
    ok: int
    rate_limited: int
    quota: int
    failed: int
    p50_ms: float
    p95_ms: float
    ttft_n: int
    ttft_p50_ms: float
    ttft_p95_ms: float
    rerank_fallback_rate: float


@dataclass(frozen=True)
class ReportMeta:
    base_url: str
    users: int
    workspace: str
    label: str


def percentile(values: Sequence[float], q: float) -> float:
    """Nearest-rank percentile; `q` in 0..1. An empty input gives 0.0."""
    if not values:
        return 0.0
    ordered = sorted(values)
    rank = max(1, math.ceil(q * len(ordered)))
    return ordered[min(rank, len(ordered)) - 1]


def _summarize_kind(kind: Kind, samples: Sequence[Sample]) -> LoadSummary:
    ok = [s for s in samples if s.status == "ok"]
    streamed = [s.first_token_ms for s in ok if s.first_token_ms is not None]
    searches = [s for s in samples if s.rerank_mode is not None]
    fell_back = sum(1 for s in searches if s.rerank_mode == "rrf_fallback")
    totals = [s.total_ms for s in ok]
    return LoadSummary(
        kind=kind,
        count=len(samples),
        ok=len(ok),
        rate_limited=sum(1 for s in samples if s.status == "rate_limited"),
        quota=sum(1 for s in samples if s.status == "quota"),
        failed=sum(1 for s in samples if s.status == "failed"),
        p50_ms=percentile(totals, 0.5),
        p95_ms=percentile(totals, 0.95),
        ttft_n=len(streamed),
        ttft_p50_ms=percentile(streamed, 0.5),
        ttft_p95_ms=percentile(streamed, 0.95),
        rerank_fallback_rate=fell_back / len(searches) if searches else 0.0,
    )


def summarize(samples: Sequence[Sample]) -> dict[Kind, LoadSummary]:
    kinds: tuple[Kind, ...] = ("search", "answer")
    return {
        kind: _summarize_kind(kind, group)
        for kind in kinds
        if (group := [s for s in samples if s.kind == kind])
    }


def _verdict(value_ms: float, target_ms: float) -> str:
    return "met" if value_ms <= target_ms else "missed"


def render_report(summaries: dict[Kind, LoadSummary], meta: ReportMeta) -> str:
    lines = [
        f"### {meta.label}",
        "",
        f"`{meta.base_url}`, {meta.users} concurrent users, workspace {meta.workspace}.",
        "",
        "| Phase | Requests | OK | App limit | Model quota | Failed | p50 | p95 "
        "| Rerank fallbacks |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for kind, s in summaries.items():
        fallbacks = f"{s.rerank_fallback_rate:.0%}" if kind == "search" else "n/a"
        lines.append(
            f"| {kind} | {s.count} | {s.ok} | {s.rate_limited} | {s.quota} | {s.failed} "
            f"| {s.p50_ms:,.0f} ms | {s.p95_ms:,.0f} ms | {fallbacks} |"
        )
    lines.append("")
    if (found := summaries.get("search")) is not None:
        if found.ok == 0:
            lines.append("- Search p95: **not measured**, no search succeeded.")
        else:
            verdict = _verdict(found.p95_ms, SEARCH_P95_TARGET_MS)
            line = f"- Search p95 {found.p95_ms:,.0f} ms against 3,000 ms: **{verdict}**."
            if found.failed:
                plural = "" if found.failed == 1 else "s"
                line += f" {found.failed} failed request{plural} is not in this figure."
            lines.append(line)
    if (a := summaries.get("answer")) is not None:
        if a.ttft_n == 0:
            lines.append("- First answer token: **not measured**, no answer streamed.")
        else:
            verdict = _verdict(a.ttft_p95_ms, FIRST_TOKEN_P95_TARGET_MS)
            lines.append(
                f"- First answer token p95 {a.ttft_p95_ms:,.0f} ms (p50 {a.ttft_p50_ms:,.0f} ms, "
                f"{a.ttft_n} of {a.ok} answers streamed) against 8,000 ms: **{verdict}**."
            )
    lines.append("")
    return "\n".join(lines)


def _milliseconds(started: float) -> float:
    return (time.perf_counter() - started) * 1000


async def _search_once(client: httpx.AsyncClient, workspace_id: str, question: str) -> Sample:
    started = time.perf_counter()
    try:
        response = await client.post(
            f"/v1/workspaces/{workspace_id}/search", json={"query": question[:500]}
        )
    except httpx.HTTPError:
        return Sample("search", "failed", _milliseconds(started), None, None, None)
    total = _milliseconds(started)
    if response.status_code == httpx.codes.TOO_MANY_REQUESTS:
        return Sample("search", "rate_limited", total, None, None, None)
    if response.status_code != httpx.codes.OK:
        return Sample("search", "failed", total, None, None, None)
    body = response.json()
    rerank_ms = body.get("timings_ms", {}).get("rerank")
    return Sample("search", "ok", total, None, body["rerank_mode"], rerank_ms)


async def _answer_once(client: httpx.AsyncClient, workspace_id: str, question: str) -> Sample:
    started = time.perf_counter()
    base = f"/v1/workspaces/{workspace_id}/conversations"
    first_token: float | None = None
    failure: str | None = None
    try:
        created = await client.post(base, json={})
        if created.status_code != httpx.codes.CREATED:
            return Sample("answer", "failed", _milliseconds(started), None, None, None)
        url = f"{base}/{created.json()['id']}/messages"
        async with client.stream("POST", url, json={"question": question}) as response:
            if response.status_code == httpx.codes.TOO_MANY_REQUESTS:
                return Sample("answer", "rate_limited", _milliseconds(started), None, None, None)
            if response.status_code != httpx.codes.OK:
                return Sample("answer", "failed", _milliseconds(started), None, None, None)
            current = "message"
            async for line in response.aiter_lines():
                if line.startswith("event:"):
                    current = line[6:].strip()
                    if current == "token" and first_token is None:
                        first_token = _milliseconds(started)
                elif line.startswith("data:") and current == "error":
                    failure = str(json.loads(line[5:].strip()).get("code"))
    except httpx.HTTPError:
        return Sample("answer", "failed", _milliseconds(started), None, None, None)
    total = _milliseconds(started)
    if failure == "llm_rate_limited":
        return Sample("answer", "quota", total, None, None, None)
    if failure is not None:
        return Sample("answer", "failed", total, first_token, None, None)
    return Sample("answer", "ok", total, first_token, None, None)


async def _find_workspace(client: httpx.AsyncClient, name: str) -> str:
    response = await client.get("/v1/workspaces")
    response.raise_for_status()
    for workspace in response.json():
        if workspace["name"] == name:
            return str(workspace["id"])
    msg = f"No workspace named {name!r} for the demo account."
    raise LookupError(msg)


async def _phase(
    kind: Kind,
    clients: Sequence[httpx.AsyncClient],
    workspace_id: str,
    questions: Sequence[str],
    count: int,
    think_s: float,
) -> list[Sample]:
    work = deque(questions[i % len(questions)] for i in range(count))
    samples: list[Sample] = []

    async def user(client: httpx.AsyncClient) -> None:
        while work:
            question = work.popleft()
            once = _search_once if kind == "search" else _answer_once
            samples.append(await once(client, workspace_id, question))
            if work and think_s:
                await asyncio.sleep(think_s)

    await asyncio.gather(*(user(client) for client in clients))
    return samples


async def run_load(
    base_url: str,
    *,
    users: int,
    searches: int,
    answers: int,
    workspace_name: str,
    questions: Sequence[str],
    think_s: float = 0.0,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[Sample]:
    """Each virtual user signs in on its own client; searches run first, then answers.

    `think_s` is the pause a user takes between requests (0 is a closed loop, the harshest case).
    """
    clients = [
        httpx.AsyncClient(base_url=base_url, transport=transport, timeout=_TIMEOUT_S)
        for _ in range(users)
    ]
    try:
        for client in clients:
            signed_in = await client.post("/v1/auth/demo-login", json={"account": "primary"})
            signed_in.raise_for_status()
        workspace_id = await _find_workspace(clients[0], workspace_name)
        samples = await _phase("search", clients, workspace_id, questions, searches, think_s)
        samples += await _phase("answer", clients, workspace_id, questions, answers, think_s)
        return samples
    finally:
        await asyncio.gather(*(client.aclose() for client in clients))
