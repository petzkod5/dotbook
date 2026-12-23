"""Combined books print duplex and compact, with tight front matter and uploaded covers."""

from io import BytesIO

import pymupdf
import pytest
from PIL import Image

from dotbook.archive import pack, unpack
from dotbook.document import build_pdf
from dotbook.imaging import encode
from dotbook.models import Book, Marker, Page, Print, Sides, new_id


def swatches(count: int) -> list[Marker]:
    return [
        Marker(code=f"{i + 1:02}", hex=f"#{i * 7919 % 0x1000000:06x}") for i in range(count)
    ]


def book_with(count: int, **style: object) -> tuple[Book, dict[str, bytes]]:
    photos: dict[str, bytes] = {}
    pages = []
    for i in range(count):
        pid = new_id()
        photos[pid] = encode(Image.new("RGB", (96, 96), (40 * i % 255, 90, 160)))
        pages.append(Page(photo=pid, name=f"Page {i + 1}"))
    return Book(title="Melanie", pages=pages, print=Print.model_validate(style)), photos


def labels(pdf: bytes) -> list[str]:
    """First text line of each page, or 'blank'."""
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        return [(p.get_text().strip().splitlines() or ["blank"])[0].strip() for p in doc]


def test_combined_single_setting_prints_duplex_compact() -> None:
    book, photos = book_with(3, sides="single", instructions=True, reference=True)
    book.markers = swatches(48)
    pages = labels(build_pdf(book, photos, combined=True))
    assert pages == [
        "Melanie",
        "blank",
        "How to color",
        "MYSTERY   /   01",
        "MYSTERY   /   02",
        "MYSTERY   /   03",
        "blank",
        "blank",
    ]


@pytest.mark.parametrize(("count", "sides"), [(1, "single"), (2, "single"), (3, "double")])
def test_combined_back_cover_lands_on_a_verso(count: int, sides: Sides) -> None:
    book, photos = book_with(count, sides=sides)
    pages = labels(build_pdf(book, photos, combined=True))
    assert len(pages) % 2 == 0
    assert pages[0] == "Melanie"
    assert pages[1] == "blank"
    assert pages[2] == "MYSTERY   /   01"
    assert pages[-2] == "blank"
    assert pages[-1] == "blank"


def test_combined_blank_backs_option_keeps_single_sided_layout() -> None:
    book, photos = book_with(2, sides="blanks")
    pages = labels(build_pdf(book, photos, combined=True))
    assert pages == [
        "Melanie",
        "blank",
        "MYSTERY   /   01",
        "blank",
        "MYSTERY   /   02",
        "blank",
        "blank",
        "blank",
    ]


def test_interior_single_sided_export_is_unchanged() -> None:
    book, photos = book_with(3, sides="single")
    assert labels(build_pdf(book, photos)) == [f"MYSTERY   /   {i:02}" for i in (1, 2, 3)]


def test_combined_duplex_mirrors_binding_margin_on_versos() -> None:
    book, photos = book_with(2, sides="single")
    with pymupdf.open(stream=build_pdf(book, photos, combined=True), filetype="pdf") as doc:
        recto = doc[2].get_text("words")[0][0]
        verso = doc[3].get_text("words")[0][0]
    assert recto == pytest.approx(54)
    assert verso == pytest.approx(27)


@pytest.mark.parametrize(("markers", "expected"), [(48, 1), (128, 1)])
def test_front_matter_fits_how_to_and_reference_on_one_page(
    markers: int, expected: int
) -> None:
    book, photos = book_with(1, instructions=True, reference=True)
    book.markers = swatches(markers)
    pages = labels(build_pdf(book, photos))
    front = [p for p in pages if not p.startswith("MYSTERY")]
    assert len(front) == expected
    assert front[0] == "How to color"
    with pymupdf.open(stream=build_pdf(book, photos), filetype="pdf") as doc:
        words = {w[4] for w in doc[0].get_text("words")}
    assert {"01", f"{markers:02}", "Marker", "reference"} <= words or markers < 100
    assert f"{markers:02}" in words


def test_long_marker_names_use_fewer_columns_without_overflow() -> None:
    book, photos = book_with(1, reference=True)
    book.markers = [
        Marker(code=f"C{i + 1}", name="A rather long marker name here", hex="#336699")
        for i in range(128)
    ]
    with pymupdf.open(stream=build_pdf(book, photos), filetype="pdf") as doc:
        for page in doc:
            for word in page.get_text("words"):
                assert word[0] >= 27 - 0.5
                assert word[2] <= 612 - 27 + 0.5


def cover_image(color: str) -> bytes:
    image = Image.new("RGB", (300, 400), color)
    buffer = BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def test_uploaded_cover_prints_and_survives_archive_round_trip() -> None:
    book, photos = book_with(2)
    front, back = new_id(), new_id()
    book.print.front_photo = front
    book.print.back_photo = back
    originals = {**photos, front: cover_image("red"), back: cover_image("blue")}
    restored, stored = unpack(pack(book, originals))
    assert restored.print.front_photo == front
    assert stored[front] == originals[front]
    assert stored[back] == originals[back]
    with pymupdf.open(
        stream=build_pdf(restored, photos, originals=stored, combined=True), filetype="pdf"
    ) as doc:
        assert doc[0].get_images()
        assert doc[-1].get_images()
        assert "MYSTERY" not in doc[0].get_text()
