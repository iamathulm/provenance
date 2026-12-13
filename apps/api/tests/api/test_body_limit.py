"""A request body is refused as soon as it is too large, before the API stores or parses it."""

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import AsyncClient

MB = 1024 * 1024
MULTIPART_HEAD = b'--zz\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\n'
MULTIPART_TAIL = b"\r\n--zz--\r\n"
UPLOAD = "/v1/workspaces/00000000-0000-0000-0000-000000000000/documents"


class Body:
    """`megabytes` of filler sent in pieces, counting how much the server actually asked for."""

    def __init__(self, megabytes: int, head: bytes, tail: bytes) -> None:
        self.megabytes, self.head, self.tail = megabytes, head, tail
        self.sent = 0

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield self.head
        for _ in range(self.megabytes):
            self.sent += MB
            yield b"a" * MB
        yield self.tail


@pytest.mark.parametrize(
    ("url", "content_type", "head", "tail"),
    [
        (UPLOAD, "multipart/form-data; boundary=zz", MULTIPART_HEAD, MULTIPART_TAIL),
        ("/v1/auth/login", "application/json", b'{"email":"a@b.co","password":"', b'"}'),
    ],
)
async def test_an_endless_body_is_cut_off_at_the_limit(
    app: FastAPI, client: AsyncClient, url: str, content_type: str, head: bytes, tail: bytes
) -> None:
    body = Body(100, head, tail)

    response = await client.post(url, content=body, headers={"content-type": content_type})

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"
    assert body.sent <= app.state.settings.max_file_bytes + 2 * MB


async def test_a_declared_length_over_the_limit_is_refused_without_reading(
    client: AsyncClient,
) -> None:
    body = Body(100, b"", b"")

    response = await client.post(
        "/v1/auth/login",
        content=body,
        headers={"content-type": "application/json", "content-length": str(100 * MB)},
    )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"
    assert body.sent == 0


async def test_a_file_just_over_its_own_limit_still_gets_the_file_message(
    app: FastAPI, client: AsyncClient
) -> None:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    workspace = await client.post("/v1/workspaces", json={"name": "x", "profile": "company"})
    assert workspace.status_code == 403  # the demo account cannot create one
    await client.post(
        "/v1/auth/register",
        json={"email": "a@example.com", "password": "long-enough-1", "display_name": "A"},
    )
    own = (await client.post("/v1/workspaces", json={"name": "x", "profile": "company"})).json()[
        "id"
    ]
    content = b"a" * (app.state.settings.max_file_bytes + 1)

    response = await client.post(
        f"/v1/workspaces/{own}/documents", files={"file": ("big.txt", content)}
    )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "file_too_large"
