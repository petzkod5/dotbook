import os
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient

from dotbook.api import create_app
from dotbook.backup import copy_database


def test_cold_restore_preserves_edits_and_assets(tmp_path):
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
