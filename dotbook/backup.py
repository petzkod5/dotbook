"""Verified SQLite snapshots for offline recovery. Never replace a live database."""

import argparse
import os
import re
import shutil
import sqlite3
import sys
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from .models import Book


def check(db: sqlite3.Connection) -> None:
    if (
        db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]
        or db.execute("PRAGMA foreign_key_check").fetchone()
    ):
        raise ValueError("SQLite integrity or foreign key check failed.")
    for key, manifest in db.execute("SELECT id, manifest FROM books"):
        book = Book.model_validate_json(manifest)
        photos = {row[0] for row in db.execute("SELECT id FROM photos WHERE book=?", (key,))}
        if photos != book.photos:
            raise ValueError("The project does not contain all referenced photos.")


def copy_database(source: Path, destination: Path) -> None:
    if destination.exists():
        raise FileExistsError("Recovery requires a new destination.")
    with TemporaryDirectory(dir=destination.parent) as directory:
        tmp = Path(directory) / "copy.sqlite3"
        with (
            closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as src,
            closing(sqlite3.connect(tmp)) as dest,
        ):
            src.backup(dest, pages=512)
            check(dest)
        tmp.chmod(0o600)
        # A link publishes the validated file atomically and fails if another process won.
        os.link(tmp, destination)


def rotate(database: Path, directory: Path, keep: int) -> Path:
    """Prune only our timestamped snapshots, after publishing a verified replacement."""
    if keep < 1:
        raise ValueError("Keep at least one snapshot.")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    snapshot = directory / f"dotbook-{stamp}.sqlite3"
    copy_database(database, snapshot)
    previous = sorted(
        item
        for item in directory.iterdir()
        if re.fullmatch(r"dotbook-[0-9]{8}T[0-9]{12}Z[.]sqlite3", item.name)
        and item != snapshot
        and item.is_file()
        and not item.is_symlink()
    )
    for obsolete in previous[: max(0, len(previous) + 1 - keep)]:
        obsolete.unlink()
    return snapshot


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["save", "restore", "rotate"])
    parser.add_argument("path", type=Path, nargs="?", help="Omit to use stdout or stdin")
    parser.add_argument("--keep", type=int, help="Snapshots to retain in the rotate directory")
    args = parser.parse_args()
    database = Path(os.getenv("DOTBOOK_DATA", "data")) / "studio.sqlite3"
    if args.action == "rotate":
        if not args.path or args.keep is None or args.keep < 1:
            parser.error("rotate requires a destination directory and --keep of at least 1.")
        sys.stdout.write(rotate(database, args.path, args.keep).name + "\n")
        return
    if args.keep is not None:
        parser.error("--keep only applies to rotate.")
    with TemporaryDirectory() as directory:
        backup = args.path or Path(directory) / "snapshot.sqlite3"
        if args.action == "save":
            if args.path is None and sys.stdout.isatty():
                parser.error("Redirect stdout to a private file.")
            copy_database(database, backup)
            if args.path is None:
                with backup.open("rb") as f:
                    shutil.copyfileobj(f, sys.stdout.buffer)
        else:
            if args.path is None:
                with backup.open("wb") as f:
                    shutil.copyfileobj(sys.stdin.buffer, f)
            database.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            copy_database(backup, database)


if __name__ == "__main__":
    main()
