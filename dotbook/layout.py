"""Coordinates in points measured from the top left of the trimmed sheet."""

from dataclasses import dataclass
from functools import lru_cache
from math import sqrt
from pathlib import Path

from reportlab.lib.pagesizes import A4, A5, letter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

from .models import Page, Print, Side

# Puzzle numbers below this size in points are unreadable and block export.
MIN_FONT = 4
MIN_ROWS = 2
# Books with this many markers can print three-digit labels.
THREE_DIGIT_MARKERS = 100
# Label size as a fraction of the dot diameter minus its outline, by shape and
# label width. Three-digit labels fill most of a dot at the smaller ratios.
# One- and two-digit labels are narrower, so they can be larger and still clear
# the outline.
LABEL_RATIO = {
    (False, False): 0.65,
    (False, True): 0.58,
    (True, False): 0.54,
    (True, True): 0.51,
}


@dataclass(frozen=True)
class Sheet:
    width: float
    height: float
    left: float
    top: float
    right: float
    bottom: float

    @property
    def w(self) -> float:
        return self.right - self.left

    @property
    def h(self) -> float:
        return self.bottom - self.top


def sheet(style: Print, *, reverse: bool = False) -> Sheet:
    dimensions = {
        "Letter": letter,
        "A4": A4,
        "A5": A5,
        "8 × 8": (576, 576),
        "Custom": (72 * style.width, 72 * style.height),
    }
    w, h = sorted(dimensions[style.paper], reverse=style.landscape)
    side = style.side
    if reverse:
        opposite: dict[Side, Side] = {
            "left": "right",
            "right": "left",
            "top": "bottom",
            "bottom": "top",
        }
        side = opposite[side]
    left, t, r, b = (
        72 * (max(style.gutter, style.margin) if key == side else style.margin)
        for key in ("left", "top", "right", "bottom")
    )
    return Sheet(w, h, left, t, w - r, h - b)


@dataclass(frozen=True)
class Grid:
    cols: int
    rows: int
    pitch: float
    step: float
    diameter: float
    width: float
    height: float
    font: float
    stagger: bool
    legend_cols: int

    def center(self, col: int, row: int) -> tuple[float, float]:
        return (
            (col + 0.5 + (0.5 if self.stagger and row % 2 else 0)) * self.pitch,
            0.5 * self.pitch + row * self.step,
        )


# Swatch, gap before the label, and gap before the next entry.
KEY_SWATCH = 19.0
# Key labels may shrink from 8 pt to fit more columns, but not below this.
KEY_SIZES = (8.0, 7.5, 7.0, 6.5, 6.0)


pdfmetrics.registerFont(
    TTFont("StudioSans", str(Path(__file__).parent / "fonts" / "DejaVuSans.ttf"))
)


@lru_cache(maxsize=4096)
def key_width(label: str, size: float) -> float:
    return float(pdfmetrics.stringWidth(label, "StudioSans", size))


def legend_layout(labels: list[str], width: float) -> tuple[int, float]:
    """Columns and label size for a page key: the largest size that fits the most columns."""
    best = (0, KEY_SIZES[0])
    for size in KEY_SIZES:
        widest = max((key_width(label, size) for label in labels), default=size)
        cols = max(1, min(12, int(width // (KEY_SWATCH + widest + 4))))
        if cols > best[0]:
            best = (cols, size)
    return best


def grid(
    page: Page,
    style: Print,
    count: int,
    keys: int | None = None,
    *,
    markers: int | None = None,
) -> Grid:
    """Lay out a page. `count` sizes the key; `markers` is the book's marker count."""
    area = sheet(style)
    edit = page.edit
    stagger = edit.shape in ("staggered", "hexagon")
    cols = edit.columns
    if markers is None:
        markers = count
    if keys is None:
        keys = min(12, int(area.w // 32))
    legend = (10 + 17 * ((count + keys - 1) // keys)) if page.legend else 0
    available = area.h - 26 - legend
    offset = 0.5 if stagger else 0
    if edit.physical:
        diameter = edit.diameter_mm * 72 / 25.4
        pitch = diameter + edit.gap_mm * 72 / 25.4
        cols = int(area.w / pitch - offset)
    else:
        pitch = area.w / (cols + offset)
        diameter = min(pitch * edit.size, pitch - style.outline - 0.1)
    step = pitch * (sqrt(3) / 2 if stagger else 1)
    rows = int((available - pitch) // step) + 1
    if rows < MIN_ROWS:
        raise ValueError("Too little space for dots. Reduce margins or hide the legend.")
    ratio = LABEL_RATIO[edit.shape == "hexagon", markers >= THREE_DIGIT_MARKERS]
    font = min(style.font, (diameter - style.outline) * ratio)
    return Grid(
        cols,
        rows,
        pitch,
        step,
        diameter,
        (cols + offset) * pitch,
        pitch + (rows - 1) * step,
        font,
        stagger,
        keys,
    )
