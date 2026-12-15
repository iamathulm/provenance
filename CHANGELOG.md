# Changelog

Dates are merge dates. Each phase was a pull request; dependency updates are left out.

## 1.0.2 (2026-12-15)

Handling a hosted model that stops working.

### Reliability

- When the main answer model refuses a request (retired or failing), the backup model answers.
- A daily check asks the live demo a real question and fails unless the main model answered it.

## 1.0.1 (2026-12-13)

Loose ends closed after a pre-submission audit.

### Security

- Sign-in no longer follows a return path that leads to another site.
- The endpoint that ran SQL written by the caller is removed, and table queries have a memory limit.
- Requests over 11 MB are refused early, stored files are capped and one-click sign-in is throttled.
- Pages cannot be framed, and browsers keep the declared content types.

### Fixes

- CSV codes with leading zeros and very large numbers stay as written.

## 1.0.0 (2026-12-12)

The first release: everything below.

### Documentation

- Architecture, runbook, known limits, demo script, four decision records and a new README.
- Evaluations re-run on the shipped code; a status for every requirement ([docs/requirements-status.md](docs/requirements-status.md)).

### Fixes after going live (2026-12-09 to 2026-12-12)

- Scanned PDFs are read with Tesseract OCR.
- Answers can be lists and tables, with numbered citations.
- Word documents are searched with their title and heading, and long tables are split.

### Performance and data control (2026-12-07 to 2026-12-09)

- Fewer database round trips per search, faster cold starts, a warm-up workflow.
- Delete chats, workspaces and accounts.

### Quality gates (2026-12-05 to 2026-12-06)

- Load, ingestion and failure-injection tests; accessibility and browser end-to-end checks; threat model.

### Demo and interface polish (2026-12-03 to 2026-12-04)

- Read-only demo files, private demo conversations, a tour, a new landing page and navigation.

### Cloud and delivery (2026-12-01 to 2026-12-03)

- One-command Docker stack with a demo snapshot.
- Azure Container Apps, Vercel, Neon and Qdrant Cloud, deployed by GitHub Actions after approval.

### Web app (2026-11-29 to 2026-11-30)

- Sign-in, workspaces, documents, chat with sources, Search Explorer, analytics, settings, dark mode.

### Evaluation and observability (2026-11-28)

- Traces, metrics and dashboards; RAGAS and own metrics; a prompt optimizer; SQL accuracy and rerank tuning.

### Answers and guardrails (2026-11-27)

- Streamed answers with verified citations; injection, personal-data and output guards.

### Retrieval and tables (2026-11-27)

- Hybrid search with reranking, Search Explorer, guarded text-to-SQL, retrieval evaluation.

### Foundations (2026-11-26)

- Repository and CI; sign-in, workspaces, storage and isolation tests; the ingestion pipeline and both demo collections.
