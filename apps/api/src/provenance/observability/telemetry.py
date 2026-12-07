"""Writes telemetry rows. A telemetry failure is logged and swallowed — it never fails a request."""

import asyncio
import contextlib
import uuid
from collections import deque
from collections.abc import Callable
from datetime import UTC, datetime

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.core.context import RequestContext
from provenance.core.pipeline import SpanRecorder, StageOutcome
from provenance.db.base import Base
from provenance.generation.client import ProviderCall
from provenance.guardrails.guards import GuardrailDecision
from provenance.observability import metrics
from provenance.observability.models import (
    GuardrailEvent,
    ProviderCallLog,
    RequestLog,
    StageSpan,
)

log = structlog.get_logger()


class TelemetryRecorder(SpanRecorder):
    """With `flush_interval_s > 0` rows are queued and written together by a background task, so
    the request that produced them never waits on the database; the queue holds at most
    `max_buffered` rows (the oldest are dropped and counted). `0` writes each row at once."""

    def __init__(
        self,
        session_factory: Callable[[], AsyncSession],
        flush_interval_s: float = 0.0,
        max_buffered: int = 1000,
    ) -> None:
        self._session_factory = session_factory
        self._flush_interval_s = flush_interval_s
        self._max_buffered = max_buffered
        self._queue: deque[Base] = deque()
        self._flush_lock = asyncio.Lock()
        self._stopping = asyncio.Event()
        self._task: asyncio.Task[None] | None = None

    async def record(
        self,
        ctx: RequestContext,
        stage: str,
        outcome: StageOutcome,
        duration_ms: float,
        error_class: str | None,
    ) -> None:
        metrics.STAGE_DURATION.labels(stage, outcome).observe(duration_ms / 1000)
        await self._write(
            StageSpan(
                correlation_id=ctx.correlation_id,
                workspace_id=ctx.workspace_id,
                stage=stage,
                outcome=outcome,
                duration_ms=duration_ms,
                error_class=error_class,
            )
        )

    async def record_request(
        self,
        correlation_id: str,
        method: str,
        route: str,
        status_code: int,
        duration_ms: float,
        user_id: uuid.UUID | None,
    ) -> None:
        await self._write(
            RequestLog(
                correlation_id=correlation_id,
                method=method,
                route=route,
                status_code=status_code,
                duration_ms=duration_ms,
                user_id=user_id,
            )
        )

    async def record_provider_call(self, ctx: RequestContext, call: ProviderCall) -> None:
        metrics.LLM_CALLS.labels(call.model, call.purpose, call.status).inc()
        metrics.LLM_TOKENS.labels(call.model, "prompt").inc(call.prompt_tokens)
        metrics.LLM_TOKENS.labels(call.model, "completion").inc(call.completion_tokens)
        await self._write(
            ProviderCallLog(
                correlation_id=ctx.correlation_id,
                workspace_id=ctx.workspace_id,
                provider=call.provider,
                model=call.model,
                purpose=call.purpose,
                status=call.status,
                duration_ms=call.duration_ms,
                prompt_tokens=call.prompt_tokens,
                completion_tokens=call.completion_tokens,
            )
        )

    async def record_guardrails(
        self, ctx: RequestContext, decisions: list[GuardrailDecision]
    ) -> None:
        for decision in decisions:
            metrics.GUARDRAIL_ACTIONS.labels(decision.name, decision.action).inc()
            await self._write(
                GuardrailEvent(
                    correlation_id=ctx.correlation_id,
                    workspace_id=ctx.workspace_id,
                    name=decision.name,
                    stage=decision.stage,
                    action=decision.action,
                    rule=decision.rule,
                )
            )

    def record_answer(self, status: str, latency_ms: float) -> None:
        metrics.ANSWERS.labels(status).inc()
        metrics.ANSWER_LATENCY.observe(latency_ms / 1000)

    def start(self) -> None:
        """Begin flushing in the background (a no-op when writing through)."""
        if self._flush_interval_s > 0 and self._task is None:
            self._stopping = asyncio.Event()
            self._task = asyncio.create_task(self._flush_forever())

    async def stop(self) -> None:
        """Stop the background task and write whatever is still queued."""
        if self._task is not None:
            self._stopping.set()
            await self._task
            self._task = None
        await self.flush()

    async def flush(self) -> None:
        """Write every queued row in one transaction. A failure is logged and the rows are lost."""
        async with self._flush_lock:
            if not self._queue:
                return
            rows = list(self._queue)
            self._queue.clear()
            await self._commit(rows)

    async def _flush_forever(self) -> None:
        while not self._stopping.is_set():
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._stopping.wait(), self._flush_interval_s)
            await self.flush()

    async def _write(self, row: Base) -> None:
        if self._flush_interval_s <= 0:
            await self._commit([row])
            return
        # The table's default is the time of the insert; a queued row keeps the time it happened.
        row.created_at = datetime.now(UTC)  # type: ignore[attr-defined]
        if len(self._queue) >= self._max_buffered:
            self._queue.popleft()
            metrics.TELEMETRY_ROWS_DROPPED.inc()
        self._queue.append(row)

    async def _commit(self, rows: list[Base]) -> None:
        try:
            async with self._session_factory() as session:
                session.add_all(rows)
                await session.commit()
        except Exception as error:
            metrics.TELEMETRY_ROWS_DROPPED.inc(len(rows))
            log.warning("telemetry_write_failed", error_class=type(error).__name__)
