from pathlib import Path

import pytest

from provenance.core.cpu import available_cpus


def cpus(root: Path, host: int | None = 16) -> int:
    return available_cpus(root, lambda: host)


def test_without_cgroup_files_the_host_count_is_used(tmp_path: Path) -> None:
    assert cpus(tmp_path) == 16


def test_an_unknown_host_count_counts_as_one(tmp_path: Path) -> None:
    assert cpus(tmp_path, host=None) == 1


@pytest.mark.parametrize(
    ("cpu_max", "expected"),
    [
        ("100000 100000", 1),
        ("50000 100000", 1),  # half a CPU still needs one thread
        ("150000 100000", 2),
        ("max 100000", 16),
        ("9000000 100000", 16),  # a quota above the host's cores cannot add threads
    ],
)
def test_cgroup_v2_quota_limits_the_threads(tmp_path: Path, cpu_max: str, expected: int) -> None:
    (tmp_path / "cpu.max").write_text(cpu_max + "\n")

    assert cpus(tmp_path) == expected


@pytest.mark.parametrize(("quota", "expected"), [("300000", 3), ("-1", 16)])
def test_cgroup_v1_quota_limits_the_threads(tmp_path: Path, quota: str, expected: int) -> None:
    (tmp_path / "cpu").mkdir()
    (tmp_path / "cpu" / "cpu.cfs_quota_us").write_text(quota + "\n")
    (tmp_path / "cpu" / "cpu.cfs_period_us").write_text("100000\n")

    assert cpus(tmp_path) == expected


def test_unreadable_quota_files_fall_back_to_the_host_count(tmp_path: Path) -> None:
    (tmp_path / "cpu.max").write_text("garbage\n")

    assert cpus(tmp_path) == 16
