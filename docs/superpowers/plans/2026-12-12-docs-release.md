# Docs and Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish measured results and the missing documents, then release `v1.0.0`.

**Architecture:** Two pull requests. The first re-runs the evaluations and adds the requirement status table, guarded by a docs test. The second adds the reader-facing pages and the version bump.

**Tech Stack:** Markdown, Mermaid, pytest, `provenance eval`, gh.

**Spec:** `docs/superpowers/specs/2026-12-12-docs-release-design.md`

## Global Constraints

- Free tiers only, no card. If a quota blocks a run, stop and report.
- Never read or print `.env` or `.env.cloud` values.
- No new features, no screen changes, no work to improve a score. A miss is marked **Failed**.
- Statuses are exactly **Met**, **Partly**, **Failed**.
- Every number in a document comes from a committed report, named next to it, with its date.
- Every command in a document is run once before it is committed. A command that cannot be run here (cloud) says so.
- Conventional Commits, ending `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. PR bodies end `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- The user merges. Append `< /dev/null` to commands; never `python -`.

## Review Focus

1. A reader follows the README on a fresh clone: every command works as written (Task 8).
2. A score in the README differs from the report it cites: the docs test fails (Task 8).
3. A link or a cited test is renamed later: the docs test fails (Task 1).
4. A Mermaid diagram does not render on GitHub: each is viewed on the pushed branch (Task 5).
5. The live "Under the hood" page shows the old numbers after the merge: checked after deploy (Task 4).

---

## Pull request 1: evidence (branch `docs/p10-release`)

### Task 1: Docs test

**Files:**
- Create: `apps/api/tests/test_docs.py` (checker and tests together)

**Interfaces:**
- Produces: `DOCS: list[Path]` (`README.md`, `CONTRIBUTING.md`, `CHANGELOG.md` when present, `docs/*.md`, `docs/adr/*.md`); `broken_links(files: list[Path], root: Path) -> list[str]`; `missing_tests(files: list[Path], tests_root: Path) -> list[str]`.

- [ ] **Step 1: Write failing tests**

```python
def test_a_link_to_a_missing_file_is_reported(tmp_path: Path) -> None:
    page = tmp_path / "a.md"
    page.write_text(
        "[ok](a.md) [web](https://x.test) [top](#here) [gone](b.md#s)", encoding="utf-8"
    )
    assert broken_links([page], tmp_path) == ["a.md: b.md"]


def test_a_cited_test_that_does_not_exist_is_reported(tmp_path: Path) -> None:
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "test_y.py").write_text(
        "async def test_real() -> None: ...\n", encoding="utf-8"
    )
    page = tmp_path / "a.md"
    page.write_text("`x/test_y.py::test_real` `x/test_y.py::test_gone`", encoding="utf-8")
    assert missing_tests([page], tmp_path) == ["a.md: x/test_y.py::test_gone"]


def test_repository_docs_have_no_broken_links() -> None:
    assert broken_links(DOCS, REPO_ROOT) == []


def test_repository_docs_cite_only_tests_that_exist() -> None:
    assert missing_tests(DOCS, REPO_ROOT / "apps" / "api" / "tests") == []
```

- [ ] **Step 2:** `uv run pytest apps/api/tests/test_docs.py < /dev/null` — expected: fails, names not defined.
- [ ] **Step 3:** Implement both functions. Links resolve from the page's folder; `http`, `mailto` and `#` targets are skipped. A cited name matches `def <name>(` in the file.
- [ ] **Step 4:** Run again — expected: 4 passed. Fix any real broken reference it finds.
- [ ] **Step 5:** Commit `test(docs): check links and cited tests`.

### Task 2: Re-run the evaluations

**Files:**
- Modify: `eval/reports/{retrieval,sql,answers}-{dev,test}.{json,md}`, `eval/reports/guardrails.{json,md}`, `eval/thresholds.yaml`, new files under `eval/cassettes/`

**Interfaces:**
- Produces: committed reports that Tasks 3, 4 and 8 quote.

- [ ] **Step 1:** Start Kiri, then `docker compose -f compose.dev.yaml up -d --wait`, `uv run provenance migrate`, `uv run provenance seed-demo --with-corpora`.
- [ ] **Step 2:** For `dev` and `test`: `uv run provenance eval --suite retrieval --split <split> --ablation --out eval/reports`.
- [ ] **Step 3:** For `dev` and `test`: `uv run provenance eval --suite sql --split <split> --domain company --out eval/reports`.
- [ ] **Step 4:** For `dev` and `test`: `uv run provenance eval --suite answers --split <split> --limit 10 --out eval/reports` (needs both keys; about 40 Groq calls at most, unchanged prompts replay from cassettes). Expected: `Errors` column 0. If the judge falls back to Groq, stop and report.
- [ ] **Step 5:** `uv run provenance eval --suite guardrails --out eval/reports`.
- [ ] **Step 6:** In `eval/thresholds.yaml`, where the new test baseline minus 0.05 exceeds a floor, raise the floor to it; update the baseline numbers in the header comment. Never lower a floor without asking the user.
- [ ] **Step 7:** `uv run provenance eval --split test --ablation --check eval/thresholds.yaml` and `uv run provenance eval --suite sql --split test --domain company --check eval/thresholds.yaml` — expected: exit 0. A failed gate is a stop: report it.
- [ ] **Step 8:** Full suite `uv run pytest < /dev/null` — expected: pass. Commit `docs(eval): re-run the evaluations on the shipped code`.

### Task 3: Evaluation report

**Files:** Modify `docs/eval-report.md`

- [ ] **Step 1:** Replace every table with the new reports' numbers and run dates. Add a "Misses" list at the top: each metric below its NFR-01 target (recall@5 0.80, MRR@10 0.65, faithfulness 0.85, citation precision 0.90, sentence coverage 0.95, abstention recall 0.85, false abstention 0.10, SQL 0.80, injections blocked 1.00). Keep the in-sample warnings; add that `docs/prompt-optimization.md` predates this run.
- [ ] **Step 2:** `uv run pytest apps/api/tests/test_docs.py < /dev/null` — expected: pass. Commit `docs(eval): report the new numbers and misses`.

### Task 4: Requirement status table

**Files:** Create `docs/requirements-status.md`

**Interfaces:**
- Produces: the statuses Tasks 7 and 8 repeat.

- [ ] **Step 1:** One row per requirement: id, one-line summary, status, evidence links (tests under `apps/api/tests/`, reports, workflows).

| Requirement | Status | Evidence |
|---|---|---|
| FR-01 | Met | `auth/test_auth_api.py`, `isolation/test_route_isolation.py` |
| FR-02 | Met | `documents/test_documents_api.py`, `ingest/test_validation.py` |
| FR-03 | Met | `ingest/test_parsers.py`, `ingest/test_ocr.py` |
| FR-04 | Met | `ingest/test_worker.py`, `ingest/test_concurrency.py`, `ingest/test_heartbeat.py` |
| FR-05 | Met, with a declared deviation (FlashRank for Voyage, ADR-0005) | `retrieval/test_search.py` |
| FR-06 | Met | `answers/test_pipeline.py`, `answers/test_cassette_e2e.py` |
| FR-07 | Met | `apps/web/e2e/keyboard.spec.ts`, `isolation/test_route_isolation.py` |
| FR-08 | Met | `search/test_search_api.py` |
| FR-09 | Met | `analytics/test_analytics_api.py`, `docs/eval-report.md` |
| FR-10 | Met | `.github/workflows/{ci,e2e,cd,smoke}.yml`, `docs/deploy.md` |
| NFR-01 | Failed, listing each missed metric from Task 3; context precision and recall not run (ADR-0009) | `docs/eval-report.md` |
| NFR-02 | Partly: company met (8 first-token samples), research retrieval p95 4.0 s, research first token not measured | `docs/load-report.md` |
| NFR-03 | Met | `docs/ingest-report.md` |
| NFR-04 | Met, known gaps listed | `docs/threat-model.md` |
| NFR-05 | Met | `docs/resilience.md`, `resilience/test_failure_injection.py` |
| NFR-06 | Met | `docs/a11y-report.md` |
| NFR-07 | Met | `docs/data-handling.md`, `conversations/test_delete_conversation.py`, `workspaces/test_delete_workspace.py`, `auth/test_delete_account.py` |
| NFR-08 | Met | `observability/test_telemetry.py`, `observability/test_no_content_in_logs.py` |
| NFR-09 | Met | `test_openapi_export.py`, `test_migrations.py`, `profiles/test_profiles.py`, `ci.yml` |
| NFR-10 | Partly: budget documented, no usage alerts configured | `docs/budget.md` |

- [ ] **Step 2:** Open each evidence file and confirm it tests what the row claims. A row that does not hold is downgraded and reported to the user.
- [ ] **Step 3:** Docs test passes. Commit `docs: status of every requirement`; push; open PR 1. After the user merges and approves the deploy, confirm the live "Under the hood" page shows the new run dates.

## Pull request 2: pages (branch `docs/p10-pages`, from `main` after PR 1 merges)

### Task 5: Architecture

**Files:** Create `docs/architecture.md`

- [ ] **Step 1:** Sections: overview (the parts and where each runs); request path (guard, search, rerank, route, SQL, generate, verify, stream) as a Mermaid flowchart; ingestion (upload, validate, parse, chunk, embed, index, activate) and deployment (Vercel, Azure Container Apps, Neon, Qdrant Cloud, GHCR) as a second; isolation and grounding rules; links to ADRs. Read the code for each box; names match module names.
- [ ] **Step 2:** Push; open the file on GitHub; both diagrams render. Commit `docs: architecture`.

### Task 6: Runbook and known limits

**Files:** Create `docs/runbook.md`, `docs/known-limits.md`

- [ ] **Step 1:** Runbook: daily checks (`/readyz`, smoke badge, Operator page); failures (link `resilience.md`, `deploy.md`, do not copy); recovery (re-queue a failed document with Retry; re-index one by uploading a new version, or a workspace by changing its profile (`documents/service.py::reindex_workspace`); rebuild the snapshot, restore into an empty database, rotate a secret, quota exhausted); setting an Azure budget alert (user step, not run here).
- [ ] **Step 2:** Run every local command in it against the Docker stack, including one restore from a snapshot into empty volumes. Record what each printed in the PR body.
- [ ] **Step 3:** Known limits: free-tier speed and quota, English-only OCR and its page cap, supported types and size caps, small evaluation samples, in-sample prompt choice, relevance-not-entailment citation check, no usage alerts, no shared workspaces.
- [ ] **Step 4:** Docs test passes. Commit `docs: runbook and known limits`.

### Task 7: Decision records, demo script, changelog

**Files:** Create `docs/adr/0011-sessions-and-same-origin-proxy.md`, `0012-cloud-hosts.md`, `0013-domain-profiles.md`, `0014-a2ui-considered-and-deferred.md`, `docs/demo-script.md`, `CHANGELOG.md`; modify `DESIGN.md`

- [ ] **Step 1:** ADRs in the shape of `0010`. Facts from the code, `docs/budget.md`, `docs/deploy.md` and `docs/progress.md`. ADR-0014 records this spike (2026-12-09, `qwen/qwen3.8-27b`, A2UI SDK v1.0 basic catalog): 17 completed calls averaged 4,931 tokens against 1,810 (2.7x); the skill prompt is about 3,100 tokens pruned, 5,800 full; 2 of 19 requests got HTTP 413 with the pruned catalog and 4 of 4 with the full one; every surface was Card, Column, Text; no judge scores. Decision: stay text-only; if richer screens are wanted, build them on the server from verified data.
- [ ] **Step 2:** Demo script, about five minutes: problem, live sign-in, upload, cited answer and source drawer, table question with SQL, a decline, a blocked injection and redaction, Search Explorer, second domain, Operator scores with misses, CI/CD, trade-offs. Each shot: what to click, what to say. Run it once on the live demo and fix what does not behave as written.
- [ ] **Step 3:** `CHANGELOG.md`: one entry per phase from `git log --merges`. `DESIGN.md`: the `bg-action` / `text-on-action` pair; `npx @google/design.md lint DESIGN.md` passes.
- [ ] **Step 4:** Docs test passes. Commit `docs: decision records, demo script, changelog`.

### Task 8: README and version

**Files:** Modify `README.md`, `apps/api/tests/test_docs.py`, `pyproject.toml`, `apps/api/pyproject.toml`, `apps/web/package.json`, `apps/web/package-lock.json`, `uv.lock`, `apps/web/src/lib/api/openapi.json`

**Interfaces:**
- Consumes: `eval/reports/{retrieval,answers}-test.json` (answers: `reports[].domain`, `reports[].metrics.faithfulness.mean`, `.citation_precision.mean`), the statuses of Task 4.

- [ ] **Step 1: Write the failing test** `test_readme_scores_match_the_reports`: for the README table `| Domain | Recall@5 | MRR@10 | Faithfulness | Citation precision |`, the company and research rows equal the means in the two test reports rounded to 2 places. Read the JSON keys from the files.
- [ ] **Step 2:** Run it — expected: fails, no such table.
- [ ] **Step 3:** Rewrite the README in this order: one-line summary; live link and its caveats; "What to try"; one diagram; the scores table with misses named under it and a link to the status table; run with Docker; local development; links to every page. Remove "Under active construction" and the "larger test set is planned" promise.
- [ ] **Step 4:** Clone the branch into an empty scratch folder and follow both run sections as written, on an unused `WEB_PORT`. Expected: sign-in page loads, demo user sees two workspaces. Stop what was started.
- [ ] **Step 5:** Set version `1.0.0`; `uv lock`, `npm --prefix apps/web install --package-lock-only`, `uv run provenance openapi`, `npm --prefix apps/web run api:types`.
- [ ] **Step 6:** Full API suite, `npm --prefix apps/web test`, ruff, mypy, vulture, knip — expected: clean. Commit `docs: README for reviewers` and `chore: version 1.0.0`; push; open PR 2.

### Task 9: Release (only on the user's yes, after PR 2 is merged and deployed)

- [ ] **Step 1:** `main` is green (`CI`, `e2e`, `cd`) and `/api/readyz` is ready.
- [ ] **Step 2:** `git tag v1.0.0 && git push origin v1.0.0`; `gh release create v1.0.0` with the changelog's text.
- [ ] **Step 3:** Tell the user what is theirs: record the video from `docs/demo-script.md`; optionally set an Azure budget alert. It covers Azure only, so NFR-10 stays **Partly**, with the row saying which service has an alert.
