"""Deleting a workspace removes everything in it, at once in the database and by job in Qdrant."""

import asyncio
import dataclasses
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from qdrant_client import models
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.audit.models import AuditEvent
from provenance.conversations.cache import put_cached
from provenance.conversations.models import AnswerCache, Conversation, Message
from provenance.core.errors import _handle_integrity_error
from provenance.documents import service as document_service
from provenance.documents.models import Chunk, Document, DocumentVersion, VersionTable
from provenance.ingest.indexing import IndexStage
from provenance.ingest.models import Job
from provenance.storage.models import StoredFile
from tests.accounts import register_and_sign_in
from tests.ingest.harness import Harness

NOTES = b"# Battery fault\n\nLand within 90 seconds and swap the pack.\n"
FLEET = b"drone,hours\nalpha,12\nbravo,30\n"
CONTENT = (Document, DocumentVersion, Chunk, VersionTable, StoredFile, Conversation, AnswerCache)


async def own_workspace(client: AsyncClient, harness: Harness, name: str) -> Harness:
    created = await client.post("/v1/workspaces", json={"name": name})
    assert created.status_code == 201
    return dataclasses.replace(harness, workspace_id=uuid.UUID(created.json()["id"]))


async def fill(client: AsyncClient, mine: Harness, db: AsyncSession) -> None:
    """A text file and a spreadsheet, indexed, plus a chat and a cached answer."""
    await mine.upload("notes.txt", NOTES)
    await mine.upload("fleet.csv", FLEET)
    await mine.worker.run_until_idle()
    chat = await client.post(f"/v1/workspaces/{mine.workspace_id}/conversations", json={})
    db.add(Message(conversation_id=uuid.UUID(chat.json()["id"]), role="user", content="battery?"))
    await put_cached(db, mine.workspace_id, uuid.uuid4().hex, {"content": "Land."})
    await db.commit()


async def rows(db: AsyncSession, workspace_id: uuid.UUID) -> dict[str, int]:
    return {
        model.__tablename__: await db.scalar(
            select(func.count()).select_from(model).where(model.workspace_id == workspace_id)
        )
        or 0
        for model in CONTENT
    }


async def points(mine: Harness) -> int:
    result = await mine.deps.index.client.count(
        mine.deps.index.collection,
        count_filter=models.Filter(
            must=[
                models.FieldCondition(
                    key="workspace_id", match=models.MatchValue(value=str(mine.workspace_id))
                )
            ]
        ),
        exact=True,
    )
    return result.count


async def job_states(db: AsyncSession, workspace_id: uuid.UUID, kind: str) -> list[str]:
    found = await db.scalars(
        select(Job.status).where(Job.workspace_id == workspace_id, Job.kind == kind)
    )
    return list(found)


@pytest.fixture
async def mine(client: AsyncClient, harness: Harness) -> Harness:
    await register_and_sign_in(client)
    return await own_workspace(client, harness, "Maya's papers")


async def test_delete_removes_every_row_of_the_workspace(
    client: AsyncClient, harness: Harness, mine: Harness, db: AsyncSession
) -> None:
    other = await own_workspace(client, harness, "Kept")
    await fill(client, mine, db)
    await fill(client, other, db)
    before = await rows(db, mine.workspace_id)
    kept = await rows(db, other.workspace_id)

    response = await client.delete(f"/v1/workspaces/{mine.workspace_id}")

    assert response.status_code == 204
    assert all(before.values()), before
    assert set((await rows(db, mine.workspace_id)).values()) == {0}
    assert await rows(db, other.workspace_id) == kept


async def test_purge_job_removes_the_vectors(
    client: AsyncClient, mine: Harness, db: AsyncSession
) -> None:
    await fill(client, mine, db)
    before = await points(mine)

    await client.delete(f"/v1/workspaces/{mine.workspace_id}")
    await mine.worker.run_until_idle()

    assert before > 0
    assert await points(mine) == 0
    assert await job_states(db, mine.workspace_id, "purge_workspace") == ["succeeded"]


async def test_delete_succeeds_while_the_vector_store_is_down(
    client: AsyncClient, mine: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await fill(client, mine, db)

    async def unreachable(_: uuid.UUID) -> None:
        raise ConnectionError

    with monkeypatch.context() as outage:
        outage.setattr(mine.deps.index, "delete_workspace", unreachable)
        response = await client.delete(f"/v1/workspaces/{mine.workspace_id}")
        await mine.worker.run_until_idle()
    during = await job_states(db, mine.workspace_id, "purge_workspace")
    await db.execute(update(Job).values(run_after=datetime.now(UTC)))
    await db.commit()
    await mine.worker.run_until_idle()

    assert response.status_code == 204
    assert during == ["queued"]
    assert await points(mine) == 0


async def test_delete_during_indexing_leaves_no_vectors_and_no_crash(
    client: AsyncClient, mine: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await mine.upload("notes.txt", NOTES)
    index_stage = IndexStage.run
    statuses: list[int] = []

    async def delete_first(stage: IndexStage, ctx: Any, data: Any) -> Any:
        response = await client.delete(f"/v1/workspaces/{mine.workspace_id}")
        statuses.append(response.status_code)
        return await index_stage(stage, ctx, data)

    monkeypatch.setattr(IndexStage, "run", delete_first)
    await mine.worker.run_until_idle()

    assert statuses == [204]
    assert await points(mine) == 0
    assert await job_states(db, mine.workspace_id, "index_version") == ["succeeded"]
    assert await job_states(db, mine.workspace_id, "purge_workspace") == ["succeeded"]


async def test_audit_keeps_the_event_without_filenames(
    client: AsyncClient, mine: Harness, db: AsyncSession
) -> None:
    await fill(client, mine, db)

    await client.delete(f"/v1/workspaces/{mine.workspace_id}")
    events = (
        await db.execute(
            select(AuditEvent.action, AuditEvent.detail).where(
                AuditEvent.workspace_id == mine.workspace_id
            )
        )
    ).all()

    assert [action for action, _ in events].count("workspace.deleted") == 1
    assert len(events) > 1
    assert all(detail == {} for _, detail in events)


async def test_demo_account_cannot_delete(client: AsyncClient, harness: Harness) -> None:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})

    response = await client.delete(f"/v1/workspaces/{harness.workspace_id}")
    still = await client.get(f"/v1/workspaces/{harness.workspace_id}")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "demo_protected"
    assert still.status_code == 200


async def test_second_delete_is_404(client: AsyncClient, mine: Harness) -> None:
    first = await client.delete(f"/v1/workspaces/{mine.workspace_id}")

    again = await client.delete(f"/v1/workspaces/{mine.workspace_id}")

    assert [first.status_code, again.status_code] == [204, 404]


async def test_two_deletes_at_once_never_fail(client: AsyncClient, mine: Harness) -> None:
    url = f"/v1/workspaces/{mine.workspace_id}"

    responses = await asyncio.gather(client.delete(url), client.delete(url))

    assert sorted(r.status_code for r in responses) == [204, 404]


async def test_an_upload_that_meets_the_deletion_gets_404(
    client: AsyncClient, mine: Harness, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    base = f"/v1/workspaces/{mine.workspace_id}"
    save = document_service.put_file

    async def delete_then_save(*args: Any) -> Any:
        assert (await client.delete(base)).status_code == 204
        return await save(*args)

    monkeypatch.setattr(document_service, "put_file", delete_then_save)

    response = await client.post(f"{base}/documents", files={"file": ("notes.txt", NOTES)})

    assert response.status_code == 404
    assert response.json()["error"]["message"] == "Workspace not found."
    assert set((await rows(db, mine.workspace_id)).values()) == {0}


async def test_other_broken_constraints_stay_server_errors() -> None:
    error = IntegrityError("INSERT", None, Exception("duplicate key"))

    with pytest.raises(IntegrityError):
        await _handle_integrity_error(None, error)  # type: ignore[arg-type]
