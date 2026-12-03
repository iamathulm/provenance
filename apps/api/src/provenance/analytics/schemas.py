"""Response models for workspace analytics and the operator overview, key for key with the service
dicts, so the web client is typed from the OpenAPI contract instead of guessing."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel


class Percentiles(BaseModel):
    p50: float | None  # None when the period has no answers
    p95: float | None


class DayCount(BaseModel):
    date: date
    count: int


class Feedback(BaseModel):
    up: int
    down: int


class GuardrailCount(BaseModel):
    name: str
    action: str
    count: int


class TopDocument(BaseModel):
    document_id: uuid.UUID
    title: str
    citations: int


class AnalyticsOut(BaseModel):
    days: int
    questions_by_day: list[DayCount]
    statuses: dict[str, int]  # answered, abstained, blocked, error
    latency_ms: Percentiles
    ttft_ms: Percentiles
    feedback: Feedback
    guardrails: list[GuardrailCount]
    top_documents: list[TopDocument]
    documents: dict[str, int]  # latest version status counts
    degraded_answers: int


class DatabaseHealth(BaseModel):
    ok: bool
    latency_ms: float


class VectorStoreHealth(BaseModel):
    ok: bool
    points: int | None


class WorkerHealth(BaseModel):
    active_leases: int
    last_job_at: datetime | None
    live_workers: int  # heartbeat within the last 30 s
    last_beat_at: datetime | None


class LlmHealth(BaseModel):
    key_configured: bool
    cassettes: str


class Services(BaseModel):
    database: DatabaseHealth
    vector_store: VectorStoreHealth
    worker: WorkerHealth
    llm: LlmHealth


class ModelUsage(BaseModel):
    model: str
    purpose: str
    calls_24h: int
    errors_24h: int
    rate_limited_24h: int
    tokens_today: int
    tokens_per_day_limit: int


class EvalMetric(BaseModel):
    """A held-out score: its mean, a 95% bootstrap interval and how many items it rests on."""

    mean: float
    ci_low: float
    ci_high: float
    n: int


class LatestEval(BaseModel):
    created_at: str
    git_sha: str
    domains: dict[str, dict[str, EvalMetric]]  # domain -> metric -> score


class OperatorOut(BaseModel):
    services: Services
    queue: dict[str, int]
    models: list[ModelUsage]
    answers_24h: dict[str, int]
    latest_eval: LatestEval | None
