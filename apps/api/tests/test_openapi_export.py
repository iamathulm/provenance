from pathlib import Path

from provenance.api.app import create_app
from provenance.api.openapi_export import export_openapi
from provenance.cli import main
from provenance.core.config import Settings

CITATION_KEYS = {
    "id",
    "kind",
    "document_id",
    "version_id",
    "chunk_id",
    "title",
    "location",
    "excerpt",
    "support",
    "sheet",
    "rows",
}


def test_message_schema_is_typed() -> None:
    schemas = create_app(Settings(_env_file=None)).openapi()["components"]["schemas"]
    message = schemas["MessageOut"]["properties"]

    assert message["citations"]["items"] == {"$ref": "#/components/schemas/CitationOut"}
    assert set(schemas["CitationOut"]["properties"]) == CITATION_KEYS
    assert message["guardrails"]["items"] == {"$ref": "#/components/schemas/GuardrailOut"}
    assert set(schemas["GuardrailOut"]["properties"]) == {
        "name",
        "stage",
        "action",
        "rule",
        "detail",
    }
    assert set(schemas["RouteOut"]["properties"]) == {"kind", "reasons"}
    assert "correlation_id" in message  # failed turns can be matched and referenced


def test_export_check_detects_drift(tmp_path: Path) -> None:
    target = tmp_path / "openapi.json"

    assert export_openapi(target) is True
    assert export_openapi(target) is False
    target.write_text("{}\n", encoding="utf-8")
    assert export_openapi(target) is True


def test_cli_check_exits_nonzero_on_drift(tmp_path: Path) -> None:
    target = tmp_path / "openapi.json"
    target.write_text("{}\n", encoding="utf-8")

    assert main(["openapi", "--check", "--out", str(target)]) == 1
    assert target.read_text(encoding="utf-8") == "{}\n"  # --check never writes


def test_insight_responses_are_typed() -> None:
    document = create_app(Settings(_env_file=None)).openapi()

    def response_ref(path: str) -> str:
        schema = document["paths"][path]["get"]["responses"]["200"]["content"]["application/json"][
            "schema"
        ]
        return str(schema.get("$ref"))

    schemas = document["components"]["schemas"]
    assert response_ref("/v1/workspaces/{workspace_id}/analytics").endswith("/AnalyticsOut")
    assert response_ref("/v1/operator/overview").endswith("/OperatorOut")
    assert "stored_file_id" in schemas["SourceOut"]["properties"]
