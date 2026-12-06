"""A pooled connection is pinged only after it sat idle, not on every checkout."""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from provenance.core.config import Settings
from provenance.db.engine import IDLE_PING_AFTER_S, install_idle_ping


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
async def engine(settings: Settings) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(settings.database_url, pool_size=1, max_overflow=0)
    yield engine
    await engine.dispose()


async def use(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))


def count_pings(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch, alive: bool = True
) -> list[int]:
    pings: list[int] = []
    dialect = engine.sync_engine.dialect
    real = dialect.do_ping

    def do_ping(dbapi_connection: object) -> bool:
        pings.append(1)
        return real(dbapi_connection) if alive else False  # type: ignore[arg-type]

    monkeypatch.setattr(dialect, "do_ping", do_ping)
    return pings


async def test_no_ping_when_checked_in_recently(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    clock = Clock()
    install_idle_ping(engine, clock)
    pings = count_pings(engine, monkeypatch)

    await use(engine)
    clock.now += IDLE_PING_AFTER_S - 1
    await use(engine)

    assert pings == []


async def test_ping_after_idle_over_threshold(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    clock = Clock()
    install_idle_ping(engine, clock)
    pings = count_pings(engine, monkeypatch)

    await use(engine)
    clock.now += IDLE_PING_AFTER_S + 1
    await use(engine)

    assert len(pings) == 1


async def test_failed_ping_replaces_the_connection(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    clock = Clock()
    install_idle_ping(engine, clock)
    pings = count_pings(engine, monkeypatch, alive=False)

    await use(engine)
    clock.now += IDLE_PING_AFTER_S + 1
    await use(engine)  # the dead connection is dropped and a new one opened

    assert len(pings) == 1


async def test_request_succeeds_after_server_kills_idle_connections(
    engine: AsyncEngine, settings: Settings
) -> None:
    clock = Clock()
    install_idle_ping(engine, clock)
    await use(engine)
    killer = create_async_engine(settings.database_url, isolation_level="AUTOCOMMIT")
    async with killer.connect() as conn:
        await conn.execute(
            text(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid()"
            )
        )
    await killer.dispose()
    clock.now += IDLE_PING_AFTER_S + 1

    await use(engine)  # must not raise
