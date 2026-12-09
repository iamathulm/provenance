# syntax=docker/dockerfile:1
# Provenance API image: one image, three roles (bootstrap, serve, worker). Build from the repo root:
#   docker build -f apps/api/Dockerfile -t provenance-api .
# /app mirrors the repository layout, so the code's REPO_ROOT resolves to /app.

FROM python:3.12-slim-bookworm AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app

# Dependencies first, so code changes reuse this layer.
COPY pyproject.toml uv.lock ./
COPY apps/api/pyproject.toml apps/api/pyproject.toml
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --package provenance-api --no-install-workspace

COPY apps/api apps/api
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --package provenance-api

# Bake the embedding and reranker models in: no download at runtime, no quota, offline start.
RUN /app/.venv/bin/provenance warm-models

COPY profiles profiles
COPY prompts prompts
COPY eval/reports eval/reports
COPY eval/cassettes eval/cassettes
COPY data/company/files data/company/files
COPY data/research/manifest.yaml data/research/manifest.yaml
# The demo snapshot (make snapshot). In a bare clone only its README: bootstrap then seeds the corpora.
COPY snapshot snapshot

FROM python:3.12-slim-bookworm
LABEL org.opencontainers.image.source=https://github.com/iamathulm/provenance
RUN useradd --uid 10001 --create-home app
# English data for the Tesseract engine inside PyMuPDF, used to read scanned PDFs.
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/* \
    && test -f /usr/share/tesseract-ocr/5/tessdata/eng.traineddata
WORKDIR /app
COPY --from=build --chown=app:app /app /app
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    HF_HUB_OFFLINE=1 \
    APP_ENV=local \
    TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata
USER app
EXPOSE 8000
ENTRYPOINT ["provenance"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8000"]
