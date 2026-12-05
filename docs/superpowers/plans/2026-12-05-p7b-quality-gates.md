# P7b Quality Gates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the PRD quality gates that P7a and P8 left open: measured load and ingest performance, a reranker that stops degrading live answers, a card-number retrieval fix, a failure-injection suite, automated accessibility and layout checks, and a threat model backed by scans.

**Architecture:** Two PRs. **PR A (`feat/p7b-performance`, Tasks 1-6)** adds a dependency-free load and ingest driver inside the existing `provenance` CLI, tunes the reranker from measurements, fixes query pollution by redaction markers, and turns every dependency failure into a labelled degrade or an actionable 503. **PR B (`feat/p7b-quality-gates`, Tasks 7-10, branched from main after PR A merges)** adds Playwright E2E with axe at 320/768/1280 in light and dark, a bundle-secret scan, a log-content scan, audits in CI, and the threat-model document.

**Tech Stack:** Python 3.12, FastAPI, httpx (already a dependency), pytest; Playwright + `@axe-core/playwright` (new, web dev dependencies); existing Docker Compose stack.

**Spec:** `references/PRD.MD` (NFR-02 to NFR-06), `docs/superpowers/specs/2026-11-26-provenance-design.md` (non-negotiables, P7 row), `docs/progress.md` (P7a, P8, "Demo polish" gotchas).

## Global Constraints

- Free tiers only, no card. No new paid service.
- No question text, document text or PII in logs or telemetry (NFR-07/08). Load and E2E tooling must not write question text into reports beyond the golden-set ids.
- Never read or print `.env` or `.env.cloud` values. Live checks use `POST /v1/auth/demo-login` with body `{}`.
- Colours come from design tokens (`apps/web/src/styles/tokens.css`), never hex in components.
- uv for Python; `ruff`, `mypy --strict`, `vulture`, `tsc`, ESLint and `knip` stay clean. Tests that need real models are marked `slow`.
- NFR targets (PRD): search p95 ≤ 3 s and p95 first answer token ≤ 8 s over 100 queries with 5 concurrent users; ≥ 90% of 20 files of ≤ 20 pages searchable within 2 minutes (failed jobs stay in the denominator); no horizontal page scroll at 320, 768 and desktop widths; no critical WCAG 2.2 AA violations; one orange element per viewport. Targets are reported honestly when missed.
- Free-tier Groq allows about 2 answers per minute per model: Groq throttling is reported separately from failures.
- No unrequested live load on the demo: any run against `https://provenance-gold.vercel.app` uses the sizes in Task 6 only.
- Commit trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Docker Desktop must be running for Tasks 3, 6 and 7 measurements (it was not running at planning time).

## Rulings in this plan (the sign-off should confirm them)

- **No Locust.** The design spec named it; a `provenance load` command built on httpx and asyncio needs no new dependency, parses SSE directly, and runs identically against localhost and the live URL. Cost if wrong: the report is not in Locust's format.
- **100 queries means 100 searches.** Free-tier Groq cannot serve 100 answers with 5 users, so the run has three phases: 100 searches (retrieval p95), 100 cassette-replayed answers (pipeline time to first token with the provider removed), and a small live-Groq phase (throttling reported separately).
- **Not doing: per-profile "rerank off".** Plain hybrid scored better than hybrid plus rerank on company test, but the answer path uses rerank scores to abstain and to verify citations, so switching it off would change grounding. Out of scope.
- **Serious axe violations** are reported and fixed when a token tweak does it; critical ones fail the build.

## Review Focus

- Qdrant unreachable during a search or an answer: a 503 with an actionable code, never a 500 or a hang (Task 5).
- A question that is nothing but redacted personal data (only a card number): retrieval must not search for the marker text; the answer abstains or asks to rephrase, never crashes (Task 4).
- Five users on one shared demo account: the per-user question limit (5 per minute) would be reported as failures; the load report must classify it as `rate_limited`, separate from `failed` (Task 1).
- The single rerank worker thread: a timed-out call keeps running, so concurrent searches queue behind it and fall back in a chain; the load run must show the fallback rate at 5 users (Tasks 1 and 3).
- Dark theme and `prefers-reduced-motion`: axe and the orange-count check run in both themes, because the known low-contrast wordmark only shows in dark (Task 8).

---

## PR A: performance and failure handling (branch `feat/p7b-performance`, from main)

### Task 1: `provenance load` driver and report

**Files:**
- Create: `apps/api/src/provenance/evaluation/load.py`
- Modify: `apps/api/src/provenance/cli.py` (new `load` subcommand)
- Test: `apps/api/tests/evaluation/test_load.py`

**Interfaces:**
- Produces:
  - `@dataclass(frozen=True) class Sample: kind: Literal["search", "answer"]; status: Literal["ok", "rate_limited", "failed"]; total_ms: float; first_token_ms: float | None; rerank_mode: str | None; rerank_ms: float | None`
  - `def percentile(values: Sequence[float], q: float) -> float` (nearest-rank; `q` in 0..1; empty input returns `0.0`)
  - `@dataclass(frozen=True) class LoadSummary` with per-kind `count`, `ok`, `rate_limited`, `failed`, `p50_ms`, `p95_ms`, `ttft_p50_ms`, `ttft_p95_ms`, and `rerank_fallback_rate`
  - `def summarize(samples: Sequence[Sample]) -> dict[str, LoadSummary]` keyed by kind
  - `def render_report(summaries: dict[str, LoadSummary], meta: ReportMeta) -> str` (markdown; the verdict row says `met` or `missed` against 3000 ms and 8000 ms)
  - `async def run_load(base_url: str, *, users: int, searches: int, answers: int, workspace_name: str, questions: Sequence[str]) -> list[Sample]` (each virtual user has its own `httpx.AsyncClient`, signs in with `POST /v1/auth/demo-login` body `{}`, finds the workspace by name from `GET /v1/workspaces`, and takes work from a shared queue)
- CLI: `provenance load --base-url URL --users 5 --searches 100 --answers 0 --workspace "Company KB" --out docs/load-report.md`; questions come from the golden set for the workspace's domain (`eval/golden/<domain>/test.yaml`), cycled.

- [ ] **Step 1: Write the failing tests** in `test_load.py`: `percentile(list(range(1, 101)), 0.95) == 95`; `percentile([], 0.5) == 0.0`; `summarize` counts an HTTP 429 or SSE error code `llm_rate_limited` as `rate_limited` and every other failure as `failed`, and excludes `rate_limited` samples from the latency percentiles; `rerank_fallback_rate` is the share of search samples whose `rerank_mode == "rrf_fallback"`; `render_report` contains `missed` when search p95 is 3200 ms and `met` when it is 2900 ms; `run_load` against the real FastAPI app through `httpx.ASGITransport` (test fixtures in `apps/api/tests/conftest.py`, scripted LLM from `tests/generation/fakes.py`) returns 5 search samples and 2 answer samples for `users=2, searches=5, answers=2`, with `first_token_ms` set on answers.
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/evaluation/test_load.py -v`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `load.py` per the Interfaces. Search samples read `rerank_mode` and the `rerank` entry of `timings_ms` from the search response body (read `apps/api/src/provenance/search/router.py` for the response shape); answer samples open `POST /v1/conversations` then stream `POST /v1/conversations/{id}/messages`, taking `first_token_ms` at the first `event: token` and treating `event: error` with `code == "llm_rate_limited"` as `rate_limited`. Run answers sequentially per user so one user never exceeds one open stream.
- [ ] **Step 4: Wire the CLI subcommand** `load` in `cli.py` (follow the `eval` subcommand's pattern for `--out` and exit code: exit 0 always; the report carries the verdict).
- [ ] **Step 5: Run** `uv run pytest apps/api/tests/evaluation/test_load.py -v`, then `uv run ruff check . && uv run mypy apps/api/src && uv run vulture`. Expected: PASS, clean.
- [ ] **Step 6: Commit** `feat(load): provenance load driver with percentile report and rate-limit classification`.

### Task 2: Baseline measurement (no code change)

**Files:**
- Create: `docs/load-report.md` (written by the command, then annotated)

**Interfaces:**
- Consumes: `provenance load` (Task 1), the dev stack from `compose.dev.yaml`, a host `provenance serve`.

- [ ] **Step 1: Start Docker Desktop**, then `docker compose -f compose.dev.yaml up -d --wait`, `uv run provenance migrate`, `uv run provenance seed-demo --with-corpora`.
- [ ] **Step 2: Run the API on the host** with `QUESTIONS_PER_MINUTE=1000` and `LLM_CASSETTES=replay` (so answers need no key): `uv run provenance serve --port 8000`.
- [ ] **Step 3: Measure the host baseline:** `uv run provenance load --base-url http://127.0.0.1:8000 --users 5 --searches 100 --answers 100 --workspace "Company KB" --out docs/load-report.md`.
- [ ] **Step 4: Measure the constrained baseline:** run the API image in Docker with `--cpus=1 --memory=2g` (as Azure runs it) against the same Postgres and Qdrant, repeat Step 3 to `--out` a scratch file, and paste both tables under "Baseline" in `docs/load-report.md`.
- [ ] **Step 5: Commit** `docs: record the P7b load baseline`. Expected: the report shows search p95, answer first-token p95 and the rerank fallback rate for both environments. These numbers are the "before" for Task 3.

### Task 3: Rerank tuning from measurements

**Files:**
- Modify: `apps/api/src/provenance/core/config.py` (defaults only, if the sweep says so), `apps/api/src/provenance/retrieval/warmup.py`
- Test: `apps/api/tests/retrieval/test_warmup.py`

**Interfaces:**
- Consumes: `warm_models(embedder, reranker)` in `retrieval/warmup.py`; settings `rerank_candidates` (20), `rerank_max_tokens` (384), `rerank_timeout_s` (3.0).

- [ ] **Step 1: Write the failing test** `test_warmup_scores_a_realistic_batch`: with a recording fake `Reranker`, `warm_models(embedder, reranker, passages=20)` calls `reranker.score` once with 20 passages, so the ONNX session pays its full-size allocation at boot (the P7a gotcha: the first real query after start fell back at the 3 s timeout).
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/retrieval/test_warmup.py -v`. Expected: FAIL (no `passages` parameter).
- [ ] **Step 3: Implement** the optional `passages: int = 1` parameter and have the API startup call it with `settings.rerank_candidates`; each passage is `_PROBE` padded to a few hundred characters.
- [ ] **Step 4: Sweep on the 1-CPU container** with Task 2's command, searches only, one setting at a time via env: `RERANK_CANDIDATES` in {20, 12, 8}, `RERANK_MAX_TOKENS` in {384, 256}, `RERANK_TIMEOUT_S` in {3.0, 4.0}. Record each run's search p95 and fallback rate in `docs/load-report.md` under "Rerank sweep".
- [ ] **Step 5: Pick** the cheapest setting that keeps search p95 ≤ 3 s (or the best achievable, reported as a miss) with fallback rate ≤ 5% at 5 users. Change only the defaults in `config.py`. If a candidate cut hurts quality, the Step 6 gate decides.
- [ ] **Step 6: Gates:** `uv run provenance eval --split test --check eval/thresholds.yaml` and `uv run provenance eval --suite answers --split test` (cassette replay; if cassettes no longer match, the answer path is unchanged, so this must still pass). Expected: retrieval gate passes. If it fails, take the next setting from the sweep. Raise thresholds only if the baseline improved.
- [ ] **Step 7: Commit** `perf(retrieval): warm the reranker at full batch size and tune candidates from load measurements`. Record the ruling (chosen values, numbers, what was rejected) in the ledger and in `docs/progress.md` during Task 6.

### Task 4: Card numbers no longer degrade retrieval

**Files:**
- Modify: `apps/api/src/provenance/guardrails/guards.py` (add `retrieval_query`), `apps/api/src/provenance/answers/pipeline.py` (use it for search and routing; the redacted text with markers still goes to the model and to storage)
- Test: `apps/api/tests/guardrails/test_guards.py`, `apps/api/tests/answers/test_pipeline.py`

**Interfaces:**
- Produces: `def retrieval_query(redacted: str) -> str` removes every `[REDACTED:<kind>]` marker, collapses whitespace, strips; returns `""` when nothing else is left.

Hypothesis from the live check: with a card number the redacted question holds the words `credit_card`, which pull finance chunks; with an email only it answered. Confirm it before fixing.

- [ ] **Step 1: Diagnose.** On the local stack, run `provenance` search through the API for the tour question as written, then with `[REDACTED:credit_card]` appended, then with the marker removed; record the top three document titles for each in the ledger. Expected: only the marker version drifts. If the hypothesis is wrong, stop and rule before Step 2.
- [ ] **Step 2: Write the failing tests:** `retrieval_query("What is the refund policy? [REDACTED:credit_card] [REDACTED:email]") == "What is the refund policy?"`; `retrieval_query("[REDACTED:credit_card]") == ""`; in `test_pipeline.py`, a question with a Luhn-valid card number calls the fake searcher with a query that contains no `REDACTED` and no `credit_card`, while the prompt sent to the model still holds the marker; a question that is only a card number never calls the searcher or the model and ends `abstained` with a notice asking the user to rephrase.
- [ ] **Step 3: Run** `uv run pytest apps/api/tests/guardrails/test_guards.py apps/api/tests/answers/test_pipeline.py -v`. Expected: FAIL.
- [ ] **Step 4: Implement** `retrieval_query` in `guards.py` and use it in `pipeline.py` at the `SearchRequest(...)` and `route_query(...)` calls (the `checked.question` uses at pipeline lines ~156-165). For the empty query, return the existing abstain path with a notice, no new status.
- [ ] **Step 5: Run** the two test files, then `uv run pytest -q`. Expected: PASS, whole suite green.
- [ ] **Step 6: Commit** `fix(answers): search with the question minus redaction markers`.

### Task 5: Failure-injection suite

**Files:**
- Modify: `apps/api/src/provenance/core/errors.py` (new `ServiceUnavailableError`, 503, code `service_unavailable`), `apps/api/src/provenance/retrieval/search.py` (translate vector-store and embedder failures)
- Create: `apps/api/tests/resilience/__init__.py`, `apps/api/tests/resilience/test_failure_injection.py`, `docs/resilience.md`

**Interfaces:**
- Produces: `class ServiceUnavailableError(AppError)` with `status_code = 503`, `code = "service_unavailable"`, and a message naming the component (`"The vector store is unreachable. Try again shortly."`). The search stages raise it when `ChunkIndex` calls fail (connection errors, Qdrant `UnexpectedResponse`) or the embedder raises.
- Consumes: the existing fakes (`tests/retrieval/fakes.py`, `tests/generation/fakes.py`), the `harness` fixture and `app.state` swap pattern used in `tests/search/test_search_api.py` and `tests/conversations/test_conversations_api.py`.

Cases already covered and only referenced in the doc: rerank error and timeout (`test_search.py`), model rate-limit failover and unavailable (`test_pipeline.py`), bad SQL degrade (`test_pipeline.py`), worker crash, lease loss and duplicates (`ingest/test_worker.py`).

- [ ] **Step 1: Write the failing tests** in `test_failure_injection.py`, each through the HTTP API with one dependency broken: (a) search with a `ChunkIndex` whose search raises a connection error returns 503 `service_unavailable`, with a `correlation_id`; (b) search with an embedder that raises returns the same; (c) an answer stream with the vector store down yields `event: error` with code `service_unavailable` and persists an assistant message with `status == "error"` and no citations (no invented answer); (d) `GET /readyz` with the database session factory failing returns 503 and `waiting_for` containing `database`, and with Qdrant failing contains `vector_store`; (e) an upload whose indexing hits a Qdrant error re-queues the job and the document does not reach `ready` (read `ingest/test_worker.py` for the retry assertions) and, once Qdrant recovers, a second drain makes it `ready` with no duplicate chunks.
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/resilience -v`. Expected: (a)-(c) FAIL with 500 or `internal_error`; (d) and (e) may already pass, which proves the current behaviour.
- [ ] **Step 3: Implement** the error class and the translation in the retrieval stages (wrap the Qdrant and embedder calls in `EmbedQueryStage` and `RetrieveStage`; keep `RerankStage.fallback` untouched).
- [ ] **Step 4: Run** `uv run pytest apps/api/tests/resilience -v` then `uv run pytest -q`. Expected: PASS, whole suite green.
- [ ] **Step 5: Write `docs/resilience.md`**: a table of failure, expected behaviour, test name (this suite plus the existing ones above).
- [ ] **Step 6: Commit** `feat(resilience): vector-store and embedder failures return an actionable 503; failure-injection suite`.

### Task 6: Ingest benchmark, final measurements, PR A docs

**Files:**
- Create: `apps/api/src/provenance/evaluation/ingest_bench.py`, `apps/api/tests/evaluation/test_ingest_bench.py`, `docs/ingest-report.md`
- Modify: `apps/api/src/provenance/cli.py` (`bench-ingest` subcommand), `docs/load-report.md`, `docs/progress.md`

**Interfaces:**
- Produces:
  - `def build_corpus(count: int = 20) -> list[tuple[str, bytes]]`: `count` generated files cycling PDF, DOCX, PPTX, TXT, CSV, XLSX, each at most 20 pages (read `apps/api/tests/ingest/samples.py` and `data/company` generators for ready builders; move reusable builders into this module only if they are not test-only)
  - `def summarize_ingest(timings_s: Sequence[float | None]) -> IngestSummary` where `None` is a file that never became searchable (stays in the denominator): `searchable_within_120s_rate`, `p50_s`, `p95_s`, `failed`
  - `async def run_ingest_bench(base_url: str, *, count: int) -> list[float | None]` (registers a throwaway workspace via the demo-free path of the load driver's client, uploads, polls document status until `ready`, then a search for a phrase from the file finds it)
- CLI: `provenance bench-ingest --base-url URL --count 20 --out docs/ingest-report.md`.

- [ ] **Step 1: Write the failing tests:** `build_corpus(20)` returns 20 unique filenames covering all six extensions and every file parses with the project's own parsers into at most 20 pages; `summarize_ingest([10.0] * 18 + [130.0, None])` gives rate 0.9 and counts one failure; the rate is 0.9 exactly at the boundary and 0.85 below it.
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/evaluation/test_ingest_bench.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the module and the CLI subcommand.
- [ ] **Step 4: Run tests and linters.** Expected: PASS, clean.
- [ ] **Step 5: Measure** on the local stack (host and 1-CPU container): `uv run provenance bench-ingest --base-url http://127.0.0.1:8000 --count 20 --out docs/ingest-report.md`; write the table and the verdict against NFR-03, including a "Groq not involved" note.
- [ ] **Step 6: Re-run Task 2's commands** with the tuned defaults and fill "After" next to "Baseline" in `docs/load-report.md`. Include the live-Groq phase locally (`--answers 12`, Groq key set in the API's environment, question limit raised): rate-limited counts are reported on their own row.
- [ ] **Step 7: Update `docs/progress.md`** with a "P7b (A): performance and failure handling" section: what was done, measured numbers, gotchas. Add a one-line pointer in `README.md` to the reports.
- [ ] **Step 8: Run** the whole local gate: `uv run ruff check . && uv run ruff format --check . && uv run mypy apps/api/src && uv run vulture && uv run pytest -q`. Expected: all clean.
- [ ] **Step 9: Commit and open PR A** (`feat(p7b): load, ingest and resilience gates`); the PR body carries the before/after table. User merges.
- [ ] **Step 10: After the deploy** (user approves the `production` run), run a small live check: `provenance load --base-url https://provenance-gold.vercel.app --users 3 --searches 30 --answers 0` and a single smoke (`scripts/smoke.sh`); add the live row to `docs/load-report.md` in PR B's first commit. No live answer load.

---

## PR B: accessibility, E2E, security (branch `feat/p7b-quality-gates`, from main after PR A merges)

### Task 7: Playwright setup and layout gates

**Files:**
- Create: `apps/web/playwright.config.ts`, `apps/web/e2e/fixtures.ts`, `apps/web/e2e/layout.spec.ts`
- Modify: `apps/web/package.json` (`@playwright/test`, `@axe-core/playwright` dev dependencies; script `e2e`), `apps/web/knip.json` (entries for `e2e/**`), `apps/web/eslint.config.mjs` if needed

**Interfaces:**
- Produces (in `fixtures.ts`): `export const WIDTHS = [320, 768, 1280] as const`; `export const THEMES = ["light", "dark"] as const`; `export async function signInAsDemo(page: Page): Promise<void>` (clicks the demo button on `/sign-in`); `export async function visibleBrandOrange(page: Page): Promise<number>` counts visible elements whose computed `background-color` equals the resolved `--color-primary` value (read once via `getComputedStyle(document.documentElement)`), ignoring elements outside the viewport; `export const ROUTES` listing `/`, `/sign-in`, `/workspaces`, and per-workspace `chat`, `documents`, `search`, `analytics`, `settings`, plus `/account` and `/operator`.
- Env: `E2E_BASE_URL` (default `http://127.0.0.1:3000`); the config sets `reducedMotion: "reduce"` for one project and the default for another.

- [ ] **Step 1: Install** `npm --prefix apps/web install -D @playwright/test @axe-core/playwright`, then `npx playwright install chromium`.
- [ ] **Step 2: Write the failing test** `layout.spec.ts`: for every route × width × theme (theme set by `localStorage` as the theme script reads it; read `src/lib/theme-script.ts`), after load `document.documentElement.scrollWidth <= window.innerWidth` and `visibleBrandOrange(page) <= 1`. Workspace routes use the Company KB id found by following the first workspace card.
- [ ] **Step 3: Run** against a running stack (`docker compose up -d --wait`, or `npm run dev` with the API on 8000): `npm --prefix apps/web run e2e -- layout`. Expected: PASS or FAIL naming each offending route/width/theme. Fix real offenders in the page components using tokens (no hex), re-run until green. Any exception to the one-orange rule is recorded in `DESIGN.md`.
- [ ] **Step 4: Run** `npm --prefix apps/web run lint && npm --prefix apps/web run typecheck && npm --prefix apps/web run knip`. Expected: clean.
- [ ] **Step 5: Commit** `test(web): Playwright layout gates for width, overflow and one orange element`.

### Task 8: Accessibility (axe and keyboard flows)

**Files:**
- Create: `apps/web/e2e/a11y.spec.ts`, `apps/web/e2e/keyboard.spec.ts`, `docs/a11y-report.md`
- Modify: page components for violations found; `docker-compose.e2e.yml` (new override that mounts `eval/cassettes` and sets `LLM_CASSETTES=replay`, `LLM_CASSETTE_DIR=/app/eval/cassettes`)

**Interfaces:**
- Consumes: `ROUTES`, `WIDTHS`, `THEMES`, `signInAsDemo` from Task 7.

- [ ] **Step 1: Write the failing tests.** `a11y.spec.ts`: for each route and theme at width 1280 and 320, `new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21aa","wcag22aa"]).analyze()`; fail on any `critical` violation; attach `serious` ones to the test report and collect them into a JSON file. `keyboard.spec.ts` (no pointer events, only `page.keyboard`): skip link moves focus to main; upload a file from the documents page; run a search; ask the golden question that is answered in `eval/reports/answers-test.json` (cassette replay) and tab to the first citation chip; Enter opens the source drawer, focus lands inside it, Escape closes it and focus returns to the chip.
- [ ] **Step 2: Run** against the stack started with `docker compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --wait`: `npm --prefix apps/web run e2e -- a11y keyboard`. Expected: FAIL listing violations (the known candidate is the low-contrast wordmark in dark).
- [ ] **Step 3: Fix** every critical violation and every serious one a token tweak removes; leave the rest in `docs/a11y-report.md` under "Known issues" with the rule id and the route. Re-run until critical is zero and the keyboard flow passes.
- [ ] **Step 4: Write `docs/a11y-report.md`:** method, per-route result table, the manual contrast review (record the pairs checked in both themes), known issues.
- [ ] **Step 5: Run** the web gates (`lint`, `typecheck`, `test`, `knip`). Expected: clean.
- [ ] **Step 6: Commit** `test(web): axe and keyboard-only flows; fix accessibility findings`.

### Task 9: Security scans and CI wiring

**Files:**
- Create: `apps/web/scripts/check-bundle.mjs`, `apps/web/scripts/bundle-secrets.mjs`, `apps/web/scripts/bundle-secrets.test.ts`, `apps/api/tests/observability/test_no_content_in_logs.py`, `docs/threat-model.md`
- Modify: `.github/workflows/ci.yml` (bundle scan after `npm run build`; `pip-audit` and `npm audit --omit=dev --audit-level=high` as non-blocking-for-moderate steps), `.github/workflows/e2e.yml` (install Playwright browsers, run `npm run e2e` against the compose stack with the cassette override, upload the Playwright report), `pyproject.toml` (`pip-audit` in the `dev` group)

**Interfaces:**
- Produces: `export function findSecrets(text: string, extra: readonly string[]): string[]` in `bundle-secrets.mjs`: returns the matched patterns (`gsk_…`, `sk-…`, `ghp_…`, `AKIA…`, `Bearer …`, `-----BEGIN … PRIVATE KEY-----`, a `postgres(ql)(+psycopg)://user:pass@` URL, and each literal in `extra`). `check-bundle.mjs` reads every file under `.next/static` and `.next/server`, passes values of `SESSION_SECRET`, `DATABASE_URL`, `QDRANT_API_KEY`, `GROQ_API_KEY` from the environment (when set) as `extra`, and exits 1 on any match.

- [ ] **Step 1: Write the failing tests.** `bundle-secrets.test.ts`: detects each pattern, ignores `gsk_` in prose shorter than 16 characters, detects an `extra` literal. `test_no_content_in_logs.py`: with a sentinel question `"SENTINEL-4f9c what is the refund policy for card 4111 1111 1111 1111"` and a sentinel document sentence uploaded and answered through the API (scripted LLM), captured structlog output and every telemetry row (`query_traces`, `stage_spans`, `guardrail_events`, `provider_calls`, read via `tests/observability/test_telemetry.py` patterns) contain neither `SENTINEL-4f9c` nor `4111 1111 1111 1111` nor the document sentence.
- [ ] **Step 2: Run** both: `npm --prefix apps/web test -- bundle-secrets` and `uv run pytest apps/api/tests/observability/test_no_content_in_logs.py -v`. Expected: FAIL (module missing; the log test may already pass, which is the evidence).
- [ ] **Step 3: Implement** `bundle-secrets.mjs` and `check-bundle.mjs`; add script `check:bundle`. If the log test fails, fix the leaking log call (route the value through `redact` or drop it) and keep the test.
- [ ] **Step 4: Run** `npm --prefix apps/web run build && npm --prefix apps/web run check:bundle`, `uv run pip-audit`, `npm --prefix apps/web audit --omit=dev --audit-level=high`. Expected: bundle scan clean; record any audit finding and either upgrade or ledger it with a reason.
- [ ] **Step 5: Write `docs/threat-model.md`:** assets, trust boundaries (browser, Vercel proxy, API, Postgres, Qdrant, Groq), and a table threat → control → automated proof (isolation suite, injection and PII evals, SQL guard, bundle scan, log scan, demo write-protection, rate limits), plus the known gaps from `docs/progress.md` (forged forwarded address, shared demo uploads, shared answer cache).
- [ ] **Step 6: Wire CI** as listed; keep the new E2E job inside `e2e.yml`'s 40-minute budget; run the workflow on the PR.
- [ ] **Step 7: Commit** `test(security): bundle-secret and log-content scans, audits in CI; threat model`.

### Task 10: PR B docs, full gates, PR

**Files:**
- Modify: `docs/progress.md`, `README.md` (links to reports), `docs/load-report.md` (live row from PR A Step 10)

- [ ] **Step 1: Add the live row** to `docs/load-report.md` and a "P7b (B): accessibility, E2E, security" section to `docs/progress.md` with results and gotchas (including serious axe issues left open).
- [ ] **Step 2: Run the full gate:** `uv run ruff check . && uv run ruff format --check . && uv run mypy apps/api/src && uv run vulture && uv run pytest -q`, and `npm --prefix apps/web run lint && npm --prefix apps/web run typecheck && npm --prefix apps/web test && npm --prefix apps/web run knip && npm --prefix apps/web run build && npm --prefix apps/web run check:bundle`. Expected: all clean.
- [ ] **Step 3: Commit** `docs: record P7b accessibility, E2E and security results`, push, open PR B with the E2E report as an artifact link. User merges; offer Auto-fix only if asked.

---

## Self-review

- **Spec coverage:** NFR-02 → Tasks 1, 2, 3, 6; NFR-03 → Task 6; NFR-04 → Task 9 (isolation and injection suites already exist, referenced in the threat model); NFR-05 → Task 5; NFR-06 → Tasks 7, 8. Known gaps from progress.md: "Degraded: rerank" → Task 3; card-number retrieval → Task 4; ~5 s search → Task 3; injection n = 2 → left as is (reported, not a P7b item).
- **Not covered, on purpose:** per-profile rerank switch; shared-secret header between Vercel and the API; private demo uploads; dark-theme landing rhythm. Each stays a proposed follow-up.
- **Type consistency:** `Sample`, `LoadSummary`, `summarize`, `percentile` and `render_report` are defined in Task 1 and used unchanged in Tasks 2, 3 and 6; `retrieval_query` appears only in Task 4; `ServiceUnavailableError` in Task 5; Playwright helpers are defined in Task 7 and consumed in Task 8.
- **Proportion:** the plan holds signatures, test names and commands; bodies are left to the implementer.
