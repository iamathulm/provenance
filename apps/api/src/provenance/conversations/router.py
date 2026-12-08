"""Conversation endpoints, the streamed chat answer (Server-Sent Events) and citation sources.

`POST …/messages` streams `stage`, `token` and finally `final` (the stored, verified message) or
`error` (an actionable message; the conversation stays usable). The answer runs in its own
database session because the response outlives the request's dependency-scoped session.
"""

import asyncio
import json
import time
import uuid
from collections.abc import AsyncIterator, Callable
from datetime import datetime
from typing import Literal

import structlog
from fastapi import APIRouter, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.answers.pipeline import (
    AnswerDeps,
    Answerer,
    FinalEvent,
    StageEvent,
    TokenEvent,
)
from provenance.api.dependencies import AppSettings
from provenance.auth.dependencies import CurrentUser, SessionId
from provenance.conversations.cache import (
    CACHE_NOTICE,
    CACHEABLE_STATUSES,
    cache_key,
    corpus_version,
    get_cached,
    put_cached,
)
from provenance.conversations.feedback import Rating, ratings_by_message, set_feedback
from provenance.conversations.models import Conversation, Message
from provenance.conversations.service import (
    answer_message,
    cache_payload,
    count_messages,
    create_conversation,
    delete_conversation,
    get_conversation,
    list_conversations,
    list_messages,
    recent_exchanges,
    resolve_source,
)
from provenance.core.config import Settings
from provenance.core.context import RequestContext, correlation_id_var
from provenance.core.errors import AppError
from provenance.db.engine import DbSession
from provenance.documents.models import DocumentVersion
from provenance.documents.router import AnchorOut, anchor_out
from provenance.guardrails.pii import redact
from provenance.retrieval.search import Searcher
from provenance.workspaces.dependencies import OwnedWorkspace

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["conversations"])
log = structlog.get_logger()
NEW_TITLE = "New conversation"
DELETED_TEXT = "This conversation was deleted before the answer finished."


class ConversationIn(BaseModel):
    title: str | None = Field(default=None, max_length=120)


class ConversationOut(BaseModel):
    id: uuid.UUID
    title: str
    created_at: datetime
    message_count: int = 0


class MessageIn(BaseModel):
    question: str = Field(min_length=1, max_length=2_000)


class CitationOut(BaseModel):
    id: str  # the [S1] marker the answer text uses
    kind: Literal["chunk", "rows"]
    document_id: uuid.UUID
    version_id: uuid.UUID | None
    chunk_id: uuid.UUID | None
    title: str
    location: str
    excerpt: str
    support: float
    sheet: str | None
    rows: list[int]


class GuardrailOut(BaseModel):
    name: str
    stage: Literal["input", "context", "output"]
    action: Literal["flag", "redact", "block", "quarantine"]
    rule: str
    detail: str


class RouteOut(BaseModel):
    kind: Literal["docs", "table", "both"]
    reasons: list[str]


class MessageOut(BaseModel):
    id: uuid.UUID
    role: str
    content: str
    status: str | None
    citations: list[CitationOut]
    guardrails: list[GuardrailOut]
    notices: list[str]
    route: RouteOut | None
    sql: str | None
    model: str | None
    prompt_version: str | None
    latency_ms: float | None
    ttft_ms: float | None
    feedback: Rating | None  # the current user's rating
    correlation_id: str | None  # the request that produced it; shown with failed answers
    created_at: datetime


class FeedbackIn(BaseModel):
    rating: Rating
    comment: str | None = Field(default=None, max_length=500)


class FeedbackOut(BaseModel):
    message_id: uuid.UUID
    rating: Rating
    comment: str | None


class SourceOut(BaseModel):
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    version_id: uuid.UUID
    document_title: str
    filename: str
    anchor: AnchorOut
    text: str
    stored_file_id: uuid.UUID  # the original file of the cited version, for "Open original"


def _conversation_out(conversation: Conversation, message_count: int = 0) -> ConversationOut:
    return ConversationOut(
        id=conversation.id,
        title=conversation.title,
        created_at=conversation.created_at,
        message_count=message_count,
    )


def _message_out(message: Message, feedback: str | None = None) -> MessageOut:
    return MessageOut(
        id=message.id,
        role=message.role,
        content=message.content,
        status=message.status,
        citations=[CitationOut.model_validate(c) for c in message.citations or []],
        guardrails=[GuardrailOut.model_validate(g) for g in message.guardrails or []],
        notices=message.notices or [],
        route=RouteOut.model_validate(message.route) if message.route else None,
        sql=message.sql,
        model=message.model,
        prompt_version=message.prompt_version,
        latency_ms=message.latency_ms,
        ttft_ms=message.ttft_ms,
        feedback=feedback,
        correlation_id=message.correlation_id,
        created_at=message.created_at,
    )


def _sse(event: str, data: object) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _error_event(code: str, message: str, ctx: RequestContext) -> str:
    return _sse("error", {"code": code, "message": message, "correlation_id": ctx.correlation_id})


async def _is_deleted(session: AsyncSession, conversation_id: uuid.UUID) -> bool:
    """After a failure: roll back, then ask the database whether the chat is still there."""
    await session.rollback()
    return await session.get(Conversation, conversation_id, populate_existing=True) is None


async def _store_error(
    session: AsyncSession, conversation_id: uuid.UUID, text: str, correlation_id: str
) -> None:
    """Record a failed answer. A chat deleted while it was being answered keeps nothing."""
    session.add(
        Message(
            conversation_id=conversation_id,
            role="assistant",
            content=text,
            status="error",
            correlation_id=correlation_id,
        )
    )
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()


async def _store_interrupted(
    session_factory: Callable[[], AsyncSession], conversation_id: uuid.UUID, ctx: RequestContext
) -> None:
    async with session_factory() as session:
        await _store_error(
            session,
            conversation_id,
            "The answer was interrupted before it finished.",
            ctx.correlation_id,
        )


def _answerer(request: Request, settings: Settings) -> Answerer:
    state = request.app.state
    return Answerer(
        AnswerDeps(
            settings=settings,
            searcher=Searcher(
                state.embedder,
                state.chunk_index,
                state.reranker,
                state.telemetry,
                settings,
                state.profiles,
            ),
            llm=state.llm,
            reranker=state.reranker,
            recorder=state.telemetry,
            answer_prompt=state.prompts["answer"],
            sql_prompt=state.prompts["sql"],
        )
    )


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
async def create(
    body: ConversationIn,
    workspace: OwnedWorkspace,
    user: CurrentUser,
    session_id: SessionId,
    db: DbSession,
) -> ConversationOut:
    return _conversation_out(await create_conversation(db, workspace, user, session_id, body.title))


@router.get("/conversations")
async def list_all(
    workspace: OwnedWorkspace, user: CurrentUser, session_id: SessionId, db: DbSession
) -> list[ConversationOut]:
    conversations = await list_conversations(db, workspace, user, session_id)
    counts = await count_messages(db, [c.id for c in conversations])
    return [_conversation_out(c, counts.get(c.id, 0)) for c in conversations]


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove(
    conversation_id: uuid.UUID,
    workspace: OwnedWorkspace,
    user: CurrentUser,
    session_id: SessionId,
    db: DbSession,
) -> None:
    conversation = await get_conversation(db, workspace, user, session_id, conversation_id)
    await delete_conversation(db, conversation)


@router.get("/conversations/{conversation_id}/messages")
async def messages(
    conversation_id: uuid.UUID,
    workspace: OwnedWorkspace,
    user: CurrentUser,
    session_id: SessionId,
    db: DbSession,
) -> list[MessageOut]:
    conversation = await get_conversation(db, workspace, user, session_id, conversation_id)
    ratings = await ratings_by_message(db, conversation, user)
    return [_message_out(m, ratings.get(m.id)) for m in await list_messages(db, conversation)]


@router.put("/conversations/{conversation_id}/messages/{message_id}/feedback")
async def feedback(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    body: FeedbackIn,
    workspace: OwnedWorkspace,
    user: CurrentUser,
    session_id: SessionId,
    db: DbSession,
) -> FeedbackOut:
    conversation = await get_conversation(db, workspace, user, session_id, conversation_id)
    saved = await set_feedback(db, conversation, user, message_id, body.rating, body.comment)
    return FeedbackOut(message_id=saved.message_id, rating=body.rating, comment=saved.comment)


@router.post(
    "/conversations/{conversation_id}/messages",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def ask(
    conversation_id: uuid.UUID,
    body: MessageIn,
    request: Request,
    workspace: OwnedWorkspace,
    user: CurrentUser,
    session_id: SessionId,
    db: DbSession,
    settings: AppSettings,
) -> StreamingResponse:
    conversation = await get_conversation(db, workspace, user, session_id, conversation_id)
    request.app.state.question_limiter.check_and_record(user.id)
    ctx = RequestContext(correlation_id_var.get(), user_id=user.id, workspace_id=workspace.id)
    answerer = _answerer(request, settings)
    session_factory = request.app.state.session_factory
    prompt_version = request.app.state.prompts["answer"].version
    telemetry = request.app.state.telemetry

    async def events() -> AsyncIterator[str]:
        started = time.perf_counter()
        async with session_factory() as session:
            try:
                chat = await session.get_one(Conversation, conversation.id)
                history = await recent_exchanges(session, chat)
                question = redact(body.question.strip())
                session.add(Message(conversation_id=chat.id, role="user", content=question))
                if chat.title == NEW_TITLE:
                    chat.title = question[:120]
                await session.commit()
                corpus = await corpus_version(session, workspace.id)
                key = cache_key(
                    workspace.id,
                    body.question,
                    history,
                    prompt_version,
                    settings.answer_models,
                    corpus,
                )
                cached = await get_cached(session, workspace.id, key, settings.answer_cache_ttl_s)
                if cached is not None:
                    message = Message(conversation_id=chat.id, **cached)
                    message.notices = [*cached["notices"], CACHE_NOTICE]
                    message.correlation_id = ctx.correlation_id
                    message.latency_ms = (time.perf_counter() - started) * 1000
                    session.add(message)
                    await session.commit()
                    telemetry.record_answer(message.status or "answered", message.latency_ms)
                    yield _sse("final", _message_out(message).model_dump(mode="json"))
                    return
            except SQLAlchemyError:
                # Every write above needs the chat to exist; it may have gone a moment ago.
                if not await _is_deleted(session, conversation_id):
                    raise
                yield _error_event("conversation_deleted", DELETED_TEXT, ctx)
                return
            try:
                ttft_ms: float | None = None
                async for event in answerer.run(session, ctx, workspace.id, body.question, history):
                    if isinstance(event, StageEvent):
                        yield _sse("stage", {"stage": event.stage})
                    elif isinstance(event, TokenEvent):
                        if ttft_ms is None:
                            ttft_ms = (time.perf_counter() - started) * 1000
                        yield _sse("token", {"text": event.text})
                    elif isinstance(event, FinalEvent):
                        message = answer_message(chat, event.answer, ctx.correlation_id)
                        message.latency_ms = (time.perf_counter() - started) * 1000
                        message.ttft_ms = ttft_ms
                        session.add(message)
                        answer = event.answer
                        if answer.status in CACHEABLE_STATUSES and not answer.degraded:
                            await put_cached(
                                session, workspace.id, key, cache_payload(message), chat.id
                            )
                        await session.commit()
                        await telemetry.record_guardrails(ctx, event.answer.guardrails)
                        telemetry.record_answer(event.answer.status, message.latency_ms)
                        yield _sse("final", _message_out(message).model_dump(mode="json"))
            except asyncio.CancelledError:
                # The client went away mid-answer: leave a record so the question is not orphaned.
                await asyncio.shield(_store_interrupted(session_factory, conversation_id, ctx))
                raise
            except Exception as error:
                if await _is_deleted(session, conversation_id):
                    # Not a fault, and the failed insert must not be logged: it carries the answer.
                    code, text = "conversation_deleted", DELETED_TEXT
                elif isinstance(error, AppError):
                    code, text = error.code, error.message
                else:
                    log.exception("answer_failed", correlation_id=ctx.correlation_id)
                    code, text = (
                        "internal_error",
                        "Something went wrong while answering. Try again.",
                    )
                await _store_error(session, conversation_id, text, ctx.correlation_id)
                yield _error_event(code, text, ctx)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        # Tell compressing or buffering proxies (the web /api rewrite, nginx, hosting front ends)
        # to pass events through as they happen.
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get("/sources/{chunk_id}")
async def source(chunk_id: uuid.UUID, workspace: OwnedWorkspace, db: DbSession) -> SourceOut:
    chunk, document = await resolve_source(db, workspace, chunk_id)
    version = await db.get_one(DocumentVersion, chunk.version_id)
    return SourceOut(
        chunk_id=chunk.id,
        document_id=document.id,
        version_id=chunk.version_id,
        document_title=document.title,
        filename=document.filename,
        anchor=anchor_out(chunk),
        text=chunk.text,
        stored_file_id=version.stored_file_id,
    )
