"""The database is a small free tier: uploads stop at a cap per person and one for the site."""

import uuid

import pytest

from provenance.auth.models import User
from provenance.core.config import Settings
from provenance.core.errors import StorageFullError
from provenance.documents.models import DocumentVersion
from provenance.documents.service import replace_document, upload_document
from provenance.workspaces.models import Workspace
from tests.ingest.harness import Harness

KB = 1024


def text(kilobytes: int) -> bytes:
    return (b"word " * 205)[:KB] * kilobytes


async def new_workspace(harness: Harness, email: str) -> uuid.UUID:
    """A second workspace, owned by `email` (created if need be)."""
    async with harness.session_factory() as db:
        first = await db.get_one(Workspace, harness.workspace_id)
        if email:
            user = User(email=email, display_name="Other", password_hash="unused")
            db.add(user)
            await db.flush()
            owner_id = user.id
        else:
            owner_id = first.owner_id
        workspace = Workspace(owner_id=owner_id, name=f"extra-{uuid.uuid4()}", profile="company")
        db.add(workspace)
        await db.commit()
        return workspace.id


async def upload(
    harness: Harness, workspace_id: uuid.UUID, settings: Settings, kb: int
) -> uuid.UUID:
    async with harness.session_factory() as db:
        workspace = await db.get_one(Workspace, workspace_id)
        view = await upload_document(db, workspace, None, f"{uuid.uuid4()}.txt", text(kb), settings)
        await db.commit()
        return view.document.id


def limits(harness: Harness, *, user_kb: int = 1000, total_kb: int = 1000) -> Settings:
    return harness.deps.settings.model_copy(
        update={"user_storage_bytes": user_kb * KB, "total_storage_bytes": total_kb * KB}
    )


async def test_one_person_cannot_pass_their_cap_across_workspaces(harness: Harness) -> None:
    settings = limits(harness, user_kb=3)
    second = await new_workspace(harness, "")
    await upload(harness, harness.workspace_id, settings, 2)

    with pytest.raises(StorageFullError, match="your storage") as raised:
        await upload(harness, second, settings, 2)

    assert (raised.value.status_code, raised.value.code) == (413, "storage_full")
    await upload(harness, second, settings, 1)  # exactly up to the cap is fine


async def test_another_person_is_not_affected_by_that_cap(harness: Harness) -> None:
    settings = limits(harness, user_kb=3)
    await upload(harness, harness.workspace_id, settings, 3)
    other = await new_workspace(harness, "other@example.com")

    await upload(harness, other, settings, 3)


async def test_everyone_together_cannot_pass_the_site_cap(harness: Harness) -> None:
    settings = limits(harness, total_kb=3)
    await upload(harness, harness.workspace_id, settings, 2)
    other = await new_workspace(harness, "other@example.com")

    with pytest.raises(StorageFullError, match="site"):
        await upload(harness, other, settings, 2)


async def test_a_replacement_counts_too(harness: Harness) -> None:
    settings = limits(harness, user_kb=3)
    document_id = await upload(harness, harness.workspace_id, settings, 2)

    async with harness.session_factory() as db:
        workspace = await db.get_one(Workspace, harness.workspace_id)
        with pytest.raises(StorageFullError):
            await replace_document(db, workspace, None, document_id, "again.txt", text(2), settings)


async def test_a_spreadsheet_accepted_at_the_cap_still_finishes_indexing(harness: Harness) -> None:
    content = b"sku,price\nHM-1,1200\n"
    harness.deps.settings = harness.deps.settings.model_copy(
        update={"user_storage_bytes": len(content)}
    )

    _, version_id = await harness.upload("prices.csv", content)
    await harness.worker.run_until_idle()

    async with harness.session_factory() as db:
        version = await db.get_one(DocumentVersion, version_id)
    assert version.status == "ready"
