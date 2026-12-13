"""Application settings, validated at startup from environment variables and `.env`."""

from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from provenance.core.cpu import available_cpus

REPO_ROOT = Path(__file__).resolve().parents[5]
DEV_SESSION_SECRET = "dev-only-insecure-session-secret-change-me"  # noqa: S105 - placeholder, rejected in production


class Settings(BaseSettings):
    """Runtime configuration. Unknown variables are ignored; invalid values fail fast."""

    # Blank values (GROQ_API_KEY= in a copied .env.example) mean unset, not an empty string.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    app_env: Literal["local", "test", "production"] = "local"
    database_url: str = (
        "postgresql+psycopg://provenance:provenance@127.0.0.1:5432/provenance?connect_timeout=5"
    )
    qdrant_url: str = "http://127.0.0.1:6333"
    qdrant_api_key: SecretStr | None = None  # Qdrant Cloud; a local Qdrant needs none
    groq_api_key: SecretStr | None = None
    groq_base_url: str = "https://api.groq.com/openai/v1"
    # Evaluation only (never used at runtime): judge model for RAGAS, see evaluation/judging.py.
    gemini_api_key: SecretStr | None = None
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    gemini_judge_model: str = "gemini-3.5-flash-lite"
    groq_judge_model: str = "openai/gpt-oss-20b"
    # Answer models in preference order; the next one is used when the first has no quota left.
    answer_models: list[str] = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]
    sql_model: str = "openai/gpt-oss-20b"
    model_requests_per_minute: int = 30  # Groq free plan, per model
    model_tokens_per_minute: int = 8_000
    llm_timeout_s: float = 30.0
    llm_max_wait_s: float = 8.0  # queue this long for free-tier quota before giving up
    # off: call Groq; replay: answer only from recorded cassettes; record: call Groq and save.
    llm_cassettes: Literal["off", "replay", "record"] = "off"
    llm_cassette_dir: Path = REPO_ROOT / "eval" / "cassettes"
    answer_max_tokens: int = 700
    # Per user, so one person cannot spend the shared free quota for everyone.
    register_per_ip_hour: int = 5
    register_total_hour: int = 50
    demo_logins_per_ip_minute: int = 60
    questions_per_minute: int = 5
    questions_per_hour: int = 60
    # Accounts allowed to see the service-wide operator overview.
    operator_emails: list[str] = ["demo@provenance.local"]
    answer_cache_ttl_s: int = 86_400  # identical question over unchanged documents
    context_max_sources: int = 6
    context_max_words: int = 1_800  # ~2.4K tokens: one answer must fit the free 8K tokens/minute
    citation_support_min: float = 0.5  # FlashRank score a cited sentence needs
    citation_lexical_min: float = 0.6  # word-overlap fallback when the reranker is unavailable
    # Below this top rerank score the workspace has nothing on the question: abstain, no LLM call.
    relevance_floor: float = 0.05  # every answerable golden question scored >= 0.08
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    demo_mode: bool = True

    session_secret: SecretStr = SecretStr(DEV_SESSION_SECRET)
    session_ttl_hours: int = 12
    session_idle_minutes: int = 120
    allowed_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    max_file_bytes: int = 10 * 1024 * 1024
    # Stored files live in Postgres, whose free tier holds 0.5 GB for everything.
    user_storage_bytes: int = 100 * 1024 * 1024
    total_storage_bytes: int = 300 * 1024 * 1024
    qdrant_collection: str = "chunks"
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    embedding_dimension: int = 384
    # BGE v1.5 retrieval instruction, prepended to queries only (documents are embedded as-is).
    embedding_query_prefix: str = "Represent this sentence for searching relevant passages: "
    sparse_model: str = "Qdrant/bm25"
    fastembed_cache_dir: Path | None = REPO_ROOT / ".cache" / "fastembed"
    reranker_model: str = "ms-marco-MiniLM-L-12-v2"
    flashrank_cache_dir: Path = REPO_ROOT / ".cache" / "flashrank"
    search_candidates: int = 40
    # Reranked per search. Fewer than 20 costs research recall on the held-out split (8 gave 0.61
    # against 0.81; docs/load-report.md has the grid), so the pool stays wide, the passages short.
    rerank_candidates: int = 20
    # Truncation per pair. 320 scores research chunks (up to 320 tokens) nearly whole; 256 sits on
    # the recall floor. One vCPU scores 20 company-length pairs at 320 in about 2-2.8 s (research:
    # about 4 s).
    rerank_max_tokens: int = 320
    rerank_timeout_s: float = 4.0
    # Most rerank calls in the worker at once (running plus waiting, timed-out ones included). A
    # search that would wait past 3/4 of the timeout behind them, judged by the measured cost of a
    # call, skips reranking and says so instead of queueing behind CPU-bound work.
    rerank_max_pending: int = 3
    # Telemetry rows are queued and written together this often, off the request path (0 writes
    # each row at once). At most `telemetry_buffer_max` wait; beyond that the oldest are dropped.
    telemetry_flush_interval_s: float = 1.0
    telemetry_buffer_max: int = 1000
    # Load the models in the background at startup so the first search is fast. Tests turn it off.
    warm_models_on_start: bool = True
    # Run the ingestion worker inside the API process (the cloud's single container).
    run_worker: bool = False
    # The shared demo account: visitors' conversations and uploads are cleared while the app is
    # awake (0 turns it off). Seeded documents and other users are never touched.
    demo_tidy_interval_s: int = 1800
    demo_conversation_max_age_h: int = 2
    demo_upload_max_age_h: int = 24
    sql_max_rows: int = 200
    sql_timeout_s: float = 5.0
    max_pages: int = 200
    # Folder holding Tesseract's eng.traineddata (env TESSDATA_PREFIX). Unset turns OCR off.
    tessdata_prefix: Path | None = None
    ocr_max_pages: int = 40  # OCR takes seconds per page on one CPU
    max_table_rows: int = 50_000
    file_link_ttl_s: int = 300
    # Peers whose X-Forwarded-For is trusted for client IPs (e.g. the web app proxy).
    trusted_proxies: list[str] = []
    # Proxies in front of the API whose addresses vary: 0 locally, 2 in the cloud (Vercel, Azure).
    forwarded_hops: int = 0
    # /metrics is public when served; the cloud turns it off (it would be reachable via /api).
    expose_metrics: bool = True
    profiles_dir: Path = REPO_ROOT / "profiles"
    # Send OpenTelemetry spans to this OTLP/HTTP collector (e.g. http://collector:4318).
    otel_exporter_otlp_endpoint: str | None = None
    # ONNX threads for the embedder and reranker. Unset means the CPUs this process may use, at
    # most four: these small models stop scaling there, and several searches at once each running
    # a full-width pool oversubscribe a big machine as badly as the host-core default does a small
    # container.
    onnx_threads: int | None = None

    @property
    def inference_threads(self) -> int:
        return self.onnx_threads or min(available_cpus(), 4)

    @model_validator(mode="after")
    def _require_real_secret_in_production(self) -> Self:
        secret = self.session_secret.get_secret_value()
        if self.app_env == "production" and (secret == DEV_SESSION_SECRET or len(secret) < 32):
            msg = "SESSION_SECRET must be set to a random value of at least 32 characters"
            raise ValueError(msg)
        return self


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings instance."""
    return Settings()
