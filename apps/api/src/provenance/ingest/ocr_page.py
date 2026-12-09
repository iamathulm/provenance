"""Child process of `ocr.read_page`: read one page with Tesseract, write its text to stdout.

Imports nothing else from the application, so each page costs only PyMuPDF's start-up.
"""

import os
import sys

import pymupdf

DPI = 300
MAX_SIDE_PX = 4_200  # an A4 page at 300 dpi is 3,508: a poster must not exhaust memory


def main(pdf: str, number: int, tessdata: str) -> None:
    if hasattr(os, "nice"):
        os.nice(10)  # questions come first on a one-CPU server
    with pymupdf.open(pdf) as document:
        page = document[number - 1]
        longest = max(page.rect.width, page.rect.height)  # in points, 72 to the inch
        textpage = page.get_textpage_ocr(
            language="eng",
            dpi=min(DPI, int(MAX_SIDE_PX * 72 / longest)),
            full=True,
            tessdata=tessdata,
        )
        sys.stdout.buffer.write(page.get_text("text", textpage=textpage).encode("utf-8"))


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3])
