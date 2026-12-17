import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dotbook.api import create_app
from dotbook.backup import copy_database, rotate
from dotbook.telemetry import Telemetry


def test_backup_cli_recovers_telemetry_and_rejects_corrupt_snapshot(tmp_path: Path) -> None:
    source = tmp_path / "source"
    client = TestClient(create_app(source))
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/examples").status_code == 200
    assert client.get("/api/print-proof.pdf").status_code == 200
    expected = Telemetry(source).recent()
    assert len(expected) == 2

    cmd = [sys.executable, "-m", "dotbook.backup"]
    snapshot = subprocess.run(
        [*cmd, "save"],
        env={**os.environ, "DOTBOOK_DATA": str(source)},
        check=True,
        capture_output=True,
    ).stdout

    restored = tmp_path / "restored"
    subprocess.run(
        [*cmd, "restore"],
        input=snapshot,
        env={**os.environ, "DOTBOOK_DATA": str(restored)},
        check=True,
    )
    assert Telemetry(restored).recent() == expected

    broken = tmp_path / "broken"
    broken.mkdir()
    copy_database(source / "telemetry.sqlite3", broken / "telemetry.sqlite3")
    with sqlite3.connect(broken / "telemetry.sqlite3") as db:
        db.execute("DROP TABLE events")
    with pytest.raises(ValueError, match="missing"):
        copy_database(broken / "telemetry.sqlite3", tmp_path / "bad-copy.sqlite3")


def test_rotation_keeps_recent_snapshots_and_ignores_unrelated_files(tmp_path: Path) -> None:
    root = tmp_path / "live"
    client = TestClient(create_app(root))
    assert client.get("/api/examples").status_code == 200
    db = root / "telemetry.sqlite3"
    backups = tmp_path / "recovery"
    cmd = [sys.executable, "-m", "dotbook.backup", "rotate", str(backups), "--keep", "2"]
    first_name = subprocess.run(
        cmd,
        env={**os.environ, "DOTBOOK_DATA": str(root)},
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    first = backups / first_name
    assert first.is_file()
    manual = backups / "dotbook-manual.sqlite3"
    manual.write_bytes(b"keep")
    symlink = backups / "dotbook-19990101T000000000000Z.sqlite3"
    symlink.symlink_to(manual)

    second = rotate(db, backups, 2)
    damaged = tmp_path / "damaged.sqlite3"
    damaged.write_bytes(b"not sqlite")
    with pytest.raises((sqlite3.DatabaseError, ValueError)):
        rotate(damaged, backups, 1)
    with pytest.raises(ValueError, match="at least one"):
        rotate(db, backups, 0)
    last = rotate(db, backups, 2)

    assert not first.exists()
    assert second.is_file()
    assert last.is_file()
    assert manual.is_file()
    assert symlink.is_symlink()

    recovery = tmp_path / "from-rotation"
    recovery.mkdir()
    copy_database(last, recovery / "telemetry.sqlite3")
    assert len(Telemetry(recovery).recent()) == 1


def test_backup_reads_from_readonly_data_dir(tmp_path: Path) -> None:
    data = tmp_path / "data"
    out = tmp_path / "backups"
    out.mkdir()
    store = Telemetry(data)
    store.record("examples", status=200, duration_ms=5, pages=4)
    for item in data.iterdir():
        item.chmod(0o444)
    data.chmod(0o555)
    try:
        snapshot = out / "snap.sqlite3"
        copy_database(data / "telemetry.sqlite3", snapshot)
        assert snapshot.exists()
    finally:
        data.chmod(0o755)
        for item in data.iterdir():
            item.chmod(0o644)
