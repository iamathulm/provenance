"""Telemetry is queued and written in batches, off the request path."""

import asyncio
import uuid
from datetime import timedelta

import pytest
import structlog
from prometheus_client import generate_latest
from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from provenance.core.context import RequestContext
from provenance.observability import metrics
from provenance.observability.models import StageSpan
from provenance.observability.telemetry import TelemetryRecorder

pytestmark = pytest.mark.usefixtures("migrated_database")


@pytest.fixture
def factory(db: AsyncSession) -> async_sessionmaker[AsyncSession]:
    engine = db.bind
    assert isinstance(engine, AsyncEngine)
    return async_sessionmaker(engine, expire_on_commit=False)


def ctx() -> RequestContext:
    return RequestContext(correlation_id="buffer-test-0001", workspace_id=uuid.uuid4())


async def span_count(db: AsyncSession) -> int:
    return await db.scalar(select(func.count()).select_from(StageSpan)) or 0


def dropped_total() -> float:
    for line in generate_latest(metrics.REGISTRY).decode().splitlines():
        if line.startswith("provenance_telemetry_rows_dropped_total"):
            return float(line.rsplit(" ", 1)[1])
    return 0.0


async def test_rows_are_written_in_one_commit_by_flush(
    factory: async_sessionmaker[AsyncSession], db: AsyncSession
) -> None:
    recorder = TelemetryRecorder(factory, flush_interval_s=60)
    commits: list[int] = []
    engine = factory.kw["bind"].sync_engine
    event.listen(engine, "commit", lambda _conn: commits.append(1))

    for _ in range(5):
        await recorder.record(ctx(), "embed_query", "ok", 12.0, None)
    assert await span_count(db) == 0
    assert commits == []

    await recorder.flush()

    assert await span_count(db) == 5
    assert len(commits) == 1


async def test_full_buffer_drops_oldest_and_counts(
    factory: async_sessionmaker[AsyncSession], db: AsyncSession
) -> None:
    recorder = TelemetryRecorder(factory, flush_interval_s=60, max_buffered=3)
    before = dropped_total()

    for stage in ("one", "two", "three", "four", "five"):
        await recorder.record(ctx(), stage, "ok", 1.0, None)
    await recorder.flush()

    kept = set((await db.scalars(select(StageSpan.stage))).all())
    assert kept == {"three", "four", "five"}
    assert dropped_total() - before == 2


async def test_flush_failure_never_raises_into_the_request() -> None:
    def broken() -> AsyncSession:
        msg = "telemetry database unavailable"
        raise RuntimeError(msg)

    recorder = TelemetryRecorder(broken, flush_interval_s=60)
    before = dropped_total()

    with structlog.testing.capture_logs() as events:
        await recorder.record(ctx(), "embed_query", "ok", 1.0, None)
        await recorder.flush()

    assert [e["event"] for e in events] == ["telemetry_write_failed"]
    assert events[0]["error_class"] == "RuntimeError"
    assert dropped_total() - before == 1


async def test_stop_writes_queued_rows(
    factory: async_sessionmaker[AsyncSession], db: AsyncSession
) -> None:
    recorder = TelemetryRecorder(factory, flush_interval_s=60)
    recorder.start()
    await recorder.record(ctx(), "embed_query", "ok", 1.0, None)
    await recorder.record(ctx(), "retrieve", "ok", 1.0, None)

    await recorder.stop()

    assert await span_count(db) == 2


async def test_background_task_flushes_on_the_interval(
    factory: async_sessionmaker[AsyncSession], db: AsyncSession
) -> None:
    recorder = TelemetryRecorder(factory, flush_interval_s=0.05)
    recorder.start()
    try:
        await recorder.record(ctx(), "embed_query", "ok", 1.0, None)
        for _ in range(100):
            if await span_count(db):
                break
            await asyncio.sleep(0.02)
    finally:
        await recorder.stop()

    assert await span_count(db) == 1


async def test_zero_interval_writes_through(
    factory: async_sessionmaker[AsyncSession], db: AsyncSession
) -> None:
    recorder = TelemetryRecorder(factory, flush_interval_s=0)

    await recorder.record(ctx(), "embed_query", "ok", 1.0, None)

    assert await span_count(db) == 1


async def test_buffered_rows_keep_the_time_they_were_recorded(
    factory: async_sessionmaker[AsyncSession], db: AsyncSession
) -> None:
    recorder = TelemetryRecorder(factory, flush_interval_s=60)

    await recorder.record(ctx(), "first", "ok", 1.0, None)
    await asyncio.sleep(0.2)
    await recorder.record(ctx(), "second", "ok", 1.0, None)
    await asyncio.sleep(0.2)
    await recorder.flush()

    first, second = (
        await db.scalars(select(StageSpan).order_by(StageSpan.created_at, StageSpan.stage))
    ).all()
    flushed_at = await db.scalar(select(func.now()))
    assert second.created_at - first.created_at >= timedelta(milliseconds=150)
    assert flushed_at is not None
    assert flushed_at - second.created_at >= timedelta(milliseconds=150)
