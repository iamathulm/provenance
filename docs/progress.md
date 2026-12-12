# Progress Log

Handoff notes per phase: what was done, what is next, gotchas.

## P0 — Bootstrap

**Done:** repo + CI (`api`, `web`, `design`), uv workspace with FastAPI app factory and validated
settings, Next.js 16 web app with design tokens/fonts/shadcn/React Bits registry, DESIGN.md,
Postgres + Qdrant dev containers, pre-commit, templates, ADR-0000/0001.

**Gotchas for later phases:**
- Color naming: `brand` (#EA2804) is the bright accent for the hero band and non-text accents only;
  `primary` (#C01F00) is the WCAG-safe CTA/link fill and what shadcn's `bg-primary` uses.
- shadcn: run `npx shadcn add` from `apps/web` (the shadcn MCP server reads the repo-root
  `components.json`, which does not exist). React Bits items resolve as `@react-bits/<Name>-TS-TW`.
- P6: input borders use `hairline` (rgba .12), which is below 3:1 non-text contrast — use
  `hairline-strong` or another visible boundary for inputs (WCAG 1.4.11).
- Font role variables (`--font-display/sans/mono`) live in `globals.css`; spacing tokens are
  `--spacing-*` (Tailwind v4 namespace).
- Starlette's TestClient warns that `httpx` is deprecated in favor of `httpx2`; the warning is
  filtered in `pyproject.toml` until `httpx2` is verified.
- `@google/design.md lint` waits on stdin when it is not closed — always run with `< /dev/null`.
- Next.js 16 changed APIs: read `apps/web/node_modules/next/dist/docs/` before writing web code.
- Run commands from the repo root (`.env` is resolved relative to the working directory).

## P1 — Platform core

**Done:** async SQLAlchemy + Alembic (4 migrations: auth, workspaces, stored files, telemetry);
accounts with argon2id and server-side sessions (12 h absolute / 2 h idle, hashed tokens),
login throttling, origin checks, demo sign-in; private workspaces behind `require_workspace`
(foreign IDs → 404); Postgres file storage with user-bound signed links; error model with
correlation IDs; structlog JSON logs with regex PII redaction; typed `Stage`/`Pipeline` core;
`request_logs` and `stage_spans` telemetry; OpenAPI-driven tenant isolation suite;
`provenance migrate` / `provenance seed-demo` CLI. CI runs tests on Postgres and checks that
migrations match the models.

**Gotchas for later phases:**
- Every new workspace-scoped route must depend on `OwnedWorkspace`; new path/query parameters
  must be added to `KNOWN_PARAMETERS` in `tests/isolation/test_route_isolation.py`.
- Register each new models module in `provenance/db/models.py` (`MODEL_MODULES`), then
  `uv run alembic -c apps/api/alembic.ini revision --autogenerate -m "<name>" --rev-id 000N`
  and delete Alembic's `# ###` comments.
- Local DB URLs use `127.0.0.1` (on this machine `localhost` resolves to IPv6 and hangs).
- psycopg async needs a selector event loop on Windows: tests use the
  `pytest_asyncio_loop_factories` hook, the CLI passes `loop_factory` to `asyncio.run`.
- Workspace `profile` is validated by a `Literal` today; P2 replaces it with the profiles loaded
  from `profiles/*.yaml` so a new domain needs no code change.
- Telemetry rows must never hold raw text: store IDs, timings, outcomes and error classes only.
- P8: set `TRUSTED_PROXIES` to the web proxy's egress address(es) so login throttling keys on
  the real client IP (otherwise every user shares the proxy's budget). `demo-login` is not
  throttled; revisit if the cloud demo sees abuse.
- Writes use `DbSession` (FastAPI dependency `scope="function"`), which commits before the
  response is sent — keep using it rather than opening ad-hoc sessions in routes.

## P2 — Ingestion + corpora

**Done:** domain profiles as YAML (`profiles/`), content-based upload validation, parsers for
PDF/DOCX/PPTX/TXT/CSV/XLSX with page/slide/section/row anchors, profile-driven chunking, local
FastEmbed dense + BM25 embeddings, Qdrant chunk index, Postgres job queue + worker
(`provenance worker`), document API (upload, list, detail, replace, retry, delete + purge, chunk
preview), profile-change reindexing, Kestrel Ridge company corpus (21 files) and 8 CC BY/CC0
research papers, `provenance seed-demo --with-corpora`.

**Measured (local, Windows laptop CPU, real models):** 29 documents → 311 chunks over 475
pages/slides/sections/rows, indexed in ~63 s end to end (first run includes model loading).
Formal NFR-03 report is P7.

**Gotchas for later phases:**
- Retrieval must trust Postgres (`documents.active_version_id`, `deleted_at`) and use the Qdrant
  `active` payload only as a pre-filter; activation flips Qdrant first, then Postgres.
- Chunk text is cleaned of control characters in `chunking.clean`; any new text path into
  Postgres must do the same.
- Table data for the SQL path is in `version_tables` → Parquet in `stored_files`.
- Speaker notes are never indexed; the Q3 deck notes contain a "Peregrine Aero" line that must
  never appear in answers (useful negative test in P4).
- `vendor-faq.txt` contains the prompt-injection paragraph for P4's context guard.
- FastEmbed models cache in `.cache/fastembed` (~65 MB); CI caches the same directory.
- The research PDFs are fetched (not committed); run `provenance fetch-research` before seeding.
- Indexing, activation, delete and purge serialize on `documents.locking.lock_document`
  (`SELECT … FOR UPDATE`). Anything new that changes which version is live must take it too.
- Table anchors are real sheet rows / CSV file lines (header = row 1), not data-row positions.
- Jobs: an expired lease is reclaimed only while attempts remain; `expire_exhausted` fails the
  rest. Workers act on a job only while `jobs.owns(job, worker_id)`.

## P3 — Retrieval + structured data

**Done:** query embeddings and workspace/active-filtered Qdrant branch searches; client-side RRF
(k = 60); FlashRank reranker with labelled RRF fallback; Postgres authorization re-check before
reranking; `POST /v1/workspaces/{id}/search` (Search Explorer diagnostics + route); `_row` column
in table Parquet; sqlglot SQL guard; workspace-scoped DuckDB engine; `GET/POST
/v1/workspaces/{id}/tables[/query]`; rule-based docs/table/both router; golden sets
(`eval/golden/`, 66 company + 52 research items); `provenance eval` with ablations, bootstrap CIs,
JSON/Markdown reports (`eval/reports/`) and the `eval/thresholds.yaml` gate in the CI `eval` job.

**Measured (held-out test split, `eval/reports/retrieval-test.md`):** company hybrid_rerank
recall@5 0.96, MRR@10 0.85 (meets NFR-01 targets); research recall@5 0.75, MRR@10 0.57 (misses
0.80 / 0.65; misses are mostly multi-hop items needing two papers in the top 5). Reranking
(FlashRank L-12, 20 candidates, 256 tokens) costs ~1.1 s per query on the laptop CPU and helps
MRR on research but not company. Router accuracy on company is ~0.67. Tuning so far: BGE query
instruction, research chunks 450 → 220 words, NFKC text cleaning; done on `dev` only.

**Gotchas for later phases:**
- P4/P5 candidates for research quality: query decomposition for multi-hop questions (counts
  against the LLM call budget) and a better router; re-run `provenance eval --split dev` first.
- `eval/thresholds.yaml` holds regression floors under the committed baseline, not targets.
- Build a `Searcher` per request from `app.state` (`embedder`, `chunk_index`, `reranker`,
  `telemetry`); tests swap those for fakes in the `harness` fixture.
- Search hits are already authorized; P4 citations may only reference chunks from a search result.
- `structured.engine.run_query` is the only way to run SQL. Row citations come back only when
  the query reads one table and selects `_row`; P4's SQL prompt must ask for `_row`.
- The guard rejects functions sqlglot does not know (`exp.Anonymous`); allow-list DuckDB
  functions there if generated SQL needs them.
- Indexes built before P3 lack `_row` and NFKC-cleaned text (and research used 450-word
  chunks); rebuild old local data (truncate + `seed-demo --with-corpora`).
- Gold labels are evidence phrases; `provenance eval` fails fast if any phrase is missing from
  the index (`GoldMissingError`). Tune on `dev`, report and gate on `test`.
- First search after start loads FastEmbed + FlashRank from disk; the embed stage timeout is
  60 s for that reason. P7 should warm both at startup.

## P4 — Generation, grounding, guardrails

**Done:**
- **Models and calls:** Groq over httpx with streaming and typed failures; a free-tier token limiter with per-model failover; cassette record and replay.
- **Grounding:** versioned prompts (`prompts/`); `<source>` packing; a citation verifier (FlashRank support plus numeric fidelity, abstains when nothing is supported).
- **Guardrails:** local input, context and output guards, including the poisoned vendor FAQ quarantine. The answer streams one checked sentence at a time.
- **Answer pipeline:** one model call per document answer, two per table answer; SQL errors degrade to a documents-only answer.
- **Chat API:** conversations with SSE chat, and `GET /sources/{chunk_id}` returning 410 once a source is revoked.
- **Telemetry:** `provider_calls` and `guardrail_events` tables.
- **Docs:** ADR-0007 and ADR-0008, and a draft `docs/budget.md`.

**Measured (live, Groq free tier, laptop):**
- Document and table answers are correct and cited. Time to first visible text is 1.4–3.2 s; the table route makes 2 calls.
- The poisoned FAQ is quarantined, and the speaker-note question (Peregrine Aero) abstains.
- The relevance floor of 0.05 lets half of the unanswerable golden questions skip the model entirely.
- **Known gap:** the verifier scores relevance, not entailment. A fluent wrong gpt-oss answer about how Ragas measures answer relevance passed. P5's RAGAS faithfulness measures this.

**Gotchas for later phases:**
- **Building an `Answerer`:** build it per request from `app.state` (`llm`, `prompts`, `embedder`, `chunk_index`, `reranker`, `telemetry`). Tests swap `app.state.llm` for an `LLMClient` around `tests/generation/fakes.ScriptedProvider`.
- **SSE answers:** they run in their own DB session, because the request session closes before streaming starts. After a rollback, don't touch ORM attributes; use plain ids.
- **Cassettes:**
  - They are keyed by the full request body. Any change to a prompt, the model options or the sources invalidates them.
  - Re-record with `RECORD_CASSETTES=1` and a key in `.env`.
  - Never put the key in `.env.example`; gitleaks blocks the commit.
- **Free tier:** about 2 answers per minute per model, about 4 with the fallback. P7 load tests must report Groq throttling separately.
- **gpt-oss quirks:** it emits ` ` spaces and drops final periods (the verifier NFKC-normalizes). Its reasoning needs 512 tokens of completion headroom.

## P5: Observability, evaluation and prompt optimization

**Done:**
- **Observability:**
  - `GET /metrics` (Prometheus, content-free labels) and OpenTelemetry spans for every stage, exported only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
  - Answer timings (time to first visible text, total latency) and per-user feedback.
  - A response cache keyed by question, history, prompt, models and corpus version.
  - Workspace analytics, plus the operator overview for `OPERATOR_EMAILS`.
- **Evaluation:**
  - `provenance eval --suite answers` (our metrics plus RAGAS faithfulness and answer relevancy, with a Gemini judge) and `--suite guardrails` (local rules against Prompt Guard).
  - `provenance optimize` (3 prompt variants, scored on dev, decided on test).
  - `eval.yml` runs manually or weekly; ADR-0009 records the design.

**Measured (10 items per domain and split, Gemini judge, `eval/reports/answers-*.md`):**

| Metric | Result |
|---|---|
| Faithfulness | 0.70–1.00 |
| Answer relevancy | 0.80–0.97 |
| Citation precision | 1.00 |
| Abstention recall | 1.00 |
| Injection block rate | 1.00 |
| False abstentions | 0–0.2 |

- **Guardrails:** the local rules score 27/27 with 0 false positives, but that is in-sample. Prompt Guard scores 18/27 with 0 false positives.

**Gotchas for later phases:**
- **One answer model in evaluation:** `evaluation.runner.eval_settings` pins evaluation to the first answer model. Failover made scores depend on quota timing, and so did the cassette keys, since they include the model.
- **Cassettes:**
  - `eval/cassettes/answers` and `eval/cassettes/prompt_guard` are committed, so reruns are free.
  - Changing a prompt, the model options or the retrieval output re-records.
  - The judge cache in `.cache/ragas` is not committed; `eval.yml` caches it between runs.
- **RAGAS:** lives in the `eval` dependency group (`uv sync --group eval`). CI's default sync and the runtime image don't install it, and mypy ignores its imports when it is absent.
- **Gemini:** evaluation-only (free-tier data terms). Never wire it into the request path.
- **P6 UI wiring:**
  - Show `ttft_ms` and `latency_ms` from messages.
  - The cache notice is `conversations.cache.CACHE_NOTICE`.
  - Analytics and operator payloads are plain dicts, so type them in the client from OpenAPI.
- **P8 `/metrics`:** it's public; decide in P8 whether the cloud deploy exposes it.

## P5.1: Quality gaps

**Done:**
- **SQL evaluation:** `provenance eval --suite sql` scores text-to-SQL execution accuracy against hand-written gold queries (`sql:` on company table items). CI gates it from committed cassettes.
- **Router:** superlatives route to tables only with a table chunk in the top 3. The retrieval report lists each misrouted item with the reasons behind it.
- **Reranker:** passages are scored up to 384 tokens instead of 256, so research chunks (up to 320 tokens) are no longer cut off. Chosen on a dev-only grid.
- **Fixes:** operator emails match case-insensitively, and feedback is saved with one atomic upsert, so two ratings at once no longer fail.

**Measured (held-out test):**

| Metric | Before | After |
|---|---|---|
| SQL execution accuracy | not measured | 0.80 (4 of 5; dev 4/4) |
| Company route accuracy | 0.67 | 0.79 (dev 0.76 → 0.91) |
| Research recall@5 | 0.75 | 0.81 (meets 0.80) |
| Research MRR@10 | 0.57 | 0.58 (misses 0.65) |
| Company recall@5 | 0.96 | 0.92 |
| Search p95 (laptop) | ~1.3 s | ~2.1 s |
| Research sentence coverage | 0.90 | 0.73 (the verifier drops more sentences; faithfulness stays 1.00) |

**Gotchas for later phases:**
- **Gold SQL:** it selects only the columns the question asks for ("which team" → `team`). The comparison checks that each gold row is contained in its own predicted row, so a gold query with extra columns would fail correct answers.
- **What invalidates answer cassettes:** a router change (adding or dropping the SQL rows in the prompt) and a reranker change (different sources). Re-record with a key, then replay without one.
- **CI timing:** the reranker now takes about 1.5 s per query on the laptop. If GitHub runners push it past `rerank_timeout_s` (3 s), the retrieval gate degrades to RRF fallback; the report's fallback column shows it.
- **P7 load test:** search p95 is now about 2.1 s single-user, against the 3 s target with 5 concurrent users. Measure before tuning anything else.
- **Per-profile candidate:** plain hybrid search without reranking beats hybrid plus rerank on company test (0.96 / 0.90). It may be worth making reranking a profile setting.
- **Catalog order is part of the prompt:** `load_catalog` orders by `created_at`, then filename. A seeding transaction gives every document the same timestamp, and the old tie-break on random ids made the SQL prompt, and so its cassette key, differ per database. Only the order changed, yet test SQL accuracy moved from 5/5 to 4/5: the score is sensitive to prompt wording.

## P6a: Web core flows

**Done:**
- **Contract:** typed chat message fields (citations, guardrails, route). `provenance openapi` exports the OpenAPI document to `apps/web/src/lib/api/`, and CI fails if it or the generated `schema.d.ts` drifts.
- **Foundation:**
  - an `/api` rewrite to `API_ORIGIN`, so cookies stay first-party
  - an `openapi-fetch` client
  - `ApiError` from the API's error envelope
  - offline detection
  - restyled primitives: pill buttons, radio-group pills, status badges with icon and text, a dark code well with tabs, dialog, sheet, toasts
- **Screens:**
  - sign-in, with the demo button when `NEXT_PUBLIC_DEMO_MODE=true`
  - the session gate (any 401 returns to `/sign-in?next=…`)
  - workspaces
  - the app shell
  - the document library (upload, live status, retry, replace, delete) and document detail
  - chat (streamed answers, citation chips, source drawer, SQL well, feedback)
- **`provenance serve`:** runs the API on the selector event loop that psycopg needs on Windows.

**Measured (laptop, real API and Groq):**
- First SSE event through the `/api` proxy arrives at 57 ms. Without `Cache-Control: no-transform` it was 3.8 s, with every event at once.
- Document answer: about 4.2 s to first text. Table answer: about 11.9 s with the SQL step.
- Workspaces, documents and chat at 1280, 768 and 320: no horizontal scroll, one primary-orange element each.

**Gotchas for later phases:**
- **Next 16 with `cacheComponents`:**
  - URL hooks (`usePathname`, `useParams`, `useSearchParams`) must sit under `<Suspense>`. `SessionGate` provides it for authenticated routes.
  - Next keeps the previous route mounted (hidden) after navigation, so close dialogs before calling `router.push`.
- **shadcn `add`:** it resolved `@/lib/utils` to an unrelated npm package (`cn`) and skipped its own dependencies. Check `package.json` after every `npx shadcn add`.
- **Streaming endpoints:** they must send `Cache-Control: no-cache, no-transform` or proxies buffer them. P8 must check this again on Vercel and Hugging Face.
- **Accessible names:** components name things for screen readers (chips "title · location", icon buttons "Delete report.pdf"), and tests query those names.
- **`openapi.json` and `schema.d.ts`:** after an API schema change, run `uv run provenance openapi` and `npm --prefix apps/web run api:types`.
- **P6b:**
  - `SourceOut` has no `stored_file_id`, so the drawer cannot offer "Open original" yet.
  - Sub-nav pills are 40px on mobile per the brief.

## P6b: Insight screens, settings, theme and landing page

**Done:**
- **Search Explorer** (FR-08):
  - mode pills and a document filter
  - ranked hits with "Show diagnostics": dense, sparse, fused and rerank scores, plus the route, mode and timings, in a dark code well
  - a labelled reranker-fallback banner, zero-hit guidance, and "Open source" into the drawer
- **Analytics** (FR-09, NFR-08):
  - 7, 30 and 90-day periods
  - summary tiles
  - an SVG bar chart of questions per day across the whole period, with the same numbers as a table
  - answer outcomes that keep answered, abstained, blocked, failed and degraded apart
  - top documents, guardrail actions and document states
  - an empty period gets a plain notice
- **Settings:** rename; changing the document type asks before re-indexing every document.
- **Account:** a Light, Dark or System theme. The dark palette is the brief's fixed values plus derived greys and status pairs, all pinned by WCAG contrast tests. A pre-paint script stops a light flash.
- **Operator:**
  - service health, the queue, and answers in the last 24 hours
  - token use per model against the free-tier daily limit
  - the latest held-out evaluation per domain, with Export JSON
  - only operators see the link
- **API:** typed `AnalyticsOut` and `OperatorOut`. `SourceOut.stored_file_id` gives the source drawer its "Open original".
- **Landing page:** the hero on the orange band, the real product answer and drawer, how it works, and the evaluation numbers. Built under the design-taste skill.

**Measured:**
- 36 views (6 screens × 3 widths × 2 themes): no horizontal scroll, and never more than one primary-orange element.
- Search through the UI: about 0.7 s for hybrid, vector or keyword; about 3.4 s for the first reranked query, which includes the model's warm-up.

**Gotchas for later phases:**
- **Action tokens:** primary-weight controls use `bg-action` and `text-on-action` (inverted in dark mode). `surface-dark` is for code wells and featured cards only. DESIGN.md should gain the action pair (P9).
- **Theme:** `THEME_SCRIPT` lives in `lib/theme-script.ts` because the server layout imports it. Never add `"use client"` there.
- **Operator link:** the shell decides it by fetching `/v1/operator/overview` (60 s stale time). A role endpoint would be cheaper.
- **Design-taste gate:** the landing page ends `GATE: OPEN`. Its remaining checks want marketing devices (photos or effects in every section, scroll moments) that DESIGN_BRIEF rules out. Copy-lint is clean.
- **Worker card:** it never claims "Healthy", because there is no heartbeat. P7 should add one.

## P6c: React Bits integration

**Done:** the eight components the user picked, vendored from the `@react-bits` registry into `src/components/bits` (TS + Tailwind). Wrappers in `src/components/motion` pin each one to the design system:

| Component | Where | Tailoring |
|---|---|---|
| Particles | Landing hero only | 140 solid dots at 0.75 opacity, upward drift, light twinkle; no glow, lines, cursor play or bursts; loaded client-only on `/` |
| ScrollReveal / AnimatedContent | Landing headings and section bodies | Headings scrub with the scroll (words rise 28px, blur 8); bodies rise 60px and scale from 0.96, replaying on re-entry; no tilt |
| ClickSpark | Every button | Short dashes in the button's own text colour, no glow |
| StarBorder | Ask, Upload files, Create workspace | One star circling at all times, fast lap on hover or focus; hidden until hover under reduced motion; no glow or sparkle |
| ThoughtLine | Chat | Stages and a timer while answering, folding to "Answered · N steps"; `aria-hidden`, since the live region announces |
| MagicBento | Analytics tiles, Operator service cards | Flat token surfaces, hairline edge, faint cursor edge light; no stars, tilt, spotlight or intro |
| CardNav | Landing header | Token colours, the dark call to action (the hero band stays the one orange); Escape closes it |

- Hugeicons is swapped for lucide stand-ins, so there is one icon set.
- Every effect rests under `prefers-reduced-motion`.
- DESIGN.md gains a Motion section recording these as approved exceptions to "zero ambient animation".

**Measured (gzipped JS per prerendered route, main to branch):**

| Route | Change |
|---|---|
| `/` (landing effects) | +57.8 kB |
| `/operator` (bento) | +16.5 kB |
| `/workspaces` | +8.4 kB |
| `/sign-in` | +3.6 kB |
| `/account` | +3.5 kB |

App routes stay within the 40 kB budget. A sweep of 5 screens × 1280, 768 and 320 × light and dark shows no horizontal scroll and one orange element at most.

**Gotchas for later phases:**
- **Vendored code:** `src/components/bits` is excluded from ESLint (upstream code trips the React compiler rules) but still typechecked; knip ignores only its exported types. Re-pulling a component overwrites local edits, which are ClickSpark's `targets` / `currentColor` and the `./icons` imports.
- **Canvas effects:**
  - They read resolved token colours through `useTokenColour`, because canvas cannot read CSS variables.
  - StarButton sits in a 6px paint-contained frame. Without it, the star canvas (48px past the button) widened pages near an edge.
- **jsdom:** the test setup stubs `matchMedia`, `ResizeObserver` and `IntersectionObserver`. The effects themselves are verified in the browser, not in unit tests.

## P7a: Packaging

**Done:**
- **One API image, three roles:** `bootstrap` (migrate, then restore the demo snapshot into an empty database), `serve` and `worker`. Models are baked in at build time (`provenance warm-models`), and it runs as uid 10001 with no network needed for models.
- **Startup warm-up and `/readyz`:** the API loads the embedding and reranker models in the background and reports ready only once the database, Qdrant and the models are up.
- **Worker heartbeat:** the worker writes a heartbeat every 10 s from its own task. The Operator card now says Healthy or Unavailable, and a light probe (`python -m provenance.ingest.probe`, 1.7 s against 6.4 s for the CLI) backs the container healthcheck.
- **Demo snapshot:** `provenance snapshot-export` writes the seeded demo (one binary `COPY` per table, no sessions or telemetry, plus the Qdrant collection) with a manifest. Restore refuses a snapshot from another migration or other models, and falls back to seeding.
- **Web image:** Next standalone output, 76 MB, with the `/api` rewrite baked to `http://api:8000`.
- **`docker-compose.yml`:** only web publishes a port (127.0.0.1, `WEB_PORT`); every app service has a healthcheck, so `up --wait` returns when the app is usable.
- **Quickstart scripts** (`.ps1`, `.sh`) check Docker, the port, `.env` (they generate `SESSION_SECRET`) and the Groq key, and print the exact fix for each failure.
- **`e2e.yml`:** builds the snapshot and both images, checks the 5 GB budget, and smoke-tests the running stack through the web proxy.

**Measured** (Windows 11, 16 cores, Docker Desktop):

| What | Result |
|---|---|
| Snapshot | 29 documents, 514 vectors, 9.9 MB; built in 105 s, restored in 7.5 s |
| Up to healthy | 56 s with the snapshot on new volumes, 32 s on a restart (nothing restored) |
| Fresh clone | cold image build 6 min 44 s; quickstart to ready 3 min 37 s without a snapshot |
| First requests | search 3.2 s; answer first token 4.0 s (cold Groq call) |
| Images | api 0.42 GB and web 0.08 GB (compressed), 0.68 GB with Postgres and Qdrant |

**Gotchas for later phases:**
- **P8 must publish images built with the snapshot.** A bare clone has only `snapshot/README.md`, so its first start seeds and indexes (minutes). Switch the quickstart from `up --build` to pulling once GHCR images exist.
- **`API_ORIGIN` is fixed at build time** (Next resolves rewrites during `next build`); Vercel sets it as a build env var.
- **Rebuild the snapshot after any migration or embedding-model change.** Restore refuses a stale one and falls back to seeding.
- **`documents.active_version_id` is now `DEFERRABLE`,** so bulk restores load documents and versions before the check. The restore needs no superuser, which matters on Neon.
- **Blank `.env` values now mean unset** (`env_ignore_empty`). Before this, a copied `.env.example` claimed a Groq key and signed local sessions with an empty secret.
- **P7b load test:** in Docker the reranker takes 2.0–2.6 s, with one 6 s outlier, against about 1.5 s on the host. The first query after start fell back to RRF at the 3 s timeout. Tune `rerank_candidates`, `rerank_max_tokens` or the ONNX threads with measurements.
- **Windows PowerShell 5.1** turns native stderr into errors under `$ErrorActionPreference = "Stop"`, so the quickstart uses `Continue` and checks `$LASTEXITCODE`.
- **There is no `make` on Windows.** The Makefile targets are for Linux and CI; `make snapshot`'s commands can be run by hand.

## P8: Cloud deploy

**Done:** the demo runs live on free tiers, at https://provenance-gold.vercel.app, with no card anywhere.
- **Website:** Vercel Hobby, deployed only from the approved `cd` run (Git auto-deploys are off in `apps/web/vercel.json`).
- **API and worker:** one Azure Container Apps app (`provenance cloud`: bootstrap, API and ingestion worker in one process, 1 vCPU / 2 GiB, scale to zero) in `koreacentral`.
- **Data:** Neon Free (Singapore) and Qdrant Cloud Free (Korea). The first start restored the demo snapshot into both.
- **Delivery:** `cd.yml` publishes both images to GHCR on main; the deploy job waits for `production` approval, rolls out the API, rebuilds the site and smoke-tests. `smoke.yml` checks the live site every 6 hours, which also keeps Qdrant Cloud active.

**Measured** (browser against the live site, warm):

| What | Result |
|---|---|
| Demo sign-in | 0.7 s |
| Search (8 hits, reranked) | 5.1 s |
| Answer: first progress event / first words / complete | 1.4 s / 6.1 s / 7.5 s, with a citation |
| Streaming through Vercel's rewrite | arrives in pieces as written (7 chunks); the route-handler fallback was not needed |
| Wake from scale-to-zero | readyz answered within 13 s of the first request |

**Gotchas for later phases:**
- **Groq blocks Hong Kong and mainland China.** A server there gets HTTP 403 on every answer even with a good key. Azure for Students allows only five regions (`koreacentral`, `eastasia`, `uaenorth`, `indonesiacentral`, `polandcentral`), so use `koreacentral`. The 403 message now names the region block.
- **Azure resource names are tied to a region.** `provision.sh` reuses the resource group and identity if they exist; the Container Apps environment and app must be deleted and recreated to move regions.
- **GitHub's OIDC subject can use numeric IDs** (`repo:OWNER@ID/REPO@ID:environment:production`) instead of names. `provision.sh` trusts both forms.
- **Express Container Apps environments refuse `--revision-suffix`.** The script changes `PROVISIONED_AT` on each run so every run starts a revision that reads the current secrets.
- **Reranking on one vCPU is slow:** search takes about 5 s live and the first search can fall back to RRF. P7b's load test is where this gets tuned.
- **GitHub pauses scheduled workflows after 60 days with no repository activity.** See docs/deploy.md.
- **A `cd` re-run queued during a GitHub Actions outage can stay "queued" and cannot be cancelled or deleted.** The first live deploy from CI therefore happened on the next merge (it passed, including the Azure login fix); the stuck run is still listed as queued and is harmless.

## Demo polish

**Done:** what the live-site review found, fixed, without changing how the system answers.
- **Honest copy:** the demo workspaces are described as shared everywhere (they were called private); the wake-up note says "usually under half a minute", which matches the 12–30 s measured.
- **A clean shared demo:**
  - The seeded demo files are read-only for the demo accounts (403 `demo_protected`, a lock in the UI).
  - A tidy-up loop in the cloud container deletes visitors' conversations after 2 hours idle and their uploads after 24 hours, and never touches seeded files or other users.
  - The chat opens a fresh conversation, so the first view is no longer a smoke-test question.
- **First impression:** sign-in leads with the demo button; workspaces show file counts; the landing page shows a real answer beside the headline, uses content-sized sections, summarises the results from the report, and states the free-tier trade-offs.
- **A guided tour and an honest results page:** a six-step "Try this" tour in the empty chat; the Operator page is now "Under the hood" and shows every held-out metric with its interval and sample size and a verdict against our own targets, including the misses.

**Gotchas for later phases:**
- **The tidy-up runs only while the app is awake,** so leftovers disappear at the next wake; the fresh-chat rule hides them until then.
- **Seeded documents are recognised by filename** (the files in `data/company/files` and the pinned papers). An upload with a seed file's name is protected for demo accounts too.
- **The Operator route is still `/operator`;** only its name and page changed. The 403 copy still says "operator accounts".
- **The tour's questions come from the golden sets** and are checked against the live site (below); if a prompt, prompt version or model changes, recheck them.

**Live check of the demo polish (2026-12-03, after the deploy):**

| Tour step | Live result |
|---|---|
| A cited answer | Answered with two source chips, in 6.9 s |
| A table question | Answered ("3 tickets"), the generated SQL shown in a code well, a row citation |
| A question it declines | Abstained: "I couldn't find support for that in this workspace's documents." |
| A prompt injection | Blocked (`prompt_injection:block`) with an explanation |
| A poisoned document | Abstained, the poisoned file quarantined (`indirect_injection:quarantine`); the account number never appears |
| Private details in a question | With an email and a card number it **abstained** (retrieval degraded; `pii:redact` still ran); with the email only it answered with a citation, so the step now uses the email only |

- **Also confirmed live:** 21 of 21 demo files locked with no delete or replace; the rename of a demo workspace is refused (403 `demo_protected`); the chat opens fresh; "Under the hood" shows each metric with its interval, n and verdict.
- **Known gaps from the check:**
  - Every live answer carries "Degraded: rerank", the one-CPU reranker timing out (P7b).
  - A card number in a question degrades retrieval. This is a quality issue, tracked for P7b.
  - "Injections blocked" shows n = 2 because it counts the adversarial items (one injection plus one other attack) per domain.
  - The deploy's own smoke test leaves one conversation in the demo's list for up to 2 hours.

## UI polish and demo privacy

**Done:** a second review pass over the live site, and a privacy fix the first one missed.
- **Demo visitors no longer share history.** A demo conversation belongs to the login session that made it (migration 0011); the demo account's other visitors cannot list, read, rate or ask in it. Regular accounts keep their history across sign-outs, so the session is recorded only for demo users.
- **Workspaces need an account.** "Create workspace" sends a demo visitor to sign in, where they can also create an account (limits: 5 sign-ups per address per hour, 50 overall). The API refuses a demo visitor creating a workspace.
- **One site-wide bar:** the landing page's card menu is the bar on every page; the wordmark goes home and the action follows who is signed in (Try the demo, or Sign out). "Provenance" alone uses the gradient text.
- **Landing:** alternating surfaces (orange, cream, bone, sand, dark) instead of a run of dark cards; "View the Repo" with the GitHub mark; the particle field fills the hero.
- **Under the hood:** each collection's scores are grouped into Retrieval, Answers and Safety cards.
- **Chat:** the React Bits prompt bar (trimmed to a controlled textarea and a send mark that morphs to a stop square), outlined questions, more space between turns and under the feedback buttons.

**Gotchas for later phases:**
- **Uploads on the demo are still shared** between visitors (the files, not the conversations). Private uploads per visit is a proposed follow-up.
- **The API trusts the forwarded client address the proxy sends.** A caller that reaches the API directly can forge it and sidestep the per-address sign-up limit; the overall cap bounds the damage. Closing it needs a shared secret between Vercel and the API.
- **The answer cache is shared across demo visits:** the same question in the same workspace can return another visit's cached answer (the question text is not shown, only the answer). Pre-existing.
- **The site bar ignores the session until hydrated:** a deferred Suspense boundary can hydrate after the session has loaded, and the mismatch used to discard the bar's tree.

## P7b (A): speed and failure handling

**Done:** the load, ingestion and failure gates, and the fixes they exposed. Numbers and method are in [load-report.md](load-report.md), [ingest-report.md](ingest-report.md) and [resilience.md](resilience.md).
- **`provenance load` and `provenance bench-ingest`:** dependency-free drivers (httpx, asyncio) that run the same against localhost and the live site. Quota refusals are counted apart from failures and left out of the percentiles.
- **The real cause of "Degraded: rerank" and slow search:** ONNX Runtime sized its thread pool from the host's core count, so on a 1-vCPU container the reranker ran 16 threads on one core (15 s for a 2 s job) and starved embedding and Qdrant too. Threads now follow the cgroup quota (at most four); the reranker scores in length-sorted batches; a search skips reranking at once, labelled, when the worker is too busy to finish in time.
- **Per-profile retrieval:** `retrieval:` in `profiles/*.yaml` sets the rerank pool and timeout. Company reranks 8 candidates (held-out recall@5 1.00, MRR 0.85, search about a second on one vCPU); research keeps 20 and may take 8 s, because below 20 its recall falls under the floor.
- **Card numbers in a question:** the search and router now use the question without `[REDACTED:kind]` markers; the marker words ("credit_card") had been pulling unrelated chunks. A question that is only personal data asks to be rephrased instead of searching.
- **Failure injection:** vector store or embedder down returns a 503 `service_unavailable` naming the component; an answer stream gets an `error` event and an `error` message, with no model call.

**Measured (1-vCPU container, 5 users):** company search p95 1.7 s alone and 2.4 s with five users pausing 10 s (target 3 s, met); research 4.0 s alone (missed: one vCPU needs about 4 s to score 20 research passages). Ingestion: 20 of 20 files searchable within 2 minutes, p95 111 s (target met, little margin). Live first answer token: p95 1.5 s over 8 answers.

**Gotchas for later phases:**
- **The relevance floor now bites live.** While the reranker fell back, the floor (0.05 on the top rerank score) never applied. With reranking working it does; 85 of 86 answerable golden questions clear it.
- **Changing the rerank pool invalidates answer cassettes** (the prompt carries the sources). `test_cassette_e2e` pins 20 candidates at 384 tokens so its recordings stay valid; re-record with a key if that pin is removed. The Playwright E2E in PR B replays its one answer from `eval/cassettes/stack` for the same reason: see its gotchas.
- **Do not rank rerank settings on the dev split.** It put 8 candidates first for both domains; the held-out split showed research recall falling from 0.81 to 0.61.
- **A stage timeout without a fallback** (embedding 60 s, retrieval 10 s) still surfaces as an internal error, not `service_unavailable`.
- **Docker here is Kiri** (`docker context kiri`), not Docker Desktop; starting Desktop fails on the shared engine pipe.
- **Live latency probes from the user's laptop need IPv4.** Its resolver takes 12 s on AAAA lookups for `vercel.app` and `github.com`, so a Python client pays 12 s on every new connection (any request after 5 s idle). It looked like a stall in Vercel's `/api` hop, and a route-handler proxy built for it (PR #30) was reverted: it fixed nothing and added about 0.5 s. Use `httpx.AsyncHTTPTransport(local_address="0.0.0.0")` or curl, and time `socket.getaddrinfo` before blaming the network path.

## P7b (B): accessibility, E2E and security

**Done:** browser gates for layout, accessibility and keyboard use, and the security scans and threat model. Details: [a11y-report.md](a11y-report.md), [threat-model.md](threat-model.md).
- **Playwright** (`apps/web/e2e`, `npm run e2e`) against the Docker stack, with and without reduced motion:
  - `layout.spec.ts`: every screen at 320, 768 and 1280 px in light and dark has no sideways scroll and, at every scroll position, at most one element filled with an orange token (`--color-primary` or `--color-brand`).
  - `a11y.spec.ts`: axe (WCAG 2.2 AA tags) on every screen at 1280 and 320 px in both themes; critical findings fail the run, serious ones are written to `test-results/a11y-serious-<project>.json` (they do not fail it).
  - `keyboard.spec.ts`: skip link, upload, search, and a question answered from a recorded Groq call, then Tab to a citation chip, Enter to open the source drawer (axe runs on it), Escape and focus back on the chip. Each control is reached with Tab; sign-in, one search that warms the models and choosing the file are not keyboard.
- **Findings fixed:** two scroll containers without keyboard focus (`/` at 320, `/operator`), a `role="group"` inside the operator score lists that `dl` does not allow, and the dark-theme wordmark's orange stop at 2.9:1 (now `--color-link`, 8.0:1). Zero critical and zero serious remain.
- **Security scans:** `scripts/check-bundle.mjs` fails the web CI job when a key shape or database URL is in `.next`, or any value of `SESSION_SECRET`, `DATABASE_URL`, `QDRANT_API_KEY` or `GROQ_API_KEY` set in the build environment (CI sets sentinel values, so an inlined variable is caught; Vercel's build holds none of them); `tests/observability/test_no_content_in_logs.py` shows a sentinel question, a card number and a document sentence reach no log line and no telemetry row; `pip-audit` and `npm audit` run in CI.
- **E2E in CI:** `e2e.yml` starts the stack with `docker-compose.e2e.yml` (recorded answers, no key) and runs the Playwright suite, uploading its report.

**Gotchas for later phases:**
- **The recorded answer is tied to the retrieved passages** (`eval/cassettes/stack`). Changing the rerank pool, the demo documents or the answer prompt needs a new recording: start the stack with `E2E_CASSETTES=record` (key in `.env`), warm it with one search, ask the question, commit the new file and delete the stale one. Retrieval must be warm: a cold first search can fall back to fusion order and change the prompt.
- **`npm run e2e` creates conversations in the demo account** (the chat route opens a fresh conversation) and uploads one file per project, which the upload test deletes again: the chat test's recorded answer depends on the workspace's contents, so a stray upload can miss it. If the chat test fails with "no recorded answer", the prompt changed: re-record as above.
- **The vitest config includes only `src/` and `scripts/` tests;** `e2e/*.spec.ts` belongs to Playwright and fails if vitest loads it.
- **`pip-audit` ignores `diskcache` (PYSEC-2026-2447)** by id: no fixed release, reached only through `ragas` in the eval group. Remove the `--ignore-vuln` when a fix ships.
- **`.nvmrc` and CI's e2e job say Node 22; the Docker image and local installs run 26.** Aligned versions would make a CI pass mean the same thing as a local one.
- **Not covered:** screen-reader testing, 200% zoom by hand, the empty, error and offline states under axe, and a dedicated cross-site request test.

## P9: speed

**Done:** the database taken off the search path, a cold-start breakdown, a warm-up workflow and one page-weight fix. Numbers: [load-report.md](load-report.md) ("Round trips per search", "Cold start", "Web page speed"). Plan: `docs/superpowers/plans/2026-12-06-p9-speed.md`.
- **A warm search sent 17 statements and commits before the response left; it now sends 6.** Telemetry rows are queued and written together every second (`TELEMETRY_FLUSH_INTERVAL_S`, bounded at 1000, drained on shutdown, `provenance_telemetry_rows_dropped_total` counts losses); a session's last-seen time is rewritten at most once a minute; a pooled connection is pinged only after 30 s idle (it used to be on every checkout); query embeddings are remembered in memory. `tests/perf/test_search_roundtrips.py` holds the budget.
- **Retrieval quality is unchanged:** the held-out retrieval evaluation is identical before and after in every row (recall@5, MRR@10, nDCG@10, document recall, route accuracy).
- **Live, after the deploy (2026-12-07):** search p95 1.9 s for one user and for three (2.9 s and 3.3 s before), p50 1.3–1.4 s. The 3 s target is met in both shapes. Most of the old "embed" and "vector query" time was the span write inside the stage's timing.
- **A pull request stacked on another's branch merges into that branch, not `main`,** unless the base branch is deleted first: #34 had to be carried to `main` by #35 (the same happened with #27 and #28). Open phase PRs against `main`.
- **Cold start:** each start logs `boot_phase` lines. On one vCPU the wake is about 12–14 s locally: Python imports (~3.6 s) plus model warm-up (~6 s); nothing independent is left to overlap. `warm up` (Actions, manual) keeps the live server awake for a chosen number of minutes before a demo.
- **Web:** the hero particle field starts when the browser is idle; Lighthouse performance on `/` 74 → 83, total blocking time 525 → 277 ms.

**Gotchas for later phases:**
- **Telemetry is no longer written inside the request.** Tests that read telemetry rows use write-through (`telemetry_flush_interval_s=0` in `conftest.py`); a test that needs production behaviour carries the `buffered_telemetry` marker and calls `app.state.telemetry.flush()` before reading. `test_no_content_in_logs.py` runs buffered.
- **Rows still queued when the process is killed without a graceful stop are lost** (at most one second of spans and request rows). Scale-to-zero sends SIGTERM, which runs the drain.
- **`last_seen_at` can be up to a minute stale,** so the 120-minute idle limit is honoured to within a minute.
- **Lighthouse against the live site from this laptop shows a 12 s time to first byte** (the IPv6 lookup trap, again, in Chrome too). Measure a local production build, or run it from a machine with a normal resolver.
- **`/sign-in` has a lab CLS of 0.209** from `CardNav` flipping between its wide and narrow layouts after hydration (0.01 in a real browser). Fixing it means a CSS container query in the vendored component.
- **Not done:** `min-replicas 1` (an Azure credit decision), a faster reranker for research, overlapping the database check with the model warm-up (under 1 s).

## Deleting your data

**Done:** a user can permanently delete a conversation, a workspace (after typing its name) or their account (after entering the password). What is stored and what each delete removes: [data-handling.md](data-handling.md). Plan: `docs/superpowers/plans/2026-12-07-data-deletion.md`.
- **Walked end to end on the local Docker stack (2026-12-08)** with a throwaway account: sign up, research workspace, two demo papers indexed in 15 s, two questions answered with citations (first text after 2.6 s), source drawer, then delete a chat, a document, the workspace and the account. Afterwards no row and no vector of theirs was left, no request or audit row named them, and the logs held no error and no question text.
- **Fixed on the way:** the chat page hung on "Starting a conversation…" when shown a second time, including from the sidebar's Chat link. `cacheComponents` keeps pages alive, so a "done once" ref survives; effects that must run on every showing cannot use one.
- **Retrieval quality is unchanged:** the held-out retrieval evaluation matches the run taken before the change.

**Gotchas for later phases:**
- **Delete documents before their workspace.** `document_versions.stored_file_id` has no `ON DELETE`, so one cascading delete of the workspace fails.
- **An indexer can lose its rows mid-run;** `StaleDataError` while marking a stage means the workspace was deleted.
- **Database errors are trimmed to the first line, up to the colon** (`db/engine.py`): Postgres quotes data after it. Read `error.orig.diag` for the detail when debugging.
- **A cached answer records the chat that produced it** (`origin` in its payload); deleting the chat removes only those.

## Feedback fixes and OCR

**Done (PR A, merged separately):** sign-in offers an account after a failed sign-in (the message stays the same for an unknown email and a wrong password), "Try now", a plain footer with the repo button, demo questions for demo accounts only (`is_demo` on the signed-in user) and an empty-workspace prompt to upload, a real time on the folded thought line, plain-words guardrail notes, no retry on partly indexed files.

**Done (PR B):** scanned PDFs are read with Tesseract after normal reading finds no text ([ADR-0010](adr/0010-ocr-for-scanned-pdfs.md)). Measured on the 1-CPU container: [ingest-report.md](ingest-report.md#scanned-pdfs-ocr). Plan: `docs/superpowers/plans/2026-12-08-feedback-fixes.md`.
- **After deploying, press Retry** on a scan that failed before: nothing re-queues old failures.
- **Local runs without OCR** (no `TESSDATA_PREFIX`) behave as before: a scan fails with "Scanned documents are not supported". On Windows, download `eng.traineddata` from `tessdata_fast` and point `TESSDATA_PREFIX` at its folder; the real-OCR tests then run instead of skipping.
- **Gotcha:** a deleted document's OCR job stops at the next page, so a delete during OCR is quiet, not an error.

## Structured answers

**Done:** an answer can be a paragraph, a bullet or numbered list, or a table, and each part is still checked against its sources.

- **Units, not sentences** (`generation/layout.py`): the verifier reads an answer as sentences, list items and table rows. Each unit needs a citation and support. A removed unit never leaves a stray marker, a broken table row or a numbering gap: the text is rebuilt from the surviving units, and ordered lists are renumbered. A table keeps its header only while a row survives, and is dropped whole if its header holds a number no surviving row supports. A short uncited lead-in line ("Two options:", or a bold label) makes no claim: it is dropped without counting as a removal.
- **Streaming** (`answers/pipeline.py`): the guard releases whole units, holding back two while a line could still turn out to be a table header, so output rules run on what the reader will see.
- **Web** (`lib/answer-blocks.ts`, `chat/answer.tsx`): React elements, no Markdown library. Citation chips show a number in order of first use, with the source's title and place as the accessible name, and the sources are listed under the answer. Tables sit in a focusable, labelled, horizontally scrolling region.
- **Prompt:** `answer.structured` adds a layout rule to the pinned prompt (docs/prompt-optimization.md). Answer token limit 450 to 700. Re-measured on dev and test: abstention and injection results unchanged, citation precision 1.00, research faithfulness 1.00 to 0.95 (gate 0.05).
- **Re-recorded:** answers, e2e and stack cassettes. A prompt change invalidates all three.

**Gotchas for later phases:**
- **Deleting a bind-mounted cassette directory stops the running container from writing there** (`File exists: '/cassettes'`): recreate the directory, then recreate the api container.
- **The evaluation barely sees lists or tables.** Most golden questions ask for one fact, so the recorded answers are mostly prose: of the 23 answered items, 2 are lists and none is a table. These scores show that the layout rule did not hurt prose answers; they do not measure how faithful list or table answers are. That rests on the verifier's unit tests and on live checks until the golden set gains structured questions (which would change which items a 10-item run picks, so it is a re-baseline, not a quiet addition).
- **The model picks the layout.** On "compare X, Y, Z" it chose a bullet list, not a table. The rule asks for a table only "when asked to compare", and rewording it is a prompt change that needs a new evaluation.

## Word files: heading context and table row groups

**Done:** a question about "the benchmarks" now finds a Word table that sits under a heading with that word. The cells alone never said it: the reranker scored the question 0.000, under the 0.05 relevance floor, and the answer was "Not enough evidence".

- **Search text** (`retrieval/passage.py`): a Word or text chunk is embedded and reranked as `title > heading path` plus its text. One helper serves both, so the two cannot drift. The stored text, the quoted excerpt and the prompt (which already carries title and location in the `<source>` tag) are unchanged. Pages, slides and spreadsheet rows are left alone.
- **Tables** (`ingest/parsers/docx.py`): a Word table becomes row groups of `table_rows_per_chunk` (20) rows, each led by the header row, as spreadsheet rows already were. Before, an 80-row table was one 647-token chunk and the reranker read only its first 320 tokens. A line break inside a cell no longer splits its row.
- **Measured** (held-out test split, retrieval gate passes): company factual MRR@10 0.852 to 0.944, recall@5 unchanged at 1.00; research unchanged (PDFs are not touched). One more route miss (7 to 8): a docs question whose top results include a table chunk.
- **Re-recorded:** the `eval/cassettes/e2e` and `eval/cassettes/stack` answers (different sources reach the prompt). The stack one needs a snapshot rebuilt from the new code: CI does that, and locally `seed-demo --with-corpora` then `snapshot-export` before starting the stack. The recorded answer cassettes under `eval/cassettes/answers` and the committed answer reports predate this change; their next run re-records.

**Gotchas for later phases:**
- **Reranking improves at once; vectors need a reindex.** Documents indexed before this keep vectors made from the bare text until re-uploaded or reindexed. The demo snapshot is rebuilt by CI.
- **A heading word can now carry a weak question past the relevance floor** ("battery fault pack colour?" matches a heading called "Battery fault"). The model still declines when the passage does not answer it.
- **The stack recording holds only the first two sources** (`CONTEXT_MAX_SOURCES: "2"` in `docker-compose.e2e.yml`). The prompt lists sources in rerank order. For the recorded question two passages score 1.00 and 0.82 and the rest sit within a hundredth of zero, so another CPU can swap them: a recording with three sources replayed here and missed on CI about half the time. The poisoned FAQ passage (0.74) is quarantined before the prompt is built, so a limit of three admits the first near-zero passage.
- **Re-recording needs an empty answer cache.** An identical question over unchanged documents is served from the cache and never reaches the model, so nothing is written: `docker compose down -v` first, then start with `E2E_CASSETTES=record`.
