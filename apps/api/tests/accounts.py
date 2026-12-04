"""Signing in as a regular user. The shared demo accounts cannot create workspaces, so tests that
need a workspace of their own register someone instead."""

from typing import Any

from httpx import AsyncClient

PASSWORD = "correct horse battery"


async def register_and_sign_in(client: AsyncClient, account: str = "maya") -> dict[str, Any]:
    """Register `<account>@example.com`, leaving the client signed in as them."""
    response = await client.post(
        "/v1/auth/register",
        json={
            "email": f"{account}@example.com",
            "password": PASSWORD,
            "display_name": account.title(),
        },
    )
    assert response.status_code == 201
    return dict(response.json())
