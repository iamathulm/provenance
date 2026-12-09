# ADR-0010: Tesseract OCR, as a fallback, for scanned PDFs

- **Status:** Accepted
- **Date:** 2026-12-09
- **Change to the requirements:** OCR was a non-goal in the PRD; a scanned lecture PDF failed on the live demo, so scanned PDFs are now read, within limits.

## Context

A PDF made of page pictures has no text for PyMuPDF to extract, so indexing failed with "No text could be extracted". The live server has one CPU and 2 GiB, shared by the API, the worker, the embedder and the reranker; it runs on free tiers, so no hosted OCR and no new service.

## Decision

Use the Tesseract engine that is already compiled into PyMuPDF; add only its English language file (`tesseract-ocr-eng`, about 2 MB in the image).

- **Fallback, never first.** The normal parser runs first. OCR is used only if the PDF has no text of its own on any page (fewer than 20 characters a page) and the language file is present. A PDF that has text, even if some pages are pictures, is indexed as before and stays "Partial".
- **One page per child process,** with one thread, lowered priority, a 60 s limit and a cap on the rendered size. PyMuPDF holds the interpreter lock while it works, so a thread would freeze the API that shares this process; the child is started with `subprocess.run` from a worker thread because the Windows event loop psycopg needs cannot start asyncio subprocesses.
- **At most 40 pages** a file; the existing 10 MB and 200-page upload limits still apply.
- **Honest labelling:** while it runs the file's card says it is a scan and that OCR files take longer to index; afterwards it says it was read with OCR and to check important wording. A scan whose pages stay unreadable becomes "Partial", as before.

## Alternatives considered

- **RapidOCR:** PyMuPDF's own README recommends it for accuracy (370 PDFs: 85.2 % against 78.3 % for Tesseract, method not stated). It adds seven packages (OpenCV, Shapely, Pyclipper and others) to an image that has stayed small, and this PyMuPDF version has no hook for it. Revisit if Tesseract's misreads matter.
- **Granite Docling 500M:** better at layout and tables, but 1.15 GB of weights plus PyTorch against a 2 GiB server shared with everything else, and published speeds are for a GPU. Not feasible on this server.
- **A vision model through Groq:** quota is the scarcest thing we have, and the page images would leave the service.
- **Mirage (Cactus Compute):** made for photographs at 512 px, not for dense pages.

## Consequences

- Measured on the 1-CPU container: three scans (44 pages) indexed in 189 s with peak memory 1.54 GiB, `/healthz` never above 39 ms and searches still 0.7–3.2 s (`docs/ingest-report.md`).
- OCR text is wrong in known ways (bullets, "Al" for "AI", tables without their layout), and a citation is judged against that text. Checking against the original is on the reader; the card says so.
- English only. A scan with a typed watermark long enough to count as text (20 or more characters a page) is not detected as a scan.
- The server may sleep after a few idle minutes; a long OCR job whose page is closed restarts from its first page when the server wakes.
