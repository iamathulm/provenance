import asyncio
import contextlib
import io
from pathlib import PurePath

import pymupdf
import pytest
from fastapi import FastAPI
from httpx import ASGITransport
from pptx import Presentation

from provenance.evaluation.ingest_bench import (
    build_corpus,
    run_ingest_bench,
    summarize_ingest,
)
from tests.ingest.harness import Harness


def test_the_corpus_has_unique_files_of_every_supported_kind_within_twenty_pages() -> None:
    files = build_corpus(20)

    assert len({f.filename for f in files}) == 20
    assert {PurePath(f.filename).suffix for f in files} == {
        ".pdf",
        ".docx",
        ".pptx",
        ".txt",
        ".csv",
        ".xlsx",
    }
    for f in files:
        if f.filename.endswith(".pdf"):
            assert pymupdf.open(stream=f.content, filetype="pdf").page_count <= 20
        if f.filename.endswith(".pptx"):
            assert len(Presentation(io.BytesIO(f.content)).slides) <= 20


def test_a_file_that_never_became_searchable_stays_in_the_denominator() -> None:
    summary = summarize_ingest([10.0] * 18 + [130.0, None])

    assert summary.files == 20
    assert summary.within_target == 18
    assert summary.rate == 0.9
    assert summary.failed == 1


def test_the_rate_drops_below_ninety_percent_with_one_more_late_file() -> None:
    summary = summarize_ingest([10.0] * 17 + [130.0, 140.0, None])

    assert summary.rate == 0.85


@pytest.mark.usefixtures("harness")
async def test_the_bench_registers_uploads_and_waits_for_searchable(
    app: FastAPI, harness: Harness
) -> None:
    async def drain() -> None:
        while True:
            await harness.worker.run_until_idle()
            await asyncio.sleep(0.05)

    worker = asyncio.create_task(drain())
    try:
        timings = await run_ingest_bench(
            "http://test", count=6, transport=ASGITransport(app=app), poll_s=0.05
        )
    finally:
        worker.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await worker

    assert len(timings) == 6
    assert all(t is not None and t < 60 for t in timings)
