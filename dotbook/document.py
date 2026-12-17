"""Single-sheet vector PDF compositor. All drawing uses top-left coordinates."""

from io import BytesIO
from math import ceil, cos, pi, sin
from pathlib import Path
from textwrap import wrap
from unicodedata import bidirectional, normalize

from PIL import Image, ImageOps
from reportlab import rl_config
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from .imaging import Cells, convert, palette
from .layout import Sheet, sheet
from .models import Book, Marker, Page

# ReportLab creates this setting dynamically. Binary downloads need no ASCII85 wrapper.
rl_config.useA85 = 0  # ty: ignore[missing-attribute]
fonts = Path(__file__).parent / "fonts"
for name, filename in [("StudioSans", "DejaVuSans.ttf"), ("Bold", "DejaVuSans-Bold.ttf")]:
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
    name = "Bold" if bold else "StudioSans"
    value = normalize("NFC", value)
    widths = pdfmetrics.getFont(name).face.charWidths
    if any(ord(ch) not in widths or bidirectional(ch) in ("R", "AL", "AN") for ch in value):
        raise ValueError(
            "Unsupported print characters. Use Latin, Greek or Cyrillic text and standard symbols."
        )
    c.setFillColor(HexColor(INK))
    c.setFont(name, size)
    (c.drawCentredString if center else c.drawString)(x, y, value)


def paragraph(
    c: Canvas, box: Sheet, value: str, y: float, size: float = 13, bold: bool = False
) -> float:
    for line in normalize("NFC", value).splitlines():
        for chunk in wrap(line, max(1, int(box.w / (size * 0.75)))) or [""]:
            while pdfmetrics.stringWidth(chunk, "Bold" if bold else "StudioSans", size) > box.w:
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


def draw_cells(
    c: Canvas,
    page: Page,
    mosaic: Cells,
    markers: list[Marker],
    page_height: float,
    *,
    filled: bool,
):
    g = mosaic.grid
    radius = g.diameter / 2
    pad = radius + 2
    forms = []
    for i, marker in enumerate(markers):
        # The marker table and ink settings are constant within this PDF.
        name = f"cell-{int(filled)}-{page.edit.shape}-{g.diameter}-{g.font}-{i}"
        forms.append(name)
        if c.hasForm(name):
            continue
        c.beginForm(name, -pad, -pad, pad, pad)
        # ReportLab includes the top-down page transform inside every form as well.
        c.transform(1, 0, 0, -1, 0, page_height)
        if filled:
            c.setFillColor(HexColor(marker.hex))
        cell(c, page.edit.shape, 0, 0, radius, filled)
        if not filled:
            c.setFont("StudioSans", g.font)
            c.drawCentredString(0, g.font * 0.36, f"{i + 1:02}")
        c.endForm()

    for row, indices in enumerate(mosaic.indices):
        for col, index in enumerate(indices):
            x, y = g.center(col, row)
            # Isolate each translation to prevent rounding drift across the row.
            c.addLiteral(f"q 1 0 0 1 {x:.6f} {y:.6f} cm")
            c.doForm(forms[index])
            c.addLiteral("Q")


def artwork(
    c: Canvas,
    page: Page,
    mosaic: Cells,
    markers: list[Marker],
    x: float,
    y: float,
    w: float,
    h: float,
    page_height: float,
):
    g = mosaic.grid
    scale = min(w / g.width, h / g.height)
    c.saveState()
    c.translate(x + (w - scale * g.width) / 2, y + (h - scale * g.height) / 2)
    c.scale(scale, scale)
    draw_cells(c, page, mosaic, markers, page_height, filled=True)
    c.restoreState()


def puzzle(
    c: Canvas,
    area: Sheet,
    page: Page,
    number: int,
    mosaic: Cells,
    markers: list[Marker],
    book: Book,
    page_height: float,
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
    c.saveState()
    c.translate(area.left + (area.w - g.width) / 2, area.top + 26)
    draw_cells(c, page, mosaic, markers, page_height, filled=False)
    c.restoreState()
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
    combined: bool = False,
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
        initialFontName="StudioSans",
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
        if style.sides == "blanks" or (combined and style.sides == "single"):
            c.showPage()

    rendered: dict[str, Cells] = {}

    def render(page: Page) -> Cells:
        if page.id not in rendered:
            mosaic = convert(page, book, markers, photos[page.photo])
            # Keep only the cells for keys and covers, never the processed photo.
            rendered[page.id] = Cells(mosaic.grid, mosaic.indices)
        return rendered[page.id]

    def cover(back: bool):
        page = book.pages[-1] if back else book.pages[0]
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
            artwork(
                c, page, render(page), markers, area.left, y, area.w, area.bottom - y, size[1]
            )
        c.showPage()

    if covers:
        cover(False)
        cover(True)
    else:
        if combined:
            cover(False)
            c.showPage()  # Inside front cover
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
                    if pdfmetrics.stringWidth(label, "StudioSans", 8) > area.w - 21:
                        raise ValueError(
                            "Shorten the marker name or choose a wider reference sheet."
                        )
                    text(c, area.left + 20, y, label, 8)
                finish()
        for number, page in enumerate(book.pages, 1):
            puzzle(c, begin(), page, number, render(page), markers, book, size[1])
            finish()
        if style.answers:
            side = int(style.answers**0.5)
            for start in range(0, len(book.pages), style.answers):
                area = begin()
                w, h = area.w / side, area.h / side
                for i, page in enumerate(book.pages[start : start + style.answers]):
                    x, y = area.left + (i % side) * w, area.top + (i // side) * h
                    text(c, x, y + 10, f"Key {start + i + 1:02}", min(9, w / 6), True)
                    artwork(
                        c, page, render(page), markers, x + 2, y + 15, w - 4, h - 18, size[1]
                    )
                finish()
        if combined:
            if c.getPageNumber() % 2 == 0:
                c.showPage()  # Complete an odd duplex interior.
            c.showPage()  # Inside back cover
            cover(True)
    c.save()
    return output.getvalue()
