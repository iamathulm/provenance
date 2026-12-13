"""One-click sign-in needs no password, and every call stores a session: it is throttled."""

import pytest
from fastapi import FastAPI
from httpx import AsyncClient

from provenance.auth.rate_limit import DemoLoginRateLimiter
from provenance.core.errors import RateLimitedError
from tests.auth.test_rate_limit import FakeClock


def test_blocks_the_call_over_the_limit_for_a_minute_and_only_for_that_client() -> None:
    clock = FakeClock()
    limiter = DemoLoginRateLimiter(max_per_minute=3, clock=clock)

    for _ in range(3):
        limiter.check_and_record("10.0.0.1")

    with pytest.raises(RateLimitedError):
        limiter.check_and_record("10.0.0.1")
    limiter.check_and_record("10.0.0.2")

    clock.now += 61
    limiter.check_and_record("10.0.0.1")


def test_forgets_clients_that_went_quiet() -> None:
    clock = FakeClock()
    limiter = DemoLoginRateLimiter(max_tracked=100, clock=clock)
    for index in range(100):
        limiter.check_and_record(f"10.0.{index}.1")

    clock.now += 61
    limiter.check_and_record("10.1.0.1")

    assert limiter.tracked_clients() == 1


async def test_the_demo_sign_in_route_answers_429_after_the_limit(
    app: FastAPI, client: AsyncClient
) -> None:
    app.state.demo_limiter = DemoLoginRateLimiter(max_per_minute=2)

    results = [
        (await client.post("/v1/auth/demo-login", json={"account": "primary"})).status_code
        for _ in range(3)
    ]

    assert results == [200, 200, 429]


def test_the_limit_leaves_room_for_the_browser_tests(app: FastAPI) -> None:
    assert app.state.settings.demo_logins_per_ip_minute == 60
