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

from .imaging import Cells, convert, key_label, palette
from .layout import MIN_FONT, Sheet, key_width, legend_layout, sheet
from .models import Book, Marker, Page, Shape

# ReportLab creates this setting dynamically. Binary downloads need no ASCII85 wrapper.
rl_config.useA85 = 0  # ty: ignore[missing-attribute]
fonts = Path(__file__).parent / "fonts"
for name, filename in [("StudioSans", "DejaVuSans.ttf"), ("Bold", "DejaVuSans-Bold.ttf")]:
    pdfmetrics.registerFont(TTFont(name, str(fonts / filename)))

INK = "#172932"
HOW_TO = (
    "Match each number to its swatch. Test the pens on this paper. Slide a spare sheet "
    "underneath. Fill each dot, one color at a time. Step back to see the picture."
)
# Points of artwork a cover needs below its title.
MIN_COVER_ART = 50
# Smallest legend label size when codes and names need the room.
MIN_KEY_FONT = 5
Photos = dict[str, bytes]


def text(
    c: Canvas,
    x: float,
    y: float,
    value: str,
    size: float = 10,
    *,
    bold: bool = False,
    center: bool = False,
) -> None:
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
    c: Canvas, box: Sheet, value: str, y: float, size: float = 13, *, bold: bool = False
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
            text(c, box.left + box.w / 2, y, chunk, size, bold=bold, center=True)
    return y


def cell(c: Canvas, shape: Shape, x: float, y: float, r: float, *, fill: bool) -> None:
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


def photo_cover(c: Canvas, blob: bytes, area: Sheet, top: float) -> None:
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


class Compositor:
    """Draws one book's sheets in print order with a single shared marker table."""

    def __init__(
        self, book: Book, photos: Photos, *, originals: Photos | None, combined: bool
    ) -> None:
        self.book = book
        self.style = book.print
        self.photos = photos
        self.originals = originals or {}
        self.combined = combined
        self.markers = palette(book, photos)
        self.rendered: dict[str, Cells] = {}
        self.trim = sheet(self.style)
        self.bleed = self.style.bleed * 72
        size = (self.trim.width + self.bleed * 2, self.trim.height + self.bleed * 2)
        self.page_height = size[1]
        self.output = BytesIO()
        self.c = Canvas(
            self.output,
            pagesize=size,
            bottomup=0,
            invariant=1,
            pageCompression=1,
            initialFontName="StudioSans",
            trimBox=(self.bleed, self.bleed, size[0] - self.bleed, size[1] - self.bleed),
            bleedBox=(0, 0, *size),
        )
        self.c.setTitle(book.title)
        self.c.setSubject(f"{self.style.binding} / {self.style.side} / {self.style.sides}")

    def begin(self, *, back: bool = False) -> Sheet:
        self.c.translate(self.bleed, self.bleed)
        # Combined books are duplex, so versos mirror the binding margin unless the
        # book asks for blank backs. A stored "single" only affects the interior.
        duplex = self.style.sides == "double" or (
            self.combined and self.style.sides == "single"
        )
        mirrored = duplex and self.c.getPageNumber() % 2 == 0
        return sheet(self.style, reverse=back or mirrored)

    def finish(self) -> None:
        self.c.showPage()
        if self.style.sides == "blanks":
            self.c.showPage()

    def render(self, page: Page) -> Cells:
        if page.id not in self.rendered:
            mosaic = convert(page, self.book, self.markers, self.photos[page.photo])
            # Keep only the cells for keys and covers, never the processed photo.
            self.rendered[page.id] = Cells(mosaic.grid, mosaic.indices, numbers=mosaic.numbers)
        return self.rendered[page.id]

    def draw_cells(self, page: Page, mosaic: Cells, *, filled: bool) -> None:
        c = self.c
        g = mosaic.grid
        radius = g.diameter / 2
        pad = radius + 2
        forms: list[str | None] = []
        for i, marker in enumerate(self.markers):
            local = mosaic.numbers[i]
            if local is None:
                forms.append(None)
                continue
            # The marker table and ink settings are constant within this PDF.
            # Local numbers differ between pages, so the form name carries the label.
            name = f"cell-{int(filled)}-{page.edit.shape}-{g.diameter}-{g.font}-{i}-{local}"
            forms.append(name)
            if c.hasForm(name):
                continue
            c.beginForm(name, -pad, -pad, pad, pad)
            # ReportLab includes the top-down page transform inside every form as well.
            c.transform(1, 0, 0, -1, 0, self.page_height)
            if filled:
                c.setFillColor(HexColor(marker.hex))
            cell(c, page.edit.shape, 0, 0, radius, fill=filled)
            if not filled:
                c.setFont("StudioSans", g.font)
                c.drawCentredString(0, g.font * 0.36, f"{local:02}")
            c.endForm()

        for row, indices in enumerate(mosaic.indices):
            for col, index in enumerate(indices):
                form = forms[index]
                if form is None:
                    continue
                x, y = g.center(col, row)
                # Isolate each translation to prevent rounding drift across the row.
                c.addLiteral(f"q 1 0 0 1 {x:.6f} {y:.6f} cm")
                c.doForm(form)
                c.addLiteral("Q")

    def key_entries(self, mosaic: Cells) -> list[tuple[Marker, str]]:
        entries = []
        for i, local in enumerate(mosaic.numbers):
            if local is not None:
                entries.append((self.markers[i], key_label(local, self.markers[i])))
        return entries

    def artwork(self, page: Page, x: float, y: float, w: float, h: float) -> None:
        mosaic = self.render(page)
        g = mosaic.grid
        scale = min(w / g.width, h / g.height)
        self.c.saveState()
        self.c.translate(x + (w - scale * g.width) / 2, y + (h - scale * g.height) / 2)
        self.c.scale(scale, scale)
        self.draw_cells(page, mosaic, filled=True)
        self.c.restoreState()

    def cover(self, *, back: bool) -> None:
        page = self.book.pages[-1] if back else self.book.pages[0]
        area = self.begin(back=back)
        title = self.style.back if back else self.book.title
        y = paragraph(self.c, area, title, area.top, 12 if back else 22, bold=not back) + 15
        if area.bottom - y < MIN_COVER_ART:
            raise ValueError("Shorten the cover text or enlarge the sheet.")
        photo = self.style.back_photo if back else self.style.front_photo
        if photo is not None:
            if photo not in self.originals:
                raise ValueError("Cover photograph is missing.")
            photo_cover(self.c, self.originals[photo], area, y)
        else:
            self.artwork(page, area.left, y, area.w, area.bottom - y)
        self.c.showPage()

    def dedication(self) -> None:
        area = self.begin()
        paragraph(self.c, area, self.style.dedication, area.top + area.h * 0.15, 14)
        self.finish()

    def instructions(self) -> None:
        self.how_to(self.begin())
        self.finish()

    def reference(self) -> None:
        """Marker reference in as many columns as the widest entry allows, after the how-to."""
        labels = [
            f"{i + 1:02}   {m.code}   {m.name}   {m.hex}" for i, m in enumerate(self.markers)
        ]
        width = 21 + max(pdfmetrics.stringWidth(label, "StudioSans", 8) for label in labels)
        index = 0
        first = True
        while index < len(labels):
            area = self.begin()
            top = area.top
            if first and self.style.instructions:
                top = self.how_to(area) + 24
            first = False
            text(self.c, area.left, top + 14, "Marker reference", 13, bold=True)
            columns = max(1, int(area.w // (width + 12)))
            rows = int((area.bottom - top - 28) // 22)
            if rows < 1:
                raise ValueError("Shorten the front matter or choose a larger sheet.")
            pitch = 22.0
            needed = -(-(len(labels) - index) // columns)
            # Tighten rows a little, down to 17 pt, when that keeps the reference
            # on this sheet, for example 128 markers below the how-to.
            if rows < needed <= int((area.bottom - top - 28) // 17):
                rows = needed
                pitch = min(22.0, (area.bottom - top - 28) / rows)
            chunk = labels[index : index + columns * rows]
            rows = -(-len(chunk) // columns)
            column_width = area.w / columns
            if width > column_width:
                raise ValueError("Shorten the marker name or choose a wider reference sheet.")
            for offset, label in enumerate(chunk):
                x = area.left + (offset // rows) * column_width
                y = top + 38 + (offset % rows) * pitch
                self.c.setFillColor(HexColor(self.markers[index + offset].hex))
                self.c.setStrokeGray(0.6)
                self.c.rect(x + 1, y - 9, 13, 13, fill=1)
                text(self.c, x + 20, y, label, 8)
            index += len(chunk)
            self.finish()

    def how_to(self, area: Sheet) -> float:
        y = paragraph(self.c, area, "How to color", area.top, 16, bold=True)
        return paragraph(self.c, area, HOW_TO, y + 8, 10)

    def puzzle(self, number: int, page: Page) -> None:
        area = self.begin()
        mosaic = self.render(page)
        g = mosaic.grid
        if g.font < MIN_FONT:
            raise ValueError(
                f"Page {number} has numbers below 4 pt. Reduce dots across or increase dot size."
            )
        text(self.c, area.left, area.top + 13, f"MYSTERY   /   {number:02}", 11, bold=True)
        self.c.setLineWidth(self.style.outline)
        self.c.setLineJoin(1)
        self.c.setStrokeGray(0.62)
        self.c.setFillGray(1 - self.style.opacity)
        self.c.saveState()
        self.c.translate(area.left + (area.w - g.width) / 2, area.top + 26)
        self.draw_cells(page, mosaic, filled=False)
        self.c.restoreState()
        if page.legend:
            self.c.setLineWidth(0.4)
            entries = self.key_entries(mosaic)
            slot = area.w / g.legend_cols
            _, size = legend_layout([label for _, label in entries], area.w)
            # One long name can still overflow its column at the smallest size.
            widest = max((key_width(label, size) for _, label in entries), default=0)
            while size > MIN_KEY_FONT and 13 + widest > slot - 2:
                size -= 0.5
                widest = max((key_width(label, size) for _, label in entries), default=0)
            for i, (m, label) in enumerate(entries):
                x = area.left + 1 + (i % g.legend_cols) * slot
                y = area.top + 26 + g.height + 17 + 17 * (i // g.legend_cols)
                self.c.setFillColor(HexColor(m.hex))
                self.c.circle(x + 5, y, 5, stroke=1, fill=1)
                text(self.c, x + 13, y + 3, label, size)
        self.finish()

    def answers(self) -> None:
        count = self.style.answers
        side = int(count**0.5)
        for start in range(0, len(self.book.pages), count):
            area = self.begin()
            w, h = area.w / side, area.h / side
            for i, page in enumerate(self.book.pages[start : start + count]):
                x, y = area.left + (i % side) * w, area.top + (i // side) * h
                text(self.c, x, y + 10, f"Key {start + i + 1:02}", min(9, w / 6), bold=True)
                self.artwork(page, x + 2, y + 15, w - 4, h - 18)
            self.finish()

    def interior(self) -> None:
        if self.combined:
            self.cover(back=False)
            self.c.showPage()  # Inside front cover
        if self.style.dedication:
            self.dedication()
        custom = any(m.code != f"{i:02}" or m.name for i, m in enumerate(self.markers, 1))
        if self.style.reference or custom:
            self.reference()
        elif self.style.instructions:
            self.instructions()
        for number, page in enumerate(self.book.pages, 1):
            self.puzzle(number, page)
        if self.style.answers:
            self.answers()
        if self.combined:
            if self.c.getPageNumber() % 2 == 0:
                self.c.showPage()  # Complete an odd duplex interior.
            self.c.showPage()  # Inside back cover
            self.cover(back=True)

    def save(self) -> bytes:
        self.c.save()
        return self.output.getvalue()


def build_pdf(
    book: Book,
    photos: Photos,
    *,
    covers: bool = False,
    originals: Photos | None = None,
    combined: bool = False,
) -> bytes:
    if not book.pages:
        raise ValueError("Add at least one photo.")
    pdf = Compositor(book, photos, originals=originals, combined=combined)
    if covers:
        pdf.cover(back=False)
        pdf.cover(back=True)
    else:
        pdf.interior()
    return pdf.save()
