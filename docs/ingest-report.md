# Ingestion speed (NFR-03)

Target: at least 90% of 20 representative supported files of up to 20 pages become searchable within 2 minutes of upload. Failed or never-searchable files stay in the denominator.

Reproduce with `uv run provenance bench-ingest --base-url URL --count 20`. It registers a throwaway account, creates a workspace, uploads 20 generated files at once (PDF, DOCX, PPTX, TXT, CSV and XLSX in rotation; PDFs of 5–20 pages, decks of 8–20 slides) and polls until each is searchable. The local API needs sign-ups allowed (`REGISTER_PER_IP_HOUR`).

| Environment | Files | Searchable within 2 min | Rate | Failed | p50 | p95 |
|---|---|---|---|---|---|---|
| Container, 1 CPU, 2 GB, API and worker in one process | 20 | 20 | 100% | 0 | 43.7 s | 111.0 s |

**Verdict: met**, with little margin at the tail: the slowest files take 111 s on one vCPU because the worker indexes the 20 uploads one after another while sharing the CPU with the API. The embedding model runs locally, so Groq's limits do not apply to ingestion.

Measured on the 1-CPU container against local Postgres and Qdrant. The live demo adds network round trips to Neon and Qdrant Cloud; that run was not made, to leave the demo's free-tier allowance alone.
