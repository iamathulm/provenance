"""Deleting a chat removes its messages, ratings and any cached copy of its answers."""

import uuid
from collections.abc import AsyncIterator, Callable

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.conversations import router as chat_router
from provenance.conversations.cache import put_cached
from provenance.conversations.models import AnswerCache, Conversation, Feedback, Message
from provenance.conversations.router import _store_interrupted
from provenance.core.context import RequestContext
from provenance.generation.client import LLMClient
from provenance.generation.limiter import ModelLimits, TokenLimiter
from provenance.generation.providers import ChatRequest, Delta
from tests.conftest import TEST_DATABASE_URL
from tests.conversations.test_conversations_api import QUESTION, ask, use_llm
from tests.generation.fakes import ScriptedProvider
from tests.ingest.harness import Harness

ANSWER = "Land within 90 seconds and swap the pack [S1]."


async def count(db: AsyncSession, model: type) -> int:
    return await db.scalar(select(func.count()).select_from(model)) or 0


async def test_delete_removes_messages_and_feedback(
    app: FastAPI, client: AsyncClient, harness: Harness, conversation: str, db: AsyncSession
) -> None:
    use_llm(app, harness, ANSWER)
    final = (await ask(client, conversation, QUESTION))[-1][1]
    await client.put(f"{conversation}/messages/{final['id']}/feedback", json={"rating": "up"})

    response = await client.delete(conversation)

    assert response.status_code == 204
    assert [await count(db, m) for m in (Conversation, Message, Feedback)] == [0, 0, 0]


async def test_delete_removes_only_the_cached_answers_of_that_chat(
    app: FastAPI, client: AsyncClient, harness: Harness, conversation: str, db: AsyncSession
) -> None:
    use_llm(app, harness, ANSWER)
    chats = f"/v1/workspaces/{harness.workspace_id}/conversations"
    other = f"{chats}/{(await client.post(chats, json={})).json()['id']}"
    await ask(client, conversation, QUESTION)
    await ask(client, other, "how fast must the pack be swapped after a battery fault?")
    cached_before = await count(db, AnswerCache)

    await client.delete(conversation)
    left = (await db.scalars(select(AnswerCache.payload))).all()

    assert cached_before == 2
    assert [payload["origin"] for payload in left] == [other.rsplit("/", 1)[1]]


async def test_a_cached_answer_is_still_served_to_the_next_chat(
    app: FastAPI, client: AsyncClient, harness: Harness, conversation: str
) -> None:
    provider = use_llm(app, harness, ANSWER)
    chats = f"/v1/workspaces/{harness.workspace_id}/conversations"
    await ask(client, conversation, QUESTION)
    other = f"{chats}/{(await client.post(chats, json={})).json()['id']}"

    final = (await ask(client, other, QUESTION))[-1]

    assert final[0] == "final"
    assert len(provider.requests) == 1


async def test_an_entry_cached_before_origins_were_recorded_is_removed(
    client: AsyncClient, harness: Harness, conversation: str, db: AsyncSession
) -> None:
    await put_cached(db, harness.workspace_id, "k" * 64, {"content": "Old answer."})
    await db.commit()

    await client.delete(conversation)

    assert await count(db, AnswerCache) == 0


async def test_second_delete_is_404(client: AsyncClient, conversation: str) -> None:
    first = await client.delete(conversation)

    again = await client.delete(conversation)

    assert [first.status_code, again.status_code] == [204, 404]


async def test_demo_visitor_cannot_delete_another_sessions_chat(
    client: AsyncClient,
    client_factory: Callable[[], AsyncClient],
    conversation: str,
    db: AsyncSession,
) -> None:
    async with client_factory() as other_visit:
        await other_visit.post("/v1/auth/demo-login", json={"account": "primary"})
        response = await other_visit.delete(conversation)
    kept = await count(db, Conversation)
    own = await client.delete(conversation)

    assert [response.status_code, own.status_code] == [404, 204]
    assert kept == 1


class DeletesTheChatFirst(ScriptedProvider):
    """The user deletes the chat while the model is still writing the answer."""

    def __init__(self, session_factory: Callable[[], AsyncSession], chat_id: uuid.UUID) -> None:
        super().__init__(answer=ANSWER)
        self._session_factory = session_factory
        self._chat_id = chat_id

    async def stream(self, request: ChatRequest, model: str) -> AsyncIterator[Delta]:
        async with self._session_factory() as session:
            await session.execute(delete(Conversation).where(Conversation.id == self._chat_id))
            await session.commit()
        async for delta in super().stream(request, model):
            yield delta


async def test_delete_during_a_streaming_answer_ends_the_stream(
    app: FastAPI, client: AsyncClient, harness: Harness, conversation: str, db: AsyncSession
) -> None:
    use_llm(app, harness, ANSWER)
    chat_id = uuid.UUID(conversation.rsplit("/", 1)[1])
    app.state.llm = LLMClient(
        DeletesTheChatFirst(app.state.session_factory, chat_id),
        TokenLimiter(ModelLimits(30, 8_000), 0),
        app.state.telemetry,
    )

    events = await ask(client, conversation, QUESTION)

    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == "conversation_deleted"
    assert [await count(db, m) for m in (Conversation, Message, AnswerCache)] == [0, 0, 0]


async def test_a_dropped_stream_after_deletion_stores_nothing(
    app: FastAPI, db: AsyncSession
) -> None:
    await _store_interrupted(app.state.session_factory, uuid.uuid4(), RequestContext("probe"))

    assert await count(db, Message) == 0


def delete_now(chat_id: uuid.UUID) -> None:
    """Another tab deletes the chat, committed, from outside the request's own sessions."""
    engine = create_engine(TEST_DATABASE_URL)
    with engine.begin() as connection:
        connection.execute(delete(Conversation).where(Conversation.id == chat_id))
    engine.dispose()


class DeletesWhileLimiting:
    def __init__(self, chat_id: uuid.UUID) -> None:
        self.chat_id = chat_id

    def check_and_record(self, _: uuid.UUID) -> None:
        delete_now(self.chat_id)


@pytest.mark.parametrize("moment", ["before_the_stream", "before_the_question", "cached_answer"])
async def test_delete_just_as_a_question_is_sent_ends_the_stream(
    app: FastAPI,
    client: AsyncClient,
    harness: Harness,
    conversation: str,
    db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    moment: str,
) -> None:
    use_llm(app, harness, ANSWER)
    chat_id = uuid.UUID(conversation.rsplit("/", 1)[1])
    if moment == "before_the_stream":
        app.state.question_limiter = DeletesWhileLimiting(chat_id)
    elif moment == "before_the_question":
        read = chat_router.recent_exchanges

        async def history_then_delete(*args: object) -> object:
            found = await read(*args)  # type: ignore[arg-type]
            delete_now(chat_id)
            return found

        monkeypatch.setattr(chat_router, "recent_exchanges", history_then_delete)
    else:

        async def delete_then_hit(*_: object) -> dict[str, object]:
            delete_now(chat_id)
            return {"role": "assistant", "content": "Cached.", "status": "answered", "notices": []}

        monkeypatch.setattr(chat_router, "get_cached", delete_then_hit)

    events = await ask(client, conversation, QUESTION)

    assert [kind for kind, _ in events] == ["error"]
    assert events[-1][1]["code"] == "conversation_deleted"
    assert await count(db, Message) == 0
