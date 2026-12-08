# Data Deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user can permanently delete a chat, a workspace, or their whole account.

**Architecture:** Postgres foreign keys already cascade from users to workspaces to documents, files, chats and caches, so each deletion is one transaction and the data is unreachable the moment it commits. What the cascade cannot reach is handled explicitly: search vectors in Qdrant (a retrying background job), filenames kept in the audit trail (scrubbed), and user ids in request telemetry (cleared).

**Tech Stack:** FastAPI, SQLAlchemy 2 async, the Postgres job queue, Qdrant, Next.js 16, TanStack Query, shadcn dialog.

**Spec:** `docs/superpowers/specs/2026-11-26-provenance-design.md` (NFR-07: revoke immediately, purge originals, tables, chunks and vectors with retry and audit).

## Global Constraints

- One pull request, opened against `main` (never stacked on another PR's branch).
- Every new route is covered by the generated isolation suite: anonymous 401, another user's ids 404.
- The shared demo accounts can never delete a workspace or an account (403 `demo_protected`). A demo visitor may delete a chat from their own session; they cannot see anyone else's.
- No question text, document text or filename is written to a log or telemetry row.
- Confirm buttons use the dark or outline style: one orange element per viewport still holds.
- Retrieval, ranking and prompts are not touched.
- Clean code: ruff, mypy, vulture, tsc, eslint, knip. Never run stdin-reading commands.

## What stays after deletion (stated to the user, not hidden)

- Timing and status rows (internal ids, no content).
- Neon's short restore history, until it ages out.
- Whatever Groq holds under its own retention (not retained by default, up to 30 days for abuse checks).
- Audit rows saying that something was deleted, with filenames removed.

## Review Focus

- A workspace is deleted while one of its documents is being indexed: no vectors are left behind and the worker keeps running (Task 2).
- A chat is deleted while its answer is still streaming: the stream ends cleanly, with no server error (Task 1).
- Qdrant is unreachable at the moment of deletion: the deletion still succeeds and the vectors go when it returns (Task 2).
- A wrong password on account deletion: nothing is deleted, the user stays signed in, and repeated tries are rate limited (Task 3).
- Deleting the same thing twice (double click, second tab): 404, never 500 (Tasks 1 and 2).

---

### Task 1: Delete a chat

**Files:**
- Modify: `apps/api/src/provenance/conversations/router.py`, `apps/api/src/provenance/conversations/service.py`
- Create: `apps/api/tests/conversations/test_delete_conversation.py`

**Interfaces:**
- Produces: `async delete_conversation(db: AsyncSession, conversation: Conversation) -> None`; route `DELETE /v1/workspaces/{workspace_id}/conversations/{conversation_id}` returning 204.

- [ ] **Step 1: Write the failing tests:** `test_delete_removes_messages_and_feedback` (204; rows gone from `conversations`, `messages`, `feedback`), `test_delete_clears_the_workspace_answer_cache` (a cached answer would otherwise keep the deleted chat's text), `test_second_delete_is_404`, `test_demo_visitor_cannot_delete_another_sessions_chat` (404), `test_delete_during_a_streaming_answer_ends_the_stream` (a fake LLM that deletes the conversation before finishing; the response ends with an `error` event and no exception escapes).
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/conversations/test_delete_conversation.py -v`. Expected: FAIL (405, route missing).
- [ ] **Step 3: Implement.** `delete_conversation` deletes the row (messages and feedback cascade) and the workspace's `answer_cache` rows. The route resolves the chat with the existing `get_conversation` (owner and session scoped). In the answer stream's error path, saving the error message must tolerate a conversation that no longer exists (`IntegrityError`: roll back and still send the `error` event).
- [ ] **Step 4: Run** the new file and `apps/api/tests/isolation`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): delete a conversation`.

### Task 2: Delete a workspace

**Files:**
- Create: `apps/api/src/provenance/workspaces/deletion.py`, `apps/api/tests/workspaces/test_delete_workspace.py`
- Modify: `apps/api/src/provenance/workspaces/router.py`, `apps/api/src/provenance/ingest/jobs.py`, `apps/api/src/provenance/ingest/handlers.py`, `apps/api/src/provenance/retrieval/index.py`

**Interfaces:**
- Produces: `async delete_workspace(db: AsyncSession, workspace: Workspace, actor: User) -> None`; `PURGE_WORKSPACE = "purge_workspace"`; `enqueue(..., max_attempts: int = 5)`; `async ChunkIndex.delete_workspace(workspace_id: uuid.UUID) -> None`; route `DELETE /v1/workspaces/{workspace_id}` returning 204.

- [ ] **Step 1: Write the failing tests:**
  - `test_delete_removes_every_row_of_the_workspace`: after upload (a text file and a spreadsheet), indexing and one answered question, delete; no row with that `workspace_id` is left in `documents`, `document_versions`, `chunks`, `version_tables`, `stored_files`, `conversations`, `answer_cache`, and the other workspace is untouched.
  - `test_purge_job_removes_the_vectors` (count points by `workspace_id` before and after running the worker).
  - `test_delete_succeeds_while_the_vector_store_is_down` (the index raises; 204; the job stays queued and succeeds on a later run).
  - `test_delete_during_indexing_leaves_no_vectors_and_no_crash` (delete between the embed and index stages, then `worker.run_until_idle()`).
  - `test_audit_keeps_the_event_without_filenames` (every audit row of the workspace has `detail == {}`; one `workspace.deleted` row exists).
  - `test_demo_account_cannot_delete` (403 `demo_protected`), `test_second_delete_is_404`.
- [ ] **Step 2: Run** them. Expected: FAIL (405).
- [ ] **Step 3: Implement** `delete_workspace`, all in the request's transaction: lock the workspace's documents `FOR UPDATE` ordered by id (this waits for an indexing step that holds one, and the indexer then finds the document gone); enqueue `PURGE_WORKSPACE` with idempotency key `purge_workspace:{id}` and `max_attempts=20`; set `detail = {}` on the workspace's audit rows and add `workspace.deleted`; delete the workspace row. The job handler calls `ChunkIndex.delete_workspace` (a payload filter on `workspace_id`, `wait=True`). Vectors that linger until the job runs are unreachable, because Postgres re-checks every search hit.
- [ ] **Step 4: Run** the new file, `apps/api/tests/isolation`, `apps/api/tests/ingest`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): delete a workspace and purge its vectors`.

### Task 3: Delete an account

**Files:**
- Create: `apps/api/src/provenance/auth/deletion.py`, `apps/api/tests/auth/test_delete_account.py`
- Modify: `apps/api/src/provenance/auth/router.py`

**Interfaces:**
- Consumes: `delete_workspace` from Task 2.
- Produces: `async delete_account(db: AsyncSession, user: User) -> None`; route `POST /v1/auth/delete-account` with body `{"password": str}` (at most 128 characters), returning 204 and clearing the session cookie.

- [ ] **Step 1: Write the failing tests:** `test_delete_removes_the_user_and_everything_they_own` (two workspaces; afterwards no row in `users`, `auth_sessions`, `workspaces`, `conversations`, `feedback` for them; two purge jobs queued; another user's data untouched), `test_wrong_password_deletes_nothing_and_keeps_the_session` (403, `/v1/auth/me` still 200), `test_repeated_wrong_passwords_are_rate_limited` (429), `test_demo_account_cannot_be_deleted` (403 `demo_protected`), `test_the_email_can_register_again`, `test_request_and_audit_rows_no_longer_name_the_user` (`request_logs.user_id` and `audit_events.actor_user_id` are null for them).
- [ ] **Step 2: Run** them. Expected: FAIL (404, route missing).
- [ ] **Step 3: Implement.** Route: refuse demo users; check the login rate limiter; verify the password (`verify_password`), recording a failure and raising `ForbiddenError` (403, not 401, so the web app does not treat it as a lost session). `delete_account`: `delete_workspace` for each owned workspace, null the two user id columns, delete the user (sessions, chats and feedback cascade). The route clears `request.state.user_id` so its own telemetry row does not name the deleted user, and deletes the cookie.
- [ ] **Step 4: Run** `apps/api/tests/auth` and `apps/api/tests/isolation`, then `uv run provenance openapi` and `cd apps/web && npm run api:types`. Expected: PASS and an updated contract.
- [ ] **Step 5: Commit** `feat(api): delete an account after re-checking the password`.

### Task 4: The three controls in the web app

**Files:**
- Modify: `apps/web/src/lib/chat.ts`, `apps/web/src/lib/workspaces.ts`, `apps/web/src/lib/session.ts`, `apps/web/src/app/w/[workspaceId]/chat/chat-view.tsx`, `apps/web/src/app/w/[workspaceId]/settings/workspace-settings.tsx`, `apps/web/src/app/account/account-settings.tsx`
- Test: the existing `chat.test.tsx`, `settings.test.tsx`, `account.test.tsx`

**Interfaces:**
- Produces: `useDeleteConversation(workspaceId)`, `useDeleteWorkspace(id)`, `useDeleteAccount()`, each a TanStack mutation.

- [ ] **Step 1: Write the failing tests:**
  - Chat: each past conversation has a button named `Delete conversation <title>`; confirming sends the DELETE and removes it from the list; deleting the open one goes to the workspace's chat page.
  - Settings: a "Delete workspace" section; the confirm button stays disabled until the workspace's exact name is typed; success goes to `/workspaces`.
  - Account: a "Delete account" section that asks for the password; a 403 shows "That password is not correct." and keeps the user signed in; success goes to `/`.
  - Demo user: the workspace and account sections say the shared demo cannot be deleted and offer no button.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** with the existing `Dialog`, `Button` (`dark` and `outline` variants) and `useOnline` (disabled while offline). Every dialog says "This cannot be undone." and lists what goes. The account section carries one line: "Timing records without your content, and the database's short restore history, remain for a while."
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm test && npm run knip && npm run build`. Expected: clean.
- [ ] **Step 5: Commit** `feat(web): delete a chat, a workspace or an account`.

### Task 5: Walk the whole flow, document, open the PR

**Files:**
- Create: `docs/data-handling.md`
- Modify: `docs/threat-model.md`, `docs/progress.md`, `README.md` (one link)

- [ ] **Step 1: Walk it on the local Docker stack** (rebuilt from this branch), with a throwaway test account on `127.0.0.1`: register, create a research workspace, upload one of the demo research papers, wait for "Indexed", ask two questions, open a citation, delete a chat, delete the document, delete the workspace, delete the account, then confirm in the database and Qdrant that nothing of theirs is left. Record what happened, including anything that was slow or awkward.
- [ ] **Step 2: Write `docs/data-handling.md`:** what is stored, who can read it (the site owner included), what goes to Groq, what each delete removes and what stays.
- [ ] **Step 3: Add the threat-model row** ("a deleted account's data stays readable": control and test files) and a progress section.
- [ ] **Step 4: Run** `uv run pytest -q`, the Python lint set and `npm run e2e` against the e2e stack. Expected: all pass.
- [ ] **Step 5: Commit** `docs: data handling and deletion`, open the PR against `main`.
