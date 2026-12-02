from starlette.requests import Request

from provenance.api.app import create_app
from provenance.api.dependencies import client_ip
from provenance.core.config import Settings


def _request(peer: str, forwarded_for: str | None = None) -> Request:
    headers = [(b"x-forwarded-for", forwarded_for.encode())] if forwarded_for else []
    return Request({"type": "http", "client": (peer, 1234), "headers": headers})


def test_forwarded_hops_picks_the_client_before_the_proxies() -> None:
    # Browser -> Vercel (appends the browser) -> Azure ingress (appends Vercel) -> API.
    request = _request("100.100.0.4", "203.0.113.9, 76.76.21.1")

    assert client_ip(request, frozenset(), forwarded_hops=2) == "203.0.113.9"


def test_forwarded_hops_ignores_spoofed_left_entries() -> None:
    request = _request("100.100.0.4", "6.6.6.6, 203.0.113.9, 76.76.21.1")

    assert client_ip(request, frozenset(), forwarded_hops=2) == "203.0.113.9"


def test_too_few_forwarded_entries_fall_back_to_the_peer() -> None:
    request = _request("100.100.0.4", "76.76.21.1")

    assert client_ip(request, frozenset(), forwarded_hops=2) == "100.100.0.4"


def test_without_forwarded_hops_the_trusted_proxy_rule_applies() -> None:
    request = _request("10.0.0.2", "203.0.113.9")

    assert client_ip(request, frozenset({"10.0.0.2"}), forwarded_hops=0) == "203.0.113.9"
    assert client_ip(_request("8.8.8.8", "203.0.113.9"), frozenset(), forwarded_hops=0) == "8.8.8.8"


def _paths(settings: Settings) -> set[str]:
    return {getattr(route, "path", "") for route in create_app(settings).routes}


def test_metrics_hidden_when_not_exposed() -> None:
    assert "/metrics" in _paths(Settings(_env_file=None))
    assert "/metrics" not in _paths(Settings(_env_file=None, expose_metrics=False))
