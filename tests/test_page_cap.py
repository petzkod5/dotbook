"""Per-page max markers: cap a page's palette markers without counting paper."""

import json
from io import BytesIO
from zipfile import ZipFile

import numpy as np
import pymupdf
import pytest
from PIL import Image, ImageDraw
from pydantic import ValidationError
from skimage.color import deltaE_ciede2000, rgb2lab

from dotbook.archive import pack, unpack
from dotbook.document import build_pdf
from dotbook.imaging import convert, encode, paper
from dotbook.models import Book, Edit, Marker, Page, new_id

# Four near-identical reds plus a blue, a green and white paper.
REDS = ["#C03030", "#C83838", "#D04040", "#B82828"]
PALETTE = [
    Marker(code=f"M{i}", hex=h) for i, h in enumerate([*REDS, "#3050C0", "#30A040", "#FFFFFF"])
]
WHITE = 6
RGB = np.array([m.rgb for m in PALETTE], dtype=np.uint8)


def blocks(colors: list[str], *, white_top: bool = False) -> bytes:
    image = Image.new("RGB", (240, 240), "white")
    draw = ImageDraw.Draw(image)
    side = int(np.ceil(np.sqrt(len(colors))))
    for i, color in enumerate(colors):
        x, y = (i % side) * 240 // side, (i // side) * 240 // side
        draw.rectangle((x, y, x + 240 // side - 1, y + 240 // side - 1), fill=color)
    if white_top:
        draw.rectangle((0, 0, 239, 60), fill="white")
    return encode(image)


def page_book(cap: int = 0) -> tuple[Book, Page]:
    page = Page(photo=new_id(), name="Cap", edit=Edit(columns=24), max_markers=cap)
    return Book(pages=[page], markers=PALETTE), page


def ink_used(indices: np.ndarray) -> set[int]:
    return {int(i) for i in np.unique(indices) if not paper(PALETTE[i])}


def nearest_within(indices: np.ndarray, allowed: set[int]) -> np.ndarray:
    """Remap each cell of an uncapped page to its nearest marker in `allowed`."""
    options = sorted(allowed)
    table = {}
    for i in ink_used(indices):
        d = deltaE_ciede2000(rgb2lab(RGB[[i]]), rgb2lab(RGB[options]))
        table[i] = options[int(np.argmin(d))]
    return np.vectorize(lambda i: table.get(int(i), int(i)))(indices)


def mean_error(target: np.ndarray, indices: np.ndarray) -> float:
    return float(deltaE_ciede2000(rgb2lab(RGB[target]), rgb2lab(RGB[indices])).mean())


CONSTRUCTED = blocks(REDS * 3 + ["#3050C0", "#30A040"])
WHITE_TOP = blocks(REDS * 3 + ["#3050C0", "#30A040"], white_top=True)


def test_cap_beats_top_frequency_when_frequent_markers_are_near_duplicates() -> None:
    book, free_page = page_book()
    free = convert(free_page, book, PALETTE, CONSTRUCTED)
    assert ink_used(free.indices) == {0, 1, 2, 3, 4, 5}
    capped = convert(
        free_page.model_copy(update={"max_markers": 3}), book, PALETTE, CONSTRUCTED
    )

    # Each red is nearest to about a quarter of the red area, so the three most
    # frequent nearest matches are reds, and blue and green would turn red.
    counts = np.bincount(free.indices.flatten(), minlength=len(PALETTE)).astype(float)
    counts[WHITE] = 0
    naive = set(sorted(range(len(PALETTE)), key=lambda i: (-counts[i], i))[:3])
    assert naive <= {0, 1, 2, 3}

    assert {4, 5} <= ink_used(capped.indices)
    naive_indices = nearest_within(free.indices, naive)
    assert mean_error(free.indices, capped.indices) < mean_error(free.indices, naive_indices)


@pytest.mark.parametrize("cap", [1, 2, 3, 4, 5])
def test_cap_is_respected(cap: int) -> None:
    book, page = page_book(cap)
    mosaic = convert(page, book, PALETTE, CONSTRUCTED)
    assert len(ink_used(mosaic.indices)) <= cap
    assert sum(n is not None for n in mosaic.numbers) <= cap


@pytest.mark.parametrize("cap", [6, 7, 64])
def test_cap_at_or_above_need_changes_nothing(cap: int) -> None:
    book, free_page = page_book()
    free = convert(free_page, book, PALETTE, CONSTRUCTED)
    capped = convert(
        free_page.model_copy(update={"max_markers": cap}), book, PALETTE, CONSTRUCTED
    )
    assert np.array_equal(capped.indices, free.indices)
    assert capped.numbers == free.numbers


def test_zero_matches_a_page_without_the_setting() -> None:
    book, page = page_book(0)
    legacy = Page(photo=page.photo, name=page.name, edit=page.edit)
    assert "max_markers" not in legacy.model_fields_set
    a = convert(page, book, PALETTE, WHITE_TOP)
    b = convert(legacy, book, PALETTE, WHITE_TOP)
    assert np.array_equal(a.indices, b.indices)
    assert a.numbers == b.numbers


def test_white_paper_does_not_count_against_the_cap() -> None:
    book, free_page = page_book()
    free = convert(free_page, book, PALETTE, WHITE_TOP)
    mosaic = convert(free_page.model_copy(update={"max_markers": 3}), book, PALETTE, WHITE_TOP)
    assert WHITE in free.indices
    assert WHITE in mosaic.indices
    assert mosaic.numbers[WHITE] is None
    assert len(ink_used(mosaic.indices)) == 3
    # Paper cells stay paper instead of being remapped to an ink marker.
    assert np.array_equal(mosaic.indices == WHITE, free.indices == WHITE)


def test_page_key_numbers_capped_markers_from_one_in_pdf() -> None:
    book, page = page_book(3)
    mosaic = convert(page, book, PALETTE, CONSTRUCTED)
    assert [n for n in mosaic.numbers if n is not None] == [1, 2, 3]
    with pymupdf.open(stream=build_pdf(book, {page.photo: CONSTRUCTED}), filetype="pdf") as doc:
        puzzle = next(p for p in doc if "MYSTERY" in p.get_text())
        words = [w[4] for w in puzzle.get_text("words")]
    assert {w for w in words if w.isdigit()} == {"01", "02", "03"}
    for i in ink_used(mosaic.indices):
        assert PALETTE[i].code in words


def test_archive_round_trip_keeps_cap_and_old_archives_default_to_zero() -> None:
    book, page = page_book(6)
    restored, _ = unpack(pack(book, {page.photo: CONSTRUCTED}))
    assert restored.pages[0].max_markers == 6

    old = json.loads(book.model_dump_json())
    del old["pages"][0]["max_markers"]
    buffer = BytesIO()
    with ZipFile(buffer, "w") as z:
        z.writestr("book.json", json.dumps(old))
        z.writestr("photos/" + page.photo, CONSTRUCTED)
    legacy, _ = unpack(buffer.getvalue())
    assert legacy.pages[0].max_markers == 0


@pytest.mark.parametrize("cap", [-1, 129])
def test_cap_outside_range_is_rejected(cap: int) -> None:
    with pytest.raises(ValidationError):
        Page(photo=new_id(), name="Cap", max_markers=cap)
