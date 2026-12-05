import asyncio

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from provenance.api.app import create_app
from provenance.core.config import Settings
from provenance.retrieval.warmup import warm_models
from tests.retrieval.fakes import FailingReranker, FakeEmbedder, FakeReranker


def test_warm_models_touches_each_model_once() -> None:
    embedder, reranker = FakeEmbedder(), FakeReranker()

    warm_models(embedder, reranker)

    assert (embedder.dense_calls, reranker.calls) == (1, 1)


class BatchRecordingReranker(FakeReranker):
    def __init__(self) -> None:
        super().__init__()
        self.batches: list[int] = []

    def score(self, query: str, passages: list[str]) -> list[float]:
        self.batches.append(len(passages))
        return super().score(query, passages)


def test_warm_models_scores_a_batch_of_the_requested_size() -> None:
    reranker = BatchRecordingReranker()

    warm_models(FakeEmbedder(), reranker, passages=20)

    assert reranker.batches == [20]


async def test_startup_warms_the_reranker_at_the_search_batch_size(settings: Settings) -> None:
    app = create_app(settings.model_copy(update={"warm_models_on_start": True}))
    reranker = BatchRecordingReranker()
    app.state.embedder, app.state.reranker = FakeEmbedder(), reranker

    async with app.router.lifespan_context(app):
        await asyncio.wait_for(app.state.models_ready.wait(), timeout=5)

    assert reranker.batches == [settings.rerank_candidates]


async def test_startup_warms_the_models_in_the_background(settings: Settings) -> None:
    app = create_app(settings.model_copy(update={"warm_models_on_start": True}))
    app.state.embedder, app.state.reranker = FakeEmbedder(), FakeReranker()

    async with app.router.lifespan_context(app):
        await asyncio.wait_for(app.state.models_ready.wait(), timeout=5)

    assert (app.state.embedder.dense_calls, app.state.reranker.calls) == (1, 1)


async def test_readyz_waits_for_models(app: FastAPI, client: AsyncClient) -> None:
    app.state.models_ready.clear()

    response = await client.get("/readyz")

    assert response.status_code == 503
    assert response.json() == {"status": "starting", "waiting_for": ["models"]}


async def test_readyz_ready_when_everything_answers(app: FastAPI, client: AsyncClient) -> None:
    app.state.models_ready.set()

    response = await client.get("/readyz")

    assert (response.status_code, response.json()) == (200, {"status": "ready"})


async def test_readyz_names_an_unreachable_vector_store(settings: Settings) -> None:
    app = create_app(settings.model_copy(update={"qdrant_url": "http://127.0.0.1:1"}))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        response = await client.get("/readyz")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "waiting_for": ["vector_store"]}


async def test_a_failed_warm_up_does_not_keep_the_api_unready(settings: Settings) -> None:
    # Models also load lazily on first use; a broken warm-up must not hold the stack down forever.
    app = create_app(settings.model_copy(update={"warm_models_on_start": True}))
    app.state.embedder, app.state.reranker = FakeEmbedder(), FailingReranker()

    async with app.router.lifespan_context(app):
        await asyncio.wait_for(app.state.models_ready.wait(), timeout=5)
