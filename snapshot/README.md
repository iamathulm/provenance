# Demo snapshot

Built by `make snapshot` (and by CI) and baked into the API image. It holds the seeded demo
workspaces: one binary `COPY` file per table, the Qdrant collection snapshot, and a manifest with
the migration and models it was built for. `provenance bootstrap` restores it into an empty
database on first start; without it, bootstrap seeds and indexes the corpora instead (minutes).

Only this README is committed. Rebuild after any migration or embedding-model change.
