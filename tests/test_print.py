from pathlib import Path
from unittest.mock import patch

import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from reportlab.lib.units import mm

from dotbook.api import create_app
from dotbook.document import build_pdf
from dotbook.imaging import convert, encode
from dotbook.layout import grid, sheet
from dotbook.models import Book, Edit, Marker, Page, Print, Shape, Sides, new_id
from dotbook.proof import COLORS, MOTIF, build_proof


def test_vector_forms_preserve_cells_and_share_conversions_with_covers_and_key() -> None:
    photo = new_id()
    photos = {photo: encode(Image.linear_gradient("L").convert("RGB"))}
    shapes: tuple[Shape, ...] = ("circle", "square", "hexagon", "staggered")
    pages = [
        Page(photo=photo, name=shape, edit=Edit(shape=shape, columns=30), legend=False)
        for shape in shapes
    ]
    book = Book(
        pages=pages,
        markers=[Marker(code="01", hex="#000000"), Marker(code="02", hex="#FFFFFF")],
        print=Print(answers=4, sides="double", bleed=0.125, outline=0.8, opacity=0.37),
    )
    with patch("dotbook.document.convert", wraps=convert) as render:
        raw = build_pdf(book, photos, combined=True)
    assert [call.args[0].id for call in render.call_args_list] == [p.id for p in pages]
    assert b"/ASCII85Decode" not in raw
    assert build_pdf(book, photos, combined=True) == raw
    with pymupdf.open(stream=raw, filetype="pdf") as pdf:
        key = pdf[6]
        colors = iter(d["fill"] for d in key.get_drawings())
        for i, page in enumerate(pages):
            puzzle = pdf[2 + i]
            g = grid(page, book.print, 2)
            assert not puzzle.get_images()
            assert len(puzzle.get_xobjects()) == 2
            dots = puzzle.get_drawings()
            words = puzzle.get_text("words")[3:]
            assert len(dots) == len(words) == g.rows * g.cols
            for dot, word in zip(dots, words, strict=True):
                assert dot["width"] == pytest.approx(book.print.outline)
                assert dot["rect"].contains(
                    pymupdf.Point((word[0] + word[2]) / 2, (word[1] + word[3]) / 2)
                )
                assert next(colors) == (float(int(word[4]) - 1),) * 3
        assert next(colors, None) is None
        key_forms = {f[0] for f in key.get_xobjects()}
        for cover in (pdf[0], pdf[-1]):
            assert {f[0] for f in cover.get_xobjects()} <= key_forms


def test_print_proof(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    response = client.get("/api/print-proof.pdf")
    assert response.content == build_proof()
    assert response.headers["content-type"] == "application/pdf"
    assert client.get("/api/books").json() == []
    with pymupdf.open(stream=response.content, filetype="pdf") as doc:
        assert len(doc) == 6
        for i, page in enumerate(doc):
            assert page.trimbox == page.rect == pymupdf.Rect(0, 0, 612, 792)
            assert not page.get_images()
            if i in (3, 5):
                assert not page.get_text()
                assert not page.get_drawings()
                assert min(page.get_pixmap().samples) == 255
                continue
            assert all(doc.extract_font(f[0])[3] for f in page.get_fonts())
            a = sheet(Print(), reverse=i == 1)
            safe = pymupdf.Rect(a.left, a.top, a.right, a.bottom)
            for d in page.get_drawings():
                half = (d["width"] or 0) / 2
                assert safe.contains(d["rect"] + (-half, -half, half, half))
            for word in page.get_text("words"):
                assert safe.contains(pymupdf.Rect(word[:4]))
            if i < 2:
                assert any(
                    d["rect"].width == pytest.approx(100 * mm, abs=0.001)
                    for d in page.get_drawings()
                )
        tests = [d for d in doc[2].get_drawings() if d["type"] == "s" and d["rect"].height > 5]
        assert len(tests) == 168
        assert {round(d["rect"].width / mm, 1) for d in tests} == {3, 3.5, 4, 4.5, 5}
        assert {round(d["width"], 2) for d in tests} == {0.25, 0.45, 0.7, 1.0}
        assert all(f"{n} pt" in doc[2].get_text() for n in range(4, 8))
        target = [
            d
            for d in doc[4].get_drawings()
            if d["rect"].width == pytest.approx(4 * mm, abs=0.001)
        ]
        values = "".join(MOTIF)
        assert len(target) == 2 * len(values)
        words = [word[4] for word in doc[4].get_text("words") if 360 < word[1] < 610]
        assert words == [v.zfill(2) for v in values]
        for dot, value in zip(target[len(values) :], values, strict=True):
            assert (
                bytes(round(v * 255) for v in dot["fill"]).hex().upper()
                == COLORS[int(value) - 1][1:]
            )


@pytest.mark.parametrize(
    ("mode", "count", "length"),
    [("single", 2, 8), ("blanks", 2, 8), ("double", 1, 6), ("double", 2, 6)],
)
def test_combined_duplex_and_extended_text(mode: Sides, count: int, length: int) -> None:
    pid = new_id()
    book = Book(
        title="Zażółć ♥ София",
        print=Print(sides=mode, back="Αθήνα", bleed=0.125),
        pages=[Page(photo=pid, name=str(i), edit=Edit(columns=26)) for i in range(count)],
    )
    photos = {pid: encode(Image.new("RGB", (96, 96), "blue"))}
    with pymupdf.open(stream=build_pdf(book, photos, combined=True), filetype="pdf") as doc:
        assert len(doc) == length
        assert book.title in doc[0].get_text()
        assert book.print.back in doc[-1].get_text()
        assert doc[0].rect.width == 630
        assert not doc[1].get_drawings()
        assert not doc[-2].get_drawings()
        assert "MYSTERY" in doc[2].get_text()
        if mode == "double" and count == 2:
            assert "MYSTERY" in doc[3].get_text()
            assert doc[3].get_text("words")[0][0] == pytest.approx(36)
        else:
            assert not doc[3].get_text()
            assert not doc[3].get_drawings()
        if length == 8:
            assert "MYSTERY" in doc[4].get_text()
            assert not doc[5].get_text()
    book.title = "漢字"
    with pytest.raises(ValueError, match="Unsupported print"):
        build_pdf(book, photos, covers=True)


def test_preflight_and_combined_photos(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path))
    project = client.post("/api/books?example=true").json()
    path = "/api/books/" + project["id"]
    book = project["book"]
    book["print"]["front_photo"] = book["pages"][1]["photo"]
    book["print"]["back_photo"] = book["pages"][2]["photo"]
    client.put(path + "?revision=1", json=book).raise_for_status()
    assert client.get(path + "/preflight?revision=1").status_code == 409
    check = client.get(path + "/preflight?revision=2").json()
    assert check["too_small"] == []
    assert check["minimum_font"] >= 4
    assert check["minimum_gap"] > 0
    pdf = client.get(path + "/export/combined?revision=2")
    with pymupdf.open(stream=pdf.content, filetype="pdf") as doc:
        assert len(doc) == 12
        assert doc[0].get_images()
        assert doc[-1].get_images()
    book["pages"][-1]["edit"]["columns"] = 100
    client.put(path + "?revision=2", json=book).raise_for_status()
    assert client.get(path + "/preflight?revision=3").json()["too_small"] == [4]
    assert client.get(path + "/export/combined?revision=3").status_code == 422
