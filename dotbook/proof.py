"""A fixed Letter proof containing no project data or manufacturer swatches."""

from io import BytesIO

from reportlab.lib.colors import HexColor
from reportlab.lib.units import mm
from reportlab.pdfgen.canvas import Canvas

from .document import INK, text
from .layout import sheet
from .models import Print

ACCENT = "#C74B2C"
RULE = "#91A5AC"
COLORS = ("#18394C", "#287F85", "#E68446", "#F7CC76")
# The numbered test uses the exact same indexed rows as the reference.
MOTIF = (
    "11111111111111111",
    "11111114441111111",
    "11111444444411111",
    "11114444444441111",
    "11114444444441111",
    "11143333333334111",
    "11133333333333111",
    "11133331133333111",
    "11113111113333111",
    "11111111111222111",
    "11111211112222211",
    "22222222222222222",
    "22222223332222222",
    "11111222222211111",
    "22222233333222222",
    "22222111111122222",
    "11111111111111111",
)


def line(
    c: Canvas,
    x: float,
    y: float,
    end: float,
    bottom: float,
    *,
    color: str = RULE,
    weight: float = 0.5,
) -> None:
    c.setStrokeColor(HexColor(color))
    c.setLineWidth(weight)
    c.line(x, y, end, bottom)


def heading(c: Canvas, section: str, title: str, subtitle: str, left: float = 54) -> None:
    for index, color in enumerate(COLORS):
        c.setFillColor(HexColor(color))
        c.circle(left + 5 + index * 12, 40, 4, stroke=0, fill=1)
    text(c, left + 58, 43, "DOTBOOK   /   PRINT PROOF", 9, bold=True)
    text(c, left + 519, 43, section, 9, bold=True, center=True)
    text(c, left, 82, title, 24, bold=True)
    text(c, left, 104, subtitle, 10)
    line(c, left + 0.5, 119, left + 530, 119, color=INK, weight=1)


def field(c: Canvas, x: float, y: float, label: str, width: float = 247) -> None:
    text(c, x, y, label, 9, bold=True)
    line(c, x + 0.25, y + 22, x + width, y + 22)


def dots(
    c: Canvas,
    x: float,
    y: float,
    *,
    font: float = 6,
    diameter: float = 4,
    gap: float = 0.5,
    weight: float = 0.45,
) -> None:
    c.setLineWidth(weight)
    c.setStrokeGray(0.62)
    c.setFillGray(0.45)
    c.setFont("StudioSans", font)
    for i, num in enumerate(("01", "08", "12", "24", "36", "48")):
        center = x + i * (diameter + gap) * mm
        c.circle(center, y, diameter * mm / 2)
        c.drawCentredString(center, y + font * 0.36, num)


def measure(c: Canvas, *, reverse: bool) -> None:
    """Sheets 1 and 2: scale, trim and binding clearance, then the job record."""
    area = sheet(Print(), reverse=reverse)
    x = area.left
    side = "right" if reverse else "left"
    heading(
        c,
        "02" if reverse else "01",
        "Check the reverse" if reverse else "Measure the sheet",
        f"US Letter   /   Wire-O on the {side}   /   100% scale   /   Duplex, flip on the long edge",
        x,
    )
    # These ticks are inset half a stroke so the ink touches the exact safe area.
    for a, dx in [(area.left + 0.25, 1), (area.right - 0.25, -1)]:
        for b, dy in [(area.top + 0.25, 1), (area.bottom - 0.25, -1)]:
            line(c, a, b, a + dx * 13, b, color=ACCENT)
            line(c, a, b, a, b + dy * 10, color=ACCENT)
    text(c, x, 150, "01    Verify scale before testing the pens", 13, bold=True)
    text(
        c,
        x,
        170,
        "Measure between the end ticks. If the scale is wrong, stop and reprint at actual size.",
        10,
    )
    for i in range(101):
        center = x + 1 + i * mm
        tick = 14 if i % 10 == 0 else 8 if i % 5 == 0 else 4
        line(c, center, 204, center, 204 - tick, color=INK)
    line(c, x + 1, 204, x + 1 + 100 * mm, 204, color=INK)
    text(c, x, 222, "100 mm", 9, bold=True)
    for i in range(3):
        line(c, x + 366 + 72 * i, 190, x + 366 + 72 * i, 204, color=INK)
    line(c, x + 366, 204, x + 510, 204, color=INK)
    text(c, x + 366, 222, "2 inches", 9, bold=True)
    field(c, x, 252, "Measured 100 mm rule (mm)")
    field(c, x + 280, 252, "Trim width × height (target 215.9 × 279.4 mm)")
    text(c, x, 318, "02    Check trim and punch clearance", 13, bold=True)
    text(
        c,
        x,
        339,
        "Measure from each trimmed edge to the red corner ticks. Record the narrowest gap.",
        10,
    )
    text(
        c,
        x,
        357,
        "Target binding margin 19.05 mm. Other margins 9.525 mm. Check the closest hole.",
        10,
    )
    for i, label in enumerate(
        (
            "Top (mm)",
            "Bottom (mm)",
            "Left (mm)",
            "Right (mm)",
            "Nearest hole to live area (mm)",
            "Any clipping, punch drift or skew?",
        )
    ):
        field(c, x + i % 2 * 280, 386 + i // 2 * 51, label)
    text(
        c,
        x,
        557,
        "03    Record the proof" if not reverse else "03    Check production settings",
        13,
        bold=True,
    )
    entries = (
        (
            "Printer and job ID",
            "Date and operator",
            "Paper stock and weight (gsm)",
            "Finish and grain",
            "Binding and punch pattern",
            "Press and color conversion",
        )
        if not reverse
        else (
            "Job template and trim",
            "Bleed and cover order",
            "Front to back registration (mm)",
            "Blank backs present on sheets 2 and 3?",
            "Changes to request",
            "Result and reviewer",
        )
    )
    for i, label in enumerate(entries):
        field(c, x + i % 2 * 280, 588 + i // 2 * 51, label)
    text(
        c,
        x,
        744,
        "Keep all six PDF pages in order. Pages 4 and 6 must remain blank for ink inspection.",
        9,
    )
    c.showPage()


def pens(c: Canvas) -> None:
    """Sheet 3: label size, dot geometry and outline weight for the chosen pens."""
    heading(
        c,
        "03",
        "Test the pens",
        "Use one pen per pass. Read each number before filling it. Check the blank reverse when dry.",
    )
    text(c, 54, 147, "01    Number size", 13, bold=True)
    text(
        c,
        54,
        166,
        "4.5 mm circles    /    0.5 mm gap    /    0.45 pt outline    /    55% black labels",
        9,
    )
    for i, font in enumerate([4, 5, 6, 7]):
        x = 54 + i * 132
        text(c, x, 193, f"{font} pt", 10, bold=True)
        for y in (213, 234, 255):
            dots(c, x + 8, y, font=font, diameter=4.5)
    text(c, 54, 297, "02    Dot diameter and spacing", 13, bold=True)
    text(
        c,
        54,
        316,
        "Gap is measured between paths. The printed outline uses part of the gap.",
        9,
    )
    for row, diameter in enumerate((3, 3.5, 4, 5)):
        y = 368 + row * 26
        text(c, 54, y + 3, f"{diameter:g} mm", 9, bold=True)
        for col, gap in enumerate((0.4, 0.6, 1)):
            x = 148 + col * 146
            if row == 0:
                text(c, x, 342, f"{gap:g} mm gap", 9, bold=True)
            dots(c, x + 8, y, font=4 if row == 0 else 5, diameter=diameter, gap=gap)
    text(c, 54, 493, "03    Outline weight", 13, bold=True)
    for i, weight in enumerate((0.25, 0.45, 0.7, 1)):
        x = 54 + i * 132
        text(c, x, 519, f"{weight:g} pt", 9, bold=True)
        dots(c, x + 8, 541, font=6, diameter=4, gap=0.5, weight=weight)
    for i, label in enumerate(
        (
            "Pen, nib and ink family",
            "Dry dot diameter and spread (mm)",
            "Smallest readable label (pt)",
            "Preferred outline, diameter and gap",
            "Feathering and show-through",
            "Bleed-through and backing sheet needed",
        )
    ):
        field(c, 54 + i % 2 * 280, 585 + i // 2 * 51, label)
    text(
        c,
        54,
        744,
        "Use a spare sheet below this one. Inspect it as well as the unprinted reverse.",
        9,
    )
    c.showPage()


def reveal(c: Canvas) -> None:
    """Sheet 5: synthetic targets and a numbered motif beside its printed answer."""
    heading(
        c,
        "05",
        "Compare the reveal",
        "Use four real pens. The printed RGB targets are synthetic, with no manufacturer color claims.",
    )
    for n, color in enumerate(COLORS):
        x = 54 + n * 132
        text(c, x, 146, f"{n + 1:02}   {color}", 9, bold=True)
        c.setFillColor(HexColor(color))
        c.rect(x, 157, 52, 31, fill=1, stroke=0)
        c.setLineWidth(0.45)
        c.setStrokeColor(HexColor(RULE))
        c.rect(x + 58, 157, 52, 31)
        field(c, x, 212, "Pen code", 111)
        field(c, x, 253, "Measured hex", 111)
    text(
        c,
        54,
        302,
        "Fill the empty boxes above. Let the ink dry and measure each patch under the same light.",
        10,
    )
    for answer, x in [(False, 54), (True, 334)]:
        text(c, x, 346, "Printed target" if answer else "Color by number", 13, bold=True)
        c.setLineWidth(0.45)
        c.setStrokeGray(0.62)
        c.setFont("StudioSans", 6)
        for r, stripe in enumerate(MOTIF):
            for col, value in enumerate(stripe):
                cx = x + 8 + col * 14
                cy = 374 + r * 14
                c.setFillColor(
                    HexColor(COLORS[int(value) - 1]) if answer else HexColor("#737373")
                )
                c.circle(cx, cy, 2 * mm, stroke=int(not answer), fill=int(answer))
                if not answer:
                    c.drawCentredString(cx, cy + 2.16, value.zfill(2))
    field(c, 54, 643, "Light source and measurement method")
    field(c, 334, 643, "Color differences after drying")
    field(c, 54, 693, "Approved settings or corrections to try", 527)
    text(
        c,
        54,
        746,
        "Keep this sheet with the job ticket. Order another proof if paper, pens or printer change.",
        9,
    )
    c.showPage()


def build_proof() -> bytes:
    out = BytesIO()
    c = Canvas(
        out,
        pagesize=(612, 792),
        bottomup=0,
        invariant=1,
        initialFontName="StudioSans",
        trimBox=(0, 0, 612, 792),
    )
    c.setTitle("DotBook Studio / Letter binding and ink proof")
    for reverse in (False, True):
        measure(c, reverse=reverse)
    pens(c)
    c.showPage()  # Blank reverse for bleed-through.
    reveal(c)
    c.showPage()  # Blank reverse for bleed-through.
    c.save()
    return out.getvalue()
