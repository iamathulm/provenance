# Data handling

What the service keeps about you, who can read it, and what deleting removes.

## What is stored

| Data | Where | As |
|---|---|---|
| Email and display name | Postgres | Plain text |
| Password | Postgres | argon2id hash; the password itself is never stored |
| Session | Postgres and a cookie | The database holds a hash of the token. Sessions end after 12 hours, or 2 hours idle |
| Uploaded files, their passages and tables | Postgres | Original bytes and extracted text |
| Search vectors | Qdrant | Numbers derived from the passages, with internal ids; no text |
| Questions | Postgres | Personal data (email, phone, card and similar patterns) is redacted before saving |
| Answers, citations and ratings | Postgres | As written. A cached copy of an answer is reused for up to 24 hours |
| Timing and status records | Postgres | Route, duration, outcome, model and token counts, with internal ids. No question, document or answer text |

## Who can read it

- **You**, through the app. Another signed-in user cannot reach your workspaces; every route is tested against foreign ids.
- **Whoever runs the site** can read the database, including your files and answers. Files are not encrypted with a key only you hold. Do not upload anything you would not show the operator.
- **The shared demo account** is one account for every visitor. Its documents are visible to all of them; chats are private to the browser session that started them.

## What leaves the service

Answering a question sends the redacted question, recent turns of that chat and the retrieved passages to Groq. Groq does not retain them by default; it may log them for up to 30 days for reliability or abuse investigation (see [budget.md](budget.md)). Search, upload and indexing call no outside model. A scanned PDF is read with OCR on the server itself: the file is copied to a temporary folder for the reading and the copy is removed afterwards, whether the reading succeeded or not.

## Deleting

All three are permanent. There is no undo and no recycle bin.

| You delete | Where | Removed |
|---|---|---|
| A document | Documents page | Hidden from search at once; a background job then removes the file, passages, tables and vectors |
| A conversation | The bin button beside the conversation picker | Its questions, answers and ratings, and the cached copies of its answers |
| A workspace | Settings, after typing its name | Every document, file, table, conversation and cached answer, at once. A background job removes the vectors |
| Your account | Account, after entering your password | Your account, sessions and every workspace as above. The email can be registered again |

The demo account cannot delete workspaces or itself. A demo visitor can delete their own conversations.

## What stays after deletion

- Timing and status records, no longer linked to your account. They hold no content.
- Audit entries saying that something was uploaded or deleted, with filenames removed when its workspace or account is deleted. Deleting only a document keeps its filename in that trail until then.
- The database provider's short restore history, until it ages out.
- Anything Groq holds under its own retention.
- Server logs on the hosting provider, which carry no question, document or answer text. A database error is logged with its statement and the constraint it broke, never the values.

## Checks

`apps/api/tests/conversations/test_delete_conversation.py`, `apps/api/tests/workspaces/test_delete_workspace.py`, `apps/api/tests/auth/test_delete_account.py`, `apps/api/tests/db/test_error_values.py` and `apps/api/tests/observability/test_no_content_in_logs.py`.
