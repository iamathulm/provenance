"""Shared request dependencies."""

from typing import Annotated

from fastapi import Depends, Request

from provenance.core.config import Settings


def app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


AppSettings = Annotated[Settings, Depends(app_settings)]


def client_ip(request: Request, trusted_proxies: frozenset[str], forwarded_hops: int = 0) -> str:
    """The caller's address.

    With `forwarded_hops` N > 0 (a fixed chain of N proxies whose addresses vary, as in the cloud:
    Vercel, then Azure ingress), the client is the N-th X-Forwarded-For entry from the right; each
    proxy appends the address it received from, so entries further left are client-supplied.
    Otherwise, when the direct peer is a trusted proxy (e.g. the web app's /api proxy), use the
    right-most X-Forwarded-For hop that is not itself a trusted proxy.
    """
    peer = request.client.host if request.client else "unknown"
    if forwarded_hops > 0:
        entries = [hop.strip() for hop in request.headers.get("x-forwarded-for", "").split(",")]
        entries = [entry for entry in entries if entry]
        return entries[-forwarded_hops] if len(entries) >= forwarded_hops else peer
    if peer not in trusted_proxies:
        return peer
    hops = [hop.strip() for hop in request.headers.get("x-forwarded-for", "").split(",")]
    for hop in reversed(hops):
        if hop and hop not in trusted_proxies:
            return hop
    return peer
