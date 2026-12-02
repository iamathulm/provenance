"""Demo snapshot: the seeded, indexed demo workspaces as files, restored in seconds on first boot.

Indexing the demo corpora takes minutes of CPU; a reviewer's first start should not. The snapshot
holds one binary `COPY` file per table and one Qdrant collection snapshot, plus a manifest naming
the migration and models it was built with, so a stale snapshot is refused instead of half-working.

Restore runs only into a database with no users, restores Qdrant first and every table in one
transaction, so a crash part-way leaves no users and the next boot simply tries again.
"""

import json
import shutil
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import httpx
import psycopg
import structlog
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy.engine import make_url

from provenance.core.config import REPO_ROOT, Settings
from provenance.db.base import Base
from provenance.db.models import import_all_models
from provenance.retrieval.index import qdrant_headers

SNAPSHOT_DIR = REPO_ROOT / "snapshot"
FORMAT = 2  # 2: the manifest names its vector snapshot file
# Per-boot state (sign-ins, heartbeats), telemetry, and answers cached under other prompts/models.
SKIPPED_TABLES = frozenset(
    {
        "alembic_version",
        "auth_sessions",
        "worker_heartbeats",
        "request_logs",
        "stage_spans",
        "provider_calls",
        "guardrail_events",
        "answer_cache",
    }
)
QDRANT_TIMEOUT_S = 120.0

log = structlog.get_logger()


class SnapshotMismatchError(Exception):
    """The snapshot was built for another schema or other models; restoring it would mislead."""


@dataclass(frozen=True)
class Manifest:
    alembic_head: str
    embedding_model: str
    sparse_model: str
    tables: dict[str, int]
    points: int
    vectors: str  # the Qdrant snapshot, relative to the snapshot folder
    format: int = FORMAT
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat(timespec="seconds"))


def alembic_head() -> str:
    script = ScriptDirectory.from_config(Config(str(REPO_ROOT / "apps" / "api" / "alembic.ini")))
    head = script.get_current_head()
    if head is None:
        raise RuntimeError("no Alembic head found")
    return head


def _tables() -> list[str]:
    import_all_models()
    return [t.name for t in Base.metadata.sorted_tables if t.name not in SKIPPED_TABLES]


def _conninfo(database_url: str) -> str:
    return make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)


def has_users(settings: Settings) -> bool:
    """True once anyone (demo or real) exists: bootstrap then leaves the database alone."""
    with psycopg.connect(_conninfo(settings.database_url)) as conn:
        row = conn.execute('SELECT EXISTS (SELECT 1 FROM "users")').fetchone()
    return bool(row and row[0])


def export_snapshot(settings: Settings, out: Path) -> Manifest:
    """Write every demo table and the vector collection under `out`; returns the manifest.

    Starts from empty folders, so files from an earlier export (another database or collection)
    can never be restored alongside this one.
    """
    for part in ("postgres", "qdrant"):
        shutil.rmtree(out / part, ignore_errors=True)
        (out / part).mkdir(parents=True)
    (out / "manifest.json").unlink(missing_ok=True)
    tables: dict[str, int] = {}
    with psycopg.connect(_conninfo(settings.database_url)) as conn, conn.cursor() as cursor:
        for table in _tables():
            with (
                (out / "postgres" / f"{table}.bin").open("wb") as file,
                cursor.copy(f'COPY "{table}" TO STDOUT (FORMAT binary)') as copy,
            ):
                for block in copy:
                    file.write(block)
            count = cursor.execute(f'SELECT count(*) FROM "{table}"').fetchone()  # noqa: S608 - name from metadata
            tables[table] = int(count[0]) if count else 0
    collection = settings.qdrant_collection
    vectors = Path("qdrant") / f"{collection}.snapshot"
    with httpx.Client(
        base_url=settings.qdrant_url,
        headers=qdrant_headers(settings),
        timeout=QDRANT_TIMEOUT_S,
    ) as qdrant:
        created = qdrant.post(f"/collections/{collection}/snapshots", params={"wait": "true"})
        created.raise_for_status()
        name = created.json()["result"]["name"]
        with (
            qdrant.stream("GET", f"/collections/{collection}/snapshots/{name}") as download,
            (out / vectors).open("wb") as file,
        ):
            download.raise_for_status()
            for chunk in download.iter_bytes():
                file.write(chunk)
        qdrant.delete(f"/collections/{collection}/snapshots/{name}").raise_for_status()
        points = qdrant.post(f"/collections/{collection}/points/count", json={"exact": True})
        points.raise_for_status()
    manifest = Manifest(
        alembic_head=alembic_head(),
        embedding_model=settings.embedding_model,
        sparse_model=settings.sparse_model,
        tables=tables,
        points=int(points.json()["result"]["count"]),
        vectors=vectors.as_posix(),
    )
    (out / "manifest.json").write_text(json.dumps(asdict(manifest), indent=2) + "\n", "utf-8")
    return manifest


def _check(manifest: dict[str, object], settings: Settings) -> None:
    if manifest.get("format") != FORMAT:
        raise SnapshotMismatchError(
            f"demo snapshot uses format {manifest.get('format')}, this app reads format {FORMAT}; "
            "rebuild it (make snapshot)"
        )
    head = alembic_head()
    if manifest.get("alembic_head") != head:
        raise SnapshotMismatchError(
            f"demo snapshot is from migration {manifest.get('alembic_head')}, the database is at "
            f"{head}; rebuild it (make snapshot)"
        )
    for key, current in (
        ("embedding_model", settings.embedding_model),
        ("sparse_model", settings.sparse_model),
    ):
        if manifest.get(key) != current:
            raise SnapshotMismatchError(
                f"demo snapshot was built with {key.replace('_', ' ')} {manifest.get(key)}, "
                f"the app uses {current}; rebuild it (make snapshot)"
            )


def restore_snapshot(settings: Settings, src: Path) -> bool:
    """Restore into a database with no users; returns False (and changes nothing) otherwise."""
    manifest = json.loads((src / "manifest.json").read_text("utf-8"))
    if has_users(settings):
        return False
    _check(manifest, settings)
    with psycopg.connect(_conninfo(settings.database_url)) as conn:
        collection = settings.qdrant_collection
        snapshot = src / str(manifest["vectors"])
        with (
            httpx.Client(
                base_url=settings.qdrant_url,
                headers=qdrant_headers(settings),
                timeout=QDRANT_TIMEOUT_S,
            ) as qdrant,
            snapshot.open("rb") as file,
        ):
            qdrant.post(
                f"/collections/{collection}/snapshots/upload",
                params={"priority": "snapshot", "wait": "true"},
                files={"snapshot": (snapshot.name, file)},
            ).raise_for_status()
        tables = _tables()
        with conn.transaction(), conn.cursor() as cursor:
            cursor.execute("SET CONSTRAINTS ALL DEFERRED")  # documents <-> document_versions
            # Nothing real can be here (no users); clear leftovers of an earlier partial seed.
            cursor.execute(f"TRUNCATE {', '.join(f'"{t}"' for t in tables)} CASCADE")
            for table in tables:
                with cursor.copy(f'COPY "{table}" FROM STDIN (FORMAT binary)') as copy:
                    copy.write((src / "postgres" / f"{table}.bin").read_bytes())
    log.info("snapshot_restored", tables=len(tables), points=manifest.get("points"))
    return True
