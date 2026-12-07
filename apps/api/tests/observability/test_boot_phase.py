"""Boot phases are timed so a cold start can be explained, and logged without any content."""

import pytest
import structlog

from provenance.observability.boot import boot_phase


def failing_phase() -> None:
    with boot_phase("restore"):
        msg = "boom"
        raise RuntimeError(msg)


def test_boot_phase_logs_name_and_duration_only() -> None:
    with structlog.testing.capture_logs() as events, boot_phase("migrate"):
        pass

    assert len(events) == 1
    assert set(events[0]) == {"event", "phase", "duration_ms", "log_level"}
    assert events[0]["event"] == "boot_phase"
    assert events[0]["phase"] == "migrate"
    assert isinstance(events[0]["duration_ms"], float)


def test_boot_phase_logs_even_when_the_phase_fails() -> None:
    with structlog.testing.capture_logs() as events, pytest.raises(RuntimeError):
        failing_phase()

    assert [e["phase"] for e in events] == ["restore"]
