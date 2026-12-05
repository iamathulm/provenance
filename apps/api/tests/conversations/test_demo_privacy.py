"""Everyone using the live demo signs in as one account, so a visit must only see its own chats."""

import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.conversations.models import Conversation, Message
from tests.ingest.harness import Harness


@asynccontextmanager
async def visit(make_client: Callable[[], AsyncClient]) -> AsyncIterator[AsyncClient]:
    """A new browser opening the demo: its own cookie jar, its own session."""
    async with make_client() as client:
        response = await client.post("/v1/auth/demo-login", json={"account": "primary"})
        assert response.status_code == 200
        yield client


def conversations_url(harness: Harness) -> str:
    return f"/v1/workspaces/{harness.workspace_id}/conversations"


async def start_conversation(client: AsyncClient, harness: Harness) -> str:
    created = await client.post(conversations_url(harness), json={})
    assert created.status_code == 201
    return str(created.json()["id"])


async def test_a_demo_visit_does_not_list_another_visits_conversations(
    client_factory: Callable[[], AsyncClient], harness: Harness
) -> None:
    async with visit(client_factory) as first, visit(client_factory) as second:
        await start_conversation(first, harness)

        listing = await second.get(conversations_url(harness))

    assert listing.json() == []


async def test_another_demo_visit_gets_404_for_messages_feedback_and_ask(
    client_factory: Callable[[], AsyncClient], harness: Harness, db: AsyncSession
) -> None:
    async with visit(client_factory) as first, visit(client_factory) as second:
        conversation_id = await start_conversation(first, harness)
        answer = Message(
            conversation_id=uuid.UUID(conversation_id),
            role="assistant",
            content="Land within 90 seconds.",
            status="answered",
        )
        db.add(answer)
        await db.commit()
        base = f"{conversations_url(harness)}/{conversation_id}"

        read = await second.get(f"{base}/messages")
        rate = await second.put(f"{base}/messages/{answer.id}/feedback", json={"rating": "up"})
        ask = await second.post(f"{base}/messages", json={"question": "Where is it?"})

    assert [read.status_code, rate.status_code, ask.status_code] == [404, 404, 404]


async def test_the_same_visit_keeps_its_history_after_a_reload(
    client_factory: Callable[[], AsyncClient], harness: Harness
) -> None:
    async with visit(client_factory) as client:
        created = await start_conversation(client, harness)

        listing = await client.get(conversations_url(harness))

    assert [c["id"] for c in listing.json()] == [created]


async def test_regular_users_share_history_across_sessions(
    client_factory: Callable[[], AsyncClient],
) -> None:
    credentials = {"email": "maya@example.com", "password": "correct horse battery"}
    async with client_factory() as laptop, client_factory() as phone:
        registered = await laptop.post(
            "/v1/auth/register", json={**credentials, "display_name": "Maya"}
        )
        assert registered.status_code == 201
        workspace = await laptop.post("/v1/workspaces", json={"name": "Maya's notes"})
        url = f"/v1/workspaces/{workspace.json()['id']}/conversations"
        created = await laptop.post(url, json={})
        await phone.post("/v1/auth/login", json=credentials)

        listing = await phone.get(url)

    assert [c["id"] for c in listing.json()] == [created.json()["id"]]


async def test_signing_out_removes_the_visit_conversations(
    client_factory: Callable[[], AsyncClient], harness: Harness, db: AsyncSession
) -> None:
    async with visit(client_factory) as first:
        await start_conversation(first, harness)
        await first.post("/v1/auth/logout")

    async with visit(client_factory) as next_visit:
        listing = await next_visit.get(conversations_url(harness))
    remaining = await db.scalar(select(func.count()).select_from(Conversation))

    assert listing.json() == []
    assert remaining == 0


async def test_a_regular_users_history_survives_signing_out_and_back_in(
    client_factory: Callable[[], AsyncClient],
) -> None:
    credentials = {"email": "maya@example.com", "password": "correct horse battery"}
    async with client_factory() as browser:
        await browser.post("/v1/auth/register", json={**credentials, "display_name": "Maya"})
        workspace = await browser.post("/v1/workspaces", json={"name": "Maya's notes"})
        url = f"/v1/workspaces/{workspace.json()['id']}/conversations"
        created = await browser.post(url, json={})
        await browser.post("/v1/auth/logout")
        await browser.post("/v1/auth/login", json=credentials)

        listing = await browser.get(url)

    assert [c["id"] for c in listing.json()] == [created.json()["id"]]
