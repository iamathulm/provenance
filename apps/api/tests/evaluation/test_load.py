import time

import pytest
from fastapi import FastAPI
from httpx import ASGITransport

from provenance.conversations.limits import QuestionRateLimiter
from provenance.evaluation.load import (
    ReportMeta,
    Sample,
    percentile,
    render_report,
    run_load,
    summarize,
)
from provenance.generation.client import LLMClient
from provenance.generation.limiter import ModelLimits, TokenLimiter
from provenance.generation.providers import LLMRateLimitedError
from tests.generation.fakes import ScriptedProvider
from tests.ingest.harness import Harness

RUNBOOK = b"# Drone recovery\n\n## Battery fault\nLand within 90 seconds and swap the pack.\n"
META = ReportMeta(base_url="http://test", users=5, workspace="Company KB", label="unit test")


def search(ms: float, *, status: str = "ok", rerank_mode: str | None = "flashrank") -> Sample:
    return Sample("search", status, ms, None, rerank_mode, 50.0)  # type: ignore[arg-type]


def answer(ms: float, first_token_ms: float | None, status: str = "ok") -> Sample:
    return Sample("answer", status, ms, first_token_ms, None, None)  # type: ignore[arg-type]


def test_percentile_is_nearest_rank() -> None:
    assert percentile([float(n) for n in range(1, 101)], 0.95) == 95.0
    assert percentile([float(n) for n in range(1, 101)], 0.5) == 50.0
    assert percentile([], 0.5) == 0.0


def test_rate_limited_samples_are_counted_apart_and_leave_the_percentiles_alone() -> None:
    samples = [search(100.0), search(200.0), search(9_000.0, status="rate_limited")]
    samples.append(search(5_000.0, status="failed"))

    summary = summarize(samples)["search"]

    assert (summary.count, summary.ok, summary.rate_limited, summary.failed) == (4, 2, 1, 1)
    assert summary.p95_ms == 200.0


def test_first_token_percentiles_cover_streamed_answers_only() -> None:
    samples = [answer(900.0, 300.0), answer(1_000.0, 500.0), answer(20.0, None)]

    summary = summarize(samples)["answer"]

    assert summary.ok == 3
    assert summary.ttft_n == 2
    assert summary.ttft_p95_ms == 500.0


def test_rerank_fallback_rate_is_the_share_of_searches_that_fell_back() -> None:
    samples = [search(100.0), search(100.0, rerank_mode="rrf_fallback"), search(100.0), search(1.0)]

    assert summarize(samples)["search"].rerank_fallback_rate == 0.25


def test_report_says_missed_when_search_p95_is_over_three_seconds() -> None:
    slow = render_report(summarize([search(3_200.0)]), META)
    quick = render_report(summarize([search(2_900.0)]), META)

    assert "missed" in slow
    assert "met" in quick
    assert "missed" not in quick


async def test_run_load_drives_the_real_app(app: FastAPI, harness: Harness) -> None:
    provider = ScriptedProvider(answer="Land within 90 seconds and swap the pack [S1].")
    limiter = TokenLimiter(ModelLimits(30, 8_000), 0)
    app.state.llm = LLMClient(provider, limiter, app.state.telemetry)  # type: ignore[arg-type]
    app.state.settings = harness.deps.settings.model_copy(update={"answer_models": ["m-1"]})
    await harness.upload("runbook.txt", RUNBOOK)
    await harness.worker.run_until_idle()

    samples = await run_load(
        "http://test",
        users=2,
        searches=5,
        answers=2,
        workspace_name="Company KB",
        questions=["battery fault swap the pack", "battery fault land within seconds"],
        transport=ASGITransport(app=app),
    )

    searches = [s for s in samples if s.kind == "search"]
    answers = [s for s in samples if s.kind == "answer"]
    assert len(searches) == 5
    assert all(s.status == "ok" and s.rerank_mode == "flashrank" for s in searches)
    assert len(answers) == 2
    assert all(s.status == "ok" and s.first_token_ms is not None for s in answers)


@pytest.mark.usefixtures("harness")
async def test_think_time_separates_one_users_requests(app: FastAPI) -> None:
    started = time.perf_counter()

    samples = await run_load(
        "http://test",
        users=1,
        searches=3,
        answers=0,
        workspace_name="Company KB",
        questions=["battery fault"],
        think_s=0.3,
        transport=ASGITransport(app=app),
    )

    assert len(samples) == 3
    assert time.perf_counter() - started >= 0.6  # two pauses, none after the last request


def test_a_phase_with_no_streamed_answer_is_not_called_met() -> None:
    report = render_report(summarize([answer(0.0, None, status="rate_limited")]), META)

    assert "not measured" in report
    assert "**met**" not in report


def test_the_apps_own_limit_and_the_model_quota_are_counted_separately() -> None:
    samples = [answer(1.0, 1.0), answer(0.0, None, "rate_limited"), answer(0.0, None, "quota")]

    summary = summarize(samples)["answer"]

    assert (summary.ok, summary.rate_limited, summary.quota) == (1, 1, 1)
    assert "Model quota" in render_report({"answer": summary}, META)


def test_a_search_phase_where_nothing_succeeded_is_not_called_met() -> None:
    report = render_report(summarize([search(10.0, status="failed")]), META)

    assert "Search p95: **not measured**" in report
    assert "**met**" not in report


def test_failed_searches_are_named_beside_the_verdict() -> None:
    samples = [search(100.0), search(120.0), search(9_000.0, status="failed")]

    report = render_report(summarize(samples), META)

    assert "**met**" in report
    assert "1 failed request is not in this figure" in report


async def test_a_refusal_from_the_model_is_quota_and_one_from_the_app_is_not(
    app: FastAPI, harness: Harness
) -> None:
    await harness.upload("runbook.txt", RUNBOOK)
    await harness.worker.run_until_idle()
    provider = ScriptedProvider(answer=LLMRateLimitedError("busy", 30))
    limiter = TokenLimiter(ModelLimits(30, 8_000), 0)
    app.state.llm = LLMClient(provider, limiter, app.state.telemetry)  # type: ignore[arg-type]
    app.state.settings = harness.deps.settings.model_copy(update={"answer_models": ["m-1"]})
    app.state.question_limiter = QuestionRateLimiter(1, 100)

    samples = await run_load(
        "http://test",
        users=1,
        searches=0,
        answers=2,
        workspace_name="Company KB",
        questions=["battery fault swap the pack"],
        transport=ASGITransport(app=app),
    )

    assert [s.status for s in samples] == ["quota", "rate_limited"]
