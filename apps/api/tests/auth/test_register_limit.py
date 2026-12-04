import pytest
from httpx import AsyncClient

from provenance.auth.rate_limit import RegisterRateLimiter
from provenance.core.errors import RateLimitedError
from tests.auth.test_auth_api import PASSWORD, register
from tests.auth.test_rate_limit import FakeClock


def test_blocks_the_sixth_registration_from_one_client_within_the_hour_then_recovers() -> None:
    clock = FakeClock()
    limiter = RegisterRateLimiter(max_per_hour=5, clock=clock)

    for _ in range(5):
        limiter.check_and_record("10.0.0.1")

    with pytest.raises(RateLimitedError):
        limiter.check_and_record("10.0.0.1")
    limiter.check_and_record("10.0.0.2")  # other clients unaffected

    clock.now += 3601
    limiter.check_and_record("10.0.0.1")


async def test_the_register_route_answers_429_after_the_limit_and_sign_in_is_unaffected(
    client: AsyncClient,
) -> None:
    results = [
        (await register(client, f"user{index}@example.com")).status_code for index in range(6)
    ]
    login = await client.post(
        "/v1/auth/login", json={"email": "user0@example.com", "password": PASSWORD}
    )

    assert results == [201, 201, 201, 201, 201, 429]
    assert login.status_code == 200


def test_all_clients_together_are_capped_so_a_spoofed_address_cannot_flood_sign_up() -> None:
    limiter = RegisterRateLimiter(max_per_hour=5, max_total_per_hour=8, clock=FakeClock())

    for index in range(8):
        limiter.check_and_record(f"10.0.0.{index}")  # a new address each time

    with pytest.raises(RateLimitedError):
        limiter.check_and_record("10.0.0.99")
