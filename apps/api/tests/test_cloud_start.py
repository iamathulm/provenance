"""The cloud runs one container: bootstrap, then the API with the ingestion worker in-process."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from qdrant_client import QdrantClient
from sqlalchemy import select, update

from provenance import cli
from provenance.api.app import create_app
from provenance.core.config import Settings
from provenance.documents.service import upload_document
from provenance.ingest.models import Job
from provenance.seed import seed_demo
from provenance.workspaces.models import Workspace
from tests.retrieval.fakes import FakeEmbedder, FakeReranker

RUNBOOK = b"# Drone recovery\n\n## Battery fault\nLand within 90 seconds and swap the pack.\n"


@pytest.fixture
async def worker_app(settings: Settings) -> AsyncIterator[FastAPI]:
    collection = f"test_{uuid.uuid4().hex}"
    app = create_app(
        settings.model_copy(update={"run_worker": True, "qdrant_collection": collection})
    )
    app.state.embedder, app.state.reranker = FakeEmbedder(), FakeReranker()
    async with app.router.lifespan_context(app):
        yield app
    QdrantClient(url=settings.qdrant_url).delete_collection(collection)


async def _company_kb(app: FastAPI) -> Workspace:
    await seed_demo(app.state.session_factory)
    async with app.state.session_factory() as db:
        workspace = await db.scalar(select(Workspace).where(Workspace.name == "Company KB"))
    assert workspace is not None
    return workspace


async def _wait_until_ready(client: AsyncClient, path: str) -> dict[str, object]:
    for _ in range(100):
        detail: dict[str, object] = (await client.get(path)).json()
        if detail["searchable"]:
            return detail
        await asyncio.sleep(0.1)
    raise AssertionError(f"not indexed: {detail}")


async def test_api_runs_the_worker_when_asked(worker_app: FastAPI) -> None:
    workspace = await _company_kb(worker_app)
    async with AsyncClient(transport=ASGITransport(app=worker_app), base_url="http://t") as client:
        await client.post("/v1/auth/demo-login", json={"account": "primary"})
        base = f"/v1/workspaces/{workspace.id}/documents"
        created = (await client.post(base, files={"file": ("runbook.txt", RUNBOOK)})).json()

        detail = await _wait_until_ready(client, f"{base}/{created['id']}")

    assert detail["title"] == "Drone recovery"


async def test_worker_resumes_a_job_whose_container_died(app: FastAPI, settings: Settings) -> None:
    # A container recycled mid-job leaves a running job with a lapsed lease.
    workspace = await _company_kb(app)
    async with app.state.session_factory() as db:
        view = await upload_document(db, workspace, None, "runbook.txt", RUNBOOK, settings)
        await db.execute(
            update(Job).values(
                status="running",
                locked_by="worker-gone",
                locked_until=datetime.now(UTC) - timedelta(minutes=1),
            )
        )
        await db.commit()

    collection = f"test_{uuid.uuid4().hex}"
    restarted = create_app(
        settings.model_copy(update={"run_worker": True, "qdrant_collection": collection})
    )
    restarted.state.embedder = FakeEmbedder()
    try:
        async with (
            restarted.router.lifespan_context(restarted),
            AsyncClient(transport=ASGITransport(app=restarted), base_url="http://t") as client,
        ):
            await client.post("/v1/auth/demo-login", json={"account": "primary"})
            path = f"/v1/workspaces/{workspace.id}/documents/{view.document.id}"
            detail = await _wait_until_ready(client, path)
    finally:
        QdrantClient(url=settings.qdrant_url).delete_collection(collection)

    assert detail["searchable"] is True


def test_cloud_command_bootstraps_then_serves_with_the_worker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    async def fake_serve(host: str, port: int, *, run_worker: bool = False) -> None:
        calls.append(f"serve {host}:{port} worker={run_worker}")

    monkeypatch.setattr(cli, "_bootstrap", lambda: calls.append("bootstrap"))
    monkeypatch.setattr(cli, "_serve", fake_serve)

    assert cli.main(["cloud"]) == 0
    assert calls == ["bootstrap", "serve 0.0.0.0:8000 worker=True"]
