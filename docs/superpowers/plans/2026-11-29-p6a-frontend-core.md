# P6a Frontend Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A reviewer can sign in, choose or create a workspace, upload and watch documents index, ask questions, stream grounded answers and open cited sources in the drawer, all in the real web app against the real API.

**Architecture:**
- **Shape of the app:** Next.js 16 App Router. Pages are thin server shells around client components.
- **Data:** TanStack Query, fetched through a typed `openapi-fetch` client generated from the FastAPI OpenAPI document.
- **Same-origin API:** `next.config.ts` rewrites `/api/:path*` to the API origin, so the session cookie stays first-party.
- **Chat streaming:** a `fetch` + `ReadableStream` SSE parser. `EventSource` cannot POST.
- **Look:** shadcn primitives restyled to the `tokens.css` design tokens. DESIGN_BRIEF governs the look: no ambient animation, one primary orange per viewport.

**Tech Stack:** Next.js 16.4, React 19.3, Tailwind v4, shadcn (Radix), TanStack Query 5, openapi-fetch + openapi-typescript, sonner (toasts), lucide-react (icons), Vitest + Testing Library.

**Spec:**
- `docs/requirements/DESIGN_BRIEF.md` (screens, states, components, responsive, a11y)
- `docs/requirements/PRD.md` (FR-01, FR-02, FR-06, FR-07, NFR-06)
- `docs/superpowers/specs/2026-11-26-provenance-design.md` § Frontend
- `DESIGN.md` (tokens)

**Follow-up plan P6b** (out of scope here): Search Explorer, Analytics, Workspace settings, Account with the Light/Dark/System theme, Operator health and evaluation, and the landing page. The landing page is built under the design-taste-frontend skill and its gate.

## Global Constraints

- **Next.js 16:** read `apps/web/node_modules/next/dist/docs/` before using any Next API. Middleware is now `proxy.ts`. `cacheComponents: true` is on, so pages reading request data go behind `<Suspense>` or stay client-side.
- **Run from `apps/web`:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run knip` and `npm run build` must all pass. No dead exports (knip).
- **Colours:** no hex literals in components; use only `tokens.css` and `globals.css` tokens. `bg-primary` (#C01F00, WCAG-safe) is the CTA fill and `brand` (#EA2804) is non-text accent only (P0 gotcha).
- **One primary button per viewport.** Secondary primary-weight actions use the dark button.
- **Shape:** pills (`rounded-full`) for controls, `rounded-md`/`rounded-lg` for cards, drawers and composers.
- **Shadows:** only on the drawer, popovers and dialogs.
- **Fonts and type:** display face for ≥30px headings, body weight 400, and every ID, score, latency, SQL or model slug in the mono face inside dark code wells.
- **Input borders:** use `hairline-strong`, not `hairline` (below 3:1, P0 gotcha).
- **Motion:** 150–200ms ease-out on drawers and disclosures only. `prefers-reduced-motion` gives instant swaps.
- **Layout:** works at 320, 768 and 1280 with no horizontal page scroll. Touch targets are ≥44px on mobile.
- **Status:** never colour alone (icon + text). A document never shows "Indexed" before the API says `ready`.
- **Screen readers:** polite `aria-live` for ingestion stage changes and completed answers. Streamed tokens are never announced.
- **Privacy:** no question, document text or PII in `console` output or client telemetry.
- **API origin:** the API allows origins `http://localhost:3000` and `http://127.0.0.1:3000` (`allowed_origins`). The proxy forwards the browser's Origin.
- **Commits:** every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Session expires mid-use** (any 401): every screen sends the user to `/sign-in?next=<path>` and returns them there after sign-in. It never shows a blank screen or a raw error. The test goes in Task 3.
2. **The stream drops mid-answer** (network loss, server `error` event, or the reader throws): the partial text is marked interrupted, the error shows its correlation id, the composer is re-enabled with the question kept, and no fake final answer appears. The test goes in Task 6.
3. **Offline** (`navigator.onLine` false, or a fetch `TypeError`): the offline banner shows. Ask, upload, delete and create are disabled with a reason, and drafts stay in memory. The test goes in Task 2.
4. **A revoked or deleted source behind an old citation** (`GET sources/{chunk_id}` returns 410 or 404): the drawer says the source is no longer available. It never shows stale text. The test goes in Task 6.
5. **Upload validation:** wrong types, files over 10 MB and duplicate names in one batch each get an actionable message per file before any request. A server rejection shows its message on the file's row. The test goes in Task 5.

---

### Task 1: Typed API contract

**Files:**
- Modify: `apps/api/src/provenance/conversations/router.py` (`MessageOut.citations: list[CitationOut]`, `guardrails: list[GuardrailOut]`, `route: RouteOut | None`)
- Create: `apps/api/src/provenance/api/openapi_export.py` (`export_openapi(path: Path) -> bool`, which returns True when the file changed)
- Modify: `apps/api/src/provenance/cli.py` (`provenance openapi [--check]`, which writes or verifies `apps/web/src/lib/api/openapi.json`)
- Modify: `.github/workflows/ci.yml`: the api job runs `uv run provenance openapi --check`; the web job runs `npm run api:types` then `git diff --exit-code src/lib/api/schema.d.ts`
- Create: `apps/web/src/lib/api/openapi.json` (generated) and `apps/web/src/lib/api/schema.d.ts` (generated)
- Modify: `apps/web/package.json` (scripts `api:types`: `openapi-typescript src/lib/api/openapi.json -o src/lib/api/schema.d.ts`)
- Test: `apps/api/tests/test_openapi_export.py`, `apps/api/tests/conversations/test_conversations_api.py`

**Interfaces:**
- Consumes: `citation_json` keys (`id, kind, document_id, version_id, chunk_id, title, location, excerpt, support, sheet, rows`); `GuardrailDecision` fields; `Route(kind, reasons)`.
- Produces:
  - `CitationOut` with exactly those keys: `kind: Literal["chunk","rows"]`, ids as `uuid.UUID | None`, `rows: list[int]`.
  - `GuardrailOut`, mirroring the dataclass fields.
  - `RouteOut(kind, reasons)`.
  - `paths` and `components` types in `schema.d.ts` for the web.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - `test_message_schema_is_typed`: the OpenAPI `MessageOut.citations.items` is `$ref` `CitationOut`, with properties equal to the key set above.
  - `test_export_check_detects_drift`: `export_openapi(tmp)` writes the file. A second call returns False. After the file is edited, a call returns True. `provenance openapi --check` exits 1 on drift.
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/test_openapi_export.py apps/api/tests/conversations -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The models are response models only, built from the stored dicts with `model_validate`.
  - The export writes `json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n"` with `newline="\n"`.
  - `create_app(Settings(_env_file=None))` keeps the export independent of the local `.env`.
- [ ] **Step 4: Generate the types.** Run `uv run provenance openapi`, then from `apps/web` run `npm i -D openapi-typescript && npm run api:types`. Run the tests, ruff and `mypy apps/api/src`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): typed message citations and a checked OpenAPI export for the web client`.

### Task 2: Web foundation: client, proxy, providers, primitives

**Files:**
- Modify: `apps/web/next.config.ts`: `rewrites()` maps `/api/:path*` to `${process.env.API_ORIGIN ?? "http://127.0.0.1:8000"}/:path*`
- Create:
  - `apps/web/src/lib/api/client.ts`
  - `apps/web/src/lib/api/errors.ts`
  - `apps/web/src/lib/online.ts`
  - `apps/web/src/app/providers.tsx`
- Create, under `apps/web/src/components/ui/`, via `npx shadcn add button input dialog sheet dropdown-menu skeleton sonner`, then restyled:
  - `button.tsx` (variants `primary | dark | outline | ghost | icon`, plus a `busy` prop)
  - `input.tsx`
  - `pills.tsx` (single-select radiogroup)
  - `status-badge.tsx`
  - `tag.tsx`
  - `code-block.tsx`
  - `skeleton.tsx`
  - `dialog.tsx`
  - `sheet.tsx`
- Create: `apps/web/src/components/offline-banner.tsx`
- Modify: `apps/web/src/app/layout.tsx` (Providers, Toaster, skip link to `#main`)
- Test: `apps/web/src/lib/api/errors.test.ts`, `apps/web/src/lib/online.test.ts`, `apps/web/src/components/ui/ui.test.tsx`

**Interfaces:**
- Produces:
  - `api` (an `openapi-fetch` `createClient<paths>({ baseUrl: "/api" })`, credentials `same-origin`).
  - `class ApiError extends Error { status: number; code: string; correlationId?: string }`.
  - `toApiError(response: Response, body: unknown): ApiError`, which reads the API's `{"error":{"code","message","correlation_id"}}`.
  - `unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T`, which throws an `ApiError`. A network `TypeError` becomes `ApiError(status 0, code "offline")`.
  - `useOnline(): boolean`: `navigator.onLine`, plus a failed request with `code "offline"`, cleared by the next success.
  - `Button` props `variant`, `busy`. `Pills<T extends string>({ label, options: {value: T; label: string}[], value, onChange })`.
  - `StatusBadge({ status })`, where status is one of the document statuses in `schema.d.ts`. It maps to icon, label and tone (success, warning, error, neutral). The `ready` label is "Indexed", `processing` is "Processing", `queued` is "Queued", `partial` is "Partial" and `failed` is "Failed".
  - `CodeBlock({ tabs?: {id,label,content}[], children })`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - `toApiError` maps a 401 body to `code "unauthorized"` with its message and correlation id. An HTML 502 maps to `code "bad_gateway"` with the generic message "The server could not be reached. Try again."
  - `unwrap` turns a `TypeError` into `code "offline"`.
  - `useOnline` turns false on a window `offline` event and true on `online`.
  - `StatusBadge status="ready"` shows the text "Indexed" with an svg `aria-hidden`.
  - `Button busy` is `aria-busy="true"`, disabled, and keeps its label for screen readers.
  - `Pills` moves the selection with ArrowRight and has `role="radiogroup"`.
  - `OfflineBanner` renders `role="status"` with "You're offline. Changes are paused until the connection returns." when offline.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Install `@tanstack/react-query openapi-fetch sonner lucide-react`.
  - Providers: a QueryClient with `retry`: 0 for 4xx, up to 2 for network errors, and `refetchOnWindowFocus: false`.
  - The global `QueryCache.onError` is left to Task 3's auth redirect.
- [ ] **Step 4: Verify.** `npm test && npm run lint && npm run typecheck && npm run knip && npm run build` all pass.
  - Verify the proxy by hand: start the API (`uv run uvicorn provenance.api.app:app --factory --port 8000`) and `npm run dev`. `curl -s localhost:3000/api/healthz` returns the API's JSON.
- [ ] **Step 5: Commit** `feat(web): typed API client, same-origin proxy, offline state and design primitives`.

### Task 3: Sign-in and the session gate

**Files:**
- Create: `apps/web/src/lib/session.ts`
- Create: `apps/web/src/app/sign-in/page.tsx`, `apps/web/src/app/sign-in/sign-in-form.tsx`
- Create: `apps/web/src/components/session-gate.tsx`
- Test: `apps/web/src/app/sign-in/sign-in-form.test.tsx`, `apps/web/src/components/session-gate.test.tsx`

**Interfaces:**
- Consumes: `POST /v1/auth/login {email,password}`, `POST /v1/auth/demo-login {account:"primary"}`, `GET /v1/auth/me`, `POST /v1/auth/logout`.
- Produces:
  - `useMe()`: a query keyed `["me"]`.
  - `useSignIn()`, `useDemoSignIn()`, `useSignOut()`: mutations that reset the query cache on sign-out.
  - `<SessionGate>{children}</SessionGate>`: renders children for a signed-in user, a skeleton while loading, and `router.replace("/sign-in?next=" + encodeURIComponent(pathname))` on a 401 from any query (also installed as the QueryCache `onError`).
  - `safeNext(next: string | null): string`: only same-origin paths starting with `/` and not `//`. The default is `/workspaces`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - The form shows labelled email and password fields and a primary "Sign in" button.
  - On a 401 it shows the alert "Email or password is incorrect." It is non-enumerating and appears inline, and the fields keep their values.
  - The busy state locks the inputs.
  - "Continue as demo user" (dark button) appears only when `process.env.NEXT_PUBLIC_DEMO_MODE === "true"`.
  - `safeNext("//evil.example")` returns `/workspaces`. `safeNext("/w/1/chat")` keeps the path.
  - The gate redirects on 401 to `/sign-in?next=%2Fw%2F1%2Fchat`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** with a centred card panel, a `display-lg` title and a `subtitle` purpose line. Read `next/dist/docs` on `useSearchParams` with `cacheComponents` (Suspense boundary) first.
- [ ] **Step 4: Verify.** `npm test`, lint and typecheck pass. In the browser pane, against the real API with `DEMO_MODE=true`, demo sign-in lands on `/workspaces`, and a wrong password shows the inline error.
- [ ] **Step 5: Commit** `feat(web): sign-in with demo access and a session gate that returns users where they were`.

### Task 4: App shell and workspaces

**Files:**
- Create:
  - `apps/web/src/app/workspaces/page.tsx`
  - `apps/web/src/app/workspaces/workspace-grid.tsx`
  - `apps/web/src/app/workspaces/create-workspace-dialog.tsx`
  - `apps/web/src/app/w/[workspaceId]/layout.tsx`
  - `apps/web/src/components/app-shell.tsx`
  - `apps/web/src/lib/workspaces.ts`
- Test: `apps/web/src/components/app-shell.test.tsx`, `apps/web/src/app/workspaces/workspaces.test.tsx`

**Interfaces:**
- Consumes: `GET/POST /v1/workspaces`, `GET /v1/workspaces/{id}`, `GET /v1/profiles`.
- Produces:
  - `useWorkspaces()`, `useWorkspace(id)`, `useCreateWorkspace()`.
  - `<AppShell workspace>`: a 60px nav bar (wordmark, workspace name, account menu with Sign out) and a 240px bone sidebar.
  - Sidebar links: Chat `/w/{id}/chat` and Documents `/w/{id}/documents`, each with `aria-current="page"` when active. Only built routes are listed, so there are no dead links; P6b adds Search Explorer, Analytics, Settings and Operator.
  - Below 1024px the sidebar becomes a hamburger that opens a `Sheet`.
- Routing: `/w/{id}` redirects to `/w/{id}/documents` when the workspace has no ready documents, and to `/w/{id}/chat` otherwise.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - The shell marks the current route with `aria-current="page"`.
  - The hamburger has `aria-expanded` and opens the nav sheet.
  - The workspace grid shows a tile per workspace with its name and document count.
  - The empty state has the private-scope text "Workspaces are private to you." and one primary "Create workspace" button.
  - The create dialog requires a name (inline error), offers the profiles from `/v1/profiles` as `Pills`, and navigates to the new workspace's documents on success.
  - Creating is disabled offline, with a reason.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify** with tests, lint and typecheck. In the browser pane at 320, 768 and 1280:
  - sidebar or hamburger as appropriate
  - no horizontal scroll (`document.documentElement.scrollWidth <= innerWidth`)
  - exactly one element with the primary fill per viewport, counted in JavaScript by computed `background-color`
- [ ] **Step 5: Commit** `feat(web): app shell and private workspace selection`.

### Task 5: Documents: library, upload, detail

**Files:**
- Create:
  - `apps/web/src/app/w/[workspaceId]/documents/page.tsx`
  - `apps/web/src/app/w/[workspaceId]/documents/document-list.tsx`
  - `apps/web/src/app/w/[workspaceId]/documents/upload-dialog.tsx`
  - `apps/web/src/app/w/[workspaceId]/documents/[documentId]/page.tsx`
  - `apps/web/src/app/w/[workspaceId]/documents/[documentId]/document-detail.tsx`
  - `apps/web/src/lib/documents.ts`
  - `apps/web/src/lib/upload.ts`
- Test: `apps/web/src/lib/upload.test.ts`, `apps/web/src/app/w/[workspaceId]/documents/documents.test.tsx`

**Interfaces:**
- Consumes:
  - `GET/POST /v1/workspaces/{id}/documents` (multipart `file`)
  - `GET/DELETE .../documents/{doc}`
  - `POST .../retry`, `POST .../versions` (replace)
  - `GET .../chunks`
  - `POST .../files/{file_id}/link` (signed URL for "Open original")
- Produces:
  - `validateFiles(files: File[], existing: string[]): {file: File; error?: string}[]`. Accepts `.pdf .docx .pptx .txt .csv .xlsx`, at most 10 MB, and no duplicate names in a batch. Messages: "PDF, DOCX, PPTX, TXT, CSV or XLSX only", "Larger than 10 MB", "Already in this upload".
  - `uploadFile(workspaceId, file, onProgress: (fraction: number) => void): Promise<Document>`: `XMLHttpRequest` for progress, same-origin `/api`, errors through `toApiError`.
  - `useDocuments(id)` refetches every 2000 ms while any document is `queued` or `processing`, and stops otherwise.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - `validateFiles` returns the three messages above. A server-side 413 or 422 on upload sets that row's error to the API message.
  - The list shows a filter `Pills` row (All, Indexed, Processing, Failed) and a search field that filters by name.
  - Each row shows the filename (never truncated to nothing), a type `Tag` and a `StatusBadge`. Failed and partial rows have a retry icon button labelled "Retry indexing <filename>".
  - A polite `aria-live` region announces "report.pdf: Indexed" once, when a document's status changes between polls.
  - Delete asks for confirmation in a dialog: "Delete report.pdf? It is removed from search immediately." The dark "Delete" button is the confirmation.
  - Replace uploads a new version, and the row keeps "Indexed" until the new version is ready.
  - The empty state lists the supported formats, shows the dropzone, and offers one primary "Upload documents" button.
  - The upload dialog works without drag and drop (file input button).
  - The detail page shows the anchors and the chunk preview in a `CodeBlock`. "Open original" (dark) requests a signed link and opens it in a new tab.
  - Upload and delete are disabled offline.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** The document fields and status names come from `schema.d.ts`; use them verbatim.
- [ ] **Step 4: Verify** with tests, lint and typecheck. In the browser pane against the real stack (`docker compose -f compose.dev.yaml up -d`, API, worker `uv run provenance worker`, web dev):
  - Upload a PDF and an XLSX from `data/company/files` into a new workspace and watch the stages through to Indexed.
  - Open the detail page, then delete with confirmation.
  - Repeat at 320 and 768.
- [ ] **Step 5: Commit** `feat(web): document library with validated uploads, live indexing status and detail view`.

### Task 6: Chat with streamed, cited answers

**Files:**
- Create:
  - `apps/web/src/lib/sse.ts`
  - `apps/web/src/lib/chat.ts`
  - `apps/web/src/app/w/[workspaceId]/chat/page.tsx`
  - `apps/web/src/app/w/[workspaceId]/chat/[conversationId]/page.tsx`
  - `apps/web/src/app/w/[workspaceId]/chat/chat-view.tsx`
  - `apps/web/src/app/w/[workspaceId]/chat/composer.tsx`
  - `apps/web/src/app/w/[workspaceId]/chat/answer.tsx`
  - `apps/web/src/app/w/[workspaceId]/chat/source-drawer.tsx`
- Test: `apps/web/src/lib/sse.test.ts`, `apps/web/src/app/w/[workspaceId]/chat/chat.test.tsx`

**Interfaces:**
- Consumes:
  - `GET/POST /v1/workspaces/{id}/conversations`
  - `GET .../messages`
  - `POST .../messages {question}`: SSE events `stage {stage}`, `token {text}`, `final <MessageOut>`, `error {code,message,correlation_id}`
  - `PUT .../messages/{m}/feedback {rating}`
  - `GET .../sources/{chunk_id}`: `SourceOut`, or 410 when revoked
  - the cache notice text `Served from cache (same question and documents).`, which arrives in `notices`
- Produces:
  - `parseSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<{event: string; data: unknown}>`. It handles chunk boundaries inside events and lines, CRLF, and multi-line `data:`.
  - `useAsk(workspaceId, conversationId)`: `{ ask(question), stage, partial, final, error, busy }`.
  - `splitCitations(text: string, citations: CitationOut[]): (string | CitationOut)[]`, mapping `[S1]` markers to citations by `id`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - `parseSse` yields the same events for one chunk and for byte-by-byte delivery. It handles CRLF and multi-line data.
  - `splitCitations("Land fast [S1].", [S1])` gives `["Land fast ", S1, "."]`. An unknown `[S9]` stays as text.
  - The composer:
    - Enter submits and Shift+Enter adds a newline.
    - The primary "Ask" button is disabled while busy, while the text is empty, and offline ("You're offline").
    - The draft survives a failed ask.
  - Streaming:
    - The stage text ("Searching…") is in a polite live region, and tokens are not.
    - The final answer replaces the partial text.
    - Each citation chip reads `title · location` and is a button.
    - Clicking a chip opens the drawer with the excerpt highlighted (`mark`). Escape closes it and returns focus to the chip.
  - A 410 from sources shows "This source is no longer available." in the drawer.
  - Status display:
    - An `abstained` status shows the notice style, not an error.
    - `sql` renders in a `CodeBlock`.
    - `latency_ms` and `ttft_ms` render in mono.
  - Errors (Review Focus 2):
    - An `error` event mid-stream keeps the partial text marked "Interrupted" and shows the message and correlation id.
    - A reader that throws shows the offline or interrupted message the same way.
  - Feedback: the ghost buttons "Helpful" / "Not helpful" have `aria-pressed`, and the PUT is optimistic and rolls back on error.
  - Starter prompts are `Pills` labelled "Example questions".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The answer column is at most 760px wide, in `body-lg`.
  - Drawer:
    - On desktop it is a right `Sheet` of 400px with a soft shadow.
    - Below 768px it is a full-height sheet.
    - At 1024–1279px it overlays rather than squeezing the answer below 480px.
  - Conversations are listed in the chat column header as a select, plus a "New conversation" outline button. The sidebar stays the route nav.
- [ ] **Step 4: Verify** with tests, lint and typecheck. In the browser pane against the real stack with a Groq key:
  - Ask a company question and get a streamed, cited answer.
  - Open the drawer and return focus.
  - Ask the table question "What is the total headcount across all teams?" and get the SQL in a code well.
  - Ask an unanswerable question and get an abstention.
  - Ask the injection golden item and get a blocked badge.
  - Repeat at 320 and 768.
  - Without a key, the chat shows the API's actionable "Add GROQ_API_KEY" error and does not crash.
- [ ] **Step 5: Commit** `feat(web): chat with streamed answers, citation chips and the source drawer`.

### Task 7: Verification, docs and PR

**Files:**
- Modify: `docs/progress.md` (a P6a section)
- Modify: `README.md` (only the "Run the web app" lines: API, worker and web dev commands, and `API_ORIGIN`)

**Steps:**
- [ ] **Step 1: Run the whole flow in the browser pane at 1280, 768 and 320.** Sign in as demo, pick Company KB, upload, see Indexed, ask, open a citation, give feedback, sign out.
  - Record any break.
  - In each screen check by JavaScript that exactly one element has the primary fill and that `scrollWidth <= innerWidth`.
- [ ] **Step 2: Keyboard-only pass:** skip link first, then nav; chat submit with Enter; chip, drawer and Escape returning focus; delete dialog focus trap. Fix what fails, each fix with a test.
- [ ] **Step 3: Run** `npm test && npm run lint && npm run typecheck && npm run knip && npm run build` from `apps/web`, and `uv run pytest -q` from the root. All pass.
- [ ] **Step 4: Commit** `docs: P6a progress and web run instructions`. Push `feat/p6-frontend`, open the PR "P6a: core web flows (sign-in, workspaces, documents, chat)", then run the final whole-branch review.
