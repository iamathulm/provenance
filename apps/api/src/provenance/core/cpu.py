"""How many CPUs this process may really use.

Inside a container `os.cpu_count()` reports the host's cores, while a cgroup quota (Docker
`--cpus`, Azure Container Apps vCPUs) caps the time the process gets. ONNX Runtime sizes its thread
pool from the host count, so on one vCPU it runs 16 threads that fight over one core: measured at
15 s for a rerank that takes 2 s with one thread.
"""

import math
import os
from collections.abc import Callable
from pathlib import Path

CGROUP_ROOT = Path("/sys/fs/cgroup")


def _quota_cpus(root: Path) -> float | None:
    """CPUs granted by the cgroup quota (v2, then v1); None when unlimited or unreadable."""
    try:
        quota, period = (root / "cpu.max").read_text().split()
        return None if quota == "max" else int(quota) / int(period)
    except (OSError, ValueError):
        pass
    try:
        quota_us = int((root / "cpu" / "cpu.cfs_quota_us").read_text())
        period_us = int((root / "cpu" / "cpu.cfs_period_us").read_text())
    except (OSError, ValueError):
        return None
    return None if quota_us <= 0 else quota_us / period_us


def available_cpus(
    root: Path = CGROUP_ROOT, cpu_count: Callable[[], int | None] = os.cpu_count
) -> int:
    host = cpu_count() or 1
    quota = _quota_cpus(root)
    if quota is None:
        return host
    return max(1, min(host, math.ceil(quota)))
