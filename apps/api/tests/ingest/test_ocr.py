import os
from pathlib import Path

import pytest

from provenance.core.config import Settings
from provenance.ingest import ocr
from provenance.ingest.parsers.base import ParseFailedError
from tests.ingest.samples import pdf_bytes, scanned_pdf_bytes

PROSE = "The pilot must land within ten minutes of any battery warning on the panel."
TESSDATA = os.environ.get("TESSDATA_PREFIX")


def test_a_pdf_with_text_needs_no_ocr() -> None:
    assert ocr.pages_to_read(pdf_bytes([PROSE])) == []


def test_a_blank_pdf_has_nothing_to_read() -> None:
    assert ocr.pages_to_read(pdf_bytes(["", ""])) == []


def test_every_page_picture_of_a_scan_is_read() -> None:
    assert ocr.pages_to_read(scanned_pdf_bytes([PROSE, PROSE])) == [1, 2]


def test_a_typed_page_number_does_not_make_a_scan_readable() -> None:
    assert ocr.pages_to_read(scanned_pdf_bytes([PROSE], typed="p. 1")) == [1]


def test_a_partly_scanned_pdf_keeps_its_text_and_is_left_alone() -> None:
    import pymupdf

    mixed = pymupdf.open(stream=pdf_bytes([PROSE]), filetype="pdf")
    mixed.insert_pdf(pymupdf.open(stream=scanned_pdf_bytes([PROSE]), filetype="pdf"))

    assert ocr.pages_to_read(mixed.tobytes()) == []


def test_ocr_is_available_only_with_its_language_file(tmp_path: Path) -> None:
    assert not ocr.available(Settings(tessdata_prefix=None))
    assert not ocr.available(Settings(tessdata_prefix=tmp_path))

    (tmp_path / "eng.traineddata").write_bytes(b"x")

    assert ocr.available(Settings(tessdata_prefix=tmp_path))


def test_a_page_that_cannot_be_read_fails_with_its_number(tmp_path: Path) -> None:
    pdf = tmp_path / "scan.pdf"
    pdf.write_bytes(scanned_pdf_bytes([PROSE]))

    with pytest.raises(ParseFailedError) as failure:
        ocr.read_page(pdf, 1, tmp_path)  # no language file there

    assert failure.value.code == "ocr_failed"
    assert failure.value.message == "OCR could not read page 1. Try a clearer scan."


@pytest.mark.skipif(not TESSDATA, reason="TESSDATA_PREFIX is not set")
def test_a_scanned_page_is_read(tmp_path: Path) -> None:
    pdf = tmp_path / "scan.pdf"
    pdf.write_bytes(scanned_pdf_bytes(["unused", PROSE]))

    text = ocr.read_page(pdf, 2, Path(str(TESSDATA)))

    assert "pilot" in text
    assert "ten minutes" in " ".join(text.split())


@pytest.mark.skipif(not TESSDATA, reason="TESSDATA_PREFIX is not set")
def test_an_oversized_page_is_read_at_a_lower_resolution(tmp_path: Path) -> None:
    import pymupdf

    poster = pymupdf.open()
    page = poster.new_page(width=7200, height=7200)  # 100 inches square: 900 megapixels at 300 dpi
    page.insert_text((200, 600), "Assembly point", fontsize=360)
    pdf = tmp_path / "poster.pdf"
    pdf.write_bytes(poster.tobytes())

    assert "Assembly point" in " ".join(ocr.read_page(pdf, 1, Path(str(TESSDATA))).split())
