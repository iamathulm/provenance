# Architecture

Provenance answers questions over a workspace's own documents and cites the passage behind each statement. The code is one Python package (`apps/api/src/provenance`) and one Next.js app (`apps/web`); the retrieval pipeline is the project's own, with no agent framework ([ADR-0001](adr/0001-own-pipeline-core.md)).

## The parts

| Part | What it does | Local (`docker compose`) | Live demo |
|---|---|---|---|
| Web | Next.js; proxies `/api/*` to the API | `web`, the only published port | Vercel |
| API | FastAPI: accounts, documents, search, chat | `api` | Azure Container Apps |
| Worker | Indexes uploads and purges deletions from a job queue | `worker` | inside the API process (`provenance cloud`) |
| Postgres | Users, sessions, files, chunks, jobs, chats, telemetry | `postgres` | Neon |
| Qdrant | Dense and sparse vectors | `qdrant` | Qdrant Cloud |
| Models | Embeddings (bge-small, BM25) and reranker (FlashRank) on CPU; answers and SQL from Groq | in the API and worker images | same, plus Groq |

## Asking a question

`answers/pipeline.py` runs these steps and streams its progress to the browser. A document answer costs one model call, a table answer two; everything else is local.

```mermaid
flowchart TD
    Q["Question"] --> IN{"Input guard<br/>redact personal data, detect injection"}
    IN -- injection or too long --> BLOCK["Blocked"]
    IN --> EMB["Embed the query<br/>dense and sparse"]
    EMB --> RET["Retrieve from Qdrant<br/>this workspace, active versions; rank fusion"]
    RET --> AUTH["Authorize<br/>Postgres re-checks every chunk"]
    AUTH --> RR["Rerank<br/>FlashRank, falls back to fusion order"]
    RR --> ROUTE{"Route: documents, tables, both"}
    ROUTE -- "documents, nothing relevant" --> ABSTAIN["Abstain, no model call"]
    ROUTE --> CTX["Context guard<br/>quarantine passages that carry instructions"]
    CTX -- tables or both --> SQL["Generate SQL (Groq), guard it,<br/>run it in DuckDB"]
    CTX --> PACK["Pack numbered sources"]
    SQL --> PACK
    PACK --> GEN["Generate (Groq), streamed<br/>each unit checked before it is shown"]
    GEN --> VERIFY["Verify citations<br/>drop unsupported sentences"]
    VERIFY --> OUT["Output guard"]
    OUT --> FINAL["Cited answer, or abstain"]
```

The same question over unchanged documents is answered from a cache (`conversations/cache.py`), and each user is rate-limited (`conversations/limits.py`).

## Indexing a document

An upload is stored in Postgres ([ADR-0003](adr/0003-postgres-file-storage.md)) and queued. The worker claims jobs with `FOR UPDATE SKIP LOCKED` under a lease, so a crashed worker's job is picked up again ([ADR-0002](adr/0002-postgres-job-queue.md)).

```mermaid
flowchart LR
    UP["Upload"] --> VAL["Validate<br/>type, size, content"]
    VAL --> STORE["Store file, enqueue job"]
    STORE --> PARSE["Parse<br/>pages, slides, sections, tables"]
    PARSE --> OCR["OCR scanned PDF pages<br/>(Tesseract)"]
    OCR --> CHUNK["Chunk by domain profile"]
    CHUNK --> EMBED["Embed"]
    EMBED --> INDEX["Index: chunks in Postgres,<br/>vectors in Qdrant, tables as Parquet"]
    INDEX --> ACT["Activate the new version"]
```

OCR runs only when a PDF has scanned pages ([ADR-0010](adr/0010-ocr-for-scanned-pdfs.md)). A new version is written inactive and switched on at the end, so a failed replacement leaves the old one answering.

## Delivery

```mermaid
flowchart LR
    MAIN["Merge to main"] --> PUB["cd: build the demo snapshot,<br/>publish images to GHCR"]
    PUB --> OK{"Owner approves"}
    OK --> API["Azure Container Apps<br/>API and worker"]
    OK --> WEB["Vercel<br/>website"]
    API --> SMOKE["Smoke test the live site"]
    WEB --> SMOKE
    API --- NEON[("Neon")]
    API --- QD[("Qdrant Cloud")]
    API --- GROQ["Groq"]
```

Pull requests run lint, types, tests and the evaluation gates (`ci.yml`) and a browser test of the whole stack (`e2e.yml`). Steps and secrets are in [deploy.md](deploy.md).

## Rules the design holds to

- **Isolation.** Every workspace route checks the owner (`workspaces/dependencies.py`), every vector query is filtered by workspace, and Postgres re-checks each retrieved chunk before it is used. A test classifies every route so a new one cannot skip the check (`isolation/test_route_isolation.py`).
- **Grounding.** The model only sees numbered sources. A sentence, list item or table row must cite one that supports it, and its numbers must appear there (`generation/citations.py`); otherwise it is removed. Nothing left means abstain.
- **Untrusted text.** Document text is wrapped as data, passages carrying instructions are quarantined, and model-written SQL passes a parser-level guard before it runs in a DuckDB that holds only this workspace's tables ([ADR-0006](adr/0006-duckdb-sql-guard.md)).
- **No content in telemetry.** Traces record ids, timings, counts and models, never questions or document text ([data-handling.md](data-handling.md)).
- **Degrade, then say so.** A failed reranker or SQL step leaves a labelled, usable answer; a failed dependency returns an actionable error ([resilience.md](resilience.md)).

## Decisions

[Hybrid retrieval and rank fusion](adr/0004-hybrid-retrieval-client-rrf.md) · [FlashRank reranker](adr/0005-flashrank-reranker.md) · [Groq free-tier budget](adr/0007-groq-free-tier-llm-budget.md) · [Local guardrails](adr/0008-layered-local-guardrails.md) · [Evaluation design](adr/0009-evaluation-design.md) · [Sessions and same-origin proxy](adr/0011-sessions-and-same-origin-proxy.md) · [Cloud hosts](adr/0012-cloud-hosts.md) · [Domain profiles](adr/0013-domain-profiles.md) · [A2UI, considered and deferred](adr/0014-a2ui-considered-and-deferred.md)
