import asyncio
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI
from sqlalchemy import select, update

from provenance.auth.models import User
from provenance.conversations.models import Conversation, Message
from provenance.core.config import Settings
from provenance.demo.tidy import TidyResult, run_tidy_loop, tidy_demo
from provenance.documents.models import Document
from provenance.documents.service import upload_document
from provenance.retrieval.index import ChunkIndex
from provenance.workspaces.models import Workspace
from tests.ingest.harness import Harness

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)
SEEDED = "runbook-battery-fault.txt"
CONTENT = b"# Notes\n\n## Section\nSome text.\n"


def hours_ago(hours: float) -> datetime:
    return NOW - timedelta(hours=hours)


async def _demo_user(app: FastAPI) -> User:
    async with app.state.session_factory() as db:
        user = await db.scalar(select(User).where(User.email == "demo@provenance.local"))
    assert user is not None
    return user


async def _conversation(
    app: FastAPI,
    harness: Harness,
    user: User,
    created: datetime,
    last_message: datetime | None = None,
) -> uuid.UUID:
    async with app.state.session_factory() as db:
        conversation = Conversation(
            workspace_id=harness.workspace_id, user_id=user.id, title="t", created_at=created
        )
        db.add(conversation)
        await db.flush()
        if last_message is not None:
            db.add(
                Message(
                    conversation_id=conversation.id,
                    role="user",
                    content="q",
                    created_at=last_message,
                )
            )
        await db.commit()
        return conversation.id


async def _exists(app: FastAPI, conversation_id: uuid.UUID) -> bool:
    async with app.state.session_factory() as db:
        return await db.get(Conversation, conversation_id) is not None


async def _upload(
    app: FastAPI, harness: Harness, settings: Settings, name: str, created: datetime
) -> uuid.UUID:
    async with app.state.session_factory() as db:
        workspace = await db.get_one(Workspace, harness.workspace_id)
        view = await upload_document(db, workspace, None, name, CONTENT, settings)
        await db.execute(
            update(Document).where(Document.id == view.document.id).values(created_at=created)
        )
        await db.commit()
        return view.document.id


async def _deleted(app: FastAPI, document_id: uuid.UUID) -> bool:
    async with app.state.session_factory() as db:
        document = await db.get_one(Document, document_id)
        return document.deleted_at is not None


async def test_old_demo_conversations_are_removed_and_recent_ones_kept(
    app: FastAPI, harness: Harness, chunk_index: ChunkIndex, settings: Settings
) -> None:
    user = await _demo_user(app)
    old = await _conversation(app, harness, user, hours_ago(3), hours_ago(3))
    recent = await _conversation(app, harness, user, hours_ago(1), hours_ago(1))

    result = await tidy_demo(app.state.session_factory, chunk_index, settings, NOW)

    assert result.conversations == 1
    assert not await _exists(app, old)
    assert await _exists(app, recent)
    async with app.state.session_factory() as db:
        assert await db.scalar(select(Message).where(Message.conversation_id == old)) is None


async def test_a_conversation_is_aged_by_its_last_message(
    app: FastAPI, harness: Harness, chunk_index: ChunkIndex, settings: Settings
) -> None:
    user = await _demo_user(app)
    active = await _conversation(app, harness, user, hours_ago(5), hours_ago(0.2))

    await tidy_demo(app.state.session_factory, chunk_index, settings, NOW)

    assert await _exists(app, active)


async def test_visitor_uploads_expire_but_seeded_documents_stay(
    app: FastAPI, harness: Harness, chunk_index: ChunkIndex, settings: Settings
) -> None:
    mine = await _upload(app, harness, settings, "my-notes.txt", hours_ago(30))
    fresh = await _upload(app, harness, settings, "fresh-notes.txt", hours_ago(2))
    seeded = await _upload(app, harness, settings, SEEDED, hours_ago(30))

    result = await tidy_demo(app.state.session_factory, chunk_index, settings, NOW)

    assert result == TidyResult(conversations=0, documents=1)
    assert await _deleted(app, mine)
    assert not await _deleted(app, fresh)
    assert not await _deleted(app, seeded)


async def test_other_users_are_never_touched(
    app: FastAPI, chunk_index: ChunkIndex, settings: Settings
) -> None:
    async with app.state.session_factory() as db:
        other = User(email="maya@example.com", display_name="M", password_hash="x")
        db.add(other)
        await db.flush()
        workspace = Workspace(owner_id=other.id, name="Mine", profile="company")
        db.add(workspace)
        await db.flush()
        conversation = Conversation(
            workspace_id=workspace.id, user_id=other.id, title="t", created_at=hours_ago(100)
        )
        db.add(conversation)
        view = await upload_document(db, workspace, other, "my-notes.txt", CONTENT, settings)
        await db.execute(
            update(Document)
            .where(Document.id == view.document.id)
            .values(created_at=hours_ago(100))
        )
        await db.commit()
        conversation_id, document_id = conversation.id, view.document.id

    result = await tidy_demo(app.state.session_factory, chunk_index, settings, NOW)

    assert result == TidyResult(conversations=0, documents=0)
    assert await _exists(app, conversation_id)
    assert not await _deleted(app, document_id)


async def test_tidy_loop_survives_a_failure(
    app: FastAPI, harness: Harness, chunk_index: ChunkIndex, settings: Settings
) -> None:
    real_factory = app.state.session_factory
    failures = {"left": 1}

    def flaky_factory():  # type: ignore[no-untyped-def]
        if failures["left"]:
            failures["left"] -= 1
            raise ConnectionError("database restarting")
        return real_factory()

    user = await _demo_user(app)
    # Aged against the real clock: the loop uses the current time.
    stale = datetime.now(UTC) - timedelta(hours=5)
    old = await _conversation(app, harness, user, stale, stale)
    quick = settings.model_copy(update={"demo_tidy_interval_s": 1})
    stop = asyncio.Event()

    task = asyncio.create_task(run_tidy_loop(flaky_factory, chunk_index, quick, stop, pause_s=0.05))
    for _ in range(60):
        if not await _exists(app, old):
            break
        await asyncio.sleep(0.1)
    still_running = not task.done()
    stop.set()
    await task

    assert still_running
    assert not await _exists(app, old)
