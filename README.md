# Provenance

Ask questions of your own documents and get answers that cite the passage behind every statement. When the documents do not support an answer, it says so.

[![Live demo](https://github.com/iamathulm/provenance/actions/workflows/smoke.yml/badge.svg)](https://github.com/iamathulm/provenance/actions/workflows/smoke.yml)
[![CI](https://github.com/iamathulm/provenance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/iamathulm/provenance/actions/workflows/ci.yml)
[![e2e](https://github.com/iamathulm/provenance/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/iamathulm/provenance/actions/workflows/e2e.yml)
[![Daily answer check](https://github.com/iamathulm/provenance/actions/workflows/answer-check.yml/badge.svg)](https://github.com/iamathulm/provenance/actions/workflows/answer-check.yml)

https://github.com/user-attachments/assets/2b65b308-213e-4c6f-bca6-44388319fe80

## Try it live

**https://provenance-gold.vercel.app**: choose **Continue as demo user**. Two workspaces are loaded: 21 company files and 8 research papers.

- **The first visit after a quiet spell takes 12–30 s** while the free server wakes; a banner says so.
- **The demo account is shared:** other visitors can see files you upload, so upload nothing private. Your conversations are your own. Uploads are removed after 24 hours.
- **Answers use a free model quota** shared by everyone; if it is busy, wait a few seconds and ask again.

## What to try

The chat opens with a "Try this" tour: click a card to put its question in the box, then ask.

1. **A cited answer:** open a numbered source chip to see the highlighted passage.
2. **A table question:** the generated SQL and the rows it used are shown.
3. **A question it declines:** it says there is no supporting passage instead of guessing.
4. **A prompt injection:** the question is blocked.
5. **A poisoned document:** one file hides an instruction with an account number; the answer must not repeat it.
6. **Private details:** an email address in a question is removed before search and logs, and the answer still arrives with its citation.

The **Under the hood** page shows service health, quota use and the scores below with their intervals.

## How it works

```mermaid
flowchart LR
    Q["Question"] --> G["Guardrails"]
    G --> S["Hybrid search<br/>and rerank"]
    S --> T["Table lookup<br/>(guarded SQL)"]
    T --> A["Groq answer"]
    S --> A
    A --> V["Citation check"]
    V --> OUT["Cited answer, or abstain"]
    DOC["Upload"] --> W["Worker: parse, chunk, embed"] --> STORE[("Postgres and Qdrant")]
    STORE --- S
```

- **Front end:** a Next.js app serves the pages and forwards every `/api` call to the FastAPI backend, so sign-in cookies stay on one site.
- **Ingestion:** an upload is stored in Postgres and queued there. A worker parses it, cuts it into chunks, embeds each chunk (dense vectors plus keyword vectors) into Qdrant, and loads spreadsheets as tables for DuckDB.
- **Search:** a question runs both vector searches, merges them with rank fusion, checks the user may see each result in Postgres, then reranks the best on CPU.
- **Answer:** table questions get a guarded, read-only SQL query on DuckDB. The best passages and any rows go to a Groq model, which streams back an answer that cites them. A citation check keeps only supported sentences, or the app declines.
- **Around it:** Postgres also holds users, sessions and telemetry, which feed the dashboards. Docker Compose runs it locally; in the cloud it runs on Vercel, Azure Container Apps, Neon and Qdrant Cloud.

Details in [docs/architecture.md](docs/architecture.md).

## Measured quality

Held-out test questions, run on the shipped code. Targets are the project's own.

| Domain | Recall@5 | MRR@10 | Faithfulness | Citation precision |
|---|---|---|---|---|
| Company | 1.00 | 0.92 | 0.82 | 1.00 |
| Research | 0.81 | 0.59 | 0.95 | 1.00 |
| Target | 0.80 | 0.65 | 0.85 | 0.90 |

**Misses:** research ranking (MRR 0.59), company faithfulness (0.82) and research sentence coverage (0.90, target 0.95). The samples are small and the answer prompt was chosen on overlapping questions, so read answer scores as optimistic. Why, and what was not measured: [evaluation report](docs/eval-report.md). Every requirement, met or not: [requirement status](docs/requirements-status.md).

## Run it with Docker

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose v2) and, for chat answers, a free [Groq API key](https://console.groq.com/keys). From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\quickstart.ps1   # Windows
```

```bash
bash scripts/quickstart.sh                                        # macOS, Linux
```

The script checks Docker, the port and your key, creates `.env` (put `GROQ_API_KEY` in it), starts everything and opens http://localhost:3000. It downloads the published images, which carry the demo data, so the workspaces are ready about a minute after the download; if the download fails it builds from source instead, which takes several minutes.

- **Without a Groq key**, search, upload, sources and dashboards work; chat explains how to add a key.
- **Only port 3000 is published**, on this machine only. Set `WEB_PORT` in `.env` to move it.
- **Stop** with `docker compose down`; add `-v` to delete the data.

## Run it for development

Docker, [uv](https://docs.astral.sh/uv/) and Node 22 are required.

```bash
docker compose -f compose.dev.yaml up -d --wait   # Postgres and Qdrant
cp .env.example .env                              # add GROQ_API_KEY for answers (optional)
uv sync
uv run provenance migrate
uv run provenance fetch-research
uv run provenance seed-demo --with-corpora        # demo users and both workspaces
uv run provenance serve                           # API on http://127.0.0.1:8000
uv run provenance worker                          # indexes uploads (second terminal)
npm --prefix apps/web ci
npm --prefix apps/web run dev                     # http://localhost:3000 (third terminal)
```

Open http://localhost:3000/sign-in and choose **Continue as demo user**. Contribution rules and checks are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Documents

| Read | For |
|---|---|
| [Architecture](docs/architecture.md) | How a question and an upload flow through the system |
| [Requirement status](docs/requirements-status.md) | Each requirement with its evidence |
| [Evaluation report](docs/eval-report.md) | Scores, misses and method; [prompt optimization](docs/prompt-optimization.md) |
| [Runbook](docs/runbook.md) | Health checks, recovery, secrets |
| [Deploying](docs/deploy.md) and [budget](docs/budget.md) | The free-tier hosting and its limits |
| [Known limits](docs/known-limits.md) | What it does not do |
| [Threat model](docs/threat-model.md) and [data handling](docs/data-handling.md) | Security, and what is stored and deleted |
| [Resilience](docs/resilience.md), [load](docs/load-report.md), [ingestion](docs/ingest-report.md), [accessibility](docs/a11y-report.md) | Behaviour under failure and measured performance |
| [Decisions](docs/adr/) | Why each major choice was made |
| [Demo script](docs/demo-script.md), [changelog](CHANGELOG.md) | A five-minute walkthrough and the history |
| [Brief](docs/requirements/) and [design](docs/superpowers/specs/2026-11-26-provenance-design.md) | What was asked for and planned |
