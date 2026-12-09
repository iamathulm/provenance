# Feedback Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the problems found while using the live site, and read scanned PDFs with Tesseract OCR when normal reading finds no text.

**Architecture:** Three pull requests, each from `main`, merged by the user in order: (A) small UI fixes, (B) OCR fallback, (C) structured answers. OCR is an extra indexing stage that runs only for PDFs with no usable text, one page per child process, using the Tesseract engine already inside PyMuPDF. Structured answers keep the rule that every shown claim carries a verified citation.

**Tech Stack:** FastAPI, PyMuPDF 2.2 (built-in Tesseract), Next.js 16, Vitest, pytest. No new Python or npm dependency.

**Spec:** the "Requirements" section below (the user's feedback of 2026-12-08).

## Requirements

1. Sign-in with an unknown account must point the person to creating one.
2. Landing "Try the demo" becomes "Try now"; the next page lets them choose demo user or new account.
3. Footer: left says only "Provenance"; right is the same "View the Repo" button with the GitHub icon as in the hero.
4. A real user's chat must not show the demo documents' questions.
5. Scanned PDFs are read with Tesseract OCR. OCR is never the first choice: normal reading runs first, and OCR starts only if the document can't be indexed from it. The document's own card must say that OCR files take longer to index.
6. Answers are formatted and structured (lists, tables), not one block of prose.
7. Also fix what the screenshots showed: "0.0s" timer, `indirect_injection: quarantine` wording.

Not in this plan: showing "Under the hood" to more accounts (setting `OPERATOR_EMAILS` on Azure is a user step, no code).

## Global Constraints

- Free tiers only; no new service, key or dependency.
- Every shown claim keeps a citation checked by the verifier; abstention and guardrails behave as before.
- Retrieval results for documents that index today do not change: `uv run provenance eval --split test --check eval/thresholds.yaml` passes in every PR.
- No document or question text in logs or telemetry.
- ruff, mypy, vulture, eslint, tsc, knip clean; TDD; small commits ending `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Never read or print `.env` or `.env.cloud`. Never use `python -`; append `< /dev/null` to commands that could read stdin.
- Before editing web code read `apps/web/AGENTS.md` (this Next.js version differs).

## Review Focus

1. A scan with a typed watermark or page number on each page: still counts as "no usable text" (under 20 characters per page) and gets OCR. Test in Task 6.
2. Document or workspace deleted while OCR is running: the job ends quietly, no error loop, temporary file removed. Test in Task 7.
3. OCR not installed (local run without the language file): same message as today, no crash. Test in Task 7.
4. A numbered list: "1." must not be treated as the end of a sentence. Test in Task 10.
5. A table row or bullet without a citation, or with an invented number: removed; a table with no surviving rows disappears with its header. Test in Task 10.

## Needs the user's OK (covered by signing off this plan)

- Download `eng.traineddata` (about 4 MB) from `github.com/tesseract-ocr/tessdata_fast` into the scratchpad, to run OCR tests on Windows.
- PR C re-records answers: about 130K Groq tokens and about 80 Gemini judge calls, using the keys already in `.env`.

---

# PR A: small fixes (branch `fix/site-feedback`)

### Task 1: Sign-in helps a person without an account

**Files:** Modify `apps/web/src/app/sign-in/sign-in-form.tsx`; test `sign-in-form.test.tsx`.

The message stays the same for unknown email and wrong password (`docs/threat-model.md`: non-enumerating). Do not change the API.

- [ ] Test: after a 401 the alert contains `"Email or password is incorrect. New here?"` and a button `"Create an account with this email"`; clicking it shows the heading "Create an account" with the email field keeping its value. Update the exact-text assertion at line 48.
- [ ] Run `npm --prefix apps/web run test -- sign-in-form`. Expected: FAIL (button not found).
- [ ] Implement: the extra button lives inside the alert and calls `switchMode()`. Change the bottom "Create an account" button from `variant="ghost"` to `variant="outline"` so it reads as a real choice next to "Continue as demo user".
- [ ] Run the test. Expected: PASS. Commit `fix(web): offer an account when sign-in fails`.

### Task 2: "Try now"

**Files:** Modify `apps/web/src/app/page.tsx` (two links), `apps/web/src/components/site-nav-items.ts` (CTA and menu entry), the comment in `site-nav.tsx`; tests `page.test.tsx`, `site-nav-items.test.ts`, `site-nav.test.tsx`.

- [ ] Change the expected label to `"Try now"` in the three test files. Run them. Expected: FAIL.
- [ ] Replace the label. `href` stays `/sign-in`, which already offers sign-in, demo user and new account.
- [ ] Run. Expected: PASS. Commit `fix(web): call the landing action Try now`.

### Task 3: Footer

**Files:** Create `apps/web/src/components/repo-button.tsx`; modify `app/page.tsx`; test `page.test.tsx`.

**Produces:** `RepoButton({ className }: { className?: string })`, the hero's pill link with `GithubMark` and "View the Repo".

- [ ] Test: the `contentinfo` landmark has text "Provenance", does not contain "free tiers", and holds a link named "View the Repo" with the repo URL. Expected: FAIL.
- [ ] Move the hero link into `RepoButton` and use it in both places; footer left is `Provenance` only.
- [ ] Run. Expected: PASS. Commit `fix(web): plain footer with the repo button`.

### Task 4: Demo questions only for demo accounts

**Files:** Modify `apps/api/src/provenance/auth/router.py` (`UserOut`), `apps/web/src/app/w/[workspaceId]/chat/chat-view.tsx`; regenerate `apps/web/src/lib/api/openapi.json` and `schema.d.ts`; tests in `apps/api/tests/auth/`, `chat.test.tsx`.

**Produces:** `UserOut.is_demo: bool`, a pydantic computed field: `email in DEMO_EMAILS` (`auth/demo.py`).

- [ ] API test: `GET /v1/auth/me` gives `is_demo` true after demo login, false after registering. Expected: FAIL. Implement. Expected: PASS.
- [ ] `uv run provenance openapi`, then `npm --prefix apps/web run api:types`.
- [ ] Web tests: with `is_demo: false` there is no "Try this" group in a `research` workspace; with `document_count: 0` and an empty conversation the page shows "This workspace has no documents yet." and a link "Upload documents" to `/w/{id}/documents`. Existing tour tests mock `is_demo: true`. Expected: FAIL.
- [ ] Implement with `useMe()`: `tour = me.data?.is_demo ? TOUR[profile] ?? [] : []`.
- [ ] Run. Expected: PASS. Commit `fix: show the demo tour to demo accounts only`.

### Task 5: Timer, guardrail wording, retry button

**Files:** Modify `chat-view.tsx`, `apps/web/src/components/motion/thinking.tsx`, `chat/answer.tsx`, `documents/document-list.tsx`; tests `chat.test.tsx`, `documents.test.tsx`.

- [ ] Tests: (a) the folded line of a stored answer with `latency_ms: 3663` reads `3.7s`, not `0.0s`; (b) a guardrail renders its `detail` sentence and not `indirect_injection: quarantine`; (c) a `partial` document has no "Retry indexing" button (the API refuses it: only failed versions can be retried). Expected: FAIL.
- [ ] Implement: `Thinking` gains `seconds?: number` passed to `ThoughtLine`'s `elapsed` (`showTimer={false}` when the stored answer has no latency); the tag shows `g.detail`; retry only when `status === "failed"`.
- [ ] Run. Expected: PASS. Commit `fix(web): honest timer, plain guardrail notes, retry only failed files`.
- [ ] PR A gate: `npm --prefix apps/web run lint`, `typecheck`, `test`, `knip`, `build`; `uv run pytest apps/api/tests/auth`; check landing, footer, sign-in and an empty workspace in the browser pane at desktop and 375 px. Open the PR.

---

# PR B: OCR fallback (branch `feat/ocr-fallback`)

### Task 6: OCR reader

**Files:** Create `apps/api/src/provenance/ingest/ocr.py`, `ingest/ocr_page.py`; modify `core/config.py`; test `apps/api/tests/ingest/test_ocr.py`.

**Produces:**
- `Settings.tessdata_prefix: Path | None = None` (env `TESSDATA_PREFIX`), `Settings.ocr_max_pages: int = 40`.
- `ocr.available(settings) -> bool`: `tessdata_prefix / "eng.traineddata"` is a file.
- `ocr.pages_to_read(content: bytes) -> list[int]`: empty if any page has at least `MIN_PAGE_CHARS` (20, from `parsers/pdf.py`) of real text; otherwise the 1-based pages that have images or drawings.
- `ocr.read_page(pdf: Path, number: int, tessdata: Path) -> str`: runs `[sys.executable, "-m", "provenance.ingest.ocr_page", ...]` with `subprocess.run(timeout=60)` and `OMP_THREAD_LIMIT=1`. Timeout or non-zero exit raises `ParseFailedError("ocr_failed", "OCR could not read page {number}. Try a clearer scan.")`.

`ocr_page.py` calls `os.nice(10)` where it exists, then `page.get_textpage_ocr(language="eng", dpi=300, full=True, tessdata=...)` and writes `page.get_text("text", textpage=...)` to stdout as UTF-8.

Why a child process and not a thread: PyMuPDF is likely to hold Python's global lock, which would freeze the API (one process on Azure). Why `subprocess.run` in a thread and not asyncio subprocesses: the Windows event loop psycopg needs cannot start them.

- [ ] Tests. Build fixtures in code: `scanned_pdf(lines)` renders a text page to a pixmap and inserts it as the only content of a new page.
  - `pages_to_read(text_pdf) == []`; `pages_to_read(blank_pdf) == []`; `pages_to_read(scanned_pdf) == [1]`
  - a scan with the real text "p. 1" on each page is still `[1]`
  - one text page plus one picture page returns `[]` (stays "Partial", as today)
  - `read_page(...)` of `scanned_pdf(["The pilot must land within ten minutes"])` contains `"pilot"` and `"ten minutes"` (skip when `TESSDATA_PREFIX` is unset)
- [ ] Run `uv run pytest apps/api/tests/ingest/test_ocr.py`. Expected: FAIL (no module).
- [ ] Implement; download the language file and set `TESSDATA_PREFIX` for the run. Expected: PASS, none skipped.
- [ ] Commit `feat(ingest): read a scanned page with Tesseract in a child process`.

### Task 7: OCR stage after normal reading

**Files:** Modify `apps/api/src/provenance/ingest/indexing.py`; test `apps/api/tests/ingest/test_ocr_indexing.py`.

**Consumes:** Task 6.

**Produces:** a version whose `warnings` contain `{"code": "ocr", ...}` and whose `stage` reads `ocr {n}/{total}` (fits `String(20)`) while OCR runs. No migration.

Flow: `ParseStage` runs the normal parser first. If the file is a PDF, OCR is available and `pages_to_read` is not empty, it keeps going (swallowing only `no_text_extracted`) and records the pages on `VersionWork`. `OcrStage` (`name = "ocr"`, `timeout_s = 900`) then runs only for those files, so it appears in `stage_spans` only when used.

`OcrStage`: refuse more than `ocr_max_pages` with `ParseFailedError("ocr_too_long", "This file is a scan of {n} pages. OCR reads up to {max}; split it into parts.")`. Write the notice warning and commit before page 1. Write the PDF to a `tempfile.TemporaryDirectory`. For each page: `mark` the stage (a deleted document raises `DocumentGoneError` here), `await asyncio.to_thread(ocr.read_page, ...)`, build blocks with `split_paragraphs` and `Anchor.for_page`. Result warnings: one `ocr` warning, plus `low_text_page` for pages still under 20 characters. No blocks at all raises `ParseFailedError("no_text_extracted", "No text could be read from this file, even with OCR.")`.

Exact copy:
- while running: `This file is a scan, so it is being read with OCR. OCR files take longer to index.`
- when done: `Read with OCR, which takes longer to index. Check important wording against the original.`

Also clear `version.warnings` where `index_version` clears the error fields, so a retry starts clean.

- [ ] Tests (replace `ocr.read_page` with a fake so they run without Tesseract):
  - scanned PDF ends `ready`, has chunks with `anchor_label == "p. 1"` and an `ocr` warning
  - a text PDF never calls `read_page` and gets no `ocr` warning
  - while the fake runs, the stored version has `stage == "ocr 1/1"` and the "being read" notice
  - with `tessdata_prefix=None` the scanned PDF fails with the old message `"...Scanned documents are not supported."`
  - `ocr_max_pages=1` on a 2-page scan fails with `ocr_too_long`
  - the fake returning `""` fails with `"...even with OCR."`
  - deleting the document from inside the fake leaves no chunks, no failed job, and the temporary directory removed
- [ ] Run. Expected: FAIL. Implement. Expected: PASS.
- [ ] `uv run pytest apps/api/tests/ingest apps/api/tests/documents`. Expected: PASS with no change to existing assertions.
- [ ] Commit `feat(ingest): fall back to OCR when a PDF has no text`.

### Task 8: The document card says what is happening

**Files:** Modify `apps/web/src/app/w/[workspaceId]/documents/document-list.tsx`, `[documentId]/document-detail.tsx`; test `documents.test.tsx`.

- [ ] Tests: a `processing` document with an `ocr` warning shows `This file is a scan, so it is being read with OCR. OCR files take longer to index.` inside its own `listitem`; a `ready` one shows `Read with OCR`; a `failed` one shows only its error; a document without the warning shows neither. The detail page heading for a lone `ocr` warning is "How this file was read", not "Extraction warnings". Expected: FAIL.
- [ ] Implement in `Row`, below the status line, `text-sm text-charcoal`. The existing 2 s polling updates it.
- [ ] Run. Expected: PASS. Commit `feat(web): say when a file is being read with OCR`.

### Task 9: Ship Tesseract's data, measure, document

**Files:** Modify `apps/api/Dockerfile`, `.github/workflows/ci.yml`, `docs/data-handling.md`, `docs/threat-model.md`, `docs/progress.md`, `README.md`; create `docs/adr/` entry for adding OCR (the requirements listed it as a non-goal).

- [ ] Dockerfile final stage, before `USER app`: install `tesseract-ocr-eng` with `--no-install-recommends`, remove apt lists, `ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata`, and `RUN test -f "$TESSDATA_PREFIX/eng.traineddata"`.
- [ ] CI Python job: install the same package and export the same variable, so the real-OCR test runs there.
- [ ] Build the image. Expected: build passes; `scripts/size_budget.py` passes; record the size added.
- [ ] Measure in a container with `--cpus=1 --memory=2g` running `provenance cloud`: upload the user's three Module PDFs (16, 14, 14 pages). Record seconds per page, peak memory (`docker stats`), and five questions asked while OCR runs. Pass: all three reach "Indexed", memory stays under 1.8 GiB, `/healthz` answers within 2 s throughout, answers still arrive. If it fails, stop and report with numbers.
- [ ] Read five indexed passages against their pages; report wrong words and watermark noise honestly.
- [ ] Retrieval gate and ingest tests. Expected: PASS, scores unchanged.
- [ ] Docs: OCR is English only, runs on our server, only for PDFs without text, up to 40 pages; part-scanned PDFs stay "Partial".
- [ ] Commit, open the PR. After merge and deploy: the user's three failed files need **Retry**.

---

# PR C: structured answers (branch `feat/answer-layout`)

### Task 10: Verify lists and tables, not just sentences

**Files:** Create `apps/api/src/provenance/generation/layout.py`; modify `generation/citations.py`, `answers/pipeline.py` (`_GuardedStream`), `evaluation/answers.py` (claim count); tests `tests/generation/test_layout.py`, existing citation and pipeline tests.

**Produces:**
- `layout.Unit(kind: Literal["sentence", "item", "header", "row", "lead"], text: str, joiner: str)`
- `layout.split_units(answer: str) -> list[Unit]`: lines first, then `split_sentences` inside paragraphs and list items with the list marker set aside; a pipe table gives one `header` and one `row` per line.
- `layout.join_units(units: list[Unit]) -> str`: rebuilds the Markdown, renumbering ordered lists and adding the table rule line.

Rules for `verify`:
- sentences and list items: as today, each needs a citation and support
- a table row needs a citation; its claim is `"{header}: {cell}"` pairs joined by `; `
- a header is kept only if a row under it is kept, and any number in it must appear in a kept row's sources
- an uncited line ending in `:` with no digits and at most 12 words (`lead`) is dropped without being counted as removed
- `_GuardedStream` releases whole units with their joiners, running the same output check as now

- [ ] Tests: round trip of paragraph, bullet list, `1.`/`2.` list and a 2-column table; `split_units("1. Alpha [S1]\n2. Beta [S1]")` gives two items; an uncited bullet is removed and counted; a row with a number absent from its source is removed; all rows removed means no header; a plain prose answer verifies to exactly the same text as before; streaming the table in single words yields text equal to the draft's lines.
- [ ] Run `uv run pytest apps/api/tests/generation apps/api/tests/answers`. Expected: FAIL, then PASS after implementing.
- [ ] Commit `feat(api): verify citations inside lists and tables`.

### Task 11: Show structure, with small numbered citations

**Files:** Create `apps/web/src/lib/answer-blocks.ts` (+ test); modify `chat/answer.tsx`; tests `chat.test.tsx`.

**Produces:** `parseAnswer(text: string): AnswerBlock[]` where `AnswerBlock = { type: "paragraph"; text: string } | { type: "list"; ordered: boolean; items: string[] } | { type: "table"; header: string[]; rows: string[][] }`. React elements only, no raw HTML, no Markdown library.

- Chips show a number in order of first appearance; accessible name `Source {n}: {title} · {location}`; `title` keeps the hover text.
- Under the answer, a "Sources" list with one button per source: number, title, location. Both open the existing drawer and focus returns to the control used.
- Tables sit in a focusable, labelled `overflow-x-auto` region. `**bold**` renders as `strong`.

- [ ] Tests: parser cases for each block type and for a half-streamed table (renders what is there, no crash); a stored answer with a table renders a `table` with its cells; two citations of one source share a number; update the four chip queries near lines 305 to 348. Expected: FAIL, then PASS.
- [ ] `knip`, `lint`, `typecheck`, `build`, then axe and layout e2e. Commit `feat(web): lists, tables and numbered citations in answers`.

### Task 12: Let the model use structure, and keep it only if quality holds

**Files:** Modify `prompts/answer.yaml`, `prompts/variants/`, `core/config.py` (`answer_max_tokens` 450 to 700); re-record `eval/cassettes/{answers,e2e,stack}`; update `eval/reports/answers-*`, `docs/eval-report.md`, `docs/prompt-optimization.md`, the landing numbers if they changed.

Rule 6 becomes: `Pick the shape that fits: one or two sentences for a single fact; a "- " list for several items; a numbered list for steps; a table when asked to compare. No headings. End every sentence, list item and table row with its source ids. Keep it under 180 words.`

- [ ] Add the new prompt as `prompts/variants/answer.structured.yaml`, then copy it to `prompts/answer.yaml`.
- [ ] `uv run --group eval provenance eval --suite answers --split dev --limit 10 --out eval/reports`, then `--split test`.
- [ ] Keep the prompt only if, per domain, against the committed report: abstention recall and injection blocked unchanged; false abstention not higher; citation precision and sentence coverage drop at most 0.02; faithfulness drops at most 0.05. Otherwise restore the old prompt, keep Tasks 10 and 11, and report the numbers.
- [ ] Ask the two questions from the user's screenshots locally: the patterns come back as a list, the framework comparison as a table.
- [ ] Re-record the other cassettes (`RECORD_CASSETTES=1` for `test_cassette_e2e.py`; stack recording as in `docs/progress.md`), run the whole suite and e2e.
- [ ] Commit, open the PR.
