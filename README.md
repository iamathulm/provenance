# Provenance

Grounded, cited answers over private document workspaces — a production-style RAG capstone.

> 🚧 Under active construction. Design: [`docs/superpowers/specs`](docs/superpowers/specs/2026-11-26-provenance-design.md) · Requirements: [`docs/requirements`](docs/requirements/) · Progress: [`docs/progress.md`](docs/progress.md)

## Run it locally (development)

The full one-command Docker setup arrives in P7. Until then, run the pieces yourself (Windows, macOS or Linux; Docker, uv and Node 22 required):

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
