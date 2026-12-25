# syntax=docker/dockerfile:1
# Build context is the repository root, because the API uses the engine package next to it.
FROM python:3.12-slim-bookworm AS build
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY engine /app/engine
WORKDIR /app/api
COPY api/pyproject.toml api/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY api .
RUN uv sync --frozen --no-dev

FROM python:3.12-slim-bookworm
RUN useradd --uid 10001 --create-home app
WORKDIR /app/api
COPY --from=build --chown=app:app /app /app
ENV PATH="/app/api/.venv/bin:$PATH" PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
USER app
EXPOSE 8880
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8880/api/health').status==200 else 1)"
# Idle connections stay open longer than Caddy keeps them (2 minutes). Otherwise one closes just as Caddy uses it, and the visitor gets a 502.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8880", "--proxy-headers", "--forwarded-allow-ips", "*", "--workers", "1", "--timeout-keep-alive", "150"]
