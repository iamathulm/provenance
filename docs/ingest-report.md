# Ingestion speed (NFR-03)

Target: at least 90% of 20 representative supported files of up to 20 pages become searchable within 2 minutes of upload. Failed or never-searchable files stay in the denominator.

Reproduce with `uv run provenance bench-ingest --base-url URL --count 20`. It registers a throwaway account, creates a workspace, uploads 20 generated files at once (PDF, DOCX, PPTX, TXT, CSV and XLSX in rotation; PDFs of 5–20 pages, decks of 8–20 slides) and polls until each is searchable. The local API needs sign-ups allowed (`REGISTER_PER_IP_HOUR`).

| Environment | Files | Searchable within 2 min | Rate | Failed | p50 | p95 |
|---|---|---|---|---|---|---|
| Container, 1 CPU, 2 GB, API and worker in one process | 20 | 20 | 100% | 0 | 43.7 s | 111.0 s |

**Verdict: met**, with little margin at the tail: the slowest files take 111 s on one vCPU because the worker indexes the 20 uploads one after another while sharing the CPU with the API. The embedding model runs locally, so Groq's limits do not apply to ingestion.

Measured on the 1-CPU container against local Postgres and Qdrant. The live demo adds network round trips to Neon and Qdrant Cloud; that run was not made, to leave the demo's free-tier allowance alone.

## Scanned PDFs (OCR)

Three scanned lecture PDFs (16, 14 and 14 pages, pictures of pages with no text) uploaded together to the same 1-CPU, 2 GB container (`provenance cloud`, local Postgres and Qdrant, answers replayed from a recording), 2026-12-09. While they indexed, five searches and one answer were asked of the demo workspace.

| Measure | Result |
|---|---|
| Files reaching Indexed | 3 of 3, in 189 s in all (about 4 s a page including embedding; 70, 57 and 60 s per file) |
| Peak memory | 1.54 GiB of 2 GiB (1.38 GiB before the first upload) |
| `/healthz` while OCR ran | 3 ms typical, 39 ms at most, no failures |
| Search while OCR ran | 0.7–3.2 s (1–3 s without OCR) |
| Answer while OCR ran | arrived (recorded answer, 1.1 s) |
| Chunks | 22, 19 and 22, each anchored to its page |

**Quality, read by eye against the pages:** prose is read correctly. Known misreads: a bullet becomes the letter "e", a capital I can become "l" ("Al" for "AI"), words hyphenated at a line end stay split ("illu-" "sion"), and a table comes out as its cells' text in reading order, so the layout of rows and columns is lost. A diagonal "DRAFT" watermark was ignored. The file's card says it was read with OCR and to check important wording against the original.

**How it works and what it costs:** normal reading runs first; OCR starts only if no page has text. Each page is read in its own process (one thread, lowered priority), so the API stays responsive. The limit is 40 pages a file; a longer scan fails at once with a message to split it. The language data adds about 2 MB to the image.
