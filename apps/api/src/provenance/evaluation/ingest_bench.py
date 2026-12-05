"""Ingestion benchmark (NFR-03): upload a set of generated files and time each until searchable.

The files are built in code (PDF, DOCX, PPTX, TXT, CSV, XLSX; none over 20 pages) so nothing binary
is committed and the run is repeatable. A file that fails or never becomes searchable stays in the
denominator. The run registers a throwaway account, so it needs an API that allows sign-ups.
"""

import asyncio
import io
import secrets
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

import httpx
import pymupdf
from docx import Document as DocxDocument
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches

from provenance.evaluation.load import percentile

TARGET_S = 120.0
TARGET_RATE = 0.9
_KINDS = ("pdf", "docx", "pptx", "txt", "csv", "xlsx")
_WORDS = [
    *("invoice", "policy", "approval", "vendor", "budget", "quarter", "forecast", "incident"),
    *("runbook", "escalation", "compliance", "contract", "renewal", "inventory", "shipment"),
    *("warranty", "onboarding", "audit", "retention", "security", "review", "network", "backup"),
    *("deployment", "capacity", "latency", "customer", "ticket", "priority", "resolution"),
]


@dataclass(frozen=True)
class BenchFile:
    filename: str
    content: bytes


@dataclass(frozen=True)
class IngestSummary:
    files: int
    within_target: int
    rate: float
    failed: int
    p50_s: float
    p95_s: float


def _sentence(seed: int, n: int) -> str:
    words = [_WORDS[(seed * 7 + n * 13 + k * 5) % len(_WORDS)] for k in range(9)]
    return f"{' '.join(words).capitalize()} {seed}-{n}."


def _paragraph(seed: int, sentences: int) -> str:
    return " ".join(_sentence(seed, n) for n in range(sentences))


def _pdf(seed: int) -> bytes:
    document = pymupdf.open()
    for page_number in range(5 + (seed * 3) % 16):  # 5 to 20 pages
        page = document.new_page()
        text = _paragraph(seed * 100 + page_number, 24)
        page.insert_textbox(pymupdf.Rect(50, 50, 550, 800), text, fontsize=9)
    data: bytes = document.tobytes()
    document.close()
    return data


def _docx(seed: int) -> bytes:
    document = DocxDocument()
    for section in range(12):
        document.add_heading(f"Section {section} {_WORDS[(seed + section) % len(_WORDS)]}", level=1)
        document.add_paragraph(_paragraph(seed * 100 + section, 14))
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _pptx(seed: int) -> bytes:
    deck = Presentation()
    for slide_number in range(8 + seed % 13):  # 8 to 20 slides
        slide = deck.slides.add_slide(deck.slide_layouts[5])
        slide.shapes.title.text = f"Slide {slide_number} {_WORDS[(seed + slide_number) % 30]}"
        box = slide.shapes.add_textbox(Inches(1), Inches(2), Inches(8), Inches(3))
        box.text_frame.text = _paragraph(seed * 100 + slide_number, 5)
    buffer = io.BytesIO()
    deck.save(buffer)
    return buffer.getvalue()


def _txt(seed: int) -> bytes:
    parts = [f"# Notes {seed}\n"]
    for section in range(10):
        parts.append(f"\n## Part {section}\n{_paragraph(seed * 100 + section, 16)}\n")
    return "".join(parts).encode()


def _rows(seed: int, count: int) -> list[list[object]]:
    return [
        [f"row-{seed}-{n}", _WORDS[(seed + n) % len(_WORDS)], n * 3 + seed, round(n / 7, 2)]
        for n in range(count)
    ]


def _csv(seed: int) -> bytes:
    lines = ["id,category,amount,ratio"]
    lines += [",".join(str(cell) for cell in row) for row in _rows(seed, 400)]
    return "\n".join(lines).encode()


def _xlsx(seed: int) -> bytes:
    workbook = Workbook()
    del workbook["Sheet"]  # openpyxl's default empty sheet
    for name in ("Q1", "Q2"):
        sheet = workbook.create_sheet(name)
        sheet.append(["id", "category", "amount", "ratio"])
        for row in _rows(seed, 300):
            sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


_BUILDERS = {"pdf": _pdf, "docx": _docx, "pptx": _pptx, "txt": _txt, "csv": _csv, "xlsx": _xlsx}


def build_corpus(count: int = 20) -> list[BenchFile]:
    files = []
    for index in range(count):
        kind = _KINDS[index % len(_KINDS)]
        files.append(BenchFile(f"bench-{index:02d}.{kind}", _BUILDERS[kind](index)))
    return files


def summarize_ingest(
    timings_s: Sequence[float | None], target_s: float = TARGET_S
) -> IngestSummary:
    """`None` is a file that failed or never became searchable."""
    done = [t for t in timings_s if t is not None]
    within = sum(1 for t in done if t <= target_s)
    return IngestSummary(
        files=len(timings_s),
        within_target=within,
        rate=within / len(timings_s) if timings_s else 0.0,
        failed=len(timings_s) - len(done),
        p50_s=percentile(done, 0.5),
        p95_s=percentile(done, 0.95),
    )


def render_ingest_report(summary: IngestSummary, label: str) -> str:
    verdict = "met" if summary.rate >= TARGET_RATE else "missed"
    return "\n".join(
        [
            f"### {label}",
            "",
            "| Files | Searchable within 2 min | Rate | Failed or never searchable | p50 | p95 |",
            "|---|---|---|---|---|---|",
            f"| {summary.files} | {summary.within_target} | {summary.rate:.0%} | {summary.failed} "
            f"| {summary.p50_s:.1f} s | {summary.p95_s:.1f} s |",
            "",
            f"- {summary.rate:.0%} against the 90% target: **{verdict}**.",
            "",
        ]
    )


async def run_ingest_bench(
    base_url: str,
    *,
    count: int = 20,
    deadline_s: float = 300.0,
    poll_s: float = 0.5,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[float | None]:
    """Seconds from upload to searchable for each file, in corpus order; None if it never was."""
    files = build_corpus(count)
    async with httpx.AsyncClient(base_url=base_url, transport=transport, timeout=60) as client:
        registered = await client.post(
            "/v1/auth/register",
            json={
                "email": f"bench-{uuid.uuid4().hex[:12]}@example.com",
                "password": secrets.token_urlsafe(16),
                "display_name": "Ingest bench",
            },
        )
        registered.raise_for_status()
        created = await client.post(
            "/v1/workspaces", json={"name": "Ingest bench", "profile": "company"}
        )
        created.raise_for_status()
        documents = f"/v1/workspaces/{created.json()['id']}/documents"

        started: dict[str, float] = {}
        for file in files:
            started[file.filename] = time.perf_counter()
            uploaded = await client.post(documents, files={"file": (file.filename, file.content)})
            uploaded.raise_for_status()

        timings: dict[str, float | None] = {}
        deadline = time.perf_counter() + deadline_s
        while len(timings) < len(files) and time.perf_counter() < deadline:
            await asyncio.sleep(poll_s)
            listing = await client.get(documents)
            listing.raise_for_status()
            now = time.perf_counter()
            for document in listing.json():
                name = document["filename"]
                if name in timings:
                    continue
                if document["searchable"]:
                    timings[name] = now - started[name]
                elif document["latest_version"]["status"] == "failed":
                    timings[name] = None
        return [timings.get(file.filename) for file in files]
