# P6b Frontend Insight Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the DESIGN_BRIEF screen inventory:
- Search Explorer, Analytics, Workspace settings, Account with a Light/Dark/System theme, and Operator health and evaluation
- the public landing page
- "Open original" in the source drawer

**Architecture:** Same stack and patterns as P6a. Each screen is a client page under the workspace layout, or top-level for the account and operator pages, and is backed by typed hooks in `src/lib/*.ts`. The analytics and operator payloads are untyped dicts today, so Task 1 gives them response models. Charts are small hand-drawn SVGs with semantic data tables beneath, which adds no chart dependency. The landing page is built under the design-taste-frontend skill and its gate; DESIGN_BRIEF wins every conflict.

**Tech Stack:** Next.js 16.4, React 19.3, Tailwind v4, Radix via shadcn, TanStack Query 5, openapi-fetch, Vitest + Testing Library. The API side is FastAPI and Pydantic v2.

**Spec:**
- `docs/requirements/DESIGN_BRIEF.md` (§2, §3 tokens including dark, §4–§10)
- `docs/requirements/PRD.md` (FR-08 Search Explorer, FR-09 monitor and evaluate, NFR-06, NFR-08 "dashboard distinguishes success, failure and degraded rerank")
- `docs/superpowers/specs/2026-11-26-provenance-design.md` § Frontend
- P6a carry-overs in `docs/progress.md`

## Global Constraints

- **Inherited from P6a:** read `apps/web/node_modules/next/dist/docs/` before any Next API; URL hooks go under Suspense (SessionGate provides it); close dialogs before `router.push`; never trust `npx shadcn add` output without checking `package.json`.
- **Colour and shape:** no hex in components, tokens only; one primary-orange element per viewport, with other primary-weight actions as the dark button; pills for controls; `rounded-md`/`rounded-lg` for content; scores, IDs, latencies, SQL and model slugs in mono, technical payloads in dark code wells.
- **Status:** never colour alone. Charts always have a semantic `<table>` with the same numbers.
- **Responsive:** 320, 768 and 1280 with no horizontal scroll; ≥44px targets on touch widths (pills keep the brief's 40px).
- **Gates, from `apps/web`:** `npm test`, `npm run lint`, `npm run typecheck`, `npm run knip` and `npm run build` all pass after every task.
- **API:** `uv run provenance openapi` plus `npm --prefix apps/web run api:types` after any schema change; pytest, ruff, mypy and vulture stay clean.
- **Commits:** every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Search returns zero hits, a rerank fallback (`rerank_mode: "rrf_fallback"`) or a degraded branch.** Expected: the zero-hit guidance and an explicit, labelled fallback banner, with the results still shown. Test in Task 2.
2. **Analytics for a workspace with no questions in range.** Expected: a period-scoped zero-data notice, not empty charts or `NaN` percentiles (p50/p95 are `null`). Test in Task 3.
3. **Changing the workspace profile reindexes every document.** Expected: a confirmation dialog that names the cost before PATCH; documents then show Queued or Processing; cancelling changes nothing. Test in Task 4.
4. **A non-operator opening `/operator` (403).** Expected: a plain "operator accounts only" page and no operator link in the nav; never a crash or an empty dashboard. Test in Task 5.
5. **Dark theme.** Expected: no hard-coded light surfaces left behind; the chosen theme survives a reload with no light flash; System follows the OS. Test in Task 4.

---

### Task 1: Typed insight payloads, drawer "Open original", shared nav

**Files:**
- Modify: `apps/api/src/provenance/analytics/router.py`. Add response models `AnalyticsOut` and `OperatorOut`, plus nested models matching `analytics/service.py` key for key: `questions_by_day[{date,count}]`, `statuses`, `latency_ms{p50,p95}` (nullable floats), `ttft_ms`, `feedback{up,down}`, `guardrails[{name,action,count}]`, `top_documents[{document_id,title,citations}]`, `documents`, `degraded_answers`; and `services`, `queue`, `models`, `answers_24h`, `latest_eval`.
- Modify: `apps/api/src/provenance/conversations/router.py`. `SourceOut` gains `stored_file_id: uuid.UUID`, the file of the chunk's version.
- Modify: `apps/web/src/app/w/[workspaceId]/chat/source-drawer.tsx`. Add an outline "Open original" button through `openOriginal`.
- Create: `apps/web/src/lib/operator.ts` (`useOperator`)
- Test: `apps/api/tests/analytics/test_analytics_api.py` (response validates against the model; a `null` latency allowed), `apps/api/tests/conversations/test_conversations_api.py` (`stored_file_id` matches the version), and the P6a chat test for the drawer's "Open original".

**Interfaces:**
- Produces:
  - `components["schemas"]["AnalyticsOut" | "OperatorOut" | "SourceOut"]`
  - `useOperator()` in `src/lib/operator.ts`: query `["operator"]`, `retry: false`
  - section routes `/w/{id}/search`, `/w/{id}/analytics`, `/w/{id}/settings`, `/account`, `/operator`

**Steps:**
- [ ] **Step 1:** Write the failing tests above. `test_analytics_response_is_typed` checks that the OpenAPI response schema for each route is a `$ref` to its model.
- [ ] **Step 2:** Run `uv run pytest apps/api/tests/analytics apps/api/tests/conversations -q` and `npm --prefix apps/web test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Export the types and add the drawer button. Each nav link ships in the same task as its route, so the nav never has a dead link: Search (Task 2), Analytics (Task 3), Settings and the account link (Task 4), Operator (Task 5). The shell tests for those links move into those tasks; Task 1 only types `useOperator`.
- [ ] **Step 4:** Run the gates. Expected: PASS.
- [ ] **Step 5:** Commit `feat: typed analytics and operator payloads; open the original from a citation`.

### Task 2: Search Explorer

**Files:**
- Create: `src/lib/search.ts`, `src/app/w/[workspaceId]/search/page.tsx`, `src/app/w/[workspaceId]/search/search-explorer.tsx`
- Modify: `src/components/app-shell.tsx` (the Search Explorer link)
- Test: `src/app/w/[workspaceId]/search/search.test.tsx`

**Interfaces:**
- Consumes:
  - `POST /v1/workspaces/{id}/search {query, mode, top_k, document_ids}` → `SearchOut {mode, rerank_mode, degraded, route, timings_ms, hits[{rank, chunk_id, document_id, filename, anchor, text, scores{dense_rank, dense_score, sparse_rank, sparse_score, fused_score, rerank_score}}]}`
  - the `SourceDrawer` from P6a
- Produces:
  - `useSearch(workspaceId)`, a mutation
  - `MODES = [{value:"hybrid_rerank",label:"Hybrid + rerank"},{value:"hybrid",label:"Hybrid"},{value:"dense",label:"Vector"},{value:"sparse",label:"Keyword"}]`. Check the exact `SearchMode` literal in `schema.d.ts`.

**Steps:**
- [ ] **Step 1:** Write the failing tests:
  - the query field keeps its text while searching; the dark "Search" button is disabled when the query is empty or the user is offline
  - mode pills send `mode`
  - each hit card shows the filename, anchor label, excerpt and rank
  - "Show diagnostics" expands a `CodeBlock` with tabs Scores (dense, sparse, fused, rerank, with `–` for null) and Route (kind, reasons, timings)
  - `rerank_mode: "rrf_fallback"` shows a warning banner "Reranker unavailable — results in RRF order" with an icon, and the hits stay
  - zero hits gives "No passages matched. Try other words or switch to Keyword mode."
  - a document filter (a multi-select of indexed documents) sends `document_ids`
  - "Open source" opens the drawer for that `chunk_id`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The page header is `display-lg` "Search Explorer".
- [ ] **Step 4:** Run the gates. Then live: search "battery fault" in Company KB in every mode.
- [ ] **Step 5:** Commit `feat(web): Search Explorer with rank diagnostics and fallback labelling`.

### Task 3: Analytics

**Files:**
- Create: `src/lib/analytics.ts`, `src/components/charts.tsx` (`BarChart` as SVG bars, accessible `role="img"` plus a sibling `<table>`), `src/app/w/[workspaceId]/analytics/page.tsx`, `src/app/w/[workspaceId]/analytics/analytics-view.tsx`
- Test: `src/components/charts.test.tsx`, `src/app/w/[workspaceId]/analytics/analytics.test.tsx`

**Interfaces:**
- Consumes `GET /v1/workspaces/{id}/analytics?days=7|30|90` → `AnalyticsOut`.

**Steps:**
- [ ] **Step 1:** Load the `dataviz` skill, then write the failing tests:
  - range pills 7, 30, 90 days refetch with `days`
  - four metric tiles on a bone band: Questions; Answered (percent of statuses); p50/p95 latency in mono; Feedback up/down
  - "Questions per day" bar chart plus a table with the same rows
  - a status breakdown that tells answered, abstained, blocked, error and degraded apart (NFR-08), each with icon and text
  - guardrail actions and top cited documents as tables
  - an empty range gives "No questions in the last 7 days." with no chart, and latency shows `–` for `null`
  - an error state with a dark "Try again" and the data-freshness time
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement, plus the sidebar link.
- [ ] **Step 4:** Run the gates. Then live on Company KB.
- [ ] **Step 5:** Commit `feat(web): workspace analytics with accessible charts`.

### Task 4: Workspace settings, account and theme

**Files:**
- Create: `src/app/w/[workspaceId]/settings/page.tsx`, `src/app/w/[workspaceId]/settings/workspace-settings.tsx`, `src/app/account/page.tsx`, `src/lib/theme.ts`
- Modify: `src/styles/tokens.css` (dark values), `src/app/layout.tsx` (a theme script before paint)
- Test: `src/app/w/[workspaceId]/settings/settings.test.tsx`, `src/lib/theme.test.ts`

**Interfaces:**
- Consumes `PATCH /v1/workspaces/{id} {name?, profile?}`. A profile change triggers reindexing server-side.
- Produces:
  - `Theme = "light" | "dark" | "system"`
  - `readTheme()`, `applyTheme(theme)`, which sets `<html data-theme>` and `color-scheme` and stores `localStorage["provenance-theme"]` inside try/catch
  - `useTheme()`

**Steps:**
- [ ] **Step 1:** Write the failing tests:
  - rename saves with the dark "Save changes" and shows a toast
  - choosing a different profile opens a dialog: "Changing the document type re-indexes all N documents. They stay searchable on the current index until each finishes." Confirm sends PATCH; Cancel sends nothing.
  - after the save the documents query is invalidated
  - theme: `applyTheme("dark")` sets `data-theme="dark"`; `"system"` removes the attribute and follows `prefers-color-scheme`; a stored value survives `readTheme()`
  - the account page shows the email, a theme `Pills` choice, and an outline "Sign out"
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Dark tokens go under `[data-theme="dark"]` and `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }`:
  - **Fixed by the brief:** canvas `#181817`, card `#202020`, on-dark text `#fcfcfc`, citation highlight `#3d3122`
  - **Derived and verified ≥4.5:1 (body) and ≥3:1 (boundaries) with a contrast script in the task:** the bone, hairline, ink, body, charcoal, mute and status surfaces
  - code wells stay `surface-deep`
  - a small inline `<script>` in `layout.tsx` applies the stored theme before first paint, so there is no flash
- [ ] **Step 4:** Run the gates. Then live: toggle the theme on every P6a screen at 1280 and 320, screenshot each.
- [ ] **Step 5:** Commit `feat(web): workspace settings with reindex warning; account and dark theme`.

### Task 5: Operator health and evaluation

**Files:**
- Create: `src/app/operator/page.tsx`, `src/app/operator/operator-view.tsx`
- Modify: `src/lib/operator.ts`
- Test: `src/app/operator/operator.test.tsx`

**Interfaces:**
- Consumes `GET /v1/operator/overview` → `OperatorOut`, or 403 `forbidden`.

**Steps:**
- [ ] **Step 1:** Write the failing tests:
  - service cards (Database, Vector store, Worker with its last job time, LLM key configured) each show Healthy or Unavailable with icon and text, and never show Healthy for a failed or stale check
  - queue counts
  - a models table with tokens today against the 200,000 daily limit (a bar plus a table), calls and errors
  - answers in the last 24 h by status
  - latest evaluation as tier cards per domain (retrieval recall@5, MRR, faithfulness, citation precision, abstention recall), the active baseline in the dark featured card, plus a mono "Run … at <sha>" line
  - an outline "Export JSON" downloads `latest_eval` as `provenance-eval.json`
  - a 403 gives "The operator view is for operator accounts." with a link back
  - when `latest_eval` is null: "No evaluation reports yet. Run `provenance eval`."
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The Operator link appears in the shell only when `useOperator()` succeeds.
- [ ] **Step 4:** Run the gates. Then live as the demo user, who is an operator by default.
- [ ] **Step 5:** Commit `feat(web): operator health, quotas and evaluation runs`.

### Task 6: Landing page

**Files:**
- Modify: `src/app/page.tsx`, `src/app/page.test.tsx`
- Create: `src/app/landing/*.tsx` as needed
- Create: `apps/web/public/` assets only if the skill requires them

**Steps:**
- [ ] **Step 1:** Load `design-taste-frontend`. Read `copy.md`, `copy-voice.md`, `system.md`, `layout-v4.md` and `sections.md`. Kind: **software** (a developer and AI tool). Arm the gate against the dev URL: `node <skill>/scripts/gate.mjs --start http://localhost:3000/ --kind software --category "grounded document Q&A" --primary "Try the demo"`.
- [ ] **Step 2:** Write the copy first (fact sheet and voice card).
  - **Hard facts only:** every answer cites its source passage; two demo corpora; free-tier stack; the open-source repo.
  - **Hero:** the h1 names the category and the buyer. One primary "Try the demo" leads to `/sign-in`, plus "Read the code" to the GitHub repo.
  - **Sections:**
    - the product's own UI as live HTML in an `app-frame`: a cited answer with a chip and the drawer open
    - how it works: upload, index, ask, verify
    - evaluation numbers quoted from `docs/eval-report.md`, test split, with intervals
    - the close
- [ ] **Step 3:** Update the page test first: the h1, exactly one primary link to `/sign-in`, and no hex values. Then build. DESIGN_BRIEF wins every conflict with the skill:
  - the hero band is the only gradient (`hero-warm`)
  - no shader effects, scenes or glowing AI motifs
  - motion limited to the hero entrance and hover states, all respecting `prefers-reduced-motion`
  - each skill check that conflicts with the brief is waived in `.taste-skill/waivers.json` with the brief section as the reason
- [ ] **Step 4:** Run `npm --prefix apps/web test`, the gates, and the skill's `gate.mjs` until `GATE: PASS` or `GATE: OPEN`, three rounds at most. Screenshot 1440, 768 and 390.
- [ ] **Step 5:** Commit `feat(web): landing page`.

### Task 7: Verification, docs, PR

**Steps:**
- [ ] **Step 1:** Browser sweep of every new screen at 1280, 768 and 320, in light and dark: no horizontal scroll and one primary-orange element. Keyboard: Search → result → drawer → Escape; the settings dialog focus trap; theme pills with arrow keys.
- [ ] **Step 2:** Run every gate: web test, lint, typecheck, knip and build; API pytest, ruff, mypy, vulture and `openapi --check`.
- [ ] **Step 3:** `docs/progress.md` gets a P6b section with measurements and gotchas. The README run section gets one line on the operator view (`OPERATOR_EMAILS`).
- [ ] **Step 4:** Commit `docs: P6b progress`. Push `feat/p6b-frontend`, open the PR "P6b: insight screens, settings, theme and landing", then run the final whole-branch review.
