FROM node:24-bookworm-slim AS frontend
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DOTBOOK_DATA=/data
WORKDIR /app
RUN groupadd --gid 10001 studio && useradd --uid 10001 --gid 10001 --no-create-home studio && mkdir /data && chown studio:studio /data
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY dotbook ./dotbook
COPY --from=frontend /web/dist ./frontend/dist
USER studio
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["python","-c","from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/api/health', timeout=3).close()"]
CMD ["uvicorn","dotbook.api:create_app","--factory","--host","0.0.0.0","--port","8000","--no-access-log"]
