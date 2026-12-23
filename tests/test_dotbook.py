from io import BytesIO
from typing import TypedDict, Unpack

import numpy as np
import pymupdf
import pytest
from PIL import Image, ImageDraw
from pydantic import ValidationError
from skimage.data import chelsea

from dotbook.document import build_pdf
from dotbook.imaging import _auto_colors, adjust, convert, decode, encode, match, palette
from dotbook.layout import grid, sheet
from dotbook.models import Book, Edit, Marker, Page, Paper, Print, Shape, Side, new_id


def solid(color: str, fmt: str = "PNG") -> bytes:
    return encode(Image.new("RGB", (40, 60), color), fmt)


class BookFields(TypedDict, total=False):
    colors: int
    markers: list[Marker]
    print: Print


def project(**fields: Unpack[BookFields]) -> tuple[Book, Page]:
    page = Page(photo=new_id(), name="Secret")
    return Book(pages=[page], **fields), page


def test_marker_palette_and_solid_color() -> None:
    markers = [
        Marker(code=str(i), hex=h) for i, h in enumerate(["#FFFFFF", "#FF0000", "#000000"])
    ]
    book, page = project(markers=markers)
    photo = solid("red")
    mosaic = convert(page, book, markers, photo)
    assert mosaic.indices.shape == (mosaic.grid.rows, 48)
    assert np.all(mosaic.indices == 1)
    # In RGB pure blue is nearer black than magenta. Delta E 2000 prefers magenta.
    assert (
        match(
            np.array([[[0, 0, 220]]], dtype=np.uint8),
            [Marker(code="A", hex="#000000"), Marker(code="B", hex="#FF00FF")],
        ).item()
        == 1
    )
    with pytest.raises(ValidationError, match="String should match pattern"):
        Marker(code="R", hex="not a color")
    with pytest.raises(ValidationError, match="Each marker needs a unique code"):
        Book(markers=[markers[0], markers[0]])


def swatches(count: int) -> list[Marker]:
    return [Marker(code=f"M{i + 1}", hex=f"#{i * 7919 % 0x1000000:06x}") for i in range(count)]


def test_book_accepts_128_markers_and_rejects_129() -> None:
    assert len(Book(markers=swatches(128)).markers) == 128
    assert Book(colors=128).colors == 128
    with pytest.raises(ValidationError, match="at most 128"):
        Book(markers=swatches(129))
    with pytest.raises(ValidationError, match="less than or equal to 128"):
        Book(colors=129)


def test_128_marker_puzzle_prints_three_digit_numbers() -> None:
    book, page = project(markers=swatches(128), print=Print(reference=True))
    with pymupdf.open(
        stream=build_pdf(book, {page.photo: solid("teal")}), filetype="pdf"
    ) as doc:
        words = {w[4] for pg in doc for w in pg.get_text("words")}
    assert {"99", "100", "128"} <= words
    assert "129" not in words


def test_shared_palette() -> None:
    book, page = project(colors=2)
    page2 = Page(photo=new_id(), name="Blue")
    book.pages.append(page2)
    images = {page.photo: solid("red"), page2.photo: solid("blue")}
    markers = palette(book, images)
    assert {m.rgb for m in markers} == {(255, 0, 0), (0, 0, 255)}
    book.pages.reverse()
    assert palette(book, images) == markers
    for p in book.pages:
        m = convert(p, book, markers, images[p.photo])
        assert markers[m.indices[0, 0]].rgb == Image.open(BytesIO(images[p.photo])).getpixel(
            (0, 0)
        )


def test_auto_palette_reuses_samples_and_returns_fresh_markers() -> None:
    book, page = project(colors=2)
    other = Page(photo=new_id(), name="Second")
    book.pages.append(other)
    images = {page.photo: solid("red"), other.photo: solid("blue")}
    _auto_colors.cache_clear()
    first = palette(book, images)
    first[0].hex = "#FFFFFF"
    book.title = "A new title"
    assert {m.hex for m in palette(book, images)} == {"#FF0000", "#0000FF"}
    assert _auto_colors.cache_info().hits == 1

    other.edit.brightness = 0.5
    changed = palette(book, images)
    assert all(m.hex != "#0000FF" for m in changed)
    images[other.photo] = solid("lime")
    assert any(m.rgb[1] > 100 for m in palette(book, images))
    book.colors = 3
    book.pages.append(Page(photo=other.photo, name="Duplicate"))
    assert len(palette(book, images)) == 3
    book.colors = 2
    assert len(palette(book, images)) == 2
    assert _auto_colors.cache_info().misses == 5
    book.markers = changed
    assert palette(book, {}) == changed
    assert _auto_colors.cache_info().misses == 5


@pytest.mark.parametrize("fmt", ["HEIF", "JPEG", "PNG", "WEBP"])
def test_formats(fmt: str) -> None:
    working, _ = decode(solid("red", fmt))
    with Image.open(BytesIO(working)) as image:
        assert np.asarray(image)[0, 0, 0] > 235


def frames(fmt: str, colors: tuple[str, ...], size: tuple[int, int] = (40, 60)) -> bytes:
    images = [Image.new("RGB", size, color) for color in colors]
    data = BytesIO()
    images[0].save(data, fmt, save_all=True, append_images=images[1:])
    return data.getvalue()


def decoded_color(data: bytes) -> tuple[int, ...]:
    with Image.open(BytesIO(decode(data)[0])) as image:
        pixel = image.convert("RGB").getpixel((5, 5))
    assert isinstance(pixel, tuple)
    return pixel


def test_mpo_still_decodes_primary_image() -> None:
    # iPhone HDR JPEGs are MPOs: the photo plus a gain-map frame.
    data = frames("MPO", ("red", "blue"))
    with Image.open(BytesIO(data)) as source:
        assert source.format == "MPO"
        assert getattr(source, "n_frames", 1) == 2
    red, _, blue = decoded_color(data)
    assert red > 200
    assert blue < 50


def test_heif_with_extra_top_level_image_decodes_primary() -> None:
    red, _, blue = decoded_color(frames("HEIF", ("red", "blue")))
    assert red > 200
    assert blue < 50


@pytest.mark.parametrize("fmt", ["WEBP", "PNG"])
def test_animation_rejected_with_animation_message(fmt: str) -> None:
    with pytest.raises(ValueError, match=r"^Use a still photo, not an animation.$") as err:
        decode(frames(fmt, ("red", "blue")))
    assert err.value.__cause__ is None


def test_oversized_photo_keeps_megapixel_message() -> None:
    with pytest.raises(ValueError, match=r"^Use a still photo up to 50 megapixels.$"):
        decode(frames("PNG", ("red",), (8000, 6300)))


def test_orientation_background_and_crop() -> None:
    photo = Image.new("RGB", (100, 40), "white")
    exif = Image.Exif()
    exif[274] = 6
    data = BytesIO()
    photo.save(data, "JPEG", exif=exif)
    assert Image.open(BytesIO(decode(data.getvalue())[0])).size == (40, 100)
    ImageDraw.Draw(photo).rectangle((0, 0, 48, 39), fill="red")
    assert adjust(encode(photo), Edit(x=0), 1).getpixel((100, 100)) == (255, 0, 0)
    assert adjust(encode(photo), Edit(x=1), 1).getpixel((100, 100)) == (255, 255, 255)
    edited = adjust(solid("white"), Edit(background="#000000", faces=True, simplify=0.5), 1)
    assert edited.getbbox() is None
    with pytest.raises(ValueError, match="Use a valid JPEG"):
        decode(b"bad file")


@pytest.mark.parametrize("shape", ["circle", "square", "staggered", "hexagon"])
def test_layout_and_determinism(shape: Shape) -> None:
    book, page = project()
    page.edit = Edit(shape=shape, columns=36, dither=True)
    photo = encode(Image.linear_gradient("L").convert("RGB"))
    photos = {page.photo: photo}
    markers = palette(book, photos)
    m = convert(page, book, markers, photo)
    assert np.array_equal(m.indices, convert(page, book, markers, photo).indices)
    g = m.grid
    for row in range(g.rows):
        for col in range(g.cols):
            x, y = g.center(col, row)
            r = (g.diameter + book.print.outline) / 2
            assert r <= x <= g.width - r
            assert r <= y <= g.height - r
    assert build_pdf(book, photos) == build_pdf(book, photos)


def test_pdf_and_validation() -> None:
    original = encode(Image.new("RGBA", (10, 10), (0, 0, 0, 0)))
    book, page = project(print=Print(answers=1))
    photos = {page.photo: decode(original)[0]}
    markers = [Marker(code="01", hex="#FFFFFF"), Marker(code="02", hex="#000000")]
    book.markers = markers
    assert np.all(convert(page, book, markers, photos[page.photo]).indices == 0)
    raw = build_pdf(book, photos)
    assert raw.startswith(b"%PDF-")
    with pymupdf.open(stream=raw, filetype="pdf") as doc:
        assert len(doc) == 2
        assert doc[0].rect == pymupdf.Rect(0, 0, 612, 792)
        assert doc[0].get_images() == []
        assert all(doc.extract_font(f[0])[3] for f in doc[0].get_fonts())
        assert "Secret" not in doc[0].get_text()
        assert "Key 01" in doc[1].get_text()
    with pytest.raises(ValueError, match="Add at least one photo"):
        build_pdf(Book(), {})
    page.edit.columns = 100
    with pytest.raises(ValueError, match="below 4 pt"):
        build_pdf(book, photos)


@pytest.mark.parametrize("paper", ["Letter", "A4", "A5", "8 × 8", "Custom"])
@pytest.mark.parametrize("side", ["left", "right", "top", "bottom"])
def test_rendered_safe_area(paper: Paper, side: Side) -> None:
    style = Print(
        paper=paper,
        side=side,
        landscape=side == "top",
        width=6,
        height=9,
        bleed=0.125,
        sides="double",
    )
    book, p = project(
        print=style, markers=[Marker(code=f"{i + 1:02}", hex=f"#{i:06x}") for i in range(48)]
    )
    p.edit.columns = 24
    book.pages.append(Page(photo=p.photo, name="Reverse", edit=p.edit))
    with pymupdf.open(stream=build_pdf(book, {p.photo: solid("black")}), filetype="pdf") as doc:
        for i, page in enumerate(doc):
            area = sheet(style, reverse=bool(i))
            assert page.trimbox.width == pytest.approx(area.width, abs=0.01)
            assert page.trimbox.height == pytest.approx(area.height, abs=0.01)
            assert page.rect.width == pytest.approx(area.width + 18, abs=0.01)
            safe = pymupdf.Rect(area.left + 9, area.top + 9, area.right + 9, area.bottom + 9)
            drawings = page.get_drawings()
            mosaic = convert(p, book, book.markers, solid("black"))
            key = sum(n is not None for n in mosaic.numbers)
            printed = sum(mosaic.numbers[i] is not None for i in mosaic.indices.flat)
            assert key == 1
            assert len(drawings) == printed + key
            for d in drawings:
                half = d["width"] / 2
                assert safe.contains(d["rect"] + (-half, -half, half, half))
            for word in page.get_text("words"):
                assert safe.contains(pymupdf.Rect(word[:4]))


def test_front_matter_and_blanks() -> None:
    book, p = project(
        print=Print(
            instructions=True, dedication="To you", reference=True, sides="blanks", answers=4
        )
    )
    photos = {p.photo: solid("red")}
    for covers, length in [(False, 8), (True, 2)]:
        with pymupdf.open(stream=build_pdf(book, photos, covers=covers), filetype="pdf") as doc:
            assert len(doc) == length
            if not covers:
                assert all(
                    not doc[i].get_contents() or not doc[i].get_text()
                    for i in range(1, len(doc), 2)
                )


def test_fixed_marker_fit_and_rendered_alignment() -> None:
    book, p = project()
    p.edit = Edit(shape="staggered", physical=True, diameter_mm=4.2, gap_mm=0.8)
    g = grid(p, book.print, 1)
    assert g.diameter * 25.4 / 72 == pytest.approx(4.2)
    assert g.pitch * 25.4 / 72 == pytest.approx(5)
    area = sheet(book.print)
    with pymupdf.open(stream=build_pdf(book, {p.photo: solid("red")}), filetype="pdf") as doc:
        circles = doc[0].get_drawings()
        first = circles[0]["rect"]
        last = circles[2 * g.cols - 1]["rect"]
        assert first.width == pytest.approx(g.diameter, abs=0.001)
        assert first.x0 - area.left == pytest.approx(area.right - last.x1, abs=0.001)
        assert circles[g.cols]["rect"].x0 - first.x0 == pytest.approx(g.pitch / 2, abs=0.001)


def test_cat_eyes_and_rendered_reveal() -> None:
    # Chelsea, Stefan van der Walt, CC0. This fixture is bundled with scikit-image.
    book, p = project(print=Print(answers=1))
    working, thumb = decode(encode(Image.fromarray(chelsea())))
    book.markers = palette(book, {p.photo: thumb})
    mosaic = convert(p, book, book.markers, working)
    g = mosaic.grid
    pixels = np.asarray([m.rgb for m in book.markers])[mosaic.indices]
    assert pixels[23:26, 9:13].mean() < pixels[12:16, 10:14].mean() - 25
    # Sample the actual rendered answer key at every center, including the corners.
    with pymupdf.open(stream=build_pdf(book, {p.photo: working}), filetype="pdf") as pdf:
        page = pdf[1]
        drawing = page.get_drawings()
        assert len(drawing) == g.cols * g.rows
        pix = page.get_pixmap()
        for item, expected in zip(drawing, pixels.reshape(-1, 3), strict=True):
            rect = item["rect"]
            color = pix.pixel(int((rect.x0 + rect.x1) / 2), int((rect.y0 + rect.y1) / 2))
            assert np.max(np.abs(expected - color)) <= 2
