"""Failure injection through the HTTP API: one dependency breaks, the caller gets a labelled
degrade or an actionable error, never a 500 and never an answer nobody can trace to a source.

Also covered elsewhere (see docs/resilience.md): reranker error and timeout, a busy reranker,
model rate limit and outage, bad generated SQL, worker crash and lease loss, vector store down at
`/readyz`, embedder failing during ingestion.
"""

import json
from typing import Any

import httpx
import pytest
import structlog.testing
from fastapi import FastAPI
from httpx import AsyncClient, Headers
from qdrant_client.http.exceptions import ResponseHandlingException, UnexpectedResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.conversations.models import Message
from provenance.core.context import RequestContext
from provenance.core.errors import ServiceUnavailableError
from provenance.generation.client import LLMClient
from provenance.generation.limiter import ModelLimits, TokenLimiter
from provenance.retrieval.search import Searcher, SearchRequest
from tests.generation.fakes import ScriptedProvider
from tests.ingest.harness import Harness
from tests.retrieval.fakes import FakeReranker

RUNBOOK = b"# Battery fault\n\nLand within 90 seconds and swap the pack.\n"
QUESTION = "battery fault: when to land and swap the pack?"


class DownIndexError(ResponseHandlingException):
    def __init__(self) -> None:
        super().__init__(httpx.ConnectError("connection refused"))


async def vector_store_down(*_: object, **__: object) -> list[object]:
    raise DownIndexError


def embedder_down(*_: object, **__: object) -> object:
    raise RuntimeError("embedding model could not be loaded")


@pytest.fixture
async def signed_in(client: AsyncClient, harness: Harness) -> str:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    await harness.upload("runbook.txt", RUNBOOK)
    await harness.worker.run_until_idle()
    return f"/v1/workspaces/{harness.workspace_id}"


def break_vector_store(harness: Harness, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(harness.deps.index, "search_dense", vector_store_down)
    monkeypatch.setattr(harness.deps.index, "search_sparse", vector_store_down)


def assert_actionable(body: dict[str, Any], *, component: str) -> None:
    assert body["error"]["code"] == "service_unavailable"
    assert component in body["error"]["message"]
    assert body["error"]["correlation_id"]


async def test_search_with_the_vector_store_down_is_a_503_that_names_it(
    client: AsyncClient, harness: Harness, signed_in: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    break_vector_store(harness, monkeypatch)

    response = await client.post(f"{signed_in}/search", json={"query": "battery fault"})

    assert response.status_code == 503
    assert_actionable(response.json(), component="vector store")


async def test_search_with_the_embedder_failing_is_a_503_that_names_it(
    client: AsyncClient, harness: Harness, signed_in: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(harness.deps.embedder, "embed_query_dense", embedder_down)

    response = await client.post(f"{signed_in}/search", json={"query": "battery fault"})

    assert response.status_code == 503
    assert_actionable(response.json(), component="embedding model")


async def test_an_answer_with_the_vector_store_down_streams_an_error_and_invents_nothing(
    app: FastAPI,
    client: AsyncClient,
    harness: Harness,
    signed_in: str,
    db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider = ScriptedProvider(answer="Land within 90 seconds [S1].")
    limiter = TokenLimiter(ModelLimits(30, 8_000), 0)
    app.state.llm = LLMClient(provider, limiter, app.state.telemetry)  # type: ignore[arg-type]
    app.state.settings = harness.deps.settings.model_copy(update={"answer_models": ["m-1"]})
    break_vector_store(harness, monkeypatch)
    created = await client.post(f"{signed_in}/conversations", json={})
    url = f"{signed_in}/conversations/{created.json()['id']}/messages"

    response = await client.post(url, json={"question": QUESTION})
    blocks = [block.splitlines() for block in response.text.strip().split("\n\n")]
    events = [
        (b[0].removeprefix("event: "), json.loads(b[1].removeprefix("data: "))) for b in blocks
    ]
    stored = list(await db.scalars(select(Message).where(Message.role == "assistant")))

    assert response.status_code == 200
    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == "service_unavailable"
    assert "token" not in [kind for kind, _ in events]
    assert [m.status for m in stored] == ["error"]
    assert provider.requests == []


async def test_readyz_names_an_unreachable_database(app: FastAPI, client: AsyncClient) -> None:
    class Down:
        async def __aenter__(self) -> None:
            raise OSError("connection refused")

        async def __aexit__(self, *_: object) -> None:
            return None

    app.state.models_ready.set()
    app.state.session_factory = lambda: Down()

    response = await client.get("/readyz")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "waiting_for": ["database"]}


async def test_a_rejected_vector_store_key_is_not_reported_as_unreachable(
    harness: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def forbidden(*_: object, **__: object) -> list[object]:
        raise UnexpectedResponse(403, "Forbidden", b"invalid api key", Headers())

    monkeypatch.setattr(harness.deps.index, "search_dense", forbidden)
    deps = harness.deps
    searcher = Searcher(deps.embedder, deps.index, FakeReranker(), deps.recorder, deps.settings)
    ctx = RequestContext(correlation_id="rejected-key", workspace_id=harness.workspace_id)

    with pytest.raises(UnexpectedResponse):
        await searcher.search(db, ctx, harness.workspace_id, SearchRequest("battery fault"))


async def test_a_bug_in_the_embedder_is_not_reported_as_unavailable(
    harness: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: object, **__: object) -> object:
        raise TypeError("unexpected argument")

    monkeypatch.setattr(harness.deps.embedder, "embed_query_dense", broken)
    deps = harness.deps
    searcher = Searcher(deps.embedder, deps.index, FakeReranker(), deps.recorder, deps.settings)
    ctx = RequestContext(correlation_id="embedder-bug", workspace_id=harness.workspace_id)

    with pytest.raises(TypeError):
        await searcher.search(db, ctx, harness.workspace_id, SearchRequest("battery fault"))


async def test_an_unavailable_dependency_leaves_a_log_line_naming_the_real_error(
    harness: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    break_vector_store(harness, monkeypatch)
    deps = harness.deps
    searcher = Searcher(deps.embedder, deps.index, FakeReranker(), deps.recorder, deps.settings)
    ctx = RequestContext(correlation_id="logged", workspace_id=harness.workspace_id)

    with structlog.testing.capture_logs() as logs, pytest.raises(ServiceUnavailableError):
        await searcher.search(db, ctx, harness.workspace_id, SearchRequest("battery fault"))

    entry = next(e for e in logs if e["event"] == "dependency_unavailable")
    assert entry["component"] == "vector_store"
    assert entry["error_class"] == "DownIndexError"
