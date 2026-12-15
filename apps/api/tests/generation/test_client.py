"""When the first answer model refuses a request (retired, renamed, broken), the next one
answers. Failures that another model would share are not retried."""

from collections.abc import AsyncIterator

import httpx
import pytest

from provenance.core.context import RequestContext
from provenance.generation.client import LLMClient, ProviderCall
from provenance.generation.limiter import ModelLimits, TokenLimiter
from provenance.generation.providers import (
    ChatMessage,
    ChatRequest,
    Delta,
    GroqProvider,
    LLMFailedError,
    LLMModelRefusedError,
    LLMUnavailableError,
)

REQUEST = ChatRequest("answer", (ChatMessage("user", "hi"),), max_tokens=10)


class PerModelProvider:
    name = "per-model"

    def __init__(self, **replies: str | Exception) -> None:
        self.replies = replies
        self.asked: list[str] = []

    async def stream(self, request: ChatRequest, model: str) -> AsyncIterator[Delta]:  # noqa: ARG002
        self.asked.append(model)
        reply = self.replies[model]
        if isinstance(reply, Exception):
            raise reply
        yield Delta(reply)


class Calls:
    def __init__(self) -> None:
        self.seen: list[tuple[str, str]] = []

    async def record_provider_call(self, ctx: RequestContext, call: ProviderCall) -> None:  # noqa: ARG002
        self.seen.append((call.model, call.status))


def client(provider: PerModelProvider, calls: Calls) -> LLMClient:
    return LLMClient(provider, TokenLimiter(ModelLimits(30, 8000), 1), calls)


async def ask(llm: LLMClient) -> tuple[str, str]:
    text, end = await llm.complete(RequestContext(correlation_id="t"), REQUEST, ["main", "backup"])
    return text, end.model


async def test_a_refused_model_hands_over_to_the_next_and_both_calls_are_recorded() -> None:
    provider = PerModelProvider(main=LLMModelRefusedError("HTTP 404"), backup="hello")
    calls = Calls()

    assert await ask(client(provider, calls)) == ("hello", "backup")
    assert calls.seen == [("main", "failed"), ("backup", "ok")]


async def test_when_every_model_refuses_the_error_reaches_the_caller() -> None:
    provider = PerModelProvider(
        main=LLMModelRefusedError("HTTP 404"), backup=LLMModelRefusedError("HTTP 500")
    )

    with pytest.raises(LLMModelRefusedError, match="500"):
        await ask(client(provider, Calls()))

    assert provider.asked == ["main", "backup"]


@pytest.mark.parametrize(
    "error",
    [
        LLMFailedError("The language model timed out."),  # a second try would double the wait
        LLMUnavailableError("GROQ_API_KEY was rejected."),  # the key is the same for every model
    ],
)
async def test_failures_another_model_would_share_are_not_retried(error: Exception) -> None:
    provider = PerModelProvider(main=error, backup="hello")

    with pytest.raises(type(error)):
        await ask(client(provider, Calls()))

    assert provider.asked == ["main"]


@pytest.mark.parametrize("status", [400, 404, 413, 500, 503])
async def test_groq_refusals_are_typed_as_refusals_of_that_model(status: int) -> None:
    transport = httpx.MockTransport(lambda _: httpx.Response(status))
    async with httpx.AsyncClient(base_url="https://groq.test", transport=transport) as http:
        with pytest.raises(LLMModelRefusedError) as raised:
            async for _ in GroqProvider(http, "key", 5).stream(REQUEST, "main"):
                pass

    assert raised.value.code == "llm_failed"  # what the web app already handles
