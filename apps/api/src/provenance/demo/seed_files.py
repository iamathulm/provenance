"""Which filenames belong to the seeded demo corpora (company files and research papers)."""

from functools import lru_cache
from pathlib import Path

import yaml

from provenance.core.config import REPO_ROOT, Settings
from provenance.demo import research_corpus

COMPANY_FILES = REPO_ROOT / "data" / "company" / "files"
RESEARCH_MANIFEST = REPO_ROOT / "data" / "research" / "manifest.yaml"


@lru_cache(maxsize=1)
def _names(company_files: Path, manifest_path: Path) -> frozenset[str]:
    company = {path.name for path in company_files.iterdir() if path.is_file()}
    manifest = yaml.safe_load(manifest_path.read_text("utf-8"))
    papers = {research_corpus.pdf_path(Path(), entry).name for entry in manifest["papers"]}
    return frozenset(company | papers)


def seed_filenames(settings: Settings) -> frozenset[str]:  # noqa: ARG001 - paths are repo-fixed
    """Names of the demo documents: the generated company files plus the pinned papers."""
    return _names(COMPANY_FILES, RESEARCH_MANIFEST)
