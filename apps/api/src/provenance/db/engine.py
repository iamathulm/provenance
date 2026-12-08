"""Async engine, session factory and the per-request session dependency."""

import time
from collections.abc import AsyncIterator, Callable
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import event
from sqlalchemy.engine.interfaces import DBAPIConnection, ExceptionContext
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import ConnectionPoolEntry

from provenance.core.config import Settings

# The database is in another region, so a ping on every checkout (what `pool_pre_ping` does) costs
# a round trip per request. A connection used moments ago is alive; one that sat idle may have been
# closed by the server (Neon suspends idle compute), so only that one is tested.
IDLE_PING_AFTER_S = 30.0
POOL_RECYCLE_S = 240


def install_idle_ping(engine: AsyncEngine, now: Callable[[], float] = time.monotonic) -> None:
    """Ping a pooled connection on checkout only if it was idle longer than `IDLE_PING_AFTER_S`;
    a dead one is dropped and the pool opens another."""
    pool_engine = engine.sync_engine
    checked_in_key = "checked_in_at"

    @event.listens_for(pool_engine, "checkin")
    def _remember(_dbapi_connection: object, connection_record: ConnectionPoolEntry) -> None:
        connection_record.info[checked_in_key] = now()

    @event.listens_for(pool_engine, "checkout")
    def _ping_if_idle(
        dbapi_connection: DBAPIConnection,
        connection_record: ConnectionPoolEntry,
        _proxy: object,
    ) -> None:
        checked_in = connection_record.info.get(checked_in_key)
        if checked_in is None or now() - checked_in <= IDLE_PING_AFTER_S:
            return
        try:
            alive = pool_engine.dialect.do_ping(dbapi_connection)
        except Exception as error:
            msg = "connection did not answer a ping"
            raise DisconnectionError(msg) from error
        if not alive:
            msg = "connection did not answer a ping"
            raise DisconnectionError(msg)


def keep_values_out_of_errors(engine: AsyncEngine) -> None:
    """Database errors reach the logs with their traceback, and Postgres quotes the data in them:
    in DETAIL ("Failing row contains ...") and sometimes after a colon in the first line. Keep only
    what names the problem. The exception types and `orig.diag` are unchanged. Connection errors
    carry no SQL state and no data, and are left whole: their reason is what debugging needs."""

    @event.listens_for(engine.sync_engine, "handle_error")
    def _trim(context: ExceptionContext) -> None:
        if getattr(context.original_exception, "sqlstate", None) is None:
            return
        for error in (context.original_exception, context.sqlalchemy_exception):
            if error is not None and error.args:
                first_line = str(error.args[0]).partition("\n")[0]
                error.args = (first_line.partition(": ")[0],)


def create_engine_from_settings(settings: Settings) -> AsyncEngine:
    # hide_parameters: SQLAlchemy would otherwise append every bound value to its message.
    engine = create_async_engine(
        settings.database_url, pool_recycle=POOL_RECYCLE_S, hide_parameters=True
    )
    install_idle_ping(engine)
    keep_values_out_of_errors(engine)
    return engine


def session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def get_db_session(request: Request) -> AsyncIterator[AsyncSession]:
    """One transaction per request: commit on success, roll back on any error."""
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


# scope="function" closes the dependency (and commits) before the response is sent, so a client
# never receives a success for a write that is not yet durable.
DbSession = Annotated[AsyncSession, Depends(get_db_session, scope="function")]
