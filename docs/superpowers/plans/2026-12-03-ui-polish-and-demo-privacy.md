# UI Polish and Demo Privacy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the ten items from the live review: private demo conversations, sign-in required to create workspaces, one site-wide navbar with a gradient wordmark, a calmer landing page, a clearer operator page, a clearer chat area and the React Bits PromptBar composer.

**Architecture:** Two PRs. PR A (tasks 1–2) is API-first and security-relevant: each demo visit gets its own conversations, and demo visitors cannot create workspaces; real accounts can be created from the sign-in page. PR B (tasks 3–7) is web-only polish on top of `main`. No new services, no new free-tier usage.

**Tech Stack:** FastAPI, SQLAlchemy, Alembic, pytest; Next.js 16 (read `apps/web/node_modules/next/dist/docs/` before touching routing or layouts), React 19, Tailwind v4 tokens, Vitest, React Bits kit files under `apps/web/src/components/bits/`, `motion`, `lucide-react`.

**Spec:** the user's ten-item message of 2026-12-03 (recorded in the conversation); design rules in `docs/requirements/DESIGN_BRIEF.MD` and `DESIGN.md`; behaviour of the demo account in `docs/superpowers/plans/2026-12-03-demo-polish.md`.

## Global Constraints

- Free tiers only; no new paid service, no new always-on cost.
- Clean code, no dead code: `knip`, `vulture`, `ruff`, `mypy` and `tsc` stay clean; delete what a task replaces.
- Colours come from tokens (`bg-canvas`, `text-ink`, …); no hex in components. A new surface colour is a new token in `src/styles/tokens.css` in both themes, with its contrast case in `tokens.test.ts`.
- Every animation honours `prefers-reduced-motion` (static fallback).
- No question or document text, and no PII, in telemetry or logs.
- Kit files in `components/bits/` are ours to edit; keep the file's existing style, import icons from `lucide-react` or a local SVG, never add `@hugeicons/*`.
- Tests first (RED, then GREEN). Commit per task: Conventional Commits, trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Verify before claiming done: `uv run pytest`, `uv run ruff check .`, `uv run mypy .` (API); `npm test`, `npm run lint`, `npx tsc --noEmit`, `npx knip` (web).

## Review Focus

- A demo visitor opens another visit's `/w/<id>/chat/<conversation-id>` URL, its messages, its feedback or asks into it: expect 404 in every case (task 1).
- Signing out, or clicking "Continue as demo user" again, starts an empty history and leaves no old rows visible to anyone (task 1).
- A regular user signed in from two browsers sees the same history in both: scoping applies to demo users only (task 1).
- A signed-in page on a 320px phone with a long email, and a signed-in user's first paint (no flash of "Try the demo" then "Sign out" jumping the layout) (task 3).
- The composer with IME composition (Enter must not send while composing), the 2000-character cap, the offline state, Shift+Enter, and focus after choosing a tour step (task 6).

## Decisions needing the user's yes (defaults used if not changed)

1. **Uploads stay shared on the demo** (task 1 scopes conversations only). Making uploads private per visit means a visit-scoped filter in retrieval, listing, citation lookup and the tidy loop; I recommend a follow-up, not this PR.
2. **Create workspace for demo visitors goes to sign-in** and I add a "Create an account" form (the API already has `/v1/auth/register`, but no page uses it). Open registration on a public free-tier database needs the per-IP limit in task 2.
3. **Gradient wordmark colours:** ink ↔ primary (orange), slow, static when motion is reduced. This puts a second orange next to the orange hero band, which the brief forbids; you asked for it, so I follow you. Say if you want ink-only tones.
4. **The navbar asks `/v1/auth/me` on every page,** including the landing page. For a signed-out visitor that wakes the sleeping server early (good for the first demo click) and returns 401 (a console line, no UI).
5. **Two PRs, not one** (privacy and accounts merge on their own).

## File Structure

| File | Responsibility |
|---|---|
| `apps/api/migrations/versions/0011_conversation_session.py` | nullable `conversations.session_id` → `auth_sessions.id` ON DELETE CASCADE |
| `apps/api/src/provenance/auth/dependencies.py` | `current_session_id` dependency, alias `SessionId` |
| `apps/api/src/provenance/conversations/{models,service,router}.py` | store the session id; demo users see only their session's conversations |
| `apps/api/src/provenance/workspaces/router.py` | demo users cannot create workspaces |
| `apps/api/src/provenance/auth/rate_limit.py`, `router.py`, `core/config.py` | per-IP register limit (`register_per_ip_hour`, default 5) |
| `apps/web/src/app/sign-in/*` | sign-in / create-account modes, reason note |
| `apps/web/src/components/site-nav.tsx`, `site-nav-items.ts` | one navbar for every page; pure item/CTA builder |
| `apps/web/src/components/bits/GradientText.tsx`, `components/motion/brand-name.tsx` | kit gradient text; token-coloured wordmark |
| `apps/web/src/components/ui/github-mark.tsx` | inline GitHub mark (lucide v1 has no brand icons) |
| `apps/web/src/app/page.tsx`, `globals.css`, `styles/tokens.css` | landing rhythm, `--color-surface-sand` |
| `apps/web/src/components/bits/Particles.tsx`, `motion/particles-field.tsx` | field-wide particle distribution |
| `apps/web/src/app/operator/{operator-view,targets,score-group}.tsx/ts` | grouped metric cards, domain switch |
| `apps/web/src/components/bits/PromptBar.tsx`, `chat/composer.tsx`, `chat/chat-view.tsx` | PromptBar composer, chat spacing, question border |

---

# PR A — demo privacy and accounts (branch `feat/demo-privacy`, from `main`)

### Task 1: Each demo visit gets private conversations

**Files:**
- Create: `apps/api/migrations/versions/0011_conversation_session.py`, `apps/api/tests/conversations/test_demo_privacy.py`
- Modify: `auth/dependencies.py`, `conversations/models.py`, `conversations/service.py`, `conversations/router.py` (all under `apps/api/src/provenance/`), `apps/api/tests/isolation/test_route_isolation.py`, `apps/web/src/app/w/[workspaceId]/chat/page.tsx`, `chat-home.test.tsx`

**Interfaces:**
- Produces: `current_session_id(request, db) -> uuid.UUID` and `SessionId = Annotated[uuid.UUID, Depends(current_session_id)]` in `auth/dependencies.py`; `Conversation.session_id: Mapped[uuid.UUID | None]`.
- Service changes: `create_conversation(db, workspace, user, title, session_id)`, `list_conversations(db, workspace, user, session_id)`, `get_conversation(db, workspace, user, conversation_id, session_id)`. The id is stored for every user; the filter `Conversation.session_id == session_id` applies only when `is_demo_user(user)`.

- [ ] **Step 1: Failing tests** in `test_demo_privacy.py`, using the existing app/client fixtures and two demo-login sessions (two clients, same demo account):
  - `test_a_demo_visit_does_not_list_another_visits_conversations`: visit A creates a conversation, visit B's `GET /conversations` is `[]`.
  - `test_another_demo_visit_gets_404_for_messages_feedback_and_ask`: B calls `…/{id}/messages`, `…/messages/{mid}/feedback` and `POST …/messages` on A's id, each → 404.
  - `test_the_same_visit_keeps_its_history_after_a_reload`: A lists its conversation again with the same cookie.
  - `test_regular_users_share_history_across_sessions`: a registered user logs in from two clients and both list the one conversation.
  - `test_signing_out_removes_the_visit_conversations`: A calls `/auth/logout`; a fresh demo-login lists `[]` and the old row is gone from the table.
- [ ] **Step 2: Run, expect FAIL:** `uv run pytest apps/api/tests/conversations/test_demo_privacy.py -v` (the list test returns A's row).
- [ ] **Step 3: Migration 0011** adding `conversations.session_id` (UUID, nullable, FK `auth_sessions.id` ON DELETE CASCADE, indexed); mirror in the model. Down-migration drops it.
- [ ] **Step 4: `current_session_id`:** resolve the cookie's session row (reuse the lookup in `resolve_session`; extend it or add a sibling that returns the session id). Thread `SessionId` through the four conversation routes in `conversations/router.py` (`create`, `list_all`, `messages`, `feedback`, `ask`) into the service functions above.
- [ ] **Step 5: Run the new tests, then the whole API suite and the isolation suite** (add a `demo-login` second-visit row to the route-table walk): all PASS.
- [ ] **Step 6: Web `ChatHome`:** delete the demo special case (`isDemoUser` import and the `reusable` expression): reuse the latest conversation, else create one. Update `chat-home.test.tsx` (the "demo user starts fresh" case becomes "reuses the latest conversation for every user"). `npm test -- chat-home` PASS.
- [ ] **Step 7: Check nothing else exposes message text across visits:** `grep -rn "content" apps/api/src/provenance/analytics` shows no message text is read; note the result in the commit body.
- [ ] **Step 8: Commit** `fix(api): each demo visit gets its own conversations`.

### Task 2: Demo visitors sign in to create a workspace; accounts can be created

**Files:**
- Modify: `workspaces/router.py`, `auth/rate_limit.py`, `auth/router.py`, `core/config.py`, `api/app.py` (API); `apps/web/src/lib/session.ts`, `app/sign-in/sign-in-form.tsx`, `app/sign-in/page.tsx`, `app/workspaces/workspace-grid.tsx` (web)
- Test: `apps/api/tests/workspaces/test_demo_create.py`, `apps/api/tests/auth/test_register_limit.py`, `apps/web/src/app/sign-in/sign-in.test.tsx`, `apps/web/src/app/workspaces/workspaces.test.tsx`

**Interfaces:**
- Produces: `RegisterRateLimiter` (per IP, `settings.register_per_ip_hour`, 429 with the existing error shape); web `useRegister()` mutation (`POST /v1/auth/register`, sets the `me` query like `useSignIn`).

- [ ] **Step 1: Failing API tests:** `test_demo_user_cannot_create_a_workspace` (403, code `demo_protected`, message tells them to sign in or create an account); `test_register_is_limited_per_ip` (the sixth registration from one IP in an hour → 429; a login from the same IP is unaffected).
- [ ] **Step 2: Implement** the `create` guard (`DemoProtectedError`, same pattern as `update`) and the limiter; both tests PASS.
- [ ] **Step 3: Failing web tests:** (a) `workspace-grid`: for a demo user the primary action is a link to `/sign-in?next=%2Fworkspaces&reason=create` with the label "Sign in to create a workspace"; for a regular user it still opens the dialog. (b) `sign-in`: with `reason=create` a note reads "The demo workspaces are shared. Sign in or create an account to make your own."; the "Create an account" toggle shows name, email and password (min 10) fields and submits `useRegister`; after success it routes to `next`; a 429 shows the server's message.
- [ ] **Step 4: Implement** `useRegister`, the two form modes in `SignInForm` (one component, a `mode` state; the page heading follows the mode), the demo branch in `WorkspaceGrid`. Keep "Continue as demo user" in sign-in mode only.
- [ ] **Step 5: Run** `npm test`, lint, `tsc`, `knip`: PASS. `uv run pytest` PASS.
- [ ] **Step 6: Commit** `feat: demo visitors sign in to create workspaces; accounts can be created`. Open PR A.

---

# PR B — UI polish (branch `feat/ui-polish-2`, from `main` after PR A merges, or from `main` now if PR A is still open: the tasks do not overlap files except `workspace-grid.tsx`, resolved by merging `main`)

### Task 3: One navbar everywhere, gradient wordmark

**Files:**
- Create: `components/bits/GradientText.tsx` (React Bits `GradientText-TS-TW` via `npx shadcn@latest add @react-bits/GradientText-TS-TW`, then move to the bits folder), `components/motion/brand-name.tsx`, `components/site-nav.tsx`, `components/site-nav-items.ts`, `components/site-nav.test.tsx`, `components/motion/brand-name.test.tsx`
- Modify: `app/layout.tsx`, `app/page.tsx`, `components/app-shell.tsx`, `app/workspaces/page.tsx`, `app/operator/page.tsx`, `app/account/page.tsx`, `app/sign-in/page.tsx`
- Delete: `app/landing/landing-nav.tsx`

**Interfaces:**
- Produces: `navModel(user: { email: string } | undefined, isOperator: boolean): { items: CardNavItem[]; cta: CardNavCta | "sign-out" }` in `site-nav-items.ts`; `<BrandName />` (the wordmark, the one place the gradient is used); `<SiteNav />` (sticky cream bar inside `.wrap`, rendered once by the root layout).

- [ ] **Step 1: Failing tests:** `navModel` signed out → CTA "Try the demo" (`/sign-in`), cards Product, Evaluation, Source; signed in → CTA sign out, a "Your workspaces" card (Workspaces, Account, plus "Under the hood" only when `isOperator`), account card description shows the email; the logo link is `/` in both. `BrandName` renders the text "Provenance" and, with reduced motion, no running animation (`useReducedMotion` mock → gradient static).
- [ ] **Step 2: Run, expect FAIL** (modules missing).
- [ ] **Step 3: Add the kit file** and write `BrandName` using `colors={["var(--color-ink)", "var(--color-primary)", "var(--color-ink)"]}`, `animationSpeed={10}`, `variant="linear"`; the text keeps the display font, 20px, bold, with the plain `text-ink` as the fallback colour before JS runs.
- [ ] **Step 4: `SiteNav`:** `CardNav` with the landing nav's token map (moved from `landing-nav.tsx`), `logo={<BrandName />}`, `logoHref="/"`, items and CTA from `navModel(useMe().data, useOperator().isSuccess)`. The sign-out CTA calls `useSignOut` then `router.replace("/sign-in")`. While `useMe` is pending show the signed-out CTA only on public routes (`/`, `/sign-in`) and no CTA elsewhere (avoids the flash). On `/sign-in` omit the "Try the demo" CTA.
- [ ] **Step 5: Wire up:** render `<SiteNav />` in `layout.tsx` above `{children}`; remove the per-page `<header>` blocks (landing, workspaces, operator, account, `AppShell`). `AppShell` keeps its sidebar; its mobile navigation sheet trigger and the `workspace.name` move to a slim 44px sub-bar under the navbar (below 1024px only; at 1024px+ the sidebar shows the name). Delete `landing-nav.tsx`.
- [ ] **Step 6: Run** the new tests and the full web suite, lint, `tsc`, `knip` (the old header tests in `app-shell`/page tests are updated, not skipped): PASS.
- [ ] **Step 7: Check in the browser** at 1280 and 320 px, light and dark, signed out and signed in: logo goes to `/`, no double header, Sign out works. Commit `feat(web): one site-wide navbar with a gradient wordmark`.

### Task 4: Landing page — repo button, colour rhythm, spread-out particles

**Files:**
- Create: `components/ui/github-mark.tsx`, `components/bits/particles-sampler.test.ts`
- Modify: `app/page.tsx`, `app/globals.css`, `styles/tokens.css`, `styles/tokens.test.ts`, `components/bits/Particles.tsx`, `components/motion/particles-field.tsx`, `components/motion/motion.test.tsx`, `app/landing/landing.test.tsx` (the existing landing test)

**Interfaces:**
- Produces: `<GithubMark className?>` (decorative inline SVG, `aria-hidden`); token `--color-surface-sand` (light `#ede4d3`, dark `#2a2419`); in `Particles.tsx` a prop `field?: boolean` and an exported pure `sampleCloud(next: () => number, field: boolean): [number, number, number]` (sphere when false; uniform box when true).

- [ ] **Step 1: Failing tests:** landing — the hero repo link reads "View the Repo", has an `href` to the repository and contains the GitHub mark (`svg[aria-hidden]`); "Read the code" no longer appears. Tokens — `--color-surface-sand` exists in light and dark and `text-ink` on it clears 4.5:1. Sampler — with a seeded generator, 2,000 field samples have ≥ 40% with `|x| > 0.7`, and every sample is within `[-1, 1]` on all axes; sphere samples stay within the unit sphere.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Hero link: "View the Repo" with `<GithubMark />` before the label, same pill button. Particles: in `project`, scale `px` by the viewport aspect when `field` is set so the cloud spans the hero's width; `ParticlesField` passes `field`. Keep count and speed unless the browser check shows the field too dense.
- [ ] **Step 4: Rhythm and spacing.** Sections in order: hero (brand); "How a question is answered" on `bg-canvas` with `bg-surface-card` bordered cards; "Measured on the test split" on `bg-surface-bone`; "Built on free tiers" on the new `bg-surface-sand` with `bg-canvas` cards; closing CTA stays `bg-surface-dark`. Tighten heading-to-content spacing: section heading blocks `gap-lg`, heading-to-grid `gap-xxl`, card inner gap `gap-sm`; no card larger than its text needs. Add `--color-surface-sand` to both theme blocks and the `@media (prefers-color-scheme: dark)` block.
- [ ] **Step 5: Run** the tests, full suite, lint, `tsc`, `knip`: PASS.
- [ ] **Step 6: Check in the browser** in light and dark at 1280 and 390 px: no two adjacent sections share a background, particles reach both sides of the hero. Commit `feat(web): landing colour rhythm, repo button, spread-out particles`.

### Task 5: Operator page — grouped, compact evaluation cards

**Files:**
- Create: `app/operator/score-group.tsx`
- Modify: `app/operator/operator-view.tsx`, `app/operator/targets.ts`, `app/operator/targets.test.ts`, `app/operator/operator.test.tsx`

**Interfaces:**
- Produces: `METRIC_GROUPS: { title: string; keys: string[] }[]` = Retrieval (`recall_at_5`, `mrr_at_10`, `ndcg_at_10`, `doc_recall_at_5`, `route_accuracy`), Answers (`faithfulness`, `answer_relevancy`, `citation_precision`, `sentence_coverage`), Safety (`abstention_recall`, `false_abstention_rate`, `injection_block_rate`); `shortVerdict(result: Verdict, target: Target): { label: string; detail: string }` (e.g. `{ label: "Meets target", detail: "0.80" }`, `{ label: "Below target", detail: "0.85 · within noise" }`); `<ScoreGroup title metrics domain />`.

- [ ] **Step 1: Failing tests:** `shortVerdict` for met, below, below-within-noise and a `max`-direction miss; `operator.test.tsx`: a domain switch (a `Pills` control "Company | Research") shows one domain at a time (default the first), and the three group headings render with each metric's value, "n = 10" and a status chip; the long "95% interval … · n = …" line is replaced by a compact `0.82–1.00 · n = 10` caption.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Each group is a small bordered card (`bg-surface-card`, `p-lg`) in a three-column grid (one column on phones). Each metric is a row: label, mono value, a thin range bar (aria-hidden; mean marker inside its interval), caption, status chip with icon + text from `shortVerdict`. Drop the dark/light card pair and the long explanatory paragraph's duplicate wording; keep one sentence plus the report link. Keep `Export JSON`.
- [ ] **Step 4: Run** tests, full suite, lint, `tsc`, `knip`: PASS.
- [ ] **Step 5: Check in the browser** (signed in as the demo user) at 1280 and 390 px: no card holds more than five metrics, nothing overflows. Commit `feat(web): compact grouped evaluation cards on Under the hood`.

### Task 6: Chat — clearer turns and the PromptBar composer

**Files:**
- Create: `components/bits/PromptBar.tsx` (from `npx shadcn@latest add @react-bits/PromptBar-TS-TW`, then trimmed), `components/bits/prompt-bar.test.tsx`
- Modify: `app/w/[workspaceId]/chat/composer.tsx`, `chat-view.tsx`, `answer.tsx`, `chat.test.tsx`
- Remove from `package.json` after the edit (if the CLI added them): `@hugeicons/react`, `@hugeicons/core-free-icons`

**Interfaces:**
- Produces: `PromptBar({ value, onValueChange, onSend, busy, disabled, placeholder, maxLength, tilt?, inputRef? })` where `onSend: () => void`; no internal draft, no menus, no sparks, no attachments, dictation, models or efforts. `Composer` keeps its current props (`value, onChange, onSubmit, busy, online, inputRef`) and renders `PromptBar` plus the hint line and counter.

- [ ] **Step 1: Failing tests** (`prompt-bar.test.tsx`): typing calls `onValueChange` and shows the controlled `value`; Enter sends; Shift+Enter does not; Enter during IME composition (`isComposing`) does not send; `maxLength` 2000 enforced; `disabled` (offline) blocks send and shows the disabled state; the ref focuses the textarea; `busy` shows the stop-shaped glyph and ignores clicks (there is no cancel for an in-flight answer, so it is not clickable). `chat.test.tsx`: the question bubble has the `border-hairline-strong` class; consecutive turns are separated by `gap-xxxl`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Trim the kit file:** controlled value; remove sources, commands, models, efforts, dictation, attachments, menus, the canvas sparks and hugeicons; keep the pill shape, auto-grow (max 5 rows), the send glyph that morphs to a square while busy (squash 0.12, `tilt={6}`) and the press scale; colours from tokens via the kit's CSS variables (`--pb-*` mapped to `bg-surface-card`, `text-ink`, `border-hairline-strong`); `useReducedMotion` for the morph.
- [ ] **Step 4: `Composer`** renders `PromptBar` with `placeholder="Ask about this workspace's documents"`, keeps the "Enter to ask, Shift+Enter for a new line" / "You're offline" line and the `n/2000` counter, and still forwards `inputRef` so the tour's `focus()` works.
- [ ] **Step 5: Spacing and contrast.** `Question`: `border border-hairline-strong bg-surface-card` (a white outline in the dark theme, ink in the light one). Turn spacing: the conversation section `gap-xxxl`; inside an answer, `gap-lg`, with `pt-md` above the feedback row and `pb-lg` after it.
- [ ] **Step 6: Run** tests, full suite, lint, `tsc`, `knip` (knip must not report hugeicons): PASS.
- [ ] **Step 7: Check in the browser** at 1280 and 390 px, both themes: asking a question, the morph, the tour click focusing the box, the offline banner state. Commit `feat(web): PromptBar composer and clearer chat turns`.

### Task 7: Docs and the final gate

**Files:** `README.md`, `docs/progress.md`

- [ ] **Step 1:** README "Try it live": conversations are private to each demo visit and cleared on sign-out and after 2 hours idle; uploads are still shared; accounts can be created to make your own workspaces. `docs/progress.md`: add the section "UI polish and demo privacy" with what changed and the decisions above.
- [ ] **Step 2: Full verification:** API (`pytest`, `ruff`, `mypy`) and web (`npm test`, lint, `tsc`, `knip`, `npm run build`) all clean.
- [ ] **Step 3: One fresh reviewer** on the whole branch (most capable model), then one fix pass; open PR B with a "how it was verified" section and offer Auto-fix.
- [ ] **Step 4: After the merge and the approved deploy,** a live check: two browsers on the demo (A cannot see B's history), the create-workspace redirect, the navbar signed out and in, the operator page, the chat spacing and PromptBar.

## Self-review

- **Coverage:** 1 → task 5; 2 → task 3 (logo goes to `/`); 3 → task 2; 4 → task 4; 5 → task 4; 6 → task 3; 7 → task 4; 8 → task 6; 9 → task 1 (uploads: decision 1); 10 → task 6.
- **Types:** `session_id` / `SessionId` / `current_session_id` are used consistently in tasks 1; `navModel`, `BrandName`, `SiteNav` in task 3; `shortVerdict`, `METRIC_GROUPS`, `ScoreGroup` in task 5; `PromptBar` props in task 6.
- **Proportion:** tasks state signatures, test names and exact values; bodies are left to the implementer.
