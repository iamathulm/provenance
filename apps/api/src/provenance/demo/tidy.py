"""Keep the shared demo account clean: drop visitors' old conversations and uploads.

Every reviewer of the live demo signs in as the same demo user, so their questions and files pile
up for the next visitor, and our own smoke checks add more. While the app is awake a background
loop removes what is old, and never touches the seeded documents or any other user's data.
"""

import asyncio
import contextlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import structlog
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.auth.demo import DEMO_EMAILS
from provenance.auth.models import User
from provenance.conversations.models import Conversation, Message
from provenance.core.config import Settings
from provenance.demo.seed_files import seed_filenames
from provenance.documents.models import Document
from provenance.documents.service import delete_document
from provenance.retrieval.index import ChunkIndex
from provenance.workspaces.models import Workspace

log = structlog.get_logger()


@dataclass(frozen=True)
class TidyResult:
    conversations: int
    documents: int


async def tidy_demo(
    session_factory: Callable[[], AsyncSession],
    index: ChunkIndex,
    settings: Settings,
    now: datetime | None = None,
) -> TidyResult:
    """Delete demo conversations idle past the limit and demo uploads older than theirs."""
    now = now or datetime.now(UTC)
    conversation_cutoff = now - timedelta(hours=settings.demo_conversation_max_age_h)
    upload_cutoff = now - timedelta(hours=settings.demo_upload_max_age_h)
    async with session_factory() as db:
        demo_users = select(User.id).where(User.email.in_(DEMO_EMAILS))
        last_message = (
            select(func.max(Message.created_at))
            .where(Message.conversation_id == Conversation.id)
            .scalar_subquery()
        )
        idle = (
            await db.scalars(
                select(Conversation.id).where(
                    Conversation.user_id.in_(demo_users),
                    func.coalesce(last_message, Conversation.created_at) < conversation_cutoff,
                )
            )
        ).all()
        if idle:
            await db.execute(delete(Conversation).where(Conversation.id.in_(idle)))
            await db.commit()  # messages and feedback go with them (cascade)
        uploads = (
            await db.scalars(
                select(Document).where(
                    Document.deleted_at.is_(None),
                    Document.created_at < upload_cutoff,
                    Document.filename.not_in(seed_filenames(settings)),
                    Document.workspace_id.in_(
                        select(Workspace.id).where(Workspace.owner_id.in_(demo_users))
                    ),
                )
            )
        ).all()
        for document in uploads:
            workspace = await db.get_one(Workspace, document.workspace_id)
            await delete_document(db, workspace, None, document.id, index)
    return TidyResult(conversations=len(idle), documents=len(uploads))


async def run_tidy_loop(
    session_factory: Callable[[], AsyncSession],
    index: ChunkIndex,
    settings: Settings,
    stop: asyncio.Event,
    pause_s: float | None = None,
) -> None:
    """Tidy at startup, then every `demo_tidy_interval_s`; a failed round is logged and retried."""
    wait = settings.demo_tidy_interval_s if pause_s is None else pause_s
    while not stop.is_set():
        try:
            result = await tidy_demo(session_factory, index, settings)
            log.info("demo_tidied", conversations=result.conversations, documents=result.documents)
        except Exception as error:  # a database or Qdrant hiccup must not end the loop
            log.warning("demo_tidy_failed", error_class=type(error).__name__)
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=wait)
