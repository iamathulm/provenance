from httpx import AsyncClient

PASSWORD = "correct horse battery"


async def test_a_demo_user_cannot_create_a_workspace(client: AsyncClient) -> None:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})

    refused = await client.post("/v1/workspaces", json={"name": "Mine"})

    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "demo_protected"
    assert "create an account" in refused.json()["error"]["message"].lower()


async def test_a_registered_user_can_still_create_a_workspace(client: AsyncClient) -> None:
    await client.post(
        "/v1/auth/register",
        json={"email": "maya@example.com", "password": PASSWORD, "display_name": "Maya"},
    )

    created = await client.post("/v1/workspaces", json={"name": "Mine"})

    assert created.status_code == 201
