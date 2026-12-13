"""Workspace-scoped file storage."""

import hashlib
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from provenance.core.config import Settings
from provenance.core.errors import NotFoundError, PayloadTooLargeError, StorageFullError
from provenance.storage.models import StoredFile
from provenance.workspaces.models import Workspace


async def check_storage_room(
    db: AsyncSession, workspace: Workspace, incoming_bytes: int, settings: Settings
) -> None:
    """Refuse an upload that would pass the owner's cap or the site's.

    Checked for uploads only, so indexing never fails halfway for the tables it derives. Uploads
    arriving at the same moment can overshoot by a file or two, which the headroom covers.
    """
    used = select(func.coalesce(func.sum(StoredFile.size_bytes), 0))
    owned = used.join(Workspace, Workspace.id == StoredFile.workspace_id).where(
        Workspace.owner_id == workspace.owner_id
    )
    if int(await db.scalar(owned) or 0) + incoming_bytes > settings.user_storage_bytes:
        limit_mb = settings.user_storage_bytes // (1024 * 1024)
        msg = f"This would pass your storage limit of {limit_mb} MB. Delete a document first."
        raise StorageFullError(msg)
    if int(await db.scalar(used) or 0) + incoming_bytes > settings.total_storage_bytes:
        msg = "This site has no room for more files right now. Try again later."
        raise StorageFullError(msg)


async def put_file(
    db: AsyncSession,
    workspace: Workspace,
    filename: str,
    media_type: str,
    content: bytes,
    settings: Settings,
) -> StoredFile:
    if len(content) > settings.max_file_bytes:
        limit_mb = settings.max_file_bytes // (1024 * 1024)
        msg = f"File is larger than the {limit_mb} MB limit."
        raise PayloadTooLargeError(msg)
    stored = StoredFile(
        workspace_id=workspace.id,
        filename=filename,
        media_type=media_type,
        size_bytes=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
        content=content,
    )
    db.add(stored)
    await db.flush()
    return stored


async def get_file(
    db: AsyncSession, workspace: Workspace, file_id: uuid.UUID, *, include_content: bool = False
) -> StoredFile:
    query = select(StoredFile).where(
        StoredFile.id == file_id, StoredFile.workspace_id == workspace.id
    )
    if include_content:
        query = query.options(undefer(StoredFile.content))
    stored = await db.scalar(query)
    if stored is None:
        msg = "File not found."
        raise NotFoundError(msg)
    return stored
