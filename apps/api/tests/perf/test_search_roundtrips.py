"""A search must not spend its time waiting on the database.

The live database is in another region, so each statement and each commit sent before the answer
leaves is a round trip of 70-150 ms. This test counts them; the budget only ever goes down.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import event

from tests.ingest.harness import Harness

RUNBOOK = b"# Drone recovery\n\n## Battery fault\nLand within 90 seconds and swap the pack.\n"

# Statements plus commits sent to the database while one warm, signed-in search is served.
INLINE_BUDGET = 6  # baseline 17: 10 were telemetry rows (each a commit), 1 a last-seen UPDATE


@dataclass
class Counter:
    statements: list[str] = field(default_factory=list)
    commits: int = 0

    @property
    def total(self) -> int:
        return len(self.statements) + self.commits


@contextmanager
def count_roundtrips(app: FastAPI) -> Iterator[Counter]:
    engine = app.state.session_factory.kw["bind"].sync_engine
    counter = Counter()

    def on_execute(_conn: object, _cursor: object, statement: str, *_rest: object) -> None:
        counter.statements.append(statement[:60].replace("\n", " "))

    def on_commit(_conn: object) -> None:
        counter.commits += 1

    event.listen(engine, "before_cursor_execute", on_execute)
    event.listen(engine, "commit", on_commit)
    try:
        yield counter
    finally:
        event.remove(engine, "before_cursor_execute", on_execute)
        event.remove(engine, "commit", on_commit)


@pytest.fixture
async def search_url(client: AsyncClient, harness: Harness) -> str:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    await harness.upload("runbook.txt", RUNBOOK)
    await harness.worker.run_until_idle()
    return f"/v1/workspaces/{harness.workspace_id}/search"


@pytest.mark.buffered_telemetry
async def test_signed_in_search_stays_within_round_trip_budget(
    app: FastAPI, client: AsyncClient, search_url: str
) -> None:
    body = {"query": "swap the pack battery"}
    assert (await client.post(search_url, json=body)).status_code == 200  # warm

    with count_roundtrips(app) as counter:
        response = await client.post(search_url, json=body)

    assert response.status_code == 200
    assert counter.total <= INLINE_BUDGET, counter.statements
