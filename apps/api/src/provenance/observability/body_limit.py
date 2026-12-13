"""Refuse an oversized request body before it is stored or parsed.

The upload routes check a file's size, but only after the whole request has arrived: Starlette has
already spooled it to disk (and a JSON body sits in memory) before sign-in is even checked.
"""

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from provenance.core.errors import error_response

_MESSAGE = "The request is too large."


class BodyLimitMiddleware:
    """Answers 413 for a declared length over `max_bytes`, and stops reading a body that
    turns out to be longer (chunked, or a false header)."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        declared = dict(scope["headers"]).get(b"content-length", b"")
        if declared.isdigit() and int(declared) > self.max_bytes:
            response = error_response(413, "payload_too_large", _MESSAGE)
            await response(scope, receive, send)
            return

        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > self.max_bytes:
                # FastAPI passes an HTTPException raised while reading the body straight through.
                raise HTTPException(413, _MESSAGE)
            return message

        await self.app(scope, limited_receive, send)
