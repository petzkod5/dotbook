"""Local decoding, non-destructive edits and deterministic marker assignment."""

from dataclasses import dataclass, field
from functools import lru_cache
from io import BytesIO

import cv2
import numpy as np
import pillow_heif
from PIL import Image, ImageColor, ImageEnhance, ImageFilter, ImageOps
from skimage import data
from skimage.color import deltaE_ciede2000, rgb2lab
from skimage.feature import Cascade

from .layout import Grid, grid, legend_layout, sheet
from .models import Book, Edit, Marker, Page, Subject

pillow_heif.register_heif_opener()
MAX_BYTES = 25 * 1024**2
MAX_PIXELS = 50_000_000
MIN_FACE = 24
MIN_SUBJECT_PIXELS = 3


def encode(image: Image.Image, fmt: str = "PNG") -> bytes:
    data = BytesIO()
    image.save(data, fmt, quality=93)
    return data.getvalue()


def decode(data: bytes) -> tuple[bytes, bytes]:
    if len(data) > MAX_BYTES:
        raise ValueError("Photo exceeds 25 MiB.")
    try:
        with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP", "HEIF"]) as src:
            if src.width * src.height > MAX_PIXELS:
                raise ValueError("Use a still photo up to 50 megapixels.")
            # MPO and HEIF store extra still images (gain maps, depth, alternate
            # views) as frames; the primary image is already the current frame.
            if getattr(src, "is_animated", False) and src.format not in {"MPO", "HEIF"}:
                raise ValueError("Use a still photo, not an animation.")
            src.draft("RGB", (1600, 1600))
            image = ImageOps.exif_transpose(src)
            image.thumbnail((1400, 1400), Image.Resampling.LANCZOS)
            rgba = image.convert("RGBA")
            white = Image.new("RGB", image.size, "white")
            white.paste(rgba, mask=rgba.getchannel("A"))
            working = encode(white)
            white.thumbnail((220, 220))
            return working, encode(white, "JPEG")
    except (Image.DecompressionBombError, OSError, SyntaxError, EOFError) as err:
        raise ValueError(
            "Use a valid JPEG, PNG, WebP or HEIC photo up to 50 megapixels."
        ) from err


def detect_faces(image: Image.Image) -> list[tuple[int, int, int, int]]:
    small = image.copy()
    small.thumbnail((384, 384))
    side = min(small.size)
    if side < MIN_FACE:
        return []
    detector = Cascade(data.lbp_frontal_face_cascade_filename())
    faces = detector.detect_multi_scale(
        np.asarray(small),
        scale_factor=1.15,
        step_ratio=1.2,
        min_size=(MIN_FACE, MIN_FACE),
        max_size=(side, side),
        min_neighbor_number=7,
    )
    sx, sy = image.width / small.width, image.height / small.height
    return [
        (
            round(f["c"] * sx),
            round(f["r"] * sy),
            round(f["width"] * sx),
            round(f["height"] * sy),
        )
        for f in faces
    ]


def enhance_faces(image: Image.Image) -> Image.Image:
    mask = np.zeros((image.height, image.width), dtype=np.uint8)
    for x, y, w, h in detect_faces(image):
        cv2.ellipse(mask, (x + w // 2, y + h // 2), (w // 2, h // 2), 0, 0, 360, 255, -1)
    sharp = image.filter(
        ImageFilter.UnsharpMask(radius=max(image.size) / 60, percent=110, threshold=3)
    )
    return Image.composite(
        sharp, image, Image.fromarray(mask).filter(ImageFilter.GaussianBlur(6))
    )


def isolate(image: Image.Image, box: Subject, color: str) -> Image.Image:
    """Use the area outside the selection as definite background."""
    small = image.copy()
    small.thumbnail((320, 320))
    w, h = small.size
    x, y = round(box.left * w), round(box.top * h)
    right, bottom = round(box.right * w), round(box.bottom * h)
    if (
        right - x < MIN_SUBJECT_PIXELS
        or bottom - y < MIN_SUBJECT_PIXELS
        or (right - x, bottom - y) == (w, h)
    ):
        raise ValueError("Make the subject box larger and leave some background outside it.")
    mask = np.zeros((h, w), np.uint8)
    # GrabCut seeds its initial color clusters from OpenCV's thread-local RNG.
    cv2.setRNGSeed(42)
    cv2.grabCut(
        np.asarray(small),
        mask,
        (x, y, right - x, bottom - y),
        np.zeros((1, 65), np.float64),
        np.zeros((1, 65), np.float64),
        4,
        cv2.GC_INIT_WITH_RECT,
    )
    alpha = Image.fromarray((mask & 1) * 255).resize(image.size, Image.Resampling.BILINEAR)
    return Image.composite(image, Image.new("RGB", image.size, color), alpha)


def crop(data: bytes, edit: Edit, aspect: float, bound: int) -> Image.Image:
    image = Image.open(BytesIO(data)).convert("RGB")
    target = (max(1, round(bound * min(1, aspect))), max(1, round(bound * min(1, 1 / aspect))))
    if edit.fit == "fill":
        width = min(image.width, image.height * aspect) / edit.zoom
        height = min(image.height, width / aspect)
        x = (image.width - width) * edit.x
        y = (image.height - height) * edit.y
        image = image.resize(
            target,
            Image.Resampling.LANCZOS,
            box=(x, y, min(image.width, x + width), min(image.height, y + height)),
        )
    else:
        image = ImageOps.pad(image, target, color="white", centering=(edit.x, edit.y))
    return image


def adjust(data: bytes, edit: Edit, aspect: float, bound: int = 800) -> Image.Image:
    image = crop(data, edit, aspect, bound)
    if edit.background is not None and edit.subject is not None:
        image = isolate(image, edit.subject, edit.background)
    elif edit.background is not None:
        # Restrict removal to the connected backdrop touching a corner.
        pixels = np.array(image)
        mask = np.zeros((image.height + 2, image.width + 2), np.uint8)
        diff = (edit.tolerance,) * 3
        for cx in (0, image.width - 1):
            for cy in (0, image.height - 1):
                cv2.floodFill(
                    pixels,
                    mask,
                    (cx, cy),
                    0,
                    diff,
                    diff,
                    4 | cv2.FLOODFILL_FIXED_RANGE | cv2.FLOODFILL_MASK_ONLY,
                )
        pixels[mask[1:-1, 1:-1] > 0] = ImageColor.getrgb(edit.background)
        image = Image.fromarray(pixels)
    if edit.simplify:
        image = Image.fromarray(
            cv2.bilateralFilter(np.asarray(image), 9, edit.simplify * 125, 8)
        )
    for enhancer, amount in [
        (ImageEnhance.Brightness, edit.brightness),
        (ImageEnhance.Contrast, edit.contrast),
        (ImageEnhance.Color, edit.saturation),
        (ImageEnhance.Sharpness, edit.sharpness),
    ]:
        if amount != 1:
            image = enhancer(image).enhance(amount)
    return enhance_faces(image) if edit.faces else image


@lru_cache(maxsize=128)
def sample(blob: bytes, settings: str, aspect: float) -> bytes:
    return (
        adjust(blob, Edit.model_validate_json(settings), aspect, 320)
        .resize((64, 64), Image.Resampling.BOX)
        .tobytes()
    )


def palette(book: Book, photos: dict[str, bytes]) -> list[Marker]:
    if book.markers:
        return book.markers
    if not book.pages:
        raise ValueError("Add at least one photo.")
    samples = []
    for p in book.pages:
        g = grid(p, book.print, book.colors)
        samples.append(
            sample(photos[p.photo], p.edit.model_dump_json(), round(g.width / g.height, 5))
        )
    return [
        Marker(code=f"{i:02d}", hex="#" + color)
        for i, color in enumerate(_auto_colors(book.colors, tuple(samples)), 1)
    ]


# Key on actual ordered samples, including duplicates. Four 100-page keys hold at most
# 4.7 MiB of RGB data, shared with the page sample cache.
@lru_cache(maxsize=4)
def _auto_colors(count: int, samples: tuple[bytes, ...]) -> tuple[str, ...]:
    strip = Image.frombytes("RGB", (64, len(samples) * 64), b"".join(samples))
    # Over-sample before reducing. Plain median cut often spends several pens
    # on near-identical background tones and loses small accents such as eyes.
    quantized = strip.quantize(colors=min(256, count * 8), method=Image.Quantize.MEDIANCUT)
    raw = quantized.getpalette()
    if raw is None:
        raise RuntimeError("Median cut returned an image without a palette.")
    ids, weights = np.unique(np.asarray(quantized), return_counts=True)
    candidates = np.reshape(np.asarray(raw, dtype=np.uint8), (-1, 3))[ids]
    colors = rgb2lab(candidates)
    distances = deltaE_ciede2000(colors[:, None, :], colors[None, :, :])
    chosen = [int(weights.argmax())]
    nearest = distances[chosen[0]].copy()
    while len(chosen) < count and nearest.max() > 0:
        selected = int((nearest * weights**0.17).argmax())
        chosen.append(selected)
        nearest = np.minimum(nearest, distances[selected])
    groups = distances[:, chosen].argmin(axis=1)
    used = []
    for n in range(len(chosen)):
        members = groups == n
        center = np.average(candidates[members], axis=0, weights=weights[members])
        used.append(np.rint(center).astype(np.uint8).tobytes().hex().upper())
    used = list(dict.fromkeys(used))
    return tuple(used[::2] + used[1::2][::-1])


def match(pixels: np.ndarray, markers: list[Marker]) -> np.ndarray:
    colors = rgb2lab(np.array([m.rgb for m in markers], dtype=np.uint8))
    lab = rgb2lab(pixels.reshape(-1, 3))
    result = np.empty(len(lab), dtype=np.uint8)
    for i in range(0, len(lab), 2048):
        distances = deltaE_ciede2000(lab[i : i + 2048, None, :], colors[None, :, :])
        result[i : i + 2048] = distances.argmin(axis=1)
    return result.reshape(pixels.shape[:2])


@dataclass
class Cells:
    grid: Grid
    indices: np.ndarray
    # Local number per global marker index. None means the page prints no dot for it.
    numbers: list[int | None] = field(default_factory=list, kw_only=True)


@dataclass
class Mosaic(Cells):
    processed: Image.Image


# Paper is white. A marker is paper when every channel is at least 248 and the
# channels span at most 4, so JPEG-shifted whites count and pale tints do not.
PAPER_MIN = 248
PAPER_SPAN = 4


def paper(marker: Marker) -> bool:
    return min(marker.rgb) >= PAPER_MIN and max(marker.rgb) - min(marker.rgb) <= PAPER_SPAN


def key_label(local: int, marker: Marker) -> str:
    parts = [f"{local:02}", marker.code, marker.name]
    return "  ".join(part for part in parts if part)


def page_key(markers: list[Marker], used: set[int]) -> list[int | None]:
    """Local number for each global marker index, or None when the page skips it."""
    numbers: list[int | None] = [None] * len(markers)
    local = 0
    for i, marker in enumerate(markers):
        if i in used and not paper(marker):
            local += 1
            numbers[i] = local
    return numbers


def _subset_error(dist: np.ndarray, weights: np.ndarray, subset: list[int]) -> float:
    return float((dist[:, subset].min(axis=1) * weights).sum())


def _top_frequency(dist: np.ndarray, weights: np.ndarray, count: int) -> list[int]:
    freq = np.bincount(dist.argmin(axis=1), weights=weights, minlength=dist.shape[1])
    return sorted(sorted(range(dist.shape[1]), key=lambda i: (-freq[i], i))[:count])


def _forward(dist: np.ndarray, weights: np.ndarray, count: int) -> list[int]:
    chosen: list[int] = []
    best = np.full(dist.shape[0], np.inf)
    while len(chosen) < count:
        cost = [
            np.inf if c in chosen else ((np.minimum(best, dist[:, c]) * weights).sum())
            for c in range(dist.shape[1])
        ]
        pick = int(np.argmin(cost))
        chosen.append(pick)
        best = np.minimum(best, dist[:, pick])
    return sorted(chosen)


def _swap(dist: np.ndarray, weights: np.ndarray, subset: list[int]) -> list[int]:
    """Replace one chosen marker at a time while that lowers the total error."""
    subset = list(subset)
    while True:
        improved = False
        for i in range(len(subset)):
            rest = [s for j, s in enumerate(subset) if j != i]
            base = dist[:, rest].min(axis=1) if rest else np.full(dist.shape[0], np.inf)
            cost = (np.minimum(base[:, None], dist) * weights[:, None]).sum(axis=0)
            current = cost[subset[i]]
            cost[subset] = np.inf
            pick = int(np.argmin(cost))
            if cost[pick] < current - 1e-9:
                subset[i] = pick
                improved = True
        if not improved:
            return sorted(subset)


def limit(
    pixels: np.ndarray, indices: np.ndarray, markers: list[Marker], cap: int
) -> np.ndarray:
    """Remap a page to at most `cap` non-paper markers with the least total color error.

    Paper cells keep their marker. The subset search starts from greedy forward
    selection and from the `cap` most frequent nearest matches, refines each by
    swaps, and keeps the lower-error result.
    """
    ink = [i for i, m in enumerate(markers) if not paper(m)]
    flat = indices.reshape(-1)
    is_paper = np.array([paper(m) for m in markers])
    colored = ~is_paper[flat]
    if cap <= 0 or len(set(flat[colored].tolist())) <= cap or len(ink) <= cap:
        return indices
    cells, inverse, counts = np.unique(
        pixels.reshape(-1, 3)[colored], axis=0, return_inverse=True, return_counts=True
    )
    weights = counts.astype(np.float64)
    lab = rgb2lab(cells)
    colors = rgb2lab(np.array([markers[i].rgb for i in ink], dtype=np.uint8))
    dist = np.empty((len(cells), len(ink)))
    for i in range(0, len(lab), 2048):
        dist[i : i + 2048] = deltaE_ciede2000(lab[i : i + 2048, None, :], colors[None, :, :])
    options = [
        _swap(dist, weights, _forward(dist, weights, cap)),
        _swap(dist, weights, _top_frequency(dist, weights, cap)),
    ]
    best = min(options, key=lambda s: (_subset_error(dist, weights, s), s))
    chosen = np.array(best)
    nearest = chosen[dist[:, chosen].argmin(axis=1)]
    result = flat.copy()
    result[colored] = np.array(ink)[nearest][inverse.reshape(-1)]
    return result.reshape(indices.shape)


def _convert(
    page: Page,
    book: Book,
    markers: list[Marker],
    photo: bytes,
    *,
    keys: int | None,
    legend_cols: int | None,
) -> Mosaic:
    g = grid(
        page,
        book.print,
        len(markers) if keys is None else keys,
        legend_cols,
        markers=len(markers),
    )
    image = adjust(photo, page.edit, g.width / g.height)
    # Area filtering precedes sampling. Offset rows sample their actual centers.
    small = image.resize(
        (g.cols * 4 + 2 * int(g.stagger), round(4 * g.height / g.pitch)),
        Image.Resampling.LANCZOS,
    )
    filtered = cv2.blur(np.array(small), (3, 3))
    y, x = np.indices((g.rows, g.cols), dtype=np.float32)
    u = (x + 0.5 + (y % 2) * 0.5 * g.stagger) * 4 - 0.5
    v = (g.pitch * 0.5 + y * g.step) * small.height / g.height - 0.5
    pixels = cv2.remap(filtered, u, v, cv2.INTER_LINEAR)
    if page.edit.dither:
        bayer = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])
        r, c = np.indices(pixels.shape[:2])
        pixels = np.clip(pixels + (bayer[r % 4, c % 4, None] - 7.5) * 2, 0, 255).astype(
            np.uint8
        )
    indices = match(pixels, markers)
    if page.max_markers:
        indices = limit(pixels, indices, markers, page.max_markers)
    return Mosaic(g, indices, image)


def convert(page: Page, book: Book, markers: list[Marker], photo: bytes) -> Mosaic:
    """Convert a page on the grid its own key needs, numbering used markers from 1.

    The key only grows as extra rows appear, so the loop ends.
    """
    used: set[int] = set()
    layout: tuple[int, int] | None = None
    while True:
        mosaic = _convert(
            page,
            book,
            markers,
            photo,
            keys=None if layout is None else layout[0],
            legend_cols=None if layout is None else layout[1],
        )
        present = {int(i) for i in np.unique(mosaic.indices)}
        grown = used | {i for i in present if not paper(markers[i])}
        numbers = page_key(markers, grown)
        labels = [key_label(n, markers[i]) for i, n in enumerate(numbers) if n is not None]
        wanted = (len(labels), legend_layout(labels, sheet(book.print).w)[0])
        if grown == used and layout == wanted:
            if page.max_markers:
                # Earlier passes can pick a different subset once the key frees rows,
                # so the union may hold more markers than the cap. Key the final cells.
                numbers = page_key(markers, present)
            mosaic.numbers = numbers
            return mosaic
        used, layout = grown, wanted
