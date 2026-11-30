import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from qdrant_client import QdrantClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance import cli
from provenance.auth.models import User
from provenance.cli import main
from provenance.core.config import get_settings
from provenance.seed import seed_demo
from provenance.workspaces.models import Workspace
from tests.conftest import TEST_DATABASE_URL, TEST_QDRANT_URL
from tests.retrieval.fakes import FakeEmbedder, FakeReranker


async def test_seed_demo_is_idempotent(app: FastAPI, db: AsyncSession) -> None:
    await seed_demo(app.state.session_factory)
    await seed_demo(app.state.session_factory)

    users = await db.scalar(select(func.count()).select_from(User))
    workspaces = (
        await db.execute(
            select(User.email, Workspace.name, Workspace.profile)
            .join(Workspace, Workspace.owner_id == User.id)
            .order_by(User.email, Workspace.name)
        )
    ).all()

    assert users == 2
    assert [tuple(row) for row in workspaces] == [
        ("demo2@provenance.local", "Second user's workspace", "company"),
        ("demo@provenance.local", "Company KB", "company"),
        ("demo@provenance.local", "Research Papers", "research"),
    ]


async def test_demo_login_lands_on_seeded_workspaces(app: FastAPI, client: AsyncClient) -> None:
    await seed_demo(app.state.session_factory)

    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    names = {w["name"] for w in (await client.get("/v1/workspaces")).json()}

    assert names == {"Company KB", "Research Papers"}


def test_migrate_command_upgrades_to_head(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    get_settings.cache_clear()

    try:
        assert main(["migrate"]) == 0
    finally:
        get_settings.cache_clear()


def test_unknown_command_exits_with_usage_error() -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["launch-rockets"])

    assert exit_info.value.code == 2


def test_worker_until_idle_exits_on_empty_queue(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    monkeypatch.setenv("QDRANT_URL", TEST_QDRANT_URL)
    monkeypatch.setenv("QDRANT_COLLECTION", "test_cli_worker")
    get_settings.cache_clear()

    try:
        assert main(["worker", "--until-idle"]) == 0
    finally:
        get_settings.cache_clear()
        QdrantClient(url=TEST_QDRANT_URL).delete_collection("test_cli_worker")


def test_worker_health_exits_1_without_a_live_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    get_settings.cache_clear()

    try:
        assert main(["worker-health"]) == 1
    finally:
        get_settings.cache_clear()


def test_reports_print_on_a_legacy_windows_console() -> None:
    import io

    from provenance.cli import _print_report

    console = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")

    _print_report("Winner leads by ≥ 0.02 – kept", console)
    console.flush()

    assert console.buffer.getvalue().decode("cp1252").startswith("Winner leads by ? 0.02")


def test_serve_runs_uvicorn_on_a_selector_loop(monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio

    import uvicorn

    seen: dict[str, object] = {}

    async def fake_serve(self: uvicorn.Server, sockets: object = None) -> None:  # noqa: ARG001
        seen["loop"] = type(asyncio.get_running_loop())
        seen["port"] = self.config.port
        seen["host"] = self.config.host

    monkeypatch.setattr(uvicorn.Server, "serve", fake_serve)

    assert main(["serve", "--port", "8123"]) == 0
    assert issubclass(seen["loop"], asyncio.SelectorEventLoop)  # type: ignore[arg-type]
    assert (seen["host"], seen["port"]) == ("127.0.0.1", 8123)


def test_warm_models_command_loads_both_models(monkeypatch: pytest.MonkeyPatch) -> None:
    embedder, reranker = FakeEmbedder(), FakeReranker()
    monkeypatch.setattr(cli, "FastEmbedder", lambda _settings: embedder)
    monkeypatch.setattr(cli, "FlashRanker", lambda _settings: reranker)

    assert main(["warm-models"]) == 0
    assert (embedder.dense_calls, reranker.calls) == (1, 1)
