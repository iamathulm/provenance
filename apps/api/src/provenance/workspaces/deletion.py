"""Permanent workspace deletion (NFR-07).

One transaction removes the database rows (documents, originals, tables, chats and cached answers
cascade from the workspace), so nothing is readable once it commits. Search vectors live outside
Postgres and are removed by a retrying job; until it runs they are unreachable, because every
search hit is re-checked against the database. The audit trail stays, without filenames.
"""

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.audit.models import AuditEvent
from provenance.auth.models import User
from provenance.core.errors import NotFoundError
from provenance.documents.models import Document
from provenance.ingest.jobs import PURGE_WORKSPACE, enqueue
from provenance.workspaces.models import Workspace

# More patient than other jobs: nothing else would ever remove these vectors.
PURGE_ATTEMPTS = 20


async def delete_workspace(db: AsyncSession, workspace: Workspace, actor: User) -> None:
    # The document locks wait for an indexing step that is writing vectors right now; the indexer
    # then finds its document gone. Ordered, so two deletions cannot deadlock each other.
    await db.execute(
        select(Document.id)
        .where(Document.workspace_id == workspace.id)
        .order_by(Document.id)
        .with_for_update()
    )
    # Holds off new uploads, and makes a second delete wait and then find nothing to do.
    locked = await db.scalar(
        select(Workspace.id).where(Workspace.id == workspace.id).with_for_update()
    )
    if locked is None:
        msg = "Workspace not found."
        raise NotFoundError(msg)
    await enqueue(
        db,
        PURGE_WORKSPACE,
        workspace.id,
        idempotency_key=f"{PURGE_WORKSPACE}:{workspace.id}",
        max_attempts=PURGE_ATTEMPTS,
    )
    await db.execute(
        update(AuditEvent).where(AuditEvent.workspace_id == workspace.id).values(detail={})
    )
    db.add(
        AuditEvent(
            workspace_id=workspace.id,
            actor_user_id=actor.id,
            action="workspace.deleted",
            subject_id=workspace.id,
            detail={},
        )
    )
    # Documents first: their versions point at the stored files, which the workspace owns.
    await db.execute(delete(Document).where(Document.workspace_id == workspace.id))
    await db.execute(delete(Workspace).where(Workspace.id == workspace.id))
