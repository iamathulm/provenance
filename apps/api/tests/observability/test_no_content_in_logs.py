"""NFR-07/08: no question text, document text or card number reaches a log line or a telemetry row.

A question carrying a sentinel word and a card number is answered over a document carrying a
sentinel sentence, through the real API. Every structured log event, every standard-library log
record and every row of every telemetry table is then searched for the three strings.
"""

import logging

import pytest
import structlog
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conversations.test_conversations_api import ask, use_llm
from tests.ingest.harness import Harness

QUESTION_SENTINEL = "SENTINEL-4f9c"
CARD = "4111 1111 1111 1111"
DOCUMENT_SENTENCE = "The orchid watering interval is SENTINEL-DOC-8d2e minutes."
QUESTION = f"{QUESTION_SENTINEL} what is the orchid watering interval, charged to card {CARD}?"
FORBIDDEN = (
    QUESTION_SENTINEL,
    CARD,
    CARD.replace(" ", ""),
    "SENTINEL-DOC-8d2e",
    "orchid watering interval",
)
TELEMETRY_TABLES = ("request_logs", "stage_spans", "provider_calls", "guardrail_events")


@pytest.fixture
async def conversation(client: AsyncClient, harness: Harness) -> str:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    await harness.upload("orchids.txt", f"# Orchids\n\n{DOCUMENT_SENTENCE}\n".encode())
    await harness.worker.run_until_idle()
    created = await client.post(f"/v1/workspaces/{harness.workspace_id}/conversations", json={})
    return f"/v1/workspaces/{harness.workspace_id}/conversations/{created.json()['id']}"


@pytest.mark.buffered_telemetry
async def test_questions_and_documents_stay_out_of_logs_and_telemetry(
    app: FastAPI,
    client: AsyncClient,
    harness: Harness,
    conversation: str,
    db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    use_llm(app, harness, "The interval is stated in the orchid note [S1].")

    with structlog.testing.capture_logs() as events, caplog.at_level(logging.DEBUG):
        answered = await ask(client, conversation, QUESTION)
        await client.post(f"/v1/workspaces/{harness.workspace_id}/search", json={"query": QUESTION})
    await app.state.telemetry.flush()
    rows = {
        table: [dict(row) for row in (await db.execute(text(f"SELECT * FROM {table}"))).mappings()]  # noqa: S608 - fixed table names
        for table in TELEMETRY_TABLES
    }

    stored = (await db.execute(text("SELECT content FROM messages"))).scalars().all()

    # The scan must be looking at something: the answer ran, logs were written, rows exist, and
    # the question is where it belongs (the conversation), so a leak elsewhere would be real.
    assert any(QUESTION_SENTINEL in content for content in stored)
    assert answered[-1][0] == "final"
    assert answered[-1][1]["status"] == "answered"
    assert events or caplog.records
    assert rows["request_logs"]
    assert rows["stage_spans"]
    haystack = "\n".join(
        [repr(event) for event in events]
        + [record.getMessage() + repr(record.args) for record in caplog.records]
        + [repr(row) for table_rows in rows.values() for row in table_rows]
    )
    leaked = [needle for needle in FORBIDDEN if needle in haystack]
    assert leaked == []
