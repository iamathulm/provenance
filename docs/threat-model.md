# Threat model (NFR-04)

What is protected, from whom, by which control, and which automated check shows it. A control with no check is listed as such. Nothing here is a penetration test.

## Assets

| Asset | Why it matters |
|---|---|
| Users' documents and the answers built from them | Confidential; one workspace's content must never reach another |
| Session cookies and passwords | Account takeover (passwords are hashed with argon2id, sessions are opaque tokens stored hashed) |
| Service secrets: session secret, database URL, Qdrant and Groq keys | Full access to data and to the free-tier model quota |
| The free-tier model quota | One visitor spending it denies it to everyone |
| The demo workspaces | A public, shared surface that must stay presentable |

## Trust boundaries

```
Browser ──HTTPS──> Vercel (Next.js, /api rewrite) ──HTTPS──> API (Azure Container Apps)
                                                       ├── Postgres (Neon): metadata, files, jobs, telemetry
                                                       ├── Qdrant Cloud: vectors, payload filters
                                                       └── Groq: question and passages leave the system here
```

- **Browser to Vercel:** anything in the browser is public: the bundle, the cookies the user holds, every request the user can craft.
- **Vercel to API:** the API trusts the forwarded client address the proxy sends (known gap below).
- **API to Groq:** the only place document text and the question leave the service. Free-tier terms apply; see `docs/budget.md`.
- **Retrieved text** is untrusted input to the model, however it entered the system.

## Threats and controls

| Threat | Control | Automated check |
|---|---|---|
| A user reads or changes another workspace's data (direct or through search, citations, files, SQL tables) | Every route resolves the workspace through the signed-in user's membership; vector queries filter on workspace and active version; the SQL engine registers only the current workspace's tables; file links are signed, short-lived and re-checked | `apps/api/tests/isolation/test_route_isolation.py` (every route against foreign ids, generated from the route table) |
| Prompt injection in the question | Local rule guard blocks it before any model call, and the decision is shown to the user | `tests/guardrails/test_guards.py`; injection resistance 1.00 on both collections (`docs/eval-report.md`; n = 2 per collection, in-sample, with the Prompt Guard comparison) |
| Indirect injection (a poisoned document) | Retrieved passages are scanned and quarantined; the company corpus ships a poisoned file | `tests/answers/test_pipeline.py` (quarantine), live check in `docs/progress.md` |
| Personal data in a question reaching logs, telemetry or the model | A regex redactor (email, phone, Luhn-checked card, SSN-like, IBAN, IP, key patterns) runs first; the search and the router use the question without the markers | `tests/guardrails/test_pii.py`; **`tests/observability/test_no_content_in_logs.py`** (a sentinel question, a card number and a sentinel document sentence appear in no log line and no row of `request_logs`, `stage_spans`, `provider_calls` or `guardrail_events`) |
| An answer that cites something it was not given | Every `[Sn]` is checked against the retrieved, authorised sources; sentences without support are removed; nothing supported means the system abstains | `tests/answers/`; citation precision 1.00 on both collections |
| Model-written SQL that reads or writes more than it should | No route takes SQL from a caller. sqlglot parse, a single `SELECT`, no DDL, DML, PRAGMA, ATTACH or file functions, no function that builds a value of any size from a small input, only the workspace's tables, a row limit, a timeout, one thread and a 256 MB memory ceiling | `tests/structured/` |
| A secret ships in the web app | Secrets exist only as server-side environment variables; the build output is scanned for key shapes, database URLs and any value of the four service secrets set in the build environment (CI sets sentinel values to prove an inlined variable would be caught; the web deployment holds none of them) | **`apps/web/scripts/check-bundle.mjs`** in CI (`npm run check:bundle`), with unit tests in `scripts/bundle-secrets.test.ts` |
| A deleted chat, workspace or account stays readable | Rows are removed in one transaction (sessions end with the account); vectors go by a retrying job and are unreachable meanwhile, because search re-checks Postgres; filenames leave the audit trail and user ids leave request logs; the account needs its password again; the shared demo cannot be deleted | `tests/conversations/test_delete_conversation.py`, `tests/workspaces/test_delete_workspace.py`, `tests/auth/test_delete_account.py`; what stays is listed in `docs/data-handling.md` |
| A vulnerable dependency | `pip-audit` and `npm audit --omit=dev --audit-level=high` run in CI; Dependabot proposes updates weekly | `.github/workflows/ci.yml` (one accepted finding below) |
| Sign-in guessing or sign-up flooding | argon2id, non-enumerating errors, per-address rate limits on sign-in, on one-click demo sign-in (60 a minute) and on sign-up (5 per address per hour, 50 overall) | `tests/auth/test_rate_limit.py`, `test_register_limit.py`, `test_demo_limit.py` |
| One visitor spending the model quota | A per-user question limit (5 a minute, 60 an hour), a token limiter per model, and a labelled "quota reached" answer instead of a retry storm | `tests/conversations/test_limits.py` |
| Visitors damaging or reading each other's demo data | The seeded demo files are read-only for demo accounts; a demo conversation belongs to the login session that made it; demo visitors cannot create workspaces; a tidy-up removes their uploads and chats | `tests/demo/test_protection.py`, `tests/conversations/test_demo_privacy.py`, `tests/demo/test_tidy.py` |
| A scanned file used to tie up the single server (OCR is the heaviest thing it does) | OCR runs only for a PDF with no usable text on any page, after normal reading failed to find any; at most 40 pages (the upload limits of 10 MB and 200 pages still apply); one page per child process with a 60 s limit, one thread, lowered priority and a cap on the rendered size; the worker takes one job at a time; a deleted document stops its OCR at the next page | `tests/ingest/test_ocr.py`, `tests/ingest/test_ocr_indexing.py`; the measured run on one CPU is in `docs/ingest-report.md` |
| A dependency outage turning into a hang or a leak | Labelled degrade or a 503 with a stable error code; no internal error text in the response | `tests/resilience/test_failure_injection.py`, `docs/resilience.md` |
| Cross-site requests with the session cookie | httpOnly, `SameSite=Lax` cookies (`Secure` in production); the web app proxies `/api` so the cookie is first-party; an origin check middleware rejects state-changing requests from other origins | `tests/auth/test_auth_api.py` (cookie flags; `test_cross_origin_post_rejected`) |
| A huge request used to fill the server's memory or disk | A request over 11 MB is refused from its declared length, and reading stops at that size if the length is absent or false | `tests/api/test_body_limit.py` |
| Uploads filling the free database until the app stops | 100 MB of stored files per account and 300 MB for the site | `tests/documents/test_storage_quota.py` |
| A link that sends someone to another site after sign-in | The return path is resolved and must stay on this origin, including paths that start with `//` once dot segments are removed | `apps/web/src/lib/session.test.ts` |
| The site framed by another page, or a file read as a different type | `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff` and a referrer policy on every response | `apps/web/src/test/security-headers.test.ts` |
| A signed file link used after it should expire | HMAC-signed links with a 5-minute lifetime, checked against the session and workspace | `tests/storage/test_signing.py` |

## Known gaps

- **The forwarded client address can be forged by a caller that reaches the API directly,** which sidesteps the per-address limits. Sign-up is still bounded by its overall cap of 50 an hour; demo sign-in is not. Closing it needs a shared secret between Vercel and the API.
- **Search and new conversations have no rate limit,** so one caller can keep the single CPU busy.
- **The API's schema and docs pages are public** (`/api/docs`), on purpose, for review.
- **The SQL memory bound is not absolute:** a model talked into writing contrived concatenations over very large cells could still use a lot of memory.
- **Demo uploads are shared between visitors** (the files, not the conversations); the tidy-up removes them after 24 hours. One visitor can use up the demo account's storage until then.
- **The answer cache is shared across demo visits:** the same question in the same workspace can return another visit's cached answer (the answer, not the asker's text).
- **OCR can misread words,** and the citation check judges the answer against the text OCR produced, so a citation can be faithful to a misread. The file's card says it was read with OCR and tells the reader to check important wording against the original. OCR text is English only and goes through the same injection scans as any other passage.
- **The citation check scores relevance, not entailment,** so a fluent unsupported claim can pass (`docs/progress.md`, P4).
- **The injection result rests on two adversarial items per collection** and local rules written alongside them; treat 1.00 as in-sample.
- **Question and passage text goes to Groq** to be answered; PII is redacted first, but the question's other words are sent.
- **There is no screen-reader pass** (`docs/a11y-report.md`).
- **Dependency findings accepted:** `diskcache` (PYSEC-2026-2447, no fixed release) arrives only through `ragas`, in the eval dependency group, which the runtime image does not install. It is listed by id in the CI step. CI installs only the dev group, so that audit does not see the eval group at all; the ignore matters for local runs with every group installed.
