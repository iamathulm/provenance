# P7a: Packaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A reviewer clones the repo, runs one quickstart command, and has the full stack (web, api, worker, Postgres, Qdrant) usable in about 30 s after the images are pulled. The demo workspaces are restored from a snapshot, and only port 3000 is exposed.

**Architecture:**
- One API image runs three roles: `bootstrap` (migrate plus demo snapshot restore, run once), `serve` and `worker`.
- The demo snapshot is built once, outside Docker, from a seeded and indexed database. It holds a binary `COPY` per table plus a Qdrant collection snapshot, and is baked into the API image.
- The web image is Next's standalone output, with the `/api` rewrite pointed at the `api` service at build time.
- Phase order (agreed 2026-11-30): P7a packaging, P8 cloud deploy, frontend polish, P7b quality gates (Playwright, axe, failure injection, load and ingest reports, threat model; against this stack and the live link), P9 docs and video.

**Tech Stack:**
- Docker multi-stage builds: `python:3.12-slim-bookworm` + uv, and `node:22-alpine`.
- Docker Compose v2 (`--wait`, `service_completed_successfully`).
- psycopg `COPY`, the Qdrant snapshot HTTP API.
- GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-26-provenance-design.md` (Phases → P7; Reviewer experience; Speed + reviewer-experience rules v4). Carry-overs in `docs/progress.md`: "P7 should warm both at startup", "Worker card … P7 should add [a heartbeat]".

## Global Constraints

- Local footprint ≤ 5 GB, gated in CI. Images: api about 1.2 GB (models baked in), web ≤ 250 MB. Report the measured sizes honestly; the CI gate is the 5 GB total.
- Only port 3000 is published to the host, bound to `127.0.0.1`. Postgres, Qdrant and the API stay on the internal compose network.
- The app must boot and work without a Groq key: ingestion and search work, and chat shows the existing "Add GROQ_API_KEY" notice.
- Images run as a non-root user. Python deps come from `uv sync --frozen`. Models are baked in, so no model download at runtime.
- No secrets in images, logs or `.env.example`. The quickstart may write a generated `SESSION_SECRET` into the reviewer's own `.env`.
- The snapshot holds only the synthetic company corpus and the CC BY research papers (the manifest records licenses). No other data.
- Timings in docs are measured, never guessed: image pull time, time to ready, first answer.
- Never use stdin-reading commands in scripts. `@google/design.md lint` needs `< /dev/null`.
- Run commands from the repo root (`.env` resolves relative to the working directory). Local DB URLs use `127.0.0.1`, not `localhost`.

## Review Focus

1. **Second `docker compose up` on an existing volume:** bootstrap must not restore again or duplicate demo data. Restore runs only when the `users` table is empty. Test in Task 3.
2. **Snapshot built at an older migration head:** restore refuses with "demo snapshot is from migration X, database is at Y; rebuild it (make snapshot)", and bootstrap falls back to the slow seed path instead of crashing. Test in Task 3.
3. **Crash halfway through a restore:** Qdrant is restored first and all Postgres tables in one transaction. A half restore therefore leaves `users` empty, and the next boot retries cleanly. Test in Task 3.
4. **Windows clone with CRLF shell scripts:** `.gitattributes` forces `*.sh` and the Docker entry files to LF, so containers never see `\r`. Checked in Task 4 (`git ls-files --eol`).
5. **Port 3000 busy, or Docker not running:** the quickstart stops before `compose up` with the exact fix printed. Checked in Task 7 by running it with port 3000 held.

---

### Task 1: Model warm-up at startup and `/readyz`

**Files:**
- Create: `apps/api/src/provenance/retrieval/warmup.py`
- Modify: `apps/api/src/provenance/api/app.py` (lifespan + route)
- Test: `apps/api/tests/test_readiness.py`

**Interfaces:**
- Produces:
  - `warm_models(embedder: Embedder, reranker: Reranker) -> None`, which calls `embed_query_dense("warm up")`, `embed_query_sparse("warm up")` and `reranker.score("warm up", ["warm up"])`.
  - `app.state.models_ready: asyncio.Event`.
  - `GET /readyz` returns 200 `{"status": "ready"}` when the DB answers `SELECT 1`, Qdrant answers `get_collections` and the models are ready. Otherwise it returns 503 `{"status": "starting" | "unavailable", "waiting_for": [...]}`, where the list holds any of `"database"`, `"vector_store"` and `"models"`.
  - Later tasks use `/readyz` for the compose API healthcheck.

- [ ] **Step 1: Write the failing tests**

```python
def test_warm_models_touches_each_model_once():
    embedder, reranker = CountingEmbedder(), CountingReranker()
    warm_models(embedder, reranker)
    assert (embedder.dense, embedder.sparse, reranker.calls) == (1, 1, 1)


async def test_readyz_waits_for_models(app, client):
    app.state.models_ready.clear()
    response = await client.get("/readyz")
    assert response.status_code == 503
    assert response.json() == {"status": "starting", "waiting_for": ["models"]}


async def test_readyz_ready_when_everything_answers(app, client):
    app.state.models_ready.set()
    response = await client.get("/readyz")
    assert (response.status_code, response.json()) == (200, {"status": "ready"})
```

- [ ] **Step 2: Run** `uv run pytest apps/api/tests/test_readiness.py -v`. Expect FAIL (import error).
- [ ] **Step 3: Implement.**
  - The lifespan creates `models_ready`, then starts `asyncio.create_task(asyncio.to_thread(warm_models, …))`, which sets the event when it finishes. A warm-up failure logs `model_warmup_failed` with the error class and leaves the event unset.
  - The task is cancelled on shutdown.
  - Tests that build the app with fakes keep working, since warm-up only calls the protocol methods.
  - `/readyz` is added to `_UNLOGGED_PATHS`.
- [ ] **Step 4: Run** the new tests plus `uv run pytest apps/api/tests/test_health.py`. Expect PASS.
- [ ] **Step 5: Commit** `feat(api): warm the embedding and reranker models at startup, add /readyz`.

### Task 2: Worker heartbeat

**Files:**
- Create: `apps/api/src/provenance/ingest/heartbeat.py`, migration `apps/api/migrations/versions/0009_worker_heartbeats.py`
- Modify:
  - `ingest/models.py` (model `WorkerHeartbeat`)
  - `ingest/worker.py` (`run` beats)
  - `analytics/service.py` and `analytics/schemas.py` (`WorkerHealth`)
  - `cli.py` (`worker-health`)
  - `apps/web/src/app/operator/operator-view.tsx`
  - OpenAPI artifacts (`provenance openapi`, `npm run api:types`)
- Test: `apps/api/tests/ingest/test_heartbeat.py`, `apps/api/tests/analytics/test_analytics_api.py`, `apps/api/tests/test_cli.py`, `apps/web/src/app/operator/*.test.tsx`

**Interfaces:**
- Produces:
  - The `worker_heartbeats(worker_id text pk, started_at timestamptz, beat_at timestamptz)` table.
  - `async beat(db: AsyncSession, worker_id: str) -> None` (an upsert).
  - `async live_workers(db: AsyncSession, within_s: int = 30) -> int`.
  - `Worker.run` beats on start, then at most every `heartbeat_interval_s: float = 10.0` (a new `Worker.__init__` keyword).
  - `WorkerHealth` gains `live_workers: int` and `last_beat_at: datetime | None`.
  - `provenance worker-health` exits 0 when `live_workers >= 1`, and 1 otherwise.

- [ ] **Step 1: Write the failing tests**

```python
async def test_running_worker_beats_and_counts_as_live(app):
    session_factory = app.state.session_factory
    stop = asyncio.Event()
    worker = Worker(session_factory, {}, "w-1", poll_interval_s=0.01, heartbeat_interval_s=0.01)
    task = asyncio.create_task(worker.run(stop))
    await asyncio.sleep(0.1)
    stop.set()
    await task
    async with session_factory() as db:
        assert await live_workers(db) == 1


async def test_stale_heartbeat_is_not_live(db):
    db.add(WorkerHeartbeat(worker_id="old", started_at=AGO_2M, beat_at=AGO_2M))
    await db.commit()
    assert await live_workers(db) == 0


async def test_operator_overview_reports_live_workers(operator_client):  # analytics suite
    body = (await operator_client.get("/v1/operator/overview")).json()
    assert body["services"]["worker"]["live_workers"] == 0
    assert "last_beat_at" in body["services"]["worker"]


def test_worker_health_exits_1_without_a_live_worker():  # test_cli.py
    assert main(["worker-health"]) == 1
```

  Web: the operator worker card renders "Healthy" when `live_workers > 0`, and "Not running" plus the last-beat time otherwise. Replace the "never Healthy" comment.
- [ ] **Step 2: Run** `uv run pytest apps/api/tests/ingest/test_heartbeat.py apps/api/tests/analytics apps/api/tests/test_cli.py -v`. Expect FAIL.
- [ ] **Step 3: Implement.**
  - Register the model in `MODEL_MODULES`.
  - Run `uv run alembic -c apps/api/alembic.ini revision --autogenerate -m "worker heartbeats" --rev-id 0009` and delete Alembic's `# ###` comments.
  - The heartbeat runs in its own session, so a failed job never blocks it.
  - Regenerate the OpenAPI JSON and `schema.d.ts`, then update the web card and its test.
- [ ] **Step 4: Run** `uv run pytest` and `npm --prefix apps/web test`. Expect PASS. Also run `uv run alembic -c apps/api/alembic.ini check` and expect clean.
- [ ] **Step 5: Commit** `feat: worker heartbeat, live in the operator view and a worker-health check`.

### Task 3: Demo snapshot export, restore and `bootstrap`

**Files:**
- Create: `apps/api/src/provenance/demo/snapshot.py`
- Modify: `cli.py` (commands `snapshot-export`, `bootstrap`), `.gitignore` (`/snapshot/`)
- Test: `apps/api/tests/demo/test_snapshot.py`

**Interfaces:**
- Produces:
  - `SNAPSHOT_DIR = REPO_ROOT / "snapshot"`.
  - Layout: `manifest.json`, `postgres/<table>.bin` and `qdrant/<collection>.snapshot`.
  - Manifest fields: `{"format": 1, "alembic_head": str, "embedding_model": str, "sparse_model": str, "tables": {name: rows}, "points": int, "created_at": iso}`.
  - `async export_snapshot(engine, qdrant_url: str, collection: str, out: Path) -> Manifest`. It writes `COPY <t> TO STDOUT (FORMAT binary)` for each table in `Base.metadata.sorted_tables`, except `alembic_version`, `sessions` and the telemetry tables (`query_traces`, `stage_spans`, `provider_calls`, `guardrail_events`, `ingest_events`, `worker_heartbeats`). The Qdrant snapshot goes through `POST /collections/{c}/snapshots`, then a GET download.
  - `class SnapshotMismatch(Exception)`.
  - `async restore_snapshot(engine, qdrant_url: str, collection: str, src: Path) -> bool`:
    - Returns False and does nothing when `users` has rows.
    - Raises `SnapshotMismatch` when `alembic_head` or either model name differs from the running settings.
    - Otherwise it restores Qdrant first (`POST /collections/{c}/snapshots/upload?priority=snapshot`, multipart), then `COPY … FROM STDIN (FORMAT binary)` for every table, in sorted order, in one transaction, and returns True.
  - `provenance bootstrap` = migrate, then:
    - restore if `SNAPSHOT_DIR/manifest.json` exists;
    - on `SnapshotMismatch` or a missing snapshot with an empty DB, log it and run `seed-demo --with-corpora` without waiting for indexing (the worker indexes);
    - exit 0.
  - `provenance snapshot-export [--out DIR]`.

- [ ] **Step 1: Write the failing tests**. These use real Postgres and Qdrant from the test services. A module fixture `seeded` indexes two sample documents through the existing `harness` fixture (`tests/ingest/harness.py`). `engine` is `create_engine_from_settings(settings)`. `wipe`, `counts`, `edit_manifest` and `corrupt` are small helpers in the test module.

```python
async def test_export_then_restore_into_empty_db_round_trips(seeded, tmp_path, engine, settings):
    manifest = await export_snapshot(engine, settings.qdrant_url, COLLECTION, tmp_path)
    await wipe(engine, settings)  # truncate tables, drop collection
    assert await restore_snapshot(engine, settings.qdrant_url, COLLECTION, tmp_path) is True
    assert await counts(engine) == manifest.tables
    assert (await qdrant.count(COLLECTION)).count == manifest.points

async def test_restore_is_a_noop_when_users_exist(seeded, tmp_path, engine, settings):
    await export_snapshot(engine, settings.qdrant_url, COLLECTION, tmp_path)
    assert await restore_snapshot(engine, settings.qdrant_url, COLLECTION, tmp_path) is False

async def test_restore_refuses_a_snapshot_from_another_migration(...):
    edit_manifest(tmp_path, alembic_head="0001")
    with pytest.raises(SnapshotMismatch, match="rebuild it"):
        await restore_snapshot(...)

async def test_failed_postgres_restore_leaves_users_empty(...):  # Review Focus 3
    corrupt(tmp_path / "postgres" / "documents.bin")
    with pytest.raises(Exception): await restore_snapshot(...)
    assert await count_users(engine) == 0

def test_export_skips_sessions_and_telemetry(tmp_path, ...):
    assert not {"sessions", "query_traces", "worker_heartbeats"} & set(manifest.tables)
```

- [ ] **Step 2: Run** `uv run pytest apps/api/tests/demo/test_snapshot.py -v`. Expect FAIL.
- [ ] **Step 3: Implement.**
  - Use psycopg's `cursor.copy()` through `engine.raw_connection()` (a sync engine built from the same URL is fine; bootstrap is a one-off).
  - Use `httpx` for the Qdrant snapshot endpoints.
- [ ] **Step 4: Run** the tests and expect PASS. Then do it by hand against the dev stack:
  1. truncate, then `uv run provenance seed-demo --with-corpora`
  2. `uv run provenance snapshot-export`
  3. truncate and drop the collection
  4. `uv run provenance bootstrap`
  5. demo sign-in, then search "battery fault" in Company KB and expect hits.

  Record the size of `snapshot/`.
- [ ] **Step 5: Commit** `feat(api): demo snapshot export and restore, and a bootstrap command`.

### Task 4: API image

**Files:**
- Create: `apps/api/Dockerfile`, `.dockerignore`, `.gitattributes`
- Modify: `cli.py` (command `warm-models`)
- Test: `apps/api/tests/test_cli.py`

**Interfaces:**
- Produces:
  - Image `provenance-api`. Workdir `/app` mirrors the repo layout, so `REPO_ROOT` resolves to `/app`.
  - `ENTRYPOINT ["provenance"]`. The default `CMD ["serve", "--host", "0.0.0.0"]`.
  - User `app` (uid 10001).
  - Contents: `/app/.cache/{fastembed,flashrank}` baked in by `provenance warm-models` at build time, and `/app/snapshot` (when present in the build context).
  - `provenance warm-models` constructs `FastEmbedder` and `FlashRanker` from settings and runs `warm_models` (Task 1).

- [ ] **Step 1: Write the failing test:** `test_warm_models_command_loads_both_models(monkeypatch)` patches both classes with counting fakes and asserts `main(["warm-models"]) == 0` and that each fake was warmed once.
- [ ] **Step 2: Run it.** Expect FAIL.
- [ ] **Step 3: Implement.**
  - **Build stage:** `COPY --from=ghcr.io/astral-sh/uv:<pinned> /uv /bin/`, then `uv sync --frozen --no-dev --package provenance-api` (project files first, for layer caching), then the source, then `RUN uv run --no-sync provenance warm-models`.
  - **Runtime stage:** copy `/app`, set `PATH=/app/.venv/bin:$PATH`, `PYTHONUNBUFFERED=1` and `HF_HUB_OFFLINE=1`.
  - **Healthcheck:** none in the Dockerfile; compose defines one per role.
  - **`.dockerignore`:** everything except `pyproject.toml`, `uv.lock`, `apps/api/{pyproject.toml,alembic.ini,src,migrations}`, `profiles`, `prompts`, `eval/reports`, `eval/cassettes`, `data/company/files`, `data/research/manifest.yaml`, `snapshot`, and `apps/web` (with `apps/web/node_modules` and `.next` excluded).
  - **`.gitattributes`:** `* text=auto`, `*.sh text eol=lf`, `Dockerfile text eol=lf`.
- [ ] **Step 4: Verify.**
  - `uv run pytest apps/api/tests/test_cli.py` passes.
  - `docker build -f apps/api/Dockerfile -t provenance-api .` succeeds.
  - `docker run --rm provenance-api --help` lists `bootstrap`.
  - `docker run --rm --entrypoint id provenance-api` shows uid 10001.
  - `git ls-files --eol '*.sh'` shows `i/lf`.
  - Record the image size.
- [ ] **Step 5: Commit** `build(api): multi-stage API image with baked models, run as non-root`.

### Task 5: Web image

**Files:**
- Create: `apps/web/Dockerfile`
- Modify: `apps/web/next.config.ts` (`output: "standalone"`)
- Test: build verification

**Interfaces:**
- Produces:
  - Image `provenance-web`, listening on 3000, running as user `node`.
  - Build arg `API_ORIGIN` defaults to `http://api:8000`. Rewrites are resolved at build time, so the arg must be set before `next build`.
  - `NEXT_TELEMETRY_DISABLED=1`.

- [ ] **Step 1: Implement.** The stages are `deps` (`npm ci`), `build` (`next build`) and `run` (copy `.next/standalone`, `.next/static` and `public`; `CMD ["node", "server.js"]`). Pin the Node minor to the one in local `node -v`, then check the Next 16 standalone notes in `apps/web/node_modules/next/dist/docs/` before writing it.
- [ ] **Step 2: Verify.**
  - `npm --prefix apps/web run build` still passes.
  - `docker build -f apps/web/Dockerfile -t provenance-web .` succeeds.
  - The image is ≤ 250 MB; record the size.
- [ ] **Step 3: Commit** `build(web): standalone Next.js image with the API rewrite pointed at the api service`.

### Task 6: Compose stack and size budget

**Files:**
- Create: `docker-compose.yml`, `scripts/size_budget.py`
- Modify: `Makefile` (targets `snapshot`, `images`, `up`, `down`), `.env.example` (a compose section; `PROVENANCE_VERSION`, `WEB_PORT`)

**Interfaces:**
- Produces the services:
  - `postgres` and `qdrant`: the same images as `compose.dev.yaml`, no `ports`, named volumes.
  - `bootstrap`: the api image, `command: bootstrap`, `restart: "no"`; it depends on postgres and qdrant being healthy.
  - `api`: `command: serve --host 0.0.0.0`; it depends on bootstrap with `service_completed_successfully`; healthcheck `python -c` with urllib on `http://127.0.0.1:8000/readyz`.
  - `worker`: `command: worker`; same dependency; healthcheck `provenance worker-health`.
  - `web`: `ports: ["127.0.0.1:${WEB_PORT:-3000}:3000"]`; depends on api being healthy.
- Images are `ghcr.io/iamathulm/provenance-{api,web}:${PROVENANCE_VERSION:-latest}`, each with a `build:` block, so `docker compose build` works from a clone.
- Every app service has `env_file: [{path: .env, required: false}]`, and compose overrides `DATABASE_URL` and `QDRANT_URL` to the service names.
- `scripts/size_budget.py [--limit-gb 5] IMAGE...` sums `docker image inspect --format '{{.Size}}'`, prints one line per image plus the total, and exits 1 over the limit (stdlib only).
- Make targets:
  - `make snapshot`: dev stack up, truncate, `seed-demo --with-corpora`, `snapshot-export`.
  - `make images`: `docker compose build`.
  - `make up`: `docker compose up -d --wait`.

- [ ] **Step 1: Verify** from the repo root:
  1. `make snapshot`, `make images`, then `docker compose up -d --wait`; time it from `up` to healthy.
  2. `docker compose ps` shows only web publishing a port.
  3. `curl -s localhost:3000/api/readyz` returns `ready`.
  4. Demo sign-in in the browser, then a Company KB search returns hits.
  5. `docker compose down && docker compose up -d --wait`: the second boot doesn't restore again (bootstrap logs `snapshot_skipped`), and document counts are unchanged.
  6. Without `GROQ_API_KEY`, chat shows the add-key notice.
  7. `uv run python scripts/size_budget.py provenance-api provenance-web postgres:17.12-alpine qdrant/qdrant:v1.20.2-unprivileged` exits 0; record the sizes.
- [ ] **Step 2: Commit** `build: full compose stack with only port 3000 published, and a size budget check`.

### Task 7: Quickstart with preflight

**Files:**
- Create: `scripts/quickstart.ps1`, `scripts/quickstart.sh`

**Interfaces:**
- Produces the same steps on both platforms, each failing with an exact fix:
  1. The Docker CLI is present and `docker info` succeeds. Otherwise: "Start Docker Desktop and run this again".
  2. Port `WEB_PORT` (default 3000) is free. Otherwise: "Port 3000 is in use by another program; free it or set WEB_PORT=3001 in .env".
  3. `.env` exists; copy it from `.env.example` if not.
  4. Fill an empty `SESSION_SECRET` with 48 random URL-safe characters.
  5. Check the Groq key:
     - If `GROQ_API_KEY` is empty, warn "Chat needs a free Groq key (https://console.groq.com/keys); search and upload work without it" and continue.
     - If it is set, `GET https://api.groq.com/openai/v1/models` must return 200. On 401: "Groq rejected GROQ_API_KEY; paste a fresh key into .env".
  6. `docker compose up -d --wait`, then print elapsed time and the URL, and open the browser.
- Never echo the key.

- [ ] **Step 1: Verify** on Windows (`powershell -File scripts/quickstart.ps1`) and in Git Bash (`sh scripts/quickstart.sh`):
  - the happy path reaches "Ready at http://localhost:3000";
  - with port 3000 held by `python -m http.server 3000`, both stop at step 2 with the message and exit 1;
  - with a bogus key, both stop at step 5.
- [ ] **Step 2: Commit** `feat: quickstart scripts with Docker, port and key preflight`.

### Task 8: `e2e.yml` builds the snapshot and images, checks the budget and smoke-tests the stack

**Files:**
- Create: `.github/workflows/e2e.yml`

**Interfaces:**
- Produces the workflow `e2e`:
  - **Triggers:** pull requests and pushes to main.
  - **Job `stack`:**
    1. Services postgres and qdrant (as in `ci.yml`); `uv sync --frozen`.
    2. Restore the model cache (same key as `ci.yml`).
    3. `provenance migrate`, `provenance seed-demo --with-corpora`, `provenance snapshot-export`.
    4. `docker compose build`.
    5. `scripts/size_budget.py` (5 GB).
    6. `docker compose up -d --wait`, with `.env` written from `.env.example` plus a random `SESSION_SECRET`.
    7. Smoke: `/api/readyz` is `ready`; `POST /api/v1/auth/demo-login` with a cookie jar; `GET /api/v1/workspaces` lists "Company KB"; a search for "battery fault" returns ≥ 1 hit.
    8. On failure, dump `docker compose logs`.
- Image publishing moves to P8, which deploys the same API image to the cloud. P7b adds Playwright and axe as steps after the smoke.

- [ ] **Step 1: Verify:** push the branch and `e2e / stack` goes green on the PR; read the size and timing lines in its log.
- [ ] **Step 2: Commit** `ci: e2e workflow builds the demo snapshot and images, checks the size budget and smoke-tests the stack`.

### Task 9: Docs and Windows fresh-clone run

**Files:**
- Modify: `README.md` ("Run it with Docker": quickstart commands, measured timings, the no-key mode, `make snapshot` to rebuild), `docs/progress.md` (P7a section: done, measured numbers, gotchas for P7b and P8: `API_ORIGIN` is build-time, the snapshot must be rebuilt after any migration or model change)

- [ ] **Step 1:** Fresh clone into a temp folder on this Windows machine. Run `scripts\quickstart.ps1` (images are built locally; published images arrive with P8), and record:
  - clone to command
  - `compose up` to ready
  - first search
  - first answer (with a key)
  - total disk use (`docker system df`)
- [ ] **Step 2:** Write the README section and the progress entry with those numbers.
- [ ] **Step 3: Commit** `docs: Docker quickstart, measured timings and P7a progress`.
