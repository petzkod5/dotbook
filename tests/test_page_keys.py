"""Per-page keys: each page numbers only the markers it uses, and white is paper."""

import pymupdf
import pytest
from PIL import Image, ImageDraw

from dotbook.document import build_pdf
from dotbook.imaging import convert, encode, paper
from dotbook.layout import sheet
from dotbook.models import Book, Edit, Marker, Page, Print, new_id

MARKERS = [
    Marker(code="W", name="White", hex="#FFFFFF"),
    Marker(code="R", name="Red", hex="#FF0000"),
    Marker(code="G", name="Green", hex="#00A000"),
    Marker(code="B", name="Blue", hex="#0000FF"),
    Marker(code="K", name="Black", hex="#000000"),
    Marker(code="Y", name="Yellow", hex="#FFE000"),
]


def bands(colors: list[str]) -> bytes:
    image = Image.new("RGB", (240, 240), "white")
    draw = ImageDraw.Draw(image)
    for i, color in enumerate(colors):
        top = i * 240 // len(colors)
        draw.rectangle((0, top, 240, (i + 1) * 240 // len(colors)), fill=color)
    return encode(image)


def book_with(photos: list[bytes], **style: object) -> tuple[Book, dict[str, bytes]]:
    pages = [
        Page(photo=new_id(), name=f"P{i}", edit=Edit(columns=24)) for i in range(len(photos))
    ]
    book = Book(pages=pages, markers=MARKERS, print=Print.model_validate(style))
    return book, {p.photo: photo for p, photo in zip(pages, photos, strict=True)}


def puzzles(doc: pymupdf.Document) -> list[pymupdf.Page]:
    return [page for page in doc if "MYSTERY" in page.get_text()]


def split(book: Book, page: Page, pdf: pymupdf.Page) -> tuple[list[str], list[str]]:
    """Dot labels inside the grid, then the key entries below it in reading order."""
    mosaic = convert(page, book, book.markers, PHOTOS[page.photo])
    g = mosaic.grid
    area = sheet(book.print)
    left = area.left + (area.w - g.width) / 2
    grid = pymupdf.Rect(left - 1, area.top + 25, left + g.width + 1, area.top + 27 + g.height)
    words = pdf.get_text("words")
    dots: list[str] = [w[4] for w in words if pymupdf.Rect(w[:4]).intersects(grid)]
    below = [w for w in words if w[1] > grid.y1]
    below.sort(key=lambda w: (round(w[1]), w[0]))
    return dots, [w[4] for w in below]


PHOTOS: dict[str, bytes] = {}


def test_page_key_lists_only_used_markers_numbered_from_one() -> None:
    book, photos = book_with([bands(["white", "blue", "red"]), bands(["black", "yellow"])])
    PHOTOS.update(photos)
    with pymupdf.open(stream=build_pdf(book, photos), filetype="pdf") as doc:
        first, second = puzzles(doc)
        dots, key = split(book, book.pages[0], first)
        # Page 1 uses red (global 2) and blue (global 4).
        assert set(dots) == {"01", "02"}
        assert key == ["01", "R", "Red", "02", "B", "Blue"]
        dots, key = split(book, book.pages[1], second)
        # Page 2 uses black (global 5) and yellow (global 6).
        assert set(dots) == {"01", "02"}
        assert key == ["01", "K", "Black", "02", "Y", "Yellow"]


def test_white_cells_print_no_dot_and_take_no_key_slot() -> None:
    book, photos = book_with([bands(["white", "white", "red"])], answers=1)
    PHOTOS.update(photos)
    page = book.pages[0]
    mosaic = convert(page, book, book.markers, photos[page.photo])
    with pymupdf.open(stream=build_pdf(book, photos), filetype="pdf") as doc:
        (puzzle,) = puzzles(doc)
        dots, key = split(book, page, puzzle)
        assert key == ["01", "R", "Red"]
        assert set(dots) == {"01"}
        white = sum(mosaic.numbers[i] is None for i in mosaic.indices.flat)
        assert white > 0
        assert len(dots) == mosaic.indices.size - white
        outlines = [d for d in puzzle.get_drawings() if d["color"] is not None]
        # The key adds one swatch outline for red.
        assert len(outlines) == len(dots) + 1
        solution = next(p for p in doc if "Key 01" in p.get_text())
        fills = [d for d in solution.get_drawings() if d["fill"] is not None]
        assert len(fills) == len(dots)
        assert all(d["fill"] != (1.0, 1.0, 1.0) for d in fills)


@pytest.mark.parametrize(
    ("hex_color", "expected"),
    [
        ("#FFFFFF", True),
        ("#FCFCFC", True),
        ("#F8F8F8", True),
        ("#F5FAF5", False),
        ("#FFFCDA", False),
        ("#F0F0F0", False),
    ],
)
def test_paper_tolerance(hex_color: str, *, expected: bool) -> None:
    assert paper(Marker(code="x", hex=hex_color)) is expected
