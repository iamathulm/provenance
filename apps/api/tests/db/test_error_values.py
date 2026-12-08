"""A database error is logged with its traceback, so its text must not repeat what was written."""

import traceback
import uuid
from collections.abc import Awaitable, Callable

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.auth.models import User
from provenance.conversations.models import Message
from provenance.core.config import Settings
from provenance.db.engine import create_engine_from_settings

SECRET = "zanzibar-sentinel"


async def duplicate_value(db: AsyncSession) -> None:
    """Postgres quotes the clashing value in its DETAIL line."""
    for _ in range(2):
        db.add(User(email=f"{SECRET}@example.com", display_name="a", password_hash="x"))
        await db.commit()


async def missing_value(db: AsyncSession) -> None:
    """DETAIL repeats the whole failing row."""
    db.add(Message(conversation_id=uuid.uuid4(), role=None, content=SECRET))
    await db.commit()


async def malformed_value(db: AsyncSession) -> None:
    """The first line of the message itself quotes the value."""
    await db.execute(text("SELECT CAST(:value AS uuid)"), {"value": SECRET})


@pytest.mark.parametrize("write", [duplicate_value, missing_value, malformed_value])
async def test_a_database_error_does_not_repeat_the_values(
    db: AsyncSession, write: Callable[[AsyncSession], Awaitable[None]]
) -> None:
    with pytest.raises(DBAPIError) as caught:
        await write(db)

    printed = "".join(traceback.format_exception(caught.value))

    assert SECRET not in printed
    assert "[SQL:" in printed  # the statement, with placeholders, is still there to debug with


async def test_a_connection_error_keeps_its_reason(settings: Settings) -> None:
    url = settings.database_url.replace("provenance_test", "no_such_database")
    engine = create_engine_from_settings(settings.model_copy(update={"database_url": url}))

    with pytest.raises(OperationalError) as caught:
        async with engine.connect():
            pass
    await engine.dispose()

    assert "no_such_database" in str(caught.value)
