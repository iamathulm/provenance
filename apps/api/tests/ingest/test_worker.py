import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import override

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.documents.models import Chunk, Document, DocumentVersion
from provenance.ingest import jobs
from provenance.ingest.indexing import ChunkStage, VersionWork
from provenance.ingest.models import Job
from provenance.observability.models import StageSpan
from tests.ingest.harness import Harness
from tests.ingest.samples import docx_bytes, pdf_bytes
from tests.retrieval.fakes import FakeEmbedder

RUNBOOK = (
    b"# Drone recovery\n\n## Battery fault\n"
    b"Land within 90 seconds. Swap the pack before relaunch.\n"
    b"\n## Lost link\nThe drone returns home after 30 seconds without signal.\n"
)


class FailingEmbedder(FakeEmbedder):
    @override
    def embed_dense(self, texts: list[str]) -> list[list[float]]:
        msg = "embedding service unavailable"
        raise ConnectionError(msg)


async def test_upload_indexes_to_ready_and_activates(harness: Harness, db: AsyncSession) -> None:
    document_id, version_id = await harness.upload("runbook.txt", RUNBOOK)

    assert await harness.worker.run_until_idle() == 1
    version = await db.get_one(DocumentVersion, version_id)
    document = await db.get_one(Document, document_id)
    chunk_count = await db.scalar(
        select(func.count()).select_from(Chunk).where(Chunk.version_id == version_id)
    )

    assert (version.status, version.stage, version.page_count) == ("ready", None, 7)
    assert version.chunk_count == chunk_count == 2
    assert document.active_version_id == version_id
    assert document.title == "Drone recovery"
    assert await harness.deps.index.count(version_id, active=True) == 2


async def test_stage_spans_recorded_per_stage(harness: Harness, db: AsyncSession) -> None:
    await harness.upload("runbook.txt", RUNBOOK)
    await harness.worker.run_until_idle()

    stages = (await db.scalars(select(StageSpan.stage).order_by(StageSpan.created_at))).all()

    assert stages == ["parsing", "chunking", "embedding", "indexing", "activating"]


async def test_concurrent_claims_never_share_a_job(harness: Harness) -> None:
    await harness.upload("a.txt", b"alpha text")
    await harness.upload("b.txt", b"beta text")

    async def claim(worker_id: str) -> uuid.UUID | None:
        async with harness.session_factory() as db:
            job = await jobs.claim_next(db, worker_id)
            await asyncio.sleep(0.05)  # hold the row lock while the other worker claims
            await db.commit()
            return job.id if job else None

    first, second = await asyncio.gather(claim("w1"), claim("w2"))

    assert first is not None
    assert second is not None
    assert first != second


async def test_expired_lease_is_reclaimed(harness: Harness) -> None:
    await harness.upload("a.txt", b"alpha text")
    async with harness.session_factory() as session:
        crashed = await jobs.claim_next(session, "crashed-worker")
        await session.commit()
    assert crashed is not None

    async with harness.session_factory() as session:
        assert await jobs.claim_next(session, "w2") is None  # lease still held
        await session.execute(
            update(Job).values(locked_until=datetime.now(UTC) - timedelta(seconds=1))
        )
        reclaimed = await jobs.claim_next(session, "w2")
        await session.commit()

    assert reclaimed is not None
    assert (reclaimed.id, reclaimed.attempts, reclaimed.locked_by) == (crashed.id, 2, "w2")


async def test_transient_failure_requeues_then_marks_failed_when_exhausted(
    harness: Harness, db: AsyncSession
) -> None:
    harness.deps.embedder = FailingEmbedder()
    _, version_id = await harness.upload("runbook.txt", RUNBOOK)

    await harness.worker.run_until_idle()
    job = (await db.scalars(select(Job))).one()
    requeued = (job.status, job.attempts, job.last_error_class, job.run_after > datetime.now(UTC))

    await db.execute(update(Job).values(max_attempts=2, run_after=datetime.now(UTC)))
    await db.commit()
    await harness.worker.run_until_idle()
    await db.refresh(job)
    version = await db.get_one(DocumentVersion, version_id)
    await db.refresh(version)

    assert requeued == ("queued", 1, "ConnectionError", True)
    assert (job.status, job.attempts) == ("failed", 2)
    assert (version.status, version.error_code) == ("failed", "indexing_failed")


async def test_permanent_failure_fails_version_immediately(
    harness: Harness, db: AsyncSession
) -> None:
    _, version_id = await harness.upload("scan.pdf", pdf_bytes(["", ""]))

    await harness.worker.run_until_idle()
    job = (await db.scalars(select(Job))).one()
    version = await db.get_one(DocumentVersion, version_id)

    assert (job.status, job.attempts, job.last_error_class) == ("failed", 1, "ParseFailedError")
    assert (version.status, version.error_code) == ("failed", "no_text_extracted")
    assert version.error_message is not None
    assert "Scanned documents are not supported" in version.error_message


async def test_rerun_after_crash_leaves_no_duplicates(
    harness: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, version_id = await harness.upload("runbook.txt", RUNBOOK)
    original = harness.deps.index.set_version_active
    calls = {"n": 0}

    async def crash_once(version: uuid.UUID, active: bool) -> None:
        calls["n"] += 1
        if calls["n"] == 1:
            msg = "worker lost connection during activation"
            raise ConnectionError(msg)
        await original(version, active)

    monkeypatch.setattr(harness.deps.index, "set_version_active", crash_once)

    await harness.worker.run_until_idle()  # indexes chunks, then crashes before activating
    await db.execute(update(Job).values(run_after=datetime.now(UTC)))
    await db.commit()
    await harness.worker.run_until_idle()  # retry from scratch

    chunks = await db.scalar(
        select(func.count()).select_from(Chunk).where(Chunk.version_id == version_id)
    )
    version = await db.get_one(DocumentVersion, version_id)
    assert version.status == "ready"
    assert chunks == version.chunk_count == 2
    assert await harness.deps.index.count(version_id) == 2
    assert await harness.deps.index.count(version_id, active=True) == 2


async def test_crash_looping_job_stops_at_max_attempts(harness: Harness, db: AsyncSession) -> None:
    _, version_id = await harness.upload("runbook.txt", RUNBOOK)
    await db.execute(
        update(Job).values(
            status="running",
            attempts=5,
            max_attempts=5,
            locked_by="worker-that-died",
            locked_until=datetime.now(UTC) - timedelta(seconds=1),
        )
    )
    await db.commit()

    processed = await harness.worker.run_until_idle()
    job = (await db.scalars(select(Job))).one()
    await db.refresh(job)
    version = await db.get_one(DocumentVersion, version_id)
    await db.refresh(version)

    assert processed == 0
    assert (job.status, job.last_error_class) == ("failed", "LeaseExpired")
    assert (version.status, version.error_code) == ("failed", "indexing_failed")


async def test_worker_that_lost_its_lease_does_not_complete_the_job(
    harness: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await harness.upload("runbook.txt", RUNBOOK)
    original = ChunkStage.run

    async def taken_over(self: ChunkStage, ctx: object, data: VersionWork) -> VersionWork:
        async with harness.session_factory() as other:
            await other.execute(update(Job).values(locked_by="faster-worker"))
            await other.commit()
        return await original(self, ctx, data)  # type: ignore[arg-type]

    monkeypatch.setattr(ChunkStage, "run", taken_over)

    await harness.worker.run_until_idle()
    job = (await db.scalars(select(Job))).one()
    await db.refresh(job)

    assert (job.status, job.locked_by) == ("running", "faster-worker")


async def test_heartbeat_only_extends_an_owned_lease(harness: Harness) -> None:
    await harness.upload("a.txt", b"alpha text")
    async with harness.session_factory() as db:
        job = await jobs.claim_next(db, "owner")
        await db.commit()
    assert job is not None

    async with harness.session_factory() as db:
        assert await jobs.heartbeat(db, job.id, "owner") is True
        assert await jobs.heartbeat(db, job.id, "intruder") is False


class RecordingEmbedder(FakeEmbedder):
    def __init__(self) -> None:
        super().__init__()
        self.texts: list[str] = []

    @override
    def embed_dense(self, texts: list[str]) -> list[list[float]]:
        self.texts += texts
        return super().embed_dense(texts)


async def test_word_chunks_are_embedded_with_their_title_and_heading(
    harness: Harness, db: AsyncSession
) -> None:
    embedder = RecordingEmbedder()
    harness.deps.embedder = embedder
    document_id, _ = await harness.upload(
        "report.docx",
        docx_bytes([("Heading 1", "The seven tasks"), ("Normal", "Connect-the-Dots and Maze.")]),
    )

    await harness.worker.run_until_idle()
    title = (await db.get_one(Document, document_id)).title
    stored = (await db.scalars(select(Chunk.text))).one()

    assert embedder.texts == [f"{title} > The seven tasks\nConnect-the-Dots and Maze."]
    assert stored == "Connect-the-Dots and Maze."  # what a citation quotes is unchanged
