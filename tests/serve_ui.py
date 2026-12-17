"""Playwright must never connect to a personal project database."""

import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dotbook.api import create_app  # noqa: E402

with TemporaryDirectory(prefix="dotbook-e2e-") as data:
    uvicorn.run(create_app(Path(data)), host="127.0.0.1", port=18739, log_level="warning")
