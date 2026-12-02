import asyncio
import json
from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from pydantic import SecretStr
from qdrant_client import QdrantClient
from sqlalchemy import create_engine, text

from provenance import cli
from provenance.core.config import Settings, get_settings
from provenance.demo import snapshot as snapshot_module
from provenance.demo.snapshot import (
    SnapshotMismatchError,
    export_snapshot,
    restore_snapshot,
)
from provenance.retrieval.index import ChunkIndex
from tests.conftest import TEST_DATABASE_URL
from tests.ingest.harness import Harness

RUNBOOK = b"Battery fault runbook.\n\nLand within 90 seconds at the nearest safe location."


@pytest.fixture
async def seeded(harness: Harness, client: AsyncClient, chunk_index: ChunkIndex) -> Settings:
    """Two indexed documents in the demo workspace, plus a signed-in session to leave behind."""
    await harness.upload("runbook.txt", RUNBOOK)
    await harness.upload("notes.txt", b"Ground crew notes.\n\nCharge packs overnight.")
    assert await harness.worker.run_until_idle() == 2
    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    return harness.deps.settings.model_copy(update={"qdrant_collection": chunk_index.collection})


def _count(table: str) -> int:
    engine = create_engine(TEST_DATABASE_URL)
    with engine.connect() as conn:
        rows = conn.scalar(text(f'SELECT count(*) FROM "{table}"'))  # noqa: S608 - test table name
    engine.dispose()
    return int(rows or 0)


def _wipe(settings: Settings) -> None:
    engine = create_engine(TEST_DATABASE_URL)
    with engine.begin() as conn:
        names = conn.execute(
            text(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public' "
                "AND tablename <> 'alembic_version'"
            )
        ).scalars()
        conn.execute(text(f"TRUNCATE {', '.join(f'"{n}"' for n in names)} CASCADE"))
    engine.dispose()
    QdrantClient(url=settings.qdrant_url).delete_collection(settings.qdrant_collection)


def _points(settings: Settings) -> int:
    return QdrantClient(url=settings.qdrant_url).count(settings.qdrant_collection).count


async def test_export_then_restore_into_an_empty_database_round_trips(
    seeded: Settings, tmp_path: Path
) -> None:
    manifest = export_snapshot(seeded, tmp_path)
    _wipe(seeded)

    assert restore_snapshot(seeded, tmp_path) is True

    assert {table: _count(table) for table in manifest.tables} == manifest.tables
    assert manifest.tables["documents"] == 2
    assert _points(seeded) == manifest.points > 0


async def test_restore_is_a_noop_when_users_exist(seeded: Settings, tmp_path: Path) -> None:
    export_snapshot(seeded, tmp_path)

    assert restore_snapshot(seeded, tmp_path) is False
    assert _count("documents") == 2


async def test_restore_refuses_a_snapshot_from_another_migration(
    seeded: Settings, tmp_path: Path
) -> None:
    export_snapshot(seeded, tmp_path)
    _wipe(seeded)
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps(json.loads(manifest.read_text()) | {"alembic_head": "0001"}))

    with pytest.raises(SnapshotMismatchError, match="rebuild it"):
        restore_snapshot(seeded, tmp_path)


async def test_restore_refuses_a_snapshot_built_with_another_embedding_model(
    seeded: Settings, tmp_path: Path
) -> None:
    export_snapshot(seeded, tmp_path)
    _wipe(seeded)

    with pytest.raises(SnapshotMismatchError, match="embedding model"):
        restore_snapshot(seeded.model_copy(update={"embedding_model": "other/model"}), tmp_path)


async def test_failed_postgres_restore_leaves_no_users(seeded: Settings, tmp_path: Path) -> None:
    export_snapshot(seeded, tmp_path)
    _wipe(seeded)
    (tmp_path / "postgres" / "documents.bin").write_bytes(b"not a COPY stream")

    with pytest.raises(Exception, match="COPY"):
        restore_snapshot(seeded, tmp_path)

    assert _count("users") == 0


async def test_export_skips_sessions_and_telemetry(
    seeded: Settings, tmp_path: Path, app: FastAPI
) -> None:
    del app
    manifest = export_snapshot(seeded, tmp_path)

    assert _count("auth_sessions") >= 1
    assert not {"auth_sessions", "request_logs", "worker_heartbeats"} & set(manifest.tables)
    assert not (tmp_path / "postgres" / "auth_sessions.bin").exists()


def _use_test_services(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> None:
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    monkeypatch.setenv("QDRANT_URL", settings.qdrant_url)
    monkeypatch.setenv("QDRANT_COLLECTION", settings.qdrant_collection)
    get_settings.cache_clear()


async def test_bootstrap_restores_once_then_skips(
    seeded: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _use_test_services(monkeypatch, seeded)
    monkeypatch.setattr(cli, "SNAPSHOT_DIR", tmp_path)
    try:
        assert await asyncio.to_thread(cli.main, ["snapshot-export"]) == 0
        _wipe(seeded)

        assert await asyncio.to_thread(cli.main, ["bootstrap"]) == 0
        assert _count("documents") == 2
        assert (
            await asyncio.to_thread(cli.main, ["bootstrap"]) == 0
        )  # a second boot must not restore again
        assert _count("documents") == 2
    finally:
        get_settings.cache_clear()


async def test_bootstrap_falls_back_to_seeding_on_a_stale_snapshot(
    seeded: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _use_test_services(monkeypatch, seeded)
    export_snapshot(seeded, tmp_path)
    _wipe(seeded)
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps(json.loads(manifest.read_text()) | {"alembic_head": "0001"}))
    seeded_with: list[bool] = []

    async def fake_seed(*, with_corpora: bool) -> None:
        seeded_with.append(with_corpora)

    monkeypatch.setattr(cli, "SNAPSHOT_DIR", tmp_path)
    monkeypatch.setattr(cli, "_seed_demo", fake_seed)
    try:
        assert await asyncio.to_thread(cli.main, ["bootstrap"]) == 0
    finally:
        get_settings.cache_clear()

    assert seeded_with == [True]


async def test_bootstrap_without_a_snapshot_leaves_existing_data_alone(
    seeded: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A fresh clone has no snapshot: the second boot must not fetch and seed again.
    _use_test_services(monkeypatch, seeded)
    seeded_with: list[bool] = []

    async def fake_seed(*, with_corpora: bool) -> None:
        seeded_with.append(with_corpora)

    monkeypatch.setattr(cli, "SNAPSHOT_DIR", tmp_path)  # empty: no manifest.json
    monkeypatch.setattr(cli, "_seed_demo", fake_seed)
    try:
        assert await asyncio.to_thread(cli.main, ["bootstrap"]) == 0
    finally:
        get_settings.cache_clear()

    assert seeded_with == []


async def test_restore_uses_the_vector_snapshot_the_manifest_names(
    seeded: Settings, tmp_path: Path
) -> None:
    (tmp_path / "qdrant").mkdir()
    (tmp_path / "qdrant" / "old_build.snapshot").write_bytes(b"left over from another export")
    manifest = export_snapshot(seeded, tmp_path)
    (tmp_path / "qdrant" / "aaa_stray.snapshot").write_bytes(b"not a snapshot")
    _wipe(seeded)

    assert not (tmp_path / "qdrant" / "old_build.snapshot").exists()  # export starts clean
    assert restore_snapshot(seeded, tmp_path) is True
    assert _points(seeded) == manifest.points


async def test_restore_names_an_older_snapshot_format(seeded: Settings, tmp_path: Path) -> None:
    export_snapshot(seeded, tmp_path)
    _wipe(seeded)
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps(json.loads(manifest.read_text()) | {"format": 1}))

    with pytest.raises(SnapshotMismatchError, match="format 1, this app reads format 2"):
        restore_snapshot(seeded, tmp_path)


async def test_snapshot_requests_carry_the_qdrant_api_key(
    seeded: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[dict[str, str]] = []
    real_client = snapshot_module.httpx.Client

    def recording_client(*args: object, **kwargs: object) -> object:
        seen.append(dict(kwargs.get("headers") or {}))  # type: ignore[call-overload]
        return real_client(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(snapshot_module.httpx, "Client", recording_client)
    # A local Qdrant ignores the key; the point is that every request carries it.
    export_snapshot(seeded.model_copy(update={"qdrant_api_key": SecretStr("k")}), tmp_path)

    assert seen
    assert all(headers.get("api-key") == "k" for headers in seen)
