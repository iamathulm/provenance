"""The OpenAPI document the web client's types are generated from, kept in the repo and checked."""

import json
from pathlib import Path

from provenance.api.app import create_app
from provenance.core.config import REPO_ROOT, Settings

WEB_OPENAPI = REPO_ROOT / "apps" / "web" / "src" / "lib" / "api" / "openapi.json"


def render_openapi() -> str:
    # No .env: the contract must not depend on the local machine's settings.
    document = create_app(Settings(_env_file=None)).openapi()
    return json.dumps(document, indent=2, sort_keys=True) + "\n"


def export_openapi(path: Path = WEB_OPENAPI) -> bool:
    """Write the document; True when the file was missing or different."""
    content = render_openapi()
    if path.exists() and path.read_text(encoding="utf-8") == content:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")
    return True
