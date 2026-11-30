.PHONY: install dev-up dev-down lint test snapshot images up down

install:
	uv sync
	npm --prefix apps/web ci

dev-up:
	docker compose -f compose.dev.yaml up -d --wait

dev-down:
	docker compose -f compose.dev.yaml down

lint:
	uv run ruff check .
	uv run ruff format --check .
	uv run mypy apps/api/src
	uv run vulture
	npm --prefix apps/web run lint
	npm --prefix apps/web run typecheck
	npm --prefix apps/web run knip

test:
	uv run pytest
	npm --prefix apps/web test

# Demo snapshot: seed and index the demo corpora into a scratch database (your dev data is left
# alone), then export it to snapshot/ for the API image. Needs the dev stack (make dev-up).
SNAPSHOT_DB = postgresql+psycopg://provenance:provenance@127.0.0.1:5432/provenance_snapshot?connect_timeout=5
snapshot:
	docker compose -f compose.dev.yaml exec -T postgres psql -q -U provenance -d provenance 		-c "DROP DATABASE IF EXISTS provenance_snapshot WITH (FORCE)" -c "CREATE DATABASE provenance_snapshot"
	curl -fsS -X DELETE http://127.0.0.1:6333/collections/snapshot_chunks > /dev/null
	DATABASE_URL="$(SNAPSHOT_DB)" QDRANT_COLLECTION=snapshot_chunks uv run provenance migrate
	DATABASE_URL="$(SNAPSHOT_DB)" QDRANT_COLLECTION=snapshot_chunks uv run provenance seed-demo --with-corpora
	DATABASE_URL="$(SNAPSHOT_DB)" QDRANT_COLLECTION=snapshot_chunks uv run provenance snapshot-export

images:
	docker compose build

up:
	docker compose up -d --wait

down:
	docker compose down
