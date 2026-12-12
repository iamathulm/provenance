"""The documents a reader is sent to: every relative link and every cited test must exist."""

import json
import re
from pathlib import Path

from provenance.core.config import REPO_ROOT

DOCS = [
    path
    for path in (
        REPO_ROOT / "README.md",
        REPO_ROOT / "CONTRIBUTING.md",
        REPO_ROOT / "CHANGELOG.md",
        *sorted((REPO_ROOT / "docs").glob("*.md")),
        *sorted((REPO_ROOT / "docs" / "adr").glob("*.md")),
    )
    if path.exists()
]
_LINK = re.compile(r"\]\(([^)\s]+)\)")
_CITED_TEST = re.compile(r"`([\w/.-]*test_\w+\.py)::(test_\w+)`")


def broken_links(files: list[Path], root: Path) -> list[str]:
    """Relative link targets that do not exist, each resolved from its page's folder."""
    broken = []
    for page in files:
        for target in _LINK.findall(page.read_text(encoding="utf-8")):
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            path = target.split("#", 1)[0]
            if not (page.parent / path).exists():
                broken.append(f"{page.relative_to(root).as_posix()}: {path}")
    return broken


def missing_tests(files: list[Path], tests_root: Path) -> list[str]:
    """Tests named as `folder/test_x.py::test_name` whose file or function is not there."""
    missing = []
    for page in files:
        for file, name in _CITED_TEST.findall(page.read_text(encoding="utf-8")):
            source = tests_root / file
            if not source.exists() or f"def {name}(" not in source.read_text(encoding="utf-8"):
                missing.append(f"{page.name}: {file}::{name}")
    return missing


def test_a_link_to_a_missing_file_is_reported(tmp_path: Path) -> None:
    page = tmp_path / "a.md"
    page.write_text(
        "[ok](a.md) [web](https://x.test) [top](#here) [gone](b.md#s)", encoding="utf-8"
    )

    assert broken_links([page], tmp_path) == ["a.md: b.md"]


def test_a_cited_test_that_does_not_exist_is_reported(tmp_path: Path) -> None:
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "test_y.py").write_text(
        "async def test_real() -> None: ...\n", encoding="utf-8"
    )
    page = tmp_path / "a.md"
    page.write_text("`x/test_y.py::test_real` `x/test_y.py::test_gone`", encoding="utf-8")

    assert missing_tests([page], tmp_path) == ["a.md: x/test_y.py::test_gone"]


def test_repository_docs_have_no_broken_links() -> None:
    assert broken_links(DOCS, REPO_ROOT) == []


def test_repository_docs_cite_only_tests_that_exist() -> None:
    assert missing_tests(DOCS, REPO_ROOT / "apps" / "api" / "tests") == []


def test_readme_scores_match_the_reports() -> None:
    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    retrieval, answers = _test_scores("retrieval"), _test_scores("answers")
    columns = (
        (retrieval, "recall_at_5"),
        (retrieval, "mrr_at_10"),
        (answers, "faithfulness"),
        (answers, "citation_precision"),
    )

    for domain in ("company", "research"):
        cells = " | ".join(f"{report[domain][metric]['mean']:.2f}" for report, metric in columns)
        assert f"| {domain.title()} | {cells} |" in readme


def _test_scores(suite: str) -> dict[str, dict[str, dict[str, float]]]:
    """Each domain's metrics in the committed test-split report, for the default search mode."""
    path = REPO_ROOT / "eval" / "reports" / f"{suite}-test.json"
    reports = json.loads(path.read_text(encoding="utf-8"))["reports"]
    return {
        report["domain"]: report["metrics"]
        for report in reports
        if report.get("mode", "hybrid_rerank") == "hybrid_rerank"
    }
