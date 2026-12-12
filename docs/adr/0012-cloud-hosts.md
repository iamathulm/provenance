# ADR-0012: Azure Container Apps, Vercel, Neon and Qdrant Cloud

- **Status:** Accepted
- **Date:** 2026-12-12 (records a decision made on 2026-12-02)

## Context

The live demo must cost nothing and ask for no payment card. The API loads its embedding and reranker models in process and needs about 1.1 GB of memory. The plan first put it on Hugging Face Spaces.

## Decision

| Piece | Host |
|---|---|
| Website and `/api` proxy | Vercel Hobby |
| API and ingestion worker, one process | Azure Container Apps under Azure for Students, 1 vCPU / 2 GiB, 0 to 1 replicas |
| Database, including stored files | Neon |
| Vectors | Qdrant Cloud |
| Images | GitHub Container Registry |

Region `koreacentral`: Azure for Students allows only a few, and Groq refuses requests from Hong Kong.

## Alternatives considered

- **Hugging Face Spaces:** Docker Spaces now require a paid plan.
- **Render or Koyeb:** their free containers have 512 MB, too little for the models.
- **A separate worker app:** a second replica's worth of the free grant for a queue that is almost always empty.

## Consequences

- The API sleeps after 5 idle minutes and takes 12–30 s to wake; a warm-up workflow covers demos.
- About 50 active hours a month are free; beyond that the student credit pays, and it expires after a year.
- Limits and idle rules for each host are in [budget.md](../budget.md); the steps are in [deploy.md](../deploy.md).
