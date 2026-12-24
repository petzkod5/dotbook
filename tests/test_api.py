from base64 import b64decode
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import pymupdf
from fastapi.testclient import TestClient
from httpx2 import Response
from PIL import Image

from dotbook.api import create_app
from dotbook.archive import pack, unpack
from dotbook.imaging import encode
from dotbook.models import Book, Page, Print, new_id
from dotbook.telemetry import Telemetry


def _build_example_book(client: TestClient) -> tuple[Book, dict[str, bytes], dict[str, bytes]]:
    manifest = client.get("/api/examples").json()
    uploads = []
    for item in manifest["photos"]:
        raw = client.get(item["url"]).content
        uploads.append(("files", (item["name"] + ".png", raw, "image/png")))
    decoded = client.post("/api/decode", files=uploads)
    decoded.raise_for_status()
    pages: list[Page] = []
    working: dict[str, bytes] = {}
    thumbs: dict[str, bytes] = {}
    for item, result in zip(manifest["photos"], decoded.json()["photos"], strict=True):
        pid = new_id()
        pages.append(Page(name=item["name"], photo=pid))
        working[pid] = b64decode(result["working"])
        thumbs[pid] = b64decode(result["thumb"])
    return Book(title=manifest["title"], pages=pages), working, thumbs


def test_compact_preview_skips_encoding_and_keeps_the_same_cells(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    book, working, thumbs = _build_example_book(client)
    first = book.pages[0]

    def request_preview(current: Book, *, processed: bool | None = None) -> Response:
        data: dict[str, str] = {
            "book": current.model_dump_json(),
            "page_id": first.id,
        }
        if processed is not None:
            data["processed"] = str(processed).lower()
        files = [
            ("working", (first.photo, working[first.photo], "image/png")),
            *[("thumbs", (pid, blob, "image/jpeg")) for pid, blob in thumbs.items()],
        ]
        response = client.post("/api/preview", data=data, files=files)
        response.raise_for_status()
        return response

    with patch("dotbook.api.encode", wraps=encode) as encoder:
        compact = request_preview(book, processed=False).json()
        encoder.assert_not_called()
        full = request_preview(book, processed=True).json()
        encoder.assert_called_once()

    processed_img = full["processed"]
    assert isinstance(processed_img, str)
    assert processed_img.startswith("data:image/png;base64,")
    assert compact == {**full, "processed": None}
    assert request_preview(book).json() == full

    book.pages[1].edit.brightness = 0.4
    latest = request_preview(book, processed=False).json()
    assert latest["markers"] != compact["markers"]


def test_stateless_roundtrip_and_zero_user_data_on_disk(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    assert client.get("/api/health").json() == {"status": "ok"}

    assert client.post("/api/decode", files={"files": ("bad.jpg", b"x")}).status_code == 422
    original = encode(Image.linear_gradient("L").convert("RGB"))
    private_filename = "secret-beach-photo-999.png"
    decoded = client.post(
        "/api/decode",
        files={"files": (private_filename, original, "image/png")},
    )
    assert decoded.status_code == 200
    photo_result = decoded.json()["photos"][0]
    working = b64decode(photo_result["working"])
    thumb = b64decode(photo_result["thumb"])

    pid = new_id()
    private_title = "Top Secret Family Vacation 2026"
    private_page = "Private Beach Sunset"
    private_dedication = "Strictly private dedication note"
    book = Book(
        title=private_title,
        pages=[Page(photo=pid, name=private_page)],
        print=Print(dedication=private_dedication, front_photo=pid),
    )

    preview_res = client.post(
        "/api/preview",
        data={"book": book.model_dump_json(), "page_id": book.pages[0].id},
        files=[
            ("working", (pid, working, "image/png")),
            ("thumbs", (pid, thumb, "image/jpeg")),
        ],
    )
    assert preview_res.status_code == 200
    preview = preview_res.json()

    preflight_res = client.post(
        "/api/preflight",
        data={"book": book.model_dump_json()},
        files=[("thumbs", (pid, thumb, "image/jpeg"))],
    )
    assert preflight_res.status_code == 200
    assert preflight_res.json()["too_small"] == []

    raw = client.post(
        "/api/export/interior",
        data={"book": book.model_dump_json()},
        files=[
            ("working", (pid, working, "image/png")),
            ("thumbs", (pid, thumb, "image/jpeg")),
        ],
    )
    assert raw.status_code == 200
    assert raw.headers["cache-control"] == "no-store"
    with pymupdf.open(stream=raw.content, filetype="pdf") as doc:
        # Page 0 is dedication, page 1 is puzzle 01.
        words = doc[1].get_text().split()
        numbers = preview["numbers"]
        expected = [f"{numbers[i]:02}" for row in preview["indices"] for i in row if numbers[i]]
        assert words[3 : 3 + len(expected)] == expected
        colors = doc[1].get_drawings()[len(expected) :]
        assert ["#" + "".join(f"{round(v * 255):02X}" for v in d["fill"]) for d in colors] == [
            m["hex"] for m, n in zip(preview["markers"], numbers, strict=True) if n
        ]

    covers = client.post(
        "/api/export/covers",
        data={"book": book.model_dump_json()},
        files=[
            ("working", (pid, working, "image/png")),
            ("thumbs", (pid, thumb, "image/jpeg")),
            ("originals", (pid, original, "image/png")),
        ],
    )
    assert covers.status_code == 200
    assert covers.content.startswith(b"%PDF-")

    # Archive packing/unpacking stays portable and deterministic.
    archive = pack(book, {pid: original})
    with ZipFile(BytesIO(archive)) as saved:
        assert saved.read("photos/" + pid) == original
        assert all(entry.date_time == (1980, 1, 1, 0, 0, 0) for entry in saved.infolist())
    unpacked_book, unpacked_originals = unpack(archive)
    assert unpacked_book == book
    assert unpacked_originals == {pid: original}

    # Verify zero user data persisted on disk: only telemetry.sqlite3 (+ wal/shm) exists.
    data_files = {p.name for p in tmp_path.iterdir()}
    assert data_files <= {
        "telemetry.sqlite3",
        "telemetry.sqlite3-wal",
        "telemetry.sqlite3-shm",
    }
    raw_disk = b"".join(p.read_bytes() for p in tmp_path.iterdir() if p.is_file())
    for forbidden in (
        private_title.encode(),
        private_filename.encode(),
        private_page.encode(),
        private_dedication.encode(),
        pid.encode(),
        original[:64],
    ):
        assert forbidden not in raw_disk

    events = [row["event"] for row in Telemetry(tmp_path).recent()]
    assert {"decode", "preview", "preflight", "export_interior", "export_covers"} <= set(events)


def test_short_studio_address_redirects_without_naming_a_host(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path), follow_redirects=False)
    response = client.get("/studio")
    assert response.status_code == 307
    assert response.headers["location"] == "studio/"


def test_cross_site_and_missing_routes_rejected(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    assert (
        client.post(
            "/api/decode",
            headers={"Sec-Fetch-Site": "cross-site"},
            files={"files": ("a.png", b"x")},
        ).status_code
        == 403
    )
    assert client.get("/api/examples/not-real.png").status_code == 404
    assert client.get("/api/examples/..%2Fmodels.py").status_code == 404
    assert client.post("/api/export/unknown", data={"book": "{}"}).status_code == 404
    assert client.get("/api/books").status_code == 404
