# Failure handling

What the system does when one dependency breaks, and the test that shows it. Nothing here claims an uptime figure (NFR-05): the aim is a labelled degrade or an actionable error, never a crash and never an answer that cannot be traced to a source.

| Failure | What the caller gets | Test |
|---|---|---|
| Reranker raises | Fusion-order results, `rerank_mode: rrf_fallback`, the request marked degraded | `retrieval/test_search.py::test_rerank_failure_falls_back_to_rrf` |
| Reranker slower than `RERANK_TIMEOUT_S` | The same fallback | `retrieval/test_search.py::test_rerank_timeout_falls_back` |
| Reranker busy: waiting behind the calls in the worker would pass 3/4 of the timeout, judged by the measured cost of a call (at most `RERANK_MAX_PENDING`) | The same fallback at once, instead of queueing behind CPU-bound work | `retrieval/test_search.py::test_a_busy_reranker_sheds_extra_searches_instead_of_queueing_them` |
| Embedding model fails at search | 503 `service_unavailable`, message names the embedding model | `resilience/test_failure_injection.py::test_search_with_the_embedder_failing_is_a_503_that_names_it` |
| Vector store down at search | 503 `service_unavailable`, message names the vector store | `resilience/test_failure_injection.py::test_search_with_the_vector_store_down_is_a_503_that_names_it` |
| Vector store down while answering | An `error` event (`service_unavailable`), no tokens, no model call, an assistant message stored with status `error` | `resilience/test_failure_injection.py::test_an_answer_with_the_vector_store_down_streams_an_error_and_invents_nothing` |
| Database or vector store down at `/readyz` | 503 with `waiting_for` naming each | `test_readiness.py::test_readyz_names_an_unreachable_vector_store`, `resilience/test_failure_injection.py::test_readyz_names_an_unreachable_database` |
| Answer model rate-limited | The next model in `ANSWER_MODELS`; if every model is busy, an `llm_rate_limited` error telling the user to wait | `answers/test_pipeline.py::test_rate_limited_model_fails_over`, `conversations/test_conversations_api.py::test_provider_failures_are_actionable` |
| Answer model refused (retired, renamed, server error) | The next model in `ANSWER_MODELS`, with the failed call recorded; a timeout is not retried. The daily answer check fails when the main model did not answer | `generation/test_client.py` |
| Answer model unavailable (bad key, region block) | An `llm_unavailable` error that says why; no invented text | `answers/test_pipeline.py::test_unavailable_model_raises_actionable_error` |
| Generated SQL fails the guard or the run | A document-only answer with a notice | `answers/test_pipeline.py::test_bad_sql_degrades_to_documents` |
| Embedder fails during ingestion | The job is retried with backoff, then the version is marked `failed` (`indexing_failed`); the previous version stays searchable | `ingest/test_worker.py::test_transient_failure_requeues_then_marks_failed_when_exhausted` |
| Worker killed mid-job | The lease expires, another worker reclaims the job, and no duplicate chunks appear; a job that keeps crashing stops at `max_attempts` | `ingest/test_worker.py::test_expired_lease_is_reclaimed`, `test_rerun_after_crash_leaves_no_duplicates`, `test_crash_looping_job_stops_at_max_attempts` |

**Not covered:** a stage that exceeds its own timeout without a fallback (embedding 60 s, retrieval 10 s) surfaces as an internal error rather than `service_unavailable`.
