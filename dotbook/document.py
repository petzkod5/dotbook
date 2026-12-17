"""Single-sheet vector PDF compositor. All drawing uses top-left coordinates."""

from io import BytesIO
from math import ceil, cos, pi, sin
from pathlib import Path
from textwrap import wrap

import reportlab
from PIL import Image, ImageOps
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from .imaging import Mosaic, convert, palette
from .layout import Sheet, sheet
from .models import Book, Marker, Page

fonts = Path(reportlab.__file__).parent / "fonts"
for name, filename in [("Vera", "Vera.ttf"), ("Bold", "VeraBd.ttf")]:
    pdfmetrics.registerFont(TTFont(name, str(fonts / filename)))

INK = "#172932"


def text(
    c: Canvas,
    x: float,
    y: float,
    value: str,
    size: float = 10,
    bold: bool = False,
    center: bool = False,
):
    name = "Bold" if bold else "Vera"
    if any(ord(ch) not in pdfmetrics.getFont(name).face.charWidths for ch in value):
        raise ValueError(
            "Some characters cannot be printed with Vera. Use Latin text in the book and marker names."
        )
    c.setFillColor(HexColor(INK))
    c.setFont(name, size)
    (c.drawCentredString if center else c.drawString)(x, y, value)


def paragraph(
    c: Canvas, box: Sheet, value: str, y: float, size: float = 13, bold: bool = False
) -> float:
    for line in value.splitlines():
        for chunk in wrap(line, max(1, int(box.w / (size * 0.75)))) or [""]:
            while pdfmetrics.stringWidth(chunk, "Bold" if bold else "Vera", size) > box.w:
                size -= 0.5
            y += size * 1.45
            if y > box.bottom - size * 0.3:
                raise ValueError(
                    "Text is too long for this sheet. Shorten it or choose a larger page."
                )
            text(c, box.left + box.w / 2, y, chunk, size, bold, True)
    return y


def cell(c: Canvas, shape: str, x: float, y: float, r: float, fill: bool):
    stroke = int(not fill)
    if shape == "square":
        c.rect(x - r, y - r, r * 2, r * 2, stroke=stroke, fill=int(fill))
    elif shape == "hexagon":
        path = c.beginPath()
        for i in range(6):
            angle = pi * i / 3
            (path.moveTo if i == 0 else path.lineTo)(x + r * sin(angle), y + r * cos(angle))
        path.close()
        c.drawPath(path, stroke=stroke, fill=int(fill))
    else:
        c.circle(x, y, r, stroke=stroke, fill=int(fill))


def artwork(
    c: Canvas,
    page: Page,
    mosaic: Mosaic,
    markers: list[Marker],
    x: float,
    y: float,
    w: float,
    h: float,
):
    g = mosaic.grid
    scale = min(w / g.width, h / g.height)
    colors = [HexColor(m.hex) for m in markers]
    c.saveState()
    c.translate(x + (w - scale * g.width) / 2, y + (h - scale * g.height) / 2)
    c.scale(scale, scale)
    for row, indices in enumerate(mosaic.indices):
        for col, index in enumerate(indices):
            c.setFillColor(colors[index])
            cell(c, page.edit.shape, *g.center(col, row), g.diameter / 2, True)
    c.restoreState()


def puzzle(
    c: Canvas,
    area: Sheet,
    page: Page,
    number: int,
    mosaic: Mosaic,
    markers: list[Marker],
    book: Book,
):
    g = mosaic.grid
    if g.font < 4:
        raise ValueError(
            f"Page {number} has numbers below 4 pt. Reduce dots across or increase dot size."
        )
    text(c, area.left, area.top + 13, f"MYSTERY   /   {number:02}", 11, True)
    c.setLineWidth(book.print.outline)
    c.setLineJoin(1)
    c.setStrokeGray(0.62)
    c.setFillGray(1 - book.print.opacity)
    c.setFont("Vera", g.font)
    for row, indices in enumerate(mosaic.indices):
        for col, index in enumerate(indices):
            x, y = g.center(col, row)
            x += area.left + (area.w - g.width) / 2
            y += area.top + 26
            cell(c, page.edit.shape, x, y, g.diameter / 2, False)
            c.drawCentredString(x, y + g.font * 0.36, f"{int(index) + 1:02}")
    if page.legend:
        c.setLineWidth(0.4)
        for i, m in enumerate(markers):
            x = area.left + 1 + (i % g.legend_cols) * area.w / g.legend_cols
            y = area.top + 26 + g.height + 17 + 17 * (i // g.legend_cols)
            c.setFillColor(HexColor(m.hex))
            c.circle(x + 5, y, 5, stroke=1, fill=1)
            text(c, x + 13, y + 3, f"{i + 1:02}", 8)


def photo_cover(c: Canvas, blob: bytes, area: Sheet, top: float):
    # Embed only the oriented pixel data, never the original EXIF or GPS metadata.
    with Image.open(BytesIO(blob)) as src:
        image = ImageOps.exif_transpose(src)
        scale = min(area.w / image.width, (area.bottom - top) / image.height, 72 / 300)
        w, h = image.width * scale, image.height * scale
        image.thumbnail((ceil(w * 300 / 72), ceil(h * 300 / 72)), Image.Resampling.LANCZOS)
        # Images use PDF's bottom-left origin even on a top-down canvas.
        c.saveState()
        c.translate(area.left + (area.w - w) / 2, top + (area.bottom - top + h) / 2)
        c.scale(1, -1)
        c.drawImage(ImageReader(image.convert("RGBA")), 0, 0, w, h, mask="auto")
        c.restoreState()


def build_pdf(
    book: Book,
    photos: dict[str, bytes],
    covers: bool = False,
    *,
    originals: dict[str, bytes] | None = None,
) -> bytes:
    if not book.pages:
        raise ValueError("Add at least one photo.")
    markers = palette(book, photos)
    style = book.print
    trim = sheet(style)
    bleed = style.bleed * 72
    size = (trim.width + bleed * 2, trim.height + bleed * 2)
    output = BytesIO()
    c = Canvas(
        output,
        pagesize=size,
        bottomup=0,
        invariant=1,
        pageCompression=1,
        initialFontName="Vera",
        trimBox=(bleed, bleed, size[0] - bleed, size[1] - bleed),
        bleedBox=(0, 0, *size),
    )
    c.setTitle(book.title)
    c.setSubject(f"{style.binding} / {style.side} / {style.sides}")

    def begin(back: bool = False) -> Sheet:
        c.translate(bleed, bleed)
        return sheet(style, back or (style.sides == "double" and c.getPageNumber() % 2 == 0))

    def finish():
        c.showPage()
        if style.sides == "blanks" and not covers:
            c.showPage()

    def render(page: Page) -> Mosaic:
        return convert(page, book, markers, photos[page.photo])

    if covers:
        for page, back in [(book.pages[0], False), (book.pages[-1], True)]:
            area = begin(back)
            y = (
                paragraph(
                    c,
                    area,
                    style.back if back else book.title,
                    area.top,
                    12 if back else 22,
                    not back,
                )
                + 15
            )
            if area.bottom - y < 50:
                raise ValueError("Shorten the cover text or enlarge the sheet.")
            photo = style.back_photo if back else style.front_photo
            if photo:
                if not originals or photo not in originals:
                    raise ValueError("Cover photograph is missing.")
                photo_cover(c, originals[photo], area, y)
            else:
                artwork(c, page, render(page), markers, area.left, y, area.w, area.bottom - y)
            finish()
    else:
        if style.dedication:
            area = begin()
            paragraph(c, area, style.dedication, area.top + area.h * 0.15, 14)
            finish()
        if style.instructions:
            area = begin()
            y = paragraph(c, area, "How to color", area.top, 16, True)
            paragraph(
                c,
                area,
                "Match each number to its swatch. Test the pens on this paper. Slide a spare sheet underneath. Fill each dot, one color at a time. Step back to see the picture.",
                y + 8,
                10,
            )
            finish()
        if style.reference or any(
            m.code != f"{i:02}" or m.name for i, m in enumerate(markers, 1)
        ):
            per_sheet = int((trim.h - 28) // 22)
            for start in range(0, len(markers), per_sheet):
                area = begin()
                text(c, area.left, area.top + 14, "Marker reference", 13, True)
                for i, m in enumerate(markers[start : start + per_sheet]):
                    y = area.top + 38 + i * 22
                    c.setFillColor(HexColor(m.hex))
                    c.setStrokeGray(0.6)
                    c.rect(area.left + 1, y - 9, 13, 13, fill=1)
                    label = f"{i + start + 1:02}   {m.code}   {m.name}   {m.hex}"
                    if pdfmetrics.stringWidth(label, "Vera", 8) > area.w - 21:
                        raise ValueError(
                            "Shorten the marker name or choose a wider reference sheet."
                        )
                    text(c, area.left + 20, y, label, 8)
                finish()
        for number, page in enumerate(book.pages, 1):
            puzzle(c, begin(), page, number, render(page), markers, book)
            finish()
        if style.answers:
            side = int(style.answers**0.5)
            for start in range(0, len(book.pages), style.answers):
                area = begin()
                w, h = area.w / side, area.h / side
                for i, page in enumerate(book.pages[start : start + style.answers]):
                    x, y = area.left + (i % side) * w, area.top + (i // side) * h
                    text(c, x, y + 10, f"Key {start + i + 1:02}", min(9, w / 6), True)
                    artwork(c, page, render(page), markers, x + 2, y + 15, w - 4, h - 18)
                finish()
    c.save()
    return output.getvalue()
