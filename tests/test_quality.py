"""Offline comparison of the decoded crop, rendered key and actual numbered print."""

import os
from pathlib import Path

import numpy as np
import numpy.typing as npt
import pymupdf
import pytest
from PIL import Image, ImageDraw
from skimage import data
from skimage.color import rgb2lab

from dotbook.document import build_pdf
from dotbook.imaging import adjust, convert, crop, decode, detect_faces, encode, palette
from dotbook.layout import sheet
from dotbook.models import Book, Edit, Page, Print, Subject, new_id


def fixtures() -> dict[str, Path]:
    packaged = Path(data.__file__).parent
    return {
        "Portrait": packaged / "astronaut.png",
        "Cat": packaged / "chelsea.png",
        "Sunset": Path(__file__).parents[1] / "dotbook/examples/Alpine Glow.png",
    }


def test_local_subject() -> None:
    y, x = np.indices((240, 240))
    expected = ((x - 105) / 70) ** 2 + ((y - 130) / 85) ** 2 < 1
    image = np.where(
        ((x // 20 + y // 20) % 2)[..., None], [48, 110, 96], [130, 183, 195]
    ).astype(np.uint8)
    image[expected] = [242, 134, 50]
    source = encode(Image.fromarray(image))

    def score(box: Subject | None) -> float:
        edit = Edit(background="#FFFFFF", subject=box, sharpness=1, contrast=1, saturation=1)
        actual = np.array(adjust(source, edit, 1, 240))
        assert np.array_equal(actual, np.array(adjust(source, edit, 1, 240)))
        foreground = np.any(actual < 240, axis=2)
        return (foreground & expected).sum() / (foreground | expected).sum()

    plain, isolated = score(None), score(Subject(left=0.1, top=0.1, right=0.8, bottom=0.95))
    print(f"Corner IoU {plain:.4f}, selected IoU {isolated:.4f}")
    assert isolated > 0.98
    assert isolated > plain + 0.3
    with pytest.raises(ValueError, match="Leave some background"):
        Subject(left=0, top=0, right=1, bottom=1)
    with pytest.raises(ValueError, match="Select at least 5%"):
        Subject(top=0.9, bottom=0.2)


def contrast(rgb: npt.ArrayLike) -> float:
    light = rgb2lab(rgb)[..., 0]
    return float(np.percentile(light, 95) - np.percentile(light, 5))


def rendered(page: pymupdf.Page) -> Image.Image:
    pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2))
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


@pytest.mark.parametrize("name", fixtures())
def test_quality(name: str) -> None:
    source = fixtures()[name].read_bytes()
    photo, thumb = decode(source)
    output = os.getenv("DOTBOOK_PROOFS", "")
    # Fixed crop-relative regions around eyes or the sunlit ridge.
    x1, y1, x2, y2 = {
        "Portrait": (0.31, 0.15, 0.54, 0.24),
        "Cat": (0.13, 0.32, 0.36, 0.49),
        "Sunset": (0.28, 0.28, 0.72, 0.45),
    }[name]
    panel = Image.new("RGB", (990, 3 * 438), "white")
    pen = ImageDraw.Draw(panel)
    for i, mm in enumerate([3, 3.5, 5]):
        page = Page(
            photo=new_id(), name=name, edit=Edit(physical=True, diameter_mm=mm, faces=True)
        )
        book = Book(pages=[page], print=Print(answers=1))
        book.markers = palette(book, {page.photo: thumb})
        mosaic = convert(page, book, book.markers, photo)
        assert np.array_equal(mosaic.indices, convert(page, book, book.markers, photo).indices)
        g = mosaic.grid
        original = crop(photo, page.edit, g.width / g.height, 800)
        detected = detect_faces(original)
        other = detect_faces(original.rotate(180)) if name == "Portrait" else []
        if name == "Portrait":
            # The astronaut's face center in this crop, in the original image coordinates.
            cx, cy = 0.42 * original.width, 0.22 * original.height
            assert any(x <= cx < x + w and y <= cy < y + h for x, y, w, h in detected)
        key = np.array([m.rgb for m in book.markers], np.uint8)[mosaic.indices]
        detail = key[
            round(y1 * g.rows) : round(y2 * g.rows), round(x1 * g.cols) : round(x2 * g.cols)
        ]
        counts = np.bincount(mosaic.indices.flatten())
        with pymupdf.open(stream=build_pdf(book, {page.photo: photo}), filetype="pdf") as doc:
            puzzle, answer = rendered(doc[0]), rendered(doc[1])
            area = sheet(book.print)
            left, top = area.left + (area.w - g.width) / 2, area.top + 26
            right, bottom = left + g.width, top + g.height
            grid = puzzle.crop(
                (round(left * 2), round(top * 2), round(right * 2), round(bottom * 2))
            )
            # Spatial variation over 4x4-cell blocks of printed ink, excluding legend and title.
            blocks = np.asarray(
                grid.convert("L").resize((g.cols // 4, g.rows // 4), Image.Resampling.BOX)
            )
            printed = np.percentile(blocks, 95) - np.percentile(blocks, 5)
            assert len(doc[1].get_drawings()) == g.cols * g.rows
        print(
            name,
            mm,
            f"L* {contrast(np.asarray(original)):.0f}/{contrast(key):.0f} detail {contrast(detail):.0f} used {np.count_nonzero(counts)} top {counts.max() / counts.sum():.1%} ink {printed:.1f}/255 faces {detected} rotated {other}",
        )
        assert contrast(key) > 25
        assert contrast(detail) > 10
        assert np.count_nonzero(counts) >= 10
        assert printed < 10
        if output:
            for col, (label, img) in enumerate(
                [("Source crop", original), ("Answer", answer), ("Numbered", puzzle)]
            ):
                img.thumbnail((324, 405))
                x, y = col * 330, i * 438
                pen.text(
                    (x + 8, y + 4),
                    f"{name}   /   {mm:g} mm    {label}",
                    fill="#20364A",
                    font_size=16,
                )
                panel.paste(img, (x + (330 - img.width) // 2, y + 28))
    if output:
        panel.save(Path(output) / f"quality-{name}.png")
