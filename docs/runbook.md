# Runbook

Keeping Provenance running and getting it back. The live demo's hosting, secrets and cloud failures are in [deploy.md](deploy.md); what happens when a dependency breaks is in [resilience.md](resilience.md).

## Is it healthy?

| Where | Local | Live |
|---|---|---|
| Ready to serve | `curl http://localhost:3000/api/readyz` | `curl https://provenance-gold.vercel.app/api/readyz` |
| Services and queue | "Under the hood" page, signed in as the demo user | the same page on the live site |
| Scheduled check | – | Actions → **live demo** (every 6 hours, search) and **daily answer check** (one real question) |
| Logs | `docker compose logs --since 15m api worker` | the Azure log stream ([deploy.md](deploy.md#before-a-demo-warm-the-server)) |

In PowerShell, type `curl.exe`. `{"status":"ready"}` is healthy; anything else names what it is waiting for. Each log line carries a correlation id that also appears in error messages, so search the logs for the id a user reports.

## Start, stop, reset

```
docker compose up -d --wait
docker compose ps
docker compose down
```

`docker compose down -v` also deletes every local document, account and chat. The next start restores the demo data.

## Recovery

**A document shows "Failed".** Open it and choose **Retry**, which queues the failed version again. If it fails again, the message on the document says what is wrong with the file.

**Re-index.** For one document, upload a new version. For a whole workspace, change its profile in workspace settings, which queues every document again.

**The worker stopped.** `docker compose restart worker`. A job it was holding is picked up again when its lease expires, without duplicate passages.

**Start again from the demo data.** `docker compose down -v`, then `docker compose up -d --wait`. The `bootstrap` service restores the snapshot, only ever into a database with no users:

```
docker compose logs bootstrap
```

It prints `bootstrap: demo snapshot restored`, or says why it seeded from the corpora instead (a snapshot built for another migration or other models is refused).

**Rebuild the snapshot** (after changing parsing, chunking or models; the `cd` workflow does this itself for published images). The export takes **every table and every vector in the collection**, so both must start empty, and the database must never be one that holds real users. These commands drop and recreate only the scratch database and collection:

```
docker compose -f compose.dev.yaml up -d --wait
docker compose -f compose.dev.yaml exec postgres dropdb -U provenance --if-exists snapshot_src
docker compose -f compose.dev.yaml exec postgres createdb -U provenance snapshot_src
curl -X DELETE http://127.0.0.1:6333/collections/snapshot_build
```

In PowerShell (with `curl.exe` above):

```powershell
$env:DATABASE_URL = "postgresql+psycopg://provenance:provenance@127.0.0.1:5432/snapshot_src?connect_timeout=5"; $env:QDRANT_COLLECTION = "snapshot_build"
```

In bash, `export` the same two variables. Then:

```
uv run provenance migrate
uv run provenance seed-demo --with-corpora
uv run provenance snapshot-export
docker compose build
```

Unset the two variables afterwards (`Remove-Item Env:DATABASE_URL, Env:QDRANT_COLLECTION`, or `unset`).

**Rotate a secret.** Locally, change it in `.env` and run `docker compose up -d`. A new `SESSION_SECRET` breaks file links already handed out, not sign-ins. For the live demo, see [deploy.md](deploy.md#when-something-goes-wrong).

**Out of model quota.** Answers return "wait about a minute"; search, documents and tables keep working. The daily limit resets on Groq's side; "Under the hood" shows how much is used.

**Daily answer check failed.** Its log says why. *Answered by the backup model* means the main model's quota was busy or it is failing: run the workflow again, and if it fails again look at the model errors on "Under the hood" and at Groq's model list. A retired model is replaced in `answer_models` (`apps/api/src/provenance/core/config.py`), then evaluated and deployed.

## Usage alerts

None are configured. For Azure, which hosts the live API, the owner can add one: Azure portal → **Cost Management** → **Budgets** → **Add**, with a small monthly amount and email alerts at 50% and 90%. It only warns, covers Azure alone, and was not set up or checked as part of this version.
