"""Image-to-numbered-dot conversion and vector PDF rendering."""
from dataclasses import dataclass
from io import BytesIO
import re

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

LEFT = 54.0
RIGHT = 27.0
TOP = 48.0
BOTTOM = 116.0
WIDTH, HEIGHT = letter


@dataclass(frozen=True)
class Mosaic:
    indices: np.ndarray
    palette: tuple[tuple[int, int, int], ...]


def normalize(image: Image.Image) -> Image.Image:
    """Apply camera orientation and composite transparency onto white."""
    rgba = ImageOps.exif_transpose(image).convert("RGBA")
    white = Image.new("RGBA", rgba.size, "white")
    return Image.alpha_composite(white, rgba).convert("RGB")


def parse_palette(value: str) -> tuple[tuple[int, int, int], ...]:
    colors = [part.strip().lstrip("#") for part in value.split(",")]
    if not 2 <= len(colors) <= 48 or any(
        not re.fullmatch(r"[0-9a-fA-F]{6}", color) for color in colors
    ):
        raise ValueError("Enter 2–48 comma-separated six-digit hex colors.")
    return tuple(tuple(bytes.fromhex(color)) for color in colors)


def shared_palette(images: list[Image.Image], count: int) -> tuple:
    if not images or not 2 <= count <= 48:
        raise ValueError("Provide photos and choose 2–48 colors.")
    samples = []
    for image in images:
        sample = normalize(image)
        sample.thumbnail((128, 128))
        samples.append(np.asarray(sample).reshape(-1, 3))
    pixels = np.concatenate(samples)
    strip = Image.fromarray(pixels.reshape(1, -1, 3))
    quantized = strip.quantize(colors=count, method=Image.Quantize.MEDIANCUT)
    raw = quantized.getpalette()
    used = sorted(index for _, index in quantized.getcolors())
    return tuple(tuple(raw[i * 3:i * 3 + 3]) for i in used)


def grid_size(columns: int) -> tuple[int, int]:
    if not 25 <= columns <= 85:
        raise ValueError("Columns must be between 25 and 85.")
    pitch = (WIDTH - LEFT - RIGHT) / columns
    return columns, int((HEIGHT - TOP - BOTTOM) / pitch)


def convert(image: Image.Image, columns: int, palette: tuple, crop: bool = True) -> Mosaic:
    if not 1 <= len(palette) <= 48:
        raise ValueError("Palette must contain 1–48 colors.")
    size = grid_size(columns)
    source = normalize(image)
    if crop:
        small = ImageOps.fit(source, size, method=Image.Resampling.LANCZOS)
    else:
        small = ImageOps.pad(source, size, method=Image.Resampling.LANCZOS, color="white")
    pixels = np.asarray(small, dtype=np.int32)
    colors = np.asarray(palette, dtype=np.int32)
    distances = ((pixels[:, :, None, :] - colors[None, None, :, :]) ** 2).sum(axis=-1)
    return Mosaic(distances.argmin(axis=-1), tuple(palette))


def preview(mosaic: Mosaic, scale: int = 12) -> Image.Image:
    rows, cols = mosaic.indices.shape
    result = Image.new("RGB", (cols * scale, rows * scale), "white")
    draw = ImageDraw.Draw(result)
    for y, row in enumerate(mosaic.indices):
        for x, index in enumerate(row):
            draw.ellipse((x * scale + 1, y * scale + 1,
                          (x + 1) * scale - 2, (y + 1) * scale - 2),
                         fill=mosaic.palette[int(index)])
    return result


def _color(pdf, rgb):
    pdf.setFillColorRGB(*(channel / 255 for channel in rgb))


def _page(pdf, mosaic: Mosaic, number: int, solved: bool) -> None:
    rows, cols = mosaic.indices.shape
    pitch = (WIDTH - LEFT - RIGHT) / cols
    radius = pitch * 0.45
    pdf.setFillColorRGB(0.15, 0.15, 0.15)
    pdf.setFont("Helvetica-Bold", 12)
    pdf.drawString(LEFT, HEIGHT - 29, f"{'Solution' if solved else 'Mystery'} {number:02d}")
    pdf.setLineWidth(0.35)
    pdf.setStrokeColorRGB(0.52, 0.52, 0.52)
    font_size = min(9, pitch * 0.42)
    pdf.setFont("Helvetica", font_size)
    for r, row in enumerate(mosaic.indices):
        y = HEIGHT - TOP - (r + 0.5) * pitch
        for col, value in enumerate(row):
            index = int(value)
            x = LEFT + (col + 0.5) * pitch
            if solved:
                _color(pdf, mosaic.palette[index])
                pdf.circle(x, y, radius, stroke=0, fill=1)
            else:
                pdf.circle(x, y, radius, stroke=1, fill=0)
                pdf.setFillColorRGB(0.24, 0.24, 0.24)
                pdf.drawCentredString(x, y - font_size * 0.34, str(index + 1))
    # Fixed 12-column legend, up to four rows.
    step = (WIDTH - LEFT - RIGHT) / 12
    for index, rgb in enumerate(mosaic.palette):
        x = LEFT + (index % 12) * step
        y = 99 - (index // 12) * 20
        _color(pdf, rgb)
        pdf.setStrokeColorRGB(0.5, 0.5, 0.5)
        pdf.rect(x, y - 5, 11, 11, stroke=1, fill=1)
        pdf.setFillColorRGB(0.15, 0.15, 0.15)
        pdf.setFont("Helvetica", 8)
        pdf.drawString(x + 15, y - 2, str(index + 1))
    pdf.showPage()


def build_pdf(mosaics: list[Mosaic], solutions: bool = False) -> bytes:
    if not mosaics:
        raise ValueError("At least one mosaic is required.")
    output = BytesIO()
    pdf = canvas.Canvas(output, pagesize=letter, pageCompression=1)
    pdf.setTitle("DotBook")
    for number, mosaic in enumerate(mosaics, 1):
        _page(pdf, mosaic, number, False)
    if solutions:
        for number, mosaic in enumerate(mosaics, 1):
            _page(pdf, mosaic, number, True)
    pdf.save()
    return output.getvalue()
