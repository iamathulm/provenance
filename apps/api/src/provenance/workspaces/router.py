"""Workspace endpoints."""

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Request, status
from pydantic import BaseModel, ConfigDict, StringConstraints

from provenance.auth.demo import is_demo_user
from provenance.auth.dependencies import CurrentUser
from provenance.core.errors import DemoProtectedError
from provenance.db.engine import DbSession
from provenance.documents.service import reindex_workspace
from provenance.profiles.loader import UnknownProfileError
from provenance.profiles.router import loaded_profiles
from provenance.workspaces.deletion import delete_workspace
from provenance.workspaces.dependencies import OwnedWorkspace
from provenance.workspaces.models import Workspace
from provenance.workspaces.service import (
    count_documents,
    create_workspace,
    list_workspaces,
    rename_workspace,
)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


def _require_known_profile(request: Request, profile: str) -> None:
    if profile not in loaded_profiles(request):
        msg = f"Unknown profile '{profile}'. See GET /v1/profiles for available profiles."
        raise UnknownProfileError(msg)


WorkspaceName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class WorkspaceCreate(BaseModel):
    name: WorkspaceName
    profile: str = "company"


class WorkspaceUpdate(BaseModel):
    name: WorkspaceName | None = None
    profile: str | None = None


class WorkspaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    profile: str
    created_at: datetime
    document_count: int = 0


def _out(workspace: Workspace, document_count: int) -> WorkspaceOut:
    out = WorkspaceOut.model_validate(workspace)
    out.document_count = document_count
    return out


@router.post("", status_code=status.HTTP_201_CREATED)
async def create(
    body: WorkspaceCreate, request: Request, user: CurrentUser, db: DbSession
) -> WorkspaceOut:
    if is_demo_user(user):
        raise DemoProtectedError(
            "The demo account is shared, so it can't hold workspaces of its own. Sign in or "
            "create an account to make one."
        )
    _require_known_profile(request, body.profile)
    return WorkspaceOut.model_validate(await create_workspace(db, user, body.name, body.profile))


@router.get("")
async def list_owned(user: CurrentUser, db: DbSession) -> list[WorkspaceOut]:
    workspaces = await list_workspaces(db, user)
    counts = await count_documents(db, [w.id for w in workspaces])
    return [_out(w, counts.get(w.id, 0)) for w in workspaces]


@router.get("/{workspace_id}")
async def get(workspace: OwnedWorkspace, db: DbSession) -> WorkspaceOut:
    counts = await count_documents(db, [workspace.id])
    return _out(workspace, counts.get(workspace.id, 0))


@router.patch("/{workspace_id}")
async def update(
    body: WorkspaceUpdate,
    request: Request,
    workspace: OwnedWorkspace,
    user: CurrentUser,
    db: DbSession,
) -> WorkspaceOut:
    """Rename and/or change the domain profile. A profile change re-indexes every document;
    current versions stay searchable until their replacements are ready."""
    if is_demo_user(user):
        raise DemoProtectedError(
            "The demo workspaces can't be renamed or reconfigured. Sign in or create an account "
            "to make workspaces of your own."
        )
    if body.name is not None:
        await rename_workspace(db, workspace, body.name)
    if body.profile is not None and body.profile != workspace.profile:
        _require_known_profile(request, body.profile)
        workspace.profile = body.profile
        await reindex_workspace(db, workspace)
    counts = await count_documents(db, [workspace.id])
    return _out(workspace, counts.get(workspace.id, 0))


@router.delete("/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove(workspace: OwnedWorkspace, user: CurrentUser, db: DbSession) -> None:
    """Permanently delete the workspace with its documents and chats."""
    if is_demo_user(user):
        raise DemoProtectedError(
            "The demo workspaces are shared and can't be deleted. Sign in or create an account "
            "to make workspaces of your own."
        )
    await delete_workspace(db, workspace, user)
