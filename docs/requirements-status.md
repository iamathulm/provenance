# Requirement status

Every requirement in [the brief](requirements/PRD.md), as of 2026-12-12. **Met** means the file or test named shows it. **Partly** and **Failed** say what is missing. Test paths are under `apps/api/tests/`.

## Functional

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-01 | Sign in; private workspaces; cross-user access denied | Met | `auth/test_auth_api.py`, `isolation/test_route_isolation.py::test_foreign_ids_return_404_without_leaking` |
| FR-02 | Upload, list, replace, delete; actionable errors | Met | `documents/test_documents_api.py`, `ingest/test_validation.py` |
| FR-03 | Parse PDF, DOCX, PPTX, TXT and keep page, slide and section anchors | Met | `ingest/test_parsers.py`, `ingest/test_ocr.py` |
| FR-04 | Jobs survive restarts, retry, stay idempotent; atomic activation | Met | `ingest/test_worker.py`, `ingest/test_concurrency.py`, `ingest/test_heartbeat.py` |
| FR-05 | Hybrid retrieval with rerank and a visible fallback | Met, with a declared deviation: FlashRank replaces Voyage ([ADR-0005](adr/0005-flashrank-reranker.md)) | `retrieval/test_search.py` |
| FR-06 | Streamed answers with citations; says so when evidence is missing | Met | `answers/test_pipeline.py`, `answers/test_cassette_e2e.py` |
| FR-07 | Open the cited source; revoked sources cannot be opened | Met | [keyboard.spec.ts](../apps/web/e2e/keyboard.spec.ts), `documents/test_documents_api.py::test_delete_blocks_reads_before_purge` |
| FR-08 | Search Explorer with ranks, scores and fallback mode | Met | `search/test_search_api.py` |
| FR-09 | Counts, job states, timing, feedback; versioned evaluation command | Met | `analytics/test_analytics_api.py`, [eval-report.md](eval-report.md) |
| FR-10 | Compose setup, CI, CD, cloud smoke test | Met | [ci.yml](../.github/workflows/ci.yml), [e2e.yml](../.github/workflows/e2e.yml), [cd.yml](../.github/workflows/cd.yml), [smoke.yml](../.github/workflows/smoke.yml), [deploy.md](deploy.md) |

## Non-functional

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| NFR-01 | Retrieval and answer quality targets on each domain | **Failed**: research MRR@10 0.59 (target 0.65), company faithfulness 0.82 (0.85), research sentence coverage 0.90 (0.95); context precision and recall not run | [eval-report.md](eval-report.md) |
| NFR-02 | p95 retrieval ≤ 3 s and first token ≤ 8 s, 100 queries, 5 users | **Partly**: company retrieval met; company first token met on only 8 answers because of the free quota; research retrieval p95 4.0 s for one user; research first token not measured | [load-report.md](load-report.md) |
| NFR-03 | 90% of 20 files searchable within 2 minutes | Met | [ingest-report.md](ingest-report.md) |
| NFR-04 | TLS, server-side checks, injection tests, no secrets in bundle or logs | Met; known gaps are listed in the threat model | [threat-model.md](threat-model.md) |
| NFR-05 | Failures degrade with a label or return an actionable error | Met | [resilience.md](resilience.md), `resilience/test_failure_injection.py` |
| NFR-06 | 320 px to desktop, keyboard use, no critical WCAG 2.2 AA violations | Met | [a11y-report.md](a11y-report.md) |
| NFR-07 | Access revoked at once; deletion removes originals and derived data | Met | [data-handling.md](data-handling.md), `conversations/test_delete_conversation.py`, `workspaces/test_delete_workspace.py`, `auth/test_delete_account.py` |
| NFR-08 | Correlation ids, stage timings, no raw content by default | Met | `observability/test_telemetry.py`, `observability/test_no_content_in_logs.py` |
| NFR-09 | Versioned contract, interfaces, pinned dependencies, migrations, profiles | Met | `test_openapi_export.py`, `test_migrations.py`, `profiles/test_profiles.py`, [ci.yml](../.github/workflows/ci.yml) |
| NFR-10 | Free allowances documented, usage alerts, safe failure on quota | **Partly**: allowances documented and quota exhaustion fails safely; no usage alerts are configured (the Operator page shows usage but sends nothing) | [budget.md](budget.md) |
