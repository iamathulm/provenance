"""Permanent account deletion: every owned workspace, then the user.

Sessions, chats and ratings cascade from the user. Request logs and the audit trail stay, no longer
saying who it was.
"""

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.audit.models import AuditEvent
from provenance.auth.models import User
from provenance.observability.models import RequestLog
from provenance.workspaces.deletion import delete_workspace
from provenance.workspaces.models import Workspace


async def delete_account(db: AsyncSession, user: User) -> None:
    workspaces = await db.scalars(
        select(Workspace).where(Workspace.owner_id == user.id).order_by(Workspace.id)
    )
    for workspace in workspaces.all():
        await delete_workspace(db, workspace, user)
    await db.execute(update(RequestLog).where(RequestLog.user_id == user.id).values(user_id=None))
    await db.execute(
        update(AuditEvent).where(AuditEvent.actor_user_id == user.id).values(actor_user_id=None)
    )
    await db.execute(delete(User).where(User.id == user.id))
