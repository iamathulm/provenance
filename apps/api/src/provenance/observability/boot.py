"""Times the steps of a container start, so a slow cold start can be traced to a step."""

import time
from collections.abc import Iterator
from contextlib import contextmanager

import structlog

log = structlog.get_logger()


@contextmanager
def boot_phase(name: str) -> Iterator[None]:
    """Log one `boot_phase` event with the phase name and how long it took (milliseconds)."""
    started = time.perf_counter()
    try:
        yield
    finally:
        log.info(
            "boot_phase", phase=name, duration_ms=round((time.perf_counter() - started) * 1000, 1)
        )
