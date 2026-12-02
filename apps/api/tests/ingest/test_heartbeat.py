import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.ingest import probe
from provenance.ingest.heartbeat import beat, live_workers
from provenance.ingest.models import WorkerHeartbeat
from provenance.ingest.worker import Worker
from tests.conftest import TEST_DATABASE_URL


async def test_running_worker_beats_and_counts_as_live(app: FastAPI) -> None:
    session_factory = app.state.session_factory
    stop = asyncio.Event()
    worker = Worker(session_factory, {}, "w-1", poll_interval_s=0.01, heartbeat_interval_s=0.01)

    task = asyncio.create_task(worker.run(stop))
    await asyncio.sleep(0.2)
    stop.set()
    await task

    async with session_factory() as db:
        assert await live_workers(db) == 1


async def test_beat_updates_one_row_per_worker(db: AsyncSession) -> None:
    await beat(db, "w-1")
    await beat(db, "w-1")

    assert await live_workers(db) == 1


async def test_stale_heartbeat_is_not_live(db: AsyncSession) -> None:
    two_minutes_ago = datetime.now(UTC) - timedelta(minutes=2)
    db.add(WorkerHeartbeat(worker_id="old", started_at=two_minutes_ago, beat_at=two_minutes_ago))
    await db.commit()

    assert await live_workers(db) == 0


def _probe(monkeypatch: pytest.MonkeyPatch) -> int:
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    return probe.main()


def test_probe_exits_1_without_a_live_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    assert _probe(monkeypatch) == 1


async def test_probe_exits_0_after_a_recent_beat(
    db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await beat(db, "w-1")

    assert await asyncio.to_thread(_probe, monkeypatch) == 0


async def test_worker_survives_a_failing_database_round(app: FastAPI) -> None:
    # One transient DB error (a pooler hiccup) must not end the worker for good.
    real_factory = app.state.session_factory
    failures = {"left": 1}

    def flaky_factory() -> AsyncSession:
        if failures["left"]:
            failures["left"] -= 1
            raise ConnectionError("pooler restarting")
        return real_factory()

    worker = Worker(flaky_factory, {}, "w-flaky", poll_interval_s=0.01, heartbeat_interval_s=0.01)
    stop = asyncio.Event()
    task = asyncio.create_task(worker.run(stop))
    await asyncio.sleep(0.3)

    assert not task.done()  # still running after the failed round
    stop.set()
    await task
