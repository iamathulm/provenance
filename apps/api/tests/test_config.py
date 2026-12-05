import pytest
from pydantic import ValidationError

from provenance.core.config import DEV_SESSION_SECRET, Settings
from provenance.retrieval.index import connect_qdrant, qdrant_headers

ENV_VARS = (
    "APP_ENV",
    "DATABASE_URL",
    "QDRANT_URL",
    "GROQ_API_KEY",
    "LOG_LEVEL",
    "DEMO_MODE",
    "SESSION_SECRET",
)


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)


def test_settings_defaults_without_env() -> None:
    settings = Settings(_env_file=None)

    assert settings.app_env == "local"
    assert settings.groq_api_key is None
    assert settings.demo_mode is True


def test_invalid_app_env_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "staging")

    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_secret_not_in_repr(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test123")

    settings = Settings(_env_file=None)

    assert "gsk_test123" not in repr(settings)
    assert settings.groq_api_key is not None
    assert settings.groq_api_key.get_secret_value() == "gsk_test123"


def test_production_rejects_default_session_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")

    with pytest.raises(ValidationError, match="SESSION_SECRET"):
        Settings(_env_file=None)


def test_production_accepts_strong_session_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("SESSION_SECRET", "x" * 48)

    assert Settings(_env_file=None).app_env == "production"


def test_blank_variables_from_env_example_count_as_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    # .env.example ships GROQ_API_KEY= and SESSION_SECRET= blank; a copied file must mean "unset".
    monkeypatch.setenv("GROQ_API_KEY", "")
    monkeypatch.setenv("SESSION_SECRET", "")

    settings = Settings(_env_file=None)

    assert settings.groq_api_key is None
    assert settings.session_secret.get_secret_value() == DEV_SESSION_SECRET


def test_qdrant_client_sends_the_api_key() -> None:
    settings = Settings(_env_file=None, qdrant_url="https://x.cloud.qdrant.io", qdrant_api_key="k")

    client = connect_qdrant(settings)

    assert client._client._rest_headers["api-key"] == "k"


def test_qdrant_headers_are_empty_without_a_key() -> None:
    assert qdrant_headers(Settings(_env_file=None)) == {}
    keyed = Settings(_env_file=None, qdrant_api_key="k")
    assert qdrant_headers(keyed) == {"api-key": "k"}


def test_inference_threads_follow_the_cpu_quota_unless_overridden(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("provenance.core.config.available_cpus", lambda: 2)

    assert Settings(_env_file=None).inference_threads == 2
    assert Settings(_env_file=None, onnx_threads=1).inference_threads == 1


def test_inference_threads_are_capped_because_small_models_stop_scaling(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("provenance.core.config.available_cpus", lambda: 16)

    assert Settings(_env_file=None).inference_threads == 4
    assert Settings(_env_file=None, onnx_threads=8).inference_threads == 8
