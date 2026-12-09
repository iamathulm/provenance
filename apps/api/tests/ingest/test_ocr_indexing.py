"""The OCR stage of the indexing job. Tesseract is replaced by a fake, so these run anywhere."""

import asyncio
import threading
from collections.abc import Callable
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.documents.models import Chunk, DocumentVersion
from provenance.documents.service import delete_document
from provenance.ingest import ocr
from provenance.ingest.models import Job
from provenance.ingest.parsers.base import ParseFailedError
from provenance.observability.models import StageSpan
from provenance.workspaces.models import Workspace
from tests.ingest.harness import Harness
from tests.ingest.samples import pdf_bytes, scanned_pdf_bytes

PAGE_TEXT = "The pilot must land within ten minutes of any battery warning on the panel."
READING = "This file is a scan, so it is being read with OCR. OCR files take longer to index."
DONE = "Read with OCR, which takes longer to index. Check important wording against the original."


class FakeTesseract:
    """Stands in for `ocr.read_page`. `hold` keeps the first page open until `release`."""

    def __init__(self, read: Callable[[int], str] = lambda _number: PAGE_TEXT) -> None:
        self.read = read
        self.calls: list[tuple[Path, int]] = []
        self.hold = False
        self.started = threading.Event()
        self.release = threading.Event()

    def __call__(self, pdf: Path, number: int, tessdata: Path) -> str:
        assert pdf.is_file()
        assert tessdata.is_dir()
        self.calls.append((pdf, number))
        self.started.set()
        if self.hold:
            assert self.release.wait(timeout=10)
        return self.read(number)


@pytest.fixture
def tesseract(harness: Harness, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> FakeTesseract:
    (tmp_path / "eng.traineddata").write_bytes(b"x")
    _configure(harness, tessdata_prefix=tmp_path)
    fake = FakeTesseract()
    monkeypatch.setattr(ocr, "read_page", fake)
    return fake


def _configure(harness: Harness, **changes: object) -> None:
    harness.deps.settings = harness.deps.settings.model_copy(update=changes)


async def _version(db: AsyncSession, version_id: object) -> DocumentVersion:
    return await db.get_one(DocumentVersion, version_id, populate_existing=True)


async def _wait(event: threading.Event) -> None:
    assert await asyncio.to_thread(event.wait, 10)


async def test_a_scan_is_indexed_page_by_page_and_says_how(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    _, version_id = await harness.upload("module.pdf", scanned_pdf_bytes(["a", "b"]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)
    labels = await db.scalars(
        select(Chunk.anchor_label).where(Chunk.version_id == version_id).order_by(Chunk.ordinal)
    )

    assert (version.status, version.stage, version.page_count) == ("ready", None, 2)
    assert version.warnings == [{"code": "ocr", "message": DONE, "anchor": None}]
    assert labels.all() == ["p. 1", "p. 2"]
    assert [number for _, number in tesseract.calls] == [1, 2]
    assert not tesseract.calls[0][0].parent.exists()  # the temporary copy is gone
    stages = await db.scalars(select(StageSpan.stage).order_by(StageSpan.created_at))
    assert stages.all() == ["parsing", "ocr", "chunking", "embedding", "indexing", "activating"]


async def test_a_pdf_with_text_is_never_sent_to_ocr(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    _, version_id = await harness.upload("typed.pdf", pdf_bytes([PAGE_TEXT]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)

    assert (version.status, version.warnings) == ("ready", [])
    assert tesseract.calls == []


@pytest.mark.usefixtures("tesseract")
async def test_a_scan_with_a_typed_page_number_is_read_with_ocr(
    harness: Harness, db: AsyncSession
) -> None:
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a"], typed="p. 1"))

    await harness.worker.run_until_idle()
    texts = await db.scalars(select(Chunk.text).where(Chunk.version_id == version_id))

    assert texts.all() == [PAGE_TEXT]


async def test_the_document_says_it_is_being_read_while_ocr_runs(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    tesseract.hold = True
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a"]))
    job = asyncio.create_task(harness.worker.run_once())
    await _wait(tesseract.started)

    version = await _version(db, version_id)
    seen = (version.status, version.stage, version.warnings)
    await db.rollback()
    tesseract.release.set()
    await job

    assert seen == ("processing", "ocr 1/1", [{"code": "ocr", "message": READING, "anchor": None}])


async def test_a_page_ocr_reads_nothing_from_leaves_the_file_partial(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    tesseract.read = lambda number: PAGE_TEXT if number == 1 else ""
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a", "b"]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)

    assert version.status == "partial"
    assert [w["code"] for w in version.warnings] == ["ocr", "low_text_page"]
    assert version.warnings[1]["anchor"] == "p. 2"


async def test_without_the_language_file_a_scan_fails_as_before(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    _configure(harness, tessdata_prefix=None)
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a"]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)

    assert (version.status, version.error_code) == ("failed", "no_text_extracted")
    assert "Scanned documents are not supported" in str(version.error_message)
    assert tesseract.calls == []


async def test_a_long_scan_is_refused_before_any_page_is_read(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    _configure(harness, ocr_max_pages=1)
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a", "b"]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)

    assert (version.status, version.error_code) == ("failed", "ocr_too_long")
    assert version.error_message == (
        "This file is a scan of 2 pages. OCR reads up to 1; split it into parts."
    )
    assert tesseract.calls == []


async def test_a_scan_ocr_reads_nothing_from_fails_and_says_ocr_was_tried(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    tesseract.read = lambda _number: ""
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a"]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)

    assert (version.status, version.error_code) == ("failed", "no_text_extracted")
    assert version.error_message == "No text could be read from this file, even with OCR."
    assert version.warnings == []  # no "being read" notice on a failed file


async def test_a_page_that_cannot_be_read_fails_the_file_without_retries(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    def broken(number: int) -> str:
        raise ParseFailedError("ocr_failed", f"OCR could not read page {number}.")

    tesseract.read = broken
    _, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a"]))

    await harness.worker.run_until_idle()
    version = await _version(db, version_id)

    assert (version.status, version.error_code, version.warnings) == ("failed", "ocr_failed", [])
    assert len(tesseract.calls) == 1


async def test_deleting_a_document_stops_its_ocr(
    harness: Harness, db: AsyncSession, tesseract: FakeTesseract
) -> None:
    tesseract.hold = True
    document_id, version_id = await harness.upload("scan.pdf", scanned_pdf_bytes(["a", "b"]))
    job = asyncio.create_task(harness.worker.run_once())
    await _wait(tesseract.started)

    async with harness.session_factory() as other:
        workspace = await other.get_one(Workspace, harness.workspace_id)
        await delete_document(other, workspace, None, document_id, harness.deps.index)
    tesseract.release.set()
    await job
    chunks = await db.scalars(select(Chunk.id).where(Chunk.version_id == version_id))
    statuses = await db.scalars(select(Job.status).where(Job.kind == "index_version"))

    assert [number for _, number in tesseract.calls] == [1]  # page 2 was never read
    assert chunks.all() == []
    assert "failed" not in statuses.all()
    assert not tesseract.calls[0][0].parent.exists()
