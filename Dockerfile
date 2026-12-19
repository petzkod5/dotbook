FROM node:26.15.1-trixie-slim AS frontend
WORKDIR /web
COPY frontend/package*.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" && npm ci
COPY frontend ./
RUN npm run build

FROM python:3.15.3-slim-trixie AS python
WORKDIR /app
ENV PATH="/app/.venv/bin:${PATH}" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DOTBOOK_DATA=/data

FROM python AS dependencies
COPY --from=ghcr.io/astral-sh/uv:0.13.17 /uv /bin/uv
# scikit-image 0.26 ships source for Python 3.15. Keep the compiler out of the runtime.
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml uv.lock .python-version ./
RUN --mount=type=cache,target=/root/.cache/uv \
    UV_LINK_MODE=copy uv sync --locked --no-dev --no-python-downloads \
    --config-settings-package scikit-image:compile-args=-j2

FROM python AS runtime
RUN groupadd --gid 10001 studio && useradd --uid 10001 --gid 10001 --no-create-home studio && mkdir /data && chown studio:studio /data
COPY --from=dependencies /app/.venv ./.venv
COPY dotbook ./dotbook
COPY --from=frontend /web/dist ./frontend/dist
USER studio
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["python","-c","from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/api/health', timeout=3).close()"]
CMD ["uvicorn","dotbook.api:create_app","--factory","--host","0.0.0.0","--port","8000","--no-access-log"]
