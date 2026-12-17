from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image

from dotbook.api import create_app
from dotbook.imaging import encode


def test_compact_preview_skips_encoding_and_keeps_the_same_cells(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    project = client.post("/api/books?example=true").json()
    book = project["book"]
    path = "/api/books/" + project["id"]
    url = path + "/preview/" + book["pages"][0]["id"] + "?revision=1"
    with patch("dotbook.api.encode", wraps=encode) as encoder:
        compact = client.get(url + "&processed=false")
        compact.raise_for_status()
        encoder.assert_not_called()
        full = client.get(url + "&processed=true")
        full.raise_for_status()
        encoder.assert_called_once()
    assert full.json()["processed"].startswith("data:image/png;base64,")
    assert compact.json() == {**full.json(), "processed": None}
    assert client.get(url).content == full.content
    assert len(compact.content) < len(full.content) // 4

    book["pages"][1]["edit"]["brightness"] = 0.4
    client.put(path + "?revision=1", json=book).raise_for_status()
    assert client.get(url + "&processed=false").status_code == 409
    assert client.get(url + "&processed=true").status_code == 409
    latest = client.get(url.replace("revision=1", "revision=2") + "&processed=false")
    assert latest.json()["markers"] != compact.json()["markers"]


def test_real_book_roundtrip(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    key = client.post("/api/books").json()["id"]
    path = "/api/books/" + key
    data = encode(Image.linear_gradient("L").convert("RGB"))
    assert (
        client.post(path + "/photos?revision=1", files={"files": ("bad.jpg", b"x")}).status_code
        == 422
    )
    response = client.post(path + "/photos?revision=1", files={"files": ("proof.png", data)})
    assert response.status_code == 200
    book = response.json()["book"]
    p = book["pages"][0]
    assert client.put(path + "?revision=1", json=book).status_code == 409
    assert client.put(path + "?revision=2", json={**book, "title": "Saved"}).status_code == 200
    assert TestClient(create_app(tmp_path)).get(path).json()["book"]["title"] == "Saved"
    preview = client.get(path + "/preview/" + p["id"] + "?revision=3").json()
    raw = client.get(path + "/export/interior?revision=3")
    assert raw.headers["cache-control"] == "no-store"
    with pymupdf.open(stream=raw.content, filetype="pdf") as doc:
        words = doc[0].get_text().split()
        expected = [f"{i + 1:02}" for row in preview["indices"] for i in row]
        assert words[3 : 3 + len(expected)] == expected
        colors = doc[0].get_drawings()[len(expected) :]
        assert ["#" + "".join(f"{round(v * 255):02X}" for v in d["fill"]) for d in colors] == [
            m["hex"] for m in preview["markers"]
        ]
    archive = client.get(path + "/export/archive?revision=3").content
    with ZipFile(BytesIO(archive)) as saved:
        assert saved.read("photos/" + p["photo"]) == data
        assert all(entry.date_time == (1980, 1, 1, 0, 0, 0) for entry in saved.infolist())
    copied = client.post("/api/import", files={"file": ("backup.dotbook", archive)}).json()
    assert copied["id"] != key
    assert copied["book"] == client.get(path).json()["book"]
    assert (
        client.get("/api/books/" + copied["id"] + "/export/archive?revision=1").content
        == archive
    )
    assert client.post("/api/import", files={"file": ("broken", b"bad")}).status_code == 422
    assert client.delete(path + "?revision=3").status_code == 200
    assert client.get(path).status_code == 404


def test_no_cross_book_or_stale_photo_access(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    first = client.post("/api/books?example=true").json()
    second = client.post("/api/books").json()
    path = "/api/books/" + second["id"]
    assert client.put(path + "?revision=1", json=first["book"]).status_code == 422
    assert client.get(path + "/photos/" + first["book"]["pages"][0]["photo"]).status_code == 404
    assert client.get(path).json() == second


def test_full_resolution_cover_orientation_and_clearance(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    path = "/api/books/" + client.post("/api/books").json()["id"]
    image = Image.new("RGB", (1600, 2000), "red")
    image.paste("blue", (0, 1000, 1600, 2000))
    uploaded = client.post(
        path + "/photos?revision=1", files={"files": ("private.png", encode(image))}
    ).json()
    book = uploaded["book"]
    book["print"]["front_photo"] = book["pages"][0]["photo"]
    assert client.put(path + "?revision=2", json=book).status_code == 200
    with pymupdf.open(
        stream=client.get(path + "/export/covers?revision=3").content, filetype="pdf"
    ) as pdf:
        front = pdf[0]
        info = front.get_image_info()[0]
        rect = pymupdf.Rect(info["bbox"])
        assert info["width"] == 1600
        assert info["width"] * 72 / rect.width >= 299.99
        assert pymupdf.Rect(54, 27, 585, 765).contains(rect)
        pix = front.get_pixmap()
        assert pix.pixel(300, int(rect.y0 + 15)) == (255, 0, 0)
        assert pix.pixel(300, int(rect.y1 - 15)) == (0, 0, 255)
        assert not pdf[1].get_images()
    book["pages"] = []
    assert client.put(path + "?revision=3", json=book).status_code == 422
