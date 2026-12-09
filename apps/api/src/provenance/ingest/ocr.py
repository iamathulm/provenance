"""OCR for scanned PDFs, used only when normal reading finds no text.

Each page is read by `ocr_page` in a child process. PyMuPDF does not release the interpreter lock
while it works, so a thread would stall the API that shares this process in the cloud. The child is
started with `subprocess.run` from a worker thread because the event loop psycopg needs on Windows
cannot start asyncio subprocesses.
"""

import os
import subprocess
import sys
from pathlib import Path

import pymupdf

from provenance.core.config import Settings
from provenance.ingest.parsers.base import ParseFailedError
from provenance.ingest.parsers.pdf import MIN_PAGE_CHARS

PAGE_TIMEOUT_S = 60


def available(settings: Settings) -> bool:
    prefix = settings.tessdata_prefix
    return prefix is not None and (prefix / "eng.traineddata").is_file()


def pages_to_read(content: bytes) -> list[int]:
    """The pages (1-based) to run OCR on: those with pictures, and only if no page has text."""
    pictured: list[int] = []
    with pymupdf.open(stream=content, filetype="pdf") as document:
        for number, page in enumerate(document, start=1):
            if len(page.get_text("text").strip()) >= MIN_PAGE_CHARS:
                return []
            if page.get_images() or page.get_drawings():
                pictured.append(number)
    return pictured


def read_page(pdf: Path, number: int, tessdata: Path) -> str:
    command = [
        sys.executable,
        "-m",
        "provenance.ingest.ocr_page",
        str(pdf),
        str(number),
        str(tessdata),
    ]
    try:
        result = subprocess.run(  # noqa: S603 - our own module; arguments are paths and a number
            command,
            capture_output=True,
            check=True,
            timeout=PAGE_TIMEOUT_S,
            env={**os.environ, "OMP_THREAD_LIMIT": "1"},
        )
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        raise ParseFailedError(
            "ocr_failed", f"OCR could not read page {number}. Try a clearer scan."
        ) from error
    return result.stdout.decode("utf-8", errors="replace")
