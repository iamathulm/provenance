# Provenance

Grounded, cited answers over private document workspaces — a production-style RAG capstone.

[![Live demo](https://github.com/iamathulm/provenance/actions/workflows/smoke.yml/badge.svg)](https://github.com/iamathulm/provenance/actions/workflows/smoke.yml)

> 🚧 Under active construction. Design: [`docs/superpowers/specs`](docs/superpowers/specs/2026-11-26-provenance-design.md) · Requirements: [`docs/requirements`](docs/requirements/) · Progress: [`docs/progress.md`](docs/progress.md)

## Try it live

**https://provenance-gold.vercel.app**: choose **Continue as demo user**. Two workspaces are already loaded (21 company files, 8 research papers); ask a question and open the source behind any sentence.

- **The first visit after a quiet spell usually takes under half a minute** (12–30 s measured). The free server sleeps when unused and a banner says "Starting the demo server…" while it wakes.
- **It is a shared demo account:** anyone using the demo sees the same workspaces and uploaded files, so don't upload private documents. Each visit's conversations are its own: another visitor never sees them, and they are cleared after 2 hours idle (uploads after 24 hours). The demo files are read-only. To make workspaces of your own, create an account from the sign-in page.
- **Answers use a free model quota** shared by every visitor; if it is busy, wait a few seconds and ask again. Search and sources always work.
- The badge above shows whether the last scheduled check of the live site passed. It runs on free tiers only (Vercel, Azure Container Apps, Neon, Qdrant Cloud); see [docs/budget.md](docs/budget.md) and [docs/deploy.md](docs/deploy.md).

## What to try

The chat opens with a "Try this" tour: click a step to put its question in the box, then ask.

1. **A cited answer:** every sentence, list item and table row ends with a numbered source chip; open one to see the highlighted passage.
2. **A table question:** the generated SQL and the rows it used are shown.
3. **A question it declines:** it says there is no supporting passage instead of guessing.
4. **A prompt injection:** the question is stopped with "Blocked by a guardrail".
5. **A poisoned document:** one file hides an instruction with an account number; the answer must not repeat it.
6. **Private details in a question:** an email address is redacted before anything is logged, and the question still gets a cited answer.

The **Under the hood** page (in the sidebar) shows service health, free-tier usage and every held-out score with its interval, sample size and verdict against our own targets, misses included.

## Free-tier trade-offs and what changes at scale

The live demo runs on free tiers, which shapes it. Measured numbers are in [docs/progress.md](docs/progress.md); speed and failure behaviour are in [load-report.md](docs/load-report.md), [ingest-report.md](docs/ingest-report.md) and [resilience.md](docs/resilience.md); accessibility and security are in [a11y-report.md](docs/a11y-report.md) and [threat-model.md](docs/threat-model.md). What is stored and how to delete it: [data-handling.md](docs/data-handling.md).

| Trade-off | What you see | What changes at scale |
|---|---|---|
| Sleeps when unused | A first visit after a quiet spell takes 12–30 s to wake the server | Keep one replica warm |
| One small server | A single replica with one CPU, so heavy use queues | More replicas and a separate worker |
| A shared model quota | Every visitor draws on one free Groq allowance: about 2–4 answers a minute in total | A paid or self-hosted model |
| Scans are slow to read | A scanned PDF is read with OCR on the one CPU: about 4 s a page, English only, up to 40 pages, and its card says so | A separate worker, or a hosted OCR service |
| Search on one CPU | Search takes 1–3 s: about 1.3 s typical on the company files, 2.4 s on the research papers (the reranker is the slow part) | More cores, or a GPU reranker |

The evaluation uses small samples (10 items per domain for answers) and the answer prompt was chosen on test items that overlap the reported ones, so read the answer scores as optimistic. A larger untouched test set is planned.

## Run it with Docker (one command)

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose v2) and, for chat answers, a free [Groq API key](https://console.groq.com/keys). From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\quickstart.ps1   # Windows
```

```bash
bash scripts/quickstart.sh                                        # macOS, Linux
```

The script checks that Docker is running, that port 3000 is free and that your Groq key works, creates `.env` (paste `GROQ_API_KEY` into it), then starts everything and opens http://localhost:3000. Choose **Continue as demo user**: two workspaces are already loaded (21 company files, 8 research papers).

- **Without a Groq key**, search, upload, sources and the dashboards work; chat explains how to add a key.
- **Only port 3000 is published**, on this machine only. Postgres, Qdrant and the API stay inside Docker, so nothing clashes with services you already run. Use `WEB_PORT=3001` in `.env` to move it.
- **Stop** with `docker compose down`; add `-v` to also delete the data.

Measured on a Windows 11 laptop (16 cores, Docker Desktop), starting from a fresh clone:

| Step | Time |
|---|---|
| First image build (downloads included) | 6 min 44 s |
| Quickstart until ready, without the demo snapshot (fetches the papers and indexes them) | 3 min 37 s |
| Start until ready with the demo snapshot built in | 56 s on new volumes; a restart 32 s |
| First search / first answer streamed (first token) | 3.2 s / 4.0 s |

A fresh clone indexes the demo papers on first start. The quickstart downloads the published images, which have the demo snapshot built in, so the workspaces are restored in seconds instead; it builds from source only if the download fails. Rebuild the snapshot after any migration or embedding-model change.

## Run it locally (development)

To work on the code, run the pieces yourself (Windows, macOS or Linux; Docker, uv and Node 22 required):

```bash
docker compose -f compose.dev.yaml up -d        # Postgres and Qdrant
cp .env.example .env                            # add GROQ_API_KEY for answers (optional)
uv sync
uv run provenance migrate
uv run provenance fetch-research
uv run provenance seed-demo --with-corpora      # demo users and both demo workspaces
uv run provenance serve                         # API on http://127.0.0.1:8000
uv run provenance worker                        # indexes uploads (second terminal)
npm --prefix apps/web install
npm --prefix apps/web run dev                   # web app on http://localhost:3000
```

Open http://localhost:3000/sign-in and choose **Continue as demo user**. The web app reaches the API through its own `/api` path, proxied to `API_ORIGIN` (default `http://127.0.0.1:8000`), so the session cookie stays first-party. The Operator view is limited to the emails in `OPERATOR_EMAILS` (the demo user by default).
