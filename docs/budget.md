# Free-tier budget (NFR-10)

Every external service is used within a free allowance that needs no payment card. The cloud
hosts were checked on 2026-12-02 against each provider's own pages (linked below); the measured use
from the live demo is added once it has run for a week.

## Groq (LLM)

- **Verified:** 2026-11-27, from console.groq.com/docs/rate-limits and /docs/your-data.
- **Plan:** free, with no card required. The key comes from console.groq.com/keys and goes in `.env` as `GROQ_API_KEY`.

**Models used:**

| Model | Role | RPM | RPD | TPM | TPD |
|---|---|---|---|---|---|
| `qwen/qwen3.8-27b` | answers (no reasoning tokens) | 30 | 1K | 8K | 200K |
| `openai/gpt-oss-120b` | answer fallback | 30 | 1K | 8K | 200K |
| `openai/gpt-oss-20b` | text-to-SQL | 30 | 1K | 8K | 200K |

**Per-answer cost:**
- At most about 3.2K tokens: ≤ 2.4K context, ~350 prompt and ≤ 450 output.
- A table answer adds one SQL call of about 0.8K tokens.

**Throughput ceilings:**
- About 2 answers per minute per model, or about 4 per minute with the fallback.
- About 60 answers per day per model is the daily token ceiling (200K TPD ÷ 3.2K).

**When the quota runs out:**
- The client-side limiter queues a call for up to 8 s, then returns `llm_rate_limited` ("wait about a minute").
- A server 429 moves the call to the next model.
- Nothing is invented.

**Data:**
- Inference inputs and outputs are not retained by default.
- They may be logged for up to 30 days for reliability or abuse investigation. You can opt out of this in Data Controls.
- Questions are PII-redacted before they are sent.

**Without a key:** search, tables and documents work. Chat explains how to add a key.

## Local components (no quota)

These run on the CPU and are cached in `.cache/`. P7 bakes them into the Docker image.

| Component | Size | Purpose |
|---|---|---|
| FastEmbed `BAAI/bge-small-en-v1.5` | ~65 MB | dense embeddings |
| FastEmbed `Qdrant/bm25` | small | sparse BM25 |
| FlashRank `ms-marco-MiniLM-L-12-v2` | ~33 MB | reranking, citation support |

## Gemini (evaluation judge only)

- **Verified:** 2026-11-28 (ai.google.dev pricing and rate-limit pages).
- **Plan:** free tier, no card. The key comes from aistudio.google.com/apikey and goes in `.env` as `GEMINI_API_KEY`.
- **Model:** `gemini-3.5-flash-lite`, called through the OpenAI-compatible endpoint `https://generativelanguage.googleapis.com/v1beta/openai/`.
- **Use:** RAGAS faithfulness and answer relevancy in `provenance eval --suite answers`. **The app never calls Gemini.**
- **Limits:** per project, shown in AI Studio. Judge calls are cached in `.cache/ragas`, so reruns cost nothing.
- **Data:** the free tier lists inputs as *used to improve Google's products*. The judge only sees the synthetic Kestrel Ridge corpus, the CC-BY/CC0 papers and the golden questions, never user data.
- **Without a key:** the judge falls back to `openai/gpt-oss-20b` on Groq (its own 8K TPM / 200K TPD pool). `--no-judge` skips judging entirely.

## Cloud hosting (P8)

Checked on 2026-12-02. The plan first put the API on Hugging Face Spaces, but Hugging Face now
says Docker and Gradio Spaces "require a paid plan to create" (PRO, $9/month), so the API moved to
Azure Container Apps under Azure for Students. Free no-card hosts that run Docker (Render, Koyeb)
offer 512 MB of memory; the API needs about 1.1 GB with its models loaded.

| Service | Role | Free allowance | Card | Idle and expiry rules | When exceeded |
|---|---|---|---|---|---|
| [Azure for Students](https://azure.microsoft.com/en-us/free/students/) + [Container Apps](https://azure.microsoft.com/en-us/pricing/details/container-apps/) | API and worker (`provenance cloud`), 1 vCPU / 2 GiB, min 0 / max 1 replicas | $100 credit for 12 months (school email). Container Apps: 180,000 vCPU-s, 360,000 GiB-s and 2M requests per subscription per month always free; [no charge at zero replicas](https://azure.microsoft.com/en-us/pricing/details/container-apps/). At 1 vCPU / 2 GiB the grant covers about 50 active hours a month; beyond that the credit pays | No | Scales to zero 300 s after the last request; the next request wakes it (12–30 s measured, shown as "Starting the demo server…"). Each wake costs about 7 minutes of active time (the cold start plus the 300 s cool-down), so the 6-hourly check uses about 14 of the roughly 50 free hours a month; the demo tidy-up adds negligible time. Credit expires after 12 months; renew yearly while a student | Azure emails first; without a move to pay-as-you-go the subscription is disabled, never charged |
| [Neon](https://neon.com/docs/introduction/plans) | Postgres | 1 GB per project, 100 CU-hours per month, 5 GB transfer | No | Compute suspends after 5 minutes idle and resumes on the next query | Writes that grow storage fail; compute pauses until next month |
| [Qdrant Cloud](https://qdrant.tech/documentation/cloud/create-cluster/) | Vectors | 1 node: 0.5 vCPU, 1 GB RAM, 4 GB disk | No | Suspended after 1 week idle, deleted after 4 weeks; the 6-hourly smoke run keeps it active | Upgrade or recreate (docs/deploy.md) |
| [Vercel Hobby](https://vercel.com/docs/limits) | Website and `/api` proxy | Hobby plan (non-commercial) | No | None | External rewrite proxy times out at 120 s (an answer streams in well under that) |
| GitHub (GHCR, Actions) | Images, CI/CD, 6-hourly smoke | Public packages and public-repo Actions minutes are free | No | None | None for a public repository |

**Data in the cloud:** the synthetic company corpus, the CC BY research papers, and whatever
reviewers upload to the shared demo account (the upload dialog warns that it is shared). Telemetry
holds IDs, timings and outcomes, never question or document text.
