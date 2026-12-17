import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dotbook.api import create_app
from dotbook.backup import copy_database, rotate
from dotbook.repository import Repository


def test_existing_book_gains_covering_thumbnail_index(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    project = client.post("/api/books?example=true").json()
    key = project["id"]
    store = Repository(tmp_path)
    with store.transaction() as db:
        db.execute("DROP INDEX photos_book_id_thumb")
        before = dict(db.execute("SELECT id,thumb FROM photos WHERE book=?", (key,)))

    for _ in range(2):
        upgraded = Repository(tmp_path)
        with upgraded.transaction() as db:
            plan = db.execute(
                "EXPLAIN QUERY PLAN SELECT id,thumb FROM photos WHERE book=?", (key,)
            ).fetchall()
            assert any("COVERING INDEX photos_book_id_thumb" in row[3] for row in plan)
            assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        book, _, thumbs, _ = upgraded.snapshot(key, project["revision"], kind="preflight")
        assert book.model_dump() == project["book"]
        assert thumbs == before
        for pid, data in thumbs.items():
            assert upgraded.image(key, pid, thumb=True) == data
            assert upgraded.image(key, pid, thumb=False).startswith(b"\x89PNG")


def test_cold_restore_preserves_edits_and_assets(tmp_path: Path) -> None:
    source = tmp_path / "source"
    client = TestClient(create_app(source))
    project = client.post("/api/books?example=true").json()
    book = project["book"]
    book["pages"].reverse()
    book["pages"][0]["edit"]["brightness"] = 1.17
    route = "/api/books/" + project["id"]
    saved = client.put(route + "?revision=1", json=book).json()
    cmd = [sys.executable, "-m", "dotbook.backup"]
    destination = tmp_path / "destination"
    raw = subprocess.check_output(
        [*cmd, "save"], env={**os.environ, "DOTBOOK_DATA": str(source)}
    )
    subprocess.run(
        [*cmd, "restore"],
        input=raw,
        env={**os.environ, "DOTBOOK_DATA": str(destination)},
        check=True,
    )
    recovered = TestClient(create_app(destination))
    assert recovered.get(route).json() == saved
    for suffix in ("preview/" + book["pages"][0]["id"], "export/archive", "export/interior"):
        url = route + "/" + suffix + "?revision=2"
        expected = client.get(url)
        actual = recovered.get(url)
        assert expected.status_code == actual.status_code == 200
        assert expected.content == actual.content
    with pytest.raises(FileExistsError):
        copy_database(source / "studio.sqlite3", destination / "studio.sqlite3")
    assert recovered.get(route).json() == saved


def test_rotate_only_prunes_verified_snapshots_after_success(tmp_path: Path) -> None:
    root = tmp_path / "source"
    client = TestClient(create_app(root))
    original = client.post("/api/books?example=true").json()
    db = root / "studio.sqlite3"
    backups = tmp_path / "recovery"
    cmd = [sys.executable, "-m", "dotbook.backup", "rotate", str(backups), "--keep", "2"]
    first = (
        backups
        / subprocess.check_output(
            cmd, env={**os.environ, "DOTBOOK_DATA": str(root)}, text=True
        ).strip()
    )
    assert first.stat().st_mode & 0o777 == 0o600
    manual = backups / "dotbook-manual.sqlite3"
    manual.write_bytes(b"unmanaged")
    symlink = backups / "dotbook-19990101T000000000000Z.sqlite3"
    symlink.symlink_to(manual)
    second = rotate(db, backups, 2)
    damaged = tmp_path / "damaged"
    damaged.write_bytes(b"not a database")
    with pytest.raises(sqlite3.DatabaseError):
        rotate(damaged, backups, 1)
    assert first.is_file()
    assert second.is_file()
    with pytest.raises(ValueError, match="Keep at least one snapshot"):
        rotate(db, backups, 0)
    last = rotate(db, backups, 2)
    assert not first.exists()
    assert second.exists()
    assert last.exists()
    assert symlink.is_symlink()
    assert manual.read_bytes() == b"unmanaged"
    recovery = tmp_path / "isolated"
    recovery.mkdir()
    copy_database(last, recovery / "studio.sqlite3")
    restored = TestClient(create_app(recovery))
    assert restored.get("/api/books/" + original["id"]).json() == original
