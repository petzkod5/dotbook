from io import BytesIO

import numpy as np
from PIL import Image
import pytest

from dotbook import build_pdf, convert, grid_size, parse_palette, preview, shared_palette


def test_marker_palette_and_solid_color():
    palette = parse_palette("#FFFFFF, #FF0000, #000000")
    mosaic = convert(Image.new("RGB", (40, 60), "red"), 30, palette)
    cols, rows = grid_size(30)
    assert mosaic.indices.shape == (rows, cols)
    assert np.all(mosaic.indices == 1)
    assert preview(mosaic).size == (cols * 12, rows * 12)


def test_shared_palette():
    images = [Image.new("RGB", (20, 20), "red"), Image.new("RGB", (20, 20), "blue")]
    palette = shared_palette(images, 2)
    assert set(palette) == {(255, 0, 0), (0, 0, 255)}
    assert convert(images[0], 25, palette).palette == convert(images[1], 25, palette).palette


def test_pdf_and_validation():
    palette = parse_palette("FFFFFF, 000000")
    mosaic = convert(Image.new("RGBA", (10, 10), (0, 0, 0, 0)), 25, palette)
    assert np.all(mosaic.indices == 0)
    assert build_pdf([mosaic], True).startswith(b"%PDF-")
    with pytest.raises(ValueError):
        parse_palette("not a color")
    with pytest.raises(ValueError):
        build_pdf([])
