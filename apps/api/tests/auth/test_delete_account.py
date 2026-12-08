"""Deleting an account removes the user and everything they own, after re-checking the password."""

import uuid
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.audit.models import AuditEvent
from provenance.auth.models import AuthSession, User
from provenance.conversations.models import Conversation, Feedback, Message
from provenance.ingest.models import Job
from provenance.observability.models import RequestLog
from provenance.workspaces.models import Workspace
from tests.accounts import PASSWORD, register_and_sign_in

URL = "/v1/auth/delete-account"


async def delete_account(client: AsyncClient, password: str = PASSWORD) -> Response:
    return await client.post(URL, json={"password": password})


async def settle(client: AsyncClient, db: AsyncSession) -> uuid.UUID:
    """A signed-in user with two workspaces, a chat, an answer and a rating."""
    user = await register_and_sign_in(client)
    first = (await client.post("/v1/workspaces", json={"name": "Papers"})).json()
    await client.post("/v1/workspaces", json={"name": "Notes"})
    base = f"/v1/workspaces/{first['id']}/conversations"
    chat = (await client.post(base, json={})).json()
    answer = Message(
        conversation_id=uuid.UUID(chat["id"]), role="assistant", content="Yes.", status="answered"
    )
    db.add(answer)
    await db.commit()
    await client.put(f"{base}/{chat['id']}/messages/{answer.id}/feedback", json={"rating": "up"})
    return uuid.UUID(user["id"])


async def count(db: AsyncSession, model: type, *where: object) -> int:
    return await db.scalar(select(func.count()).select_from(model).where(*where)) or 0


async def test_delete_removes_the_user_and_everything_they_own(
    client: AsyncClient, client_factory: Callable[[], AsyncClient], db: AsyncSession
) -> None:
    async with client_factory() as other:
        await register_and_sign_in(other, "noor")
        await other.post("/v1/workspaces", json={"name": "Kept"})
        user_id = await settle(client, db)

        response = await delete_account(client)
        gone = await client.get("/v1/auth/me")
        kept = (await other.get("/v1/workspaces")).json()

    assert response.status_code == 204
    assert "provenance_session" not in client.cookies
    assert gone.status_code == 401
    assert await count(db, User, User.id == user_id) == 0
    assert await count(db, AuthSession, AuthSession.user_id == user_id) == 0
    assert await count(db, Workspace, Workspace.owner_id == user_id) == 0
    assert await count(db, Conversation) == 0
    assert await count(db, Feedback) == 0
    assert await count(db, Job, Job.kind == "purge_workspace") == 2
    assert [w["name"] for w in kept] == ["Kept"]


async def test_wrong_password_deletes_nothing_and_keeps_the_session(
    client: AsyncClient, db: AsyncSession
) -> None:
    user_id = await settle(client, db)

    response = await delete_account(client, "not my password")
    me = await client.get("/v1/auth/me")

    assert response.status_code == 403
    assert response.json()["error"]["message"] == "That password is not correct."
    assert me.status_code == 200
    assert await count(db, Workspace, Workspace.owner_id == user_id) == 2


async def test_repeated_wrong_passwords_are_rate_limited(client: AsyncClient) -> None:
    await register_and_sign_in(client)

    statuses = [(await delete_account(client, "wrong password")).status_code for _ in range(6)]

    assert statuses == [403, 403, 403, 403, 403, 429]


async def test_demo_account_cannot_be_deleted(client: AsyncClient, db: AsyncSession) -> None:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})

    response = await delete_account(client, "anything at all")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "demo_protected"
    assert await count(db, User) == 1


async def test_the_email_can_register_again(client: AsyncClient) -> None:
    await register_and_sign_in(client)
    await delete_account(client)

    again = await register_and_sign_in(client)

    assert again["email"] == "maya@example.com"


@pytest.mark.buffered_telemetry
async def test_request_and_audit_rows_no_longer_name_the_user(
    app: FastAPI, client: AsyncClient, db: AsyncSession
) -> None:
    """Buffered, as in production: rows still waiting to be written must be cleared too."""
    user_id = await settle(client, db)

    await delete_account(client)
    await app.state.telemetry.flush()

    assert await count(db, RequestLog) > 0
    assert await count(db, RequestLog, RequestLog.user_id == user_id) == 0
    assert await count(db, AuditEvent, AuditEvent.action == "workspace.deleted") == 2
    assert await count(db, AuditEvent, AuditEvent.actor_user_id == user_id) == 0
