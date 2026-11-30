"""Container healthcheck for the worker: `python -m provenance.ingest.probe`.

Exits 0 when any worker beat in the last 30 s. It imports only the settings and psycopg, not the
CLI (which pulls in the web app and the ONNX runtimes, seconds of start-up every check).
"""

import sys

import psycopg

from provenance.core.config import Settings
from provenance.ingest.heartbeat import LIVE_WITHIN_S


def main() -> int:
    url = Settings().database_url.replace("postgresql+psycopg://", "postgresql://", 1)
    try:
        with psycopg.connect(url) as conn:
            row = conn.execute(
                "SELECT count(*) FROM worker_heartbeats "
                "WHERE beat_at >= now() - make_interval(secs => %s)",
                (LIVE_WITHIN_S,),
            ).fetchone()
    except psycopg.Error as error:
        print(f"worker probe: database unreachable ({type(error).__name__})")
        return 1
    live = row[0] if row else 0
    print(f"worker probe: {live} live worker(s)")
    return 0 if live else 1


if __name__ == "__main__":
    sys.exit(main())
