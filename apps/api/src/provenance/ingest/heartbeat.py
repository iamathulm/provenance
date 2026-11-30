"""Worker liveness: each running worker upserts a row every few seconds.

An idle worker and a stopped one look alike from the job queue alone; the heartbeat tells them
apart for the operator view and the container healthcheck.
"""

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.ingest.models import WorkerHeartbeat

LIVE_WITHIN_S = 30


async def beat(db: AsyncSession, worker_id: str) -> None:
    """Record that `worker_id` is alive now (insert on first beat, then update)."""
    statement = insert(WorkerHeartbeat).values(
        worker_id=worker_id, started_at=func.now(), beat_at=func.now()
    )
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=[WorkerHeartbeat.worker_id], set_={"beat_at": func.now()}
        )
    )
    await db.commit()


async def live_workers(db: AsyncSession, within_s: int = LIVE_WITHIN_S) -> int:
    """Workers that beat within the last `within_s` seconds."""
    since = func.now() - timedelta(seconds=within_s)
    count = await db.scalar(
        select(func.count()).select_from(WorkerHeartbeat).where(WorkerHeartbeat.beat_at >= since)
    )
    return count or 0
