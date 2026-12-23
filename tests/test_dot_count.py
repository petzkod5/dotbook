"""Dot-count limits: one- and two-digit labels use more of each dot."""

import pymupdf
import pytest
from PIL import Image, ImageDraw

from dotbook.document import build_pdf
from dotbook.imaging import convert, encode
from dotbook.layout import grid, sheet
from dotbook.models import Book, Edit, Marker, Page, Print, new_id


def gradient() -> bytes:
    image = Image.new("RGB", (300, 400))
    px = image.load()
    assert px is not None
    for y in range(400):
        for x in range(300):
            px[x, y] = ((x * 7) % 256, (y * 5) % 256, ((x + y) * 3) % 256)
    return encode(image)


def markers(count: int) -> list[Marker]:
    # Skip near-white colors so every marker prints a numbered dot.
    out = []
    i = 0
    while len(out) < count:
        color = f"#{(i * 7919 + 0x203040) % 0xE0E0E0:06x}"
        out.append(Marker(code=f"{len(out) + 1:02}", hex=color))
        i += 1
    return out


def make(
    count: int, columns: int, paper: str = "Letter", shape: str = "circle"
) -> tuple[Book, dict[str, bytes]]:
    page = Page(
        photo=new_id(),
        name="p",
        edit=Edit.model_validate({"columns": columns, "shape": shape}),
    )
    book = Book(
        pages=[page],
        markers=markers(count),
        print=Print.model_validate({"paper": paper}),
    )
    return book, {page.photo: gradient()}


def exports(book: Book, photos: dict[str, bytes]) -> bool:
    try:
        build_pdf(book, photos)
    except ValueError:
        return False
    return True


def test_48_marker_letter_book_exports_above_the_old_65_column_limit() -> None:
    book, photos = make(48, 72)
    pdf = build_pdf(book, photos)
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        labels = {w[4] for w in doc[0].get_text("words") if w[4].isdigit()}
    assert "48" in labels
    book, photos = make(48, 73)
    assert not exports(book, photos)


def test_readability_floor_still_blocks_extreme_dot_counts() -> None:
    book, photos = make(48, 100)
    with pytest.raises(ValueError, match="below 4 pt"):
        build_pdf(book, photos)


def test_three_digit_labels_keep_the_old_sizing() -> None:
    book, photos = make(128, 65)
    assert exports(book, photos)
    book, photos = make(128, 66)
    assert not exports(book, photos)


# Saturated colors the page never uses, so no edge pixel lands on one.
UNUSED = ["#800080", "#008080", "#804000", "#000080", "#400040", "#004040"]


def bands(colors: list[str]) -> bytes:
    image = Image.new("RGB", (240, 240), "white")
    draw = ImageDraw.Draw(image)
    for i, color in enumerate(colors):
        top = i * 240 // len(colors)
        draw.rectangle((0, top, 240, (i + 1) * 240 // len(colors)), fill=color)
    return encode(image)


def test_per_page_keys_and_white_cells_hold_above_65_columns() -> None:
    palette = [
        Marker(code="W", name="White", hex="#FFFFFF"),
        Marker(code="R", name="Red", hex="#FF0000"),
        Marker(code="G", name="Green", hex="#00A000"),
        Marker(code="B", name="Blue", hex="#0000FF"),
        *[Marker(code=f"U{i}", hex=UNUSED[i % len(UNUSED)]) for i in range(44)],
    ]
    assert len(palette) == 48
    page = Page(photo=new_id(), name="p", edit=Edit(columns=72))
    book = Book(pages=[page], markers=palette)
    photos = {page.photo: bands(["white", "blue", "white", "red"])}
    mosaic = convert(page, book, palette, photos[page.photo])
    with pymupdf.open(stream=build_pdf(book, photos), filetype="pdf") as doc:
        # Custom marker codes add reference sheets before the puzzle.
        (pdf,) = [p for p in doc if "MYSTERY" in p.get_text()]
        g = mosaic.grid
        area = sheet(book.print)
        left = area.left + (area.w - g.width) / 2
        box = pymupdf.Rect(
            left - 1, area.top + 25, left + g.width + 1, area.top + 27 + g.height
        )
        words = pdf.get_text("words")
        dots = [w[4] for w in words if pymupdf.Rect(w[:4]).intersects(box)]
        below = sorted((w for w in words if w[1] > box.y1), key=lambda w: (round(w[1]), w[0]))
        key = [w[4] for w in below]
        outlines = [d for d in pdf.get_drawings() if d["color"] is not None]
    # Red is global 2 and blue is global 4, numbered from 1 on this page.
    assert key == ["01", "R", "Red", "02", "B", "Blue"]
    assert set(dots) == {"01", "02"}
    white = sum(mosaic.numbers[i] is None for i in mosaic.indices.flat)
    assert white > 0
    assert len(dots) == mosaic.indices.size - white
    # One key swatch outline per key entry, no outline on white cells.
    assert len(outlines) == len(dots) + 2
    assert g.cols == 72
    assert g.font >= 4
    assert grid(page, book.print, len(palette)).font == pytest.approx(g.font)
