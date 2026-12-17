from io import BytesIO

import numpy as np
import pymupdf
import pytest
from PIL import Image, ImageDraw

from dotbook.document import build_pdf
from dotbook.imaging import adjust, convert, decode, encode, match, palette
from dotbook.layout import grid, sheet
from dotbook.models import Book, Edit, Marker, Page, Print, new_id


def solid(color, fmt="PNG"):
    return encode(Image.new("RGB", (40, 60), color), fmt)


def project(**kwargs):
    page = Page(photo=new_id(), name="Secret")
    return Book(pages=[page], **kwargs), page


def test_marker_palette_and_solid_color():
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
    with pytest.raises(ValueError):
        Marker(code="R", hex="not a color")
    with pytest.raises(ValueError):
        Book(markers=[markers[0], markers[0]])


def test_shared_palette():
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


@pytest.mark.parametrize("fmt", ["HEIF", "JPEG", "PNG", "WEBP"])
def test_formats(fmt):
    working, _ = decode(solid("red", fmt))
    assert Image.open(BytesIO(working)).getpixel((0, 0))[0] > 235


def test_orientation_background_and_crop():
    photo = Image.new("RGB", (100, 40), "white")
    exif = Image.Exif()
    exif[274] = 6
    data = BytesIO()
    photo.save(data, "JPEG", exif=exif)
    assert Image.open(BytesIO(decode(data.getvalue())[0])).size == (40, 100)
    ImageDraw.Draw(photo).rectangle((0, 0, 48, 39), fill="red")
    assert adjust(encode(photo), Edit(x=0), 1).getpixel((100, 100))[1] == 0
    assert adjust(encode(photo), Edit(x=1), 1).getpixel((100, 100))[1] == 255
    edited = adjust(solid("white"), Edit(background="#000000", faces=True, simplify=0.5), 1)
    assert edited.getbbox() is None
    with pytest.raises(ValueError):
        decode(b"bad file")


@pytest.mark.parametrize("shape", ["circle", "square", "staggered", "hexagon"])
def test_layout_and_determinism(shape):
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
            assert r <= x <= g.width - r and r <= y <= g.height - r
    assert build_pdf(book, photos) == build_pdf(book, photos)


def test_pdf_and_validation():
    original = encode(Image.new("RGBA", (10, 10), (0, 0, 0, 0)))
    book, page = project(print=Print(answers=1))
    photos = {page.photo: decode(original)[0]}
    markers = [Marker(code="01", hex="#FFFFFF"), Marker(code="02", hex="#000000")]
    book.markers = markers
    assert np.all(convert(page, book, markers, photos[page.photo]).indices == 0)
    raw = build_pdf(book, photos)
    assert raw.startswith(b"%PDF-")
    with pymupdf.open(stream=raw, filetype="pdf") as doc:
        assert len(doc) == 2 and doc[0].rect == pymupdf.Rect(0, 0, 612, 792)
        assert doc[0].get_images() == []
        assert all(doc.extract_font(f[0])[3] for f in doc[0].get_fonts())
        assert "Secret" not in doc[0].get_text()
        assert "Key 01" in doc[1].get_text()
    with pytest.raises(ValueError):
        build_pdf(Book(), {})
    page.edit.columns = 100
    with pytest.raises(ValueError, match="below 4 pt"):
        build_pdf(book, photos)


@pytest.mark.parametrize("paper", ["Letter", "A4", "A5", "8 × 8", "Custom"])
@pytest.mark.parametrize("side", ["left", "right", "top", "bottom"])
def test_rendered_safe_area(paper, side):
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
            area = sheet(style, bool(i))
            assert page.trimbox.width == pytest.approx(area.width, abs=0.01)
            assert page.trimbox.height == pytest.approx(area.height, abs=0.01)
            assert page.rect.width == pytest.approx(area.width + 18, abs=0.01)
            safe = pymupdf.Rect(area.left + 9, area.top + 9, area.right + 9, area.bottom + 9)
            drawings = page.get_drawings()
            assert len(drawings) == grid(p, style, 48).rows * 24 + 48
            for d in drawings:
                half = d["width"] / 2
                assert safe.contains(d["rect"] + (-half, -half, half, half))
            for word in page.get_text("words"):
                assert safe.contains(pymupdf.Rect(word[:4]))


def test_front_matter_and_blanks():
    book, p = project(
        print=Print(
            instructions=True, dedication="To you", reference=True, sides="blanks", answers=4
        )
    )
    photos = {p.photo: solid("red")}
    for covers, length in [(False, 10), (True, 2)]:
        with pymupdf.open(stream=build_pdf(book, photos, covers), filetype="pdf") as doc:
            assert len(doc) == length
            if not covers:
                assert all(
                    not doc[i].get_contents() or not doc[i].get_text() for i in range(1, 10, 2)
                )
