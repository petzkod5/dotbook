"""Anonymous usage telemetry stored in SQLite. Never stores PII, photos, or book data."""

import sqlite3
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from time import time
from typing import Literal, TypedDict

EventName = Literal[
    "decode",
    "examples",
    "export_combined",
    "export_covers",
    "export_interior",
    "preflight",
    "preview",
    "print_proof",
]


class EventRow(TypedDict):
    ts: int
    event: str
    status: int
    duration_ms: int
    pages: int | None


class Telemetry:
    """Append-only anonymous event counter backed by a local SQLite database."""

    def __init__(self, root: Path) -> None:
        root.mkdir(exist_ok=True, parents=True)
        self.path = root / "telemetry.sqlite3"
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("PRAGMA synchronous=NORMAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS events(
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  ts INTEGER NOT NULL,
                  event TEXT NOT NULL,
                  status INTEGER NOT NULL,
                  duration_ms INTEGER NOT NULL,
                  pages INTEGER
                );
                CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
            """)

    @contextmanager
    def connect(self) -> Generator[sqlite3.Connection]:
        db = sqlite3.connect(self.path, timeout=15)
        try:
            with db:
                yield db
        finally:
            db.close()

    def ping(self) -> None:
        with self.connect() as db:
            db.execute("SELECT 1 FROM events LIMIT 1")

    def record(
        self,
        event: EventName,
        *,
        status: int,
        duration_ms: int,
        pages: int | None = None,
    ) -> None:
        with self.connect() as db:
            db.execute(
                "INSERT INTO events(ts, event, status, duration_ms, pages) VALUES(?, ?, ?, ?, ?)",
                (int(time()), event, status, max(0, duration_ms), pages),
            )

    def recent(self, limit: int = 100) -> list[EventRow]:
        with self.connect() as db:
            rows = db.execute(
                "SELECT ts, event, status, duration_ms, pages FROM events ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [
            {
                "ts": int(ts),
                "event": str(event),
                "status": int(status),
                "duration_ms": int(duration_ms),
                "pages": None if pages is None else int(pages),
            }
            for ts, event, status, duration_ms, pages in rows
        ]
