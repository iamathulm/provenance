from collections.abc import Callable

from httpx import AsyncClient

from provenance.core.config import Settings
from provenance.demo.seed_files import seed_filenames
from tests.ingest.harness import Harness

SEEDED = "runbook-battery-fault.txt"  # a file of the demo company corpus
CONTENT = b"# Drone recovery\n\n## Battery fault\nLand within 90 seconds.\n"


def _docs(harness: Harness) -> str:
    return f"/v1/workspaces/{harness.workspace_id}/documents"


async def _demo_login(client: AsyncClient) -> None:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})


async def _upload(client: AsyncClient, base: str, name: str) -> dict[str, object]:
    response = await client.post(base, files={"file": (name, CONTENT)})
    assert response.status_code == 202, response.text
    body: dict[str, object] = response.json()
    return body


async def test_demo_user_cannot_delete_or_replace_a_seeded_document(
    client: AsyncClient, harness: Harness
) -> None:
    await _demo_login(client)
    base = _docs(harness)
    document_id, _ = await harness.upload(SEEDED, CONTENT)  # as the seed does: not through the API
    path = f"{base}/{document_id}"

    deleted = await client.delete(path)
    replaced = await client.post(f"{path}/versions", files={"file": (SEEDED, CONTENT)})
    shown = (await client.get(path)).json()

    assert (deleted.status_code, replaced.status_code) == (403, 403)
    assert deleted.json()["error"]["code"] == "demo_protected"
    assert replaced.json()["error"]["code"] == "demo_protected"
    assert shown["protected"] is True


async def test_demo_user_can_delete_their_own_upload(client: AsyncClient, harness: Harness) -> None:
    await _demo_login(client)
    base = _docs(harness)
    created = await _upload(client, base, "my-notes.txt")

    deleted = await client.delete(f"{base}/{created['id']}")

    assert created["protected"] is False
    assert deleted.status_code == 202


async def test_other_users_can_delete_a_document_named_like_a_seed_file(
    client_factory: Callable[[], AsyncClient],
) -> None:
    async with client_factory() as client:
        await client.post(
            "/v1/auth/register",
            json={
                "email": "maya@example.com",
                "password": "correct horse battery",
                "display_name": "M",
            },
        )
        workspace = (
            await client.post("/v1/workspaces", json={"name": "Mine", "profile": "company"})
        ).json()
        base = f"/v1/workspaces/{workspace['id']}/documents"
        created = await _upload(client, base, SEEDED)

        deleted = await client.delete(f"{base}/{created['id']}")

    assert created["protected"] is False
    assert deleted.status_code == 202


def test_seed_filenames_cover_both_corpora(settings: Settings) -> None:
    names = seed_filenames(settings)

    assert SEEDED in names
    assert "2212.03533v2.pdf" in names


async def test_workspace_list_reports_document_count(client: AsyncClient, harness: Harness) -> None:
    await _demo_login(client)
    base = _docs(harness)
    await _upload(client, base, "one.txt")
    second = await _upload(client, base, "two.txt")
    await client.delete(f"{base}/{second['id']}")

    listed = (await client.get("/v1/workspaces")).json()
    counts = {w["id"]: w["document_count"] for w in listed}

    assert counts[str(harness.workspace_id)] == 1


async def test_conversation_list_reports_message_count(
    client: AsyncClient, harness: Harness
) -> None:
    await _demo_login(client)
    base = f"/v1/workspaces/{harness.workspace_id}/conversations"
    created = (await client.post(base, json={})).json()

    listed = (await client.get(base)).json()

    assert created["message_count"] == 0
    assert [c["message_count"] for c in listed] == [0]


async def test_demo_user_cannot_upload_a_file_named_like_a_demo_file(
    client: AsyncClient, harness: Harness
) -> None:
    # Otherwise a visitor could plant a look-alike that the lock then makes undeletable.
    await _demo_login(client)

    response = await client.post(_docs(harness), files={"file": (SEEDED, CONTENT)})

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "demo_protected"
    assert "Rename your file" in response.json()["error"]["message"]


async def test_demo_user_cannot_rename_an_upload_to_a_demo_file_name_by_replacing_it(
    client: AsyncClient, harness: Harness
) -> None:
    await _demo_login(client)
    base = _docs(harness)
    created = await _upload(client, base, "my-notes.txt")

    response = await client.post(
        f"{base}/{created['id']}/versions", files={"file": (SEEDED, CONTENT)}
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "demo_protected"


async def test_demo_user_cannot_rename_or_reconfigure_a_workspace(
    client: AsyncClient, harness: Harness
) -> None:
    await _demo_login(client)
    path = f"/v1/workspaces/{harness.workspace_id}"

    renamed = await client.patch(path, json={"name": "Hacked"})
    reprofiled = await client.patch(path, json={"profile": "research"})

    assert (renamed.status_code, reprofiled.status_code) == (403, 403)
    assert renamed.json()["error"]["code"] == "demo_protected"


async def test_other_users_can_still_rename_their_workspace(
    client_factory: Callable[[], AsyncClient],
) -> None:
    async with client_factory() as client:
        await client.post(
            "/v1/auth/register",
            json={
                "email": "maya@example.com",
                "password": "correct horse battery",
                "display_name": "M",
            },
        )
        workspace = (
            await client.post("/v1/workspaces", json={"name": "Mine", "profile": "company"})
        ).json()

        renamed = await client.patch(f"/v1/workspaces/{workspace['id']}", json={"name": "Renamed"})

    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Renamed"
