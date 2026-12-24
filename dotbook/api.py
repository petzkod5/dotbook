"""Stateless same-origin processing routes. User photos and books never persist on disk."""

import os
import re
from base64 import b64encode
from collections.abc import Awaitable, Callable, Generator
from contextlib import contextmanager
from pathlib import Path
from time import perf_counter
from typing import Annotated, Literal, TypedDict, TypeIs, cast, get_args
from urllib.parse import quote

from fastapi import APIRouter, Depends, FastAPI, File, Form, Request, UploadFile
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from .document import build_pdf
from .imaging import MAX_BYTES, convert, crop, decode, encode, palette
from .layout import MIN_FONT, Grid, grid, sheet
from .models import MAX_BOOK, MAX_PAGES, Book, Marker
from .proof import build_proof
from .telemetry import EventName, Telemetry

EXAMPLES = ("Alpine Glow", "The Red Fox", "Desert Bloom", "Ocean Light")
EXAMPLE_FILES = {name + ".png": name for name in EXAMPLES}
PHOTO_ID = re.compile(r"^[a-f0-9]{32}$")
POLICY = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
Export = Literal["covers", "interior", "combined"]
EXPORT_EVENTS: dict[Export, EventName] = {
    "covers": "export_covers",
    "interior": "export_interior",
    "combined": "export_combined",
}


class MissingError(Exception):
    """The requested example, page, or export kind does not exist."""


class DecodedPhoto(TypedDict):
    working: str
    thumb: str


class DecodeResult(TypedDict):
    photos: list[DecodedPhoto]


class ExamplePhoto(TypedDict):
    name: str
    url: str


class ExampleManifest(TypedDict):
    title: str
    photos: list[ExamplePhoto]


class Preview(TypedDict):
    selection: str | None
    markers: list[Marker]
    grid: Grid
    indices: list[list[int]]
    numbers: list[int | None]
    processed: str | None


class Preflight(TypedDict):
    width: float
    height: float
    minimum_font: float
    too_small: list[int]
    minimum_gap: float


def telemetry_store(request: Request) -> Telemetry:
    return cast("Telemetry", request.app.state.telemetry)


Metrics = Annotated[Telemetry, Depends(telemetry_store)]
router = APIRouter(prefix="/api")


async def private(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    if (
        request.method not in {"GET", "HEAD"}
        and request.headers.get("sec-fetch-site") == "cross-site"
    ):
        return JSONResponse({"detail": "Cross-site requests are disabled."}, 403)
    response = await call_next(request)
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = POLICY
    return response


def invalid(_request: Request, err: Exception) -> JSONResponse:
    detail = "Invalid project details." if isinstance(err, ValidationError) else str(err)
    return JSONResponse({"detail": detail}, 422)


def missing(_request: Request, _err: Exception) -> JSONResponse:
    return JSONResponse({"detail": "Requested item not found."}, 404)


def _read_upload(file: UploadFile, limit: int = MAX_BYTES) -> bytes:
    data = file.file.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Photo exceeds 25 MiB.")
    return data


def _read_photo_map(files: list[UploadFile] | None) -> dict[str, bytes]:
    if files is None:
        return {}
    if len(files) > MAX_PAGES:
        raise ValueError("Use up to 100 pages per book.")
    photos: dict[str, bytes] = {}
    total = 0
    for file in files:
        photo_id = file.filename or ""
        if not PHOTO_ID.fullmatch(photo_id):
            raise ValueError("Invalid photo identifier.")
        data = _read_upload(file)
        total += len(data)
        if total > MAX_BOOK:
            raise ValueError("Use up to 500 MiB per book.")
        photos[photo_id] = data
    return photos


@contextmanager
def _tracked(
    metrics: Telemetry, event: EventName, *, pages: int | None = None
) -> Generator[list[int | None]]:
    start = perf_counter()
    count: list[int | None] = [pages]
    status = 200
    try:
        yield count
    except MissingError:
        status = 404
        raise
    except ValueError:
        status = 422
        raise
    except Exception:
        status = 500
        raise
    finally:
        metrics.record(
            event,
            status=status,
            duration_ms=round((perf_counter() - start) * 1000),
            pages=count[0],
        )


def _palette_thumbs(
    book: Book,
    thumbs: dict[str, bytes],
    fallback: dict[str, bytes] | None = None,
) -> dict[str, bytes]:
    if book.markers:
        return thumbs
    page_photos = {p.photo for p in book.pages}
    if page_photos <= thumbs.keys():
        return thumbs
    if fallback is not None and page_photos <= fallback.keys():
        return fallback
    raise ValueError("Missing photo thumbnails for palette.")


def is_export(kind: str) -> TypeIs[Export]:
    return kind in get_args(Export)


@router.get("/health")
def health(metrics: Metrics) -> dict[str, str]:
    metrics.ping()
    return {"status": "ok"}


@router.get("/print-proof.pdf")
def proof(metrics: Metrics) -> Response:
    with _tracked(metrics, "print_proof"):
        pdf = build_proof()
    return Response(
        pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="dotbook-proof.pdf"'},
    )


@router.get("/examples")
def examples(metrics: Metrics) -> ExampleManifest:
    with _tracked(metrics, "examples", pages=len(EXAMPLES)):
        return {
            "title": "Wild Escapes",
            "photos": [
                {"name": name, "url": f"/api/examples/{quote(name + '.png')}"}
                for name in EXAMPLES
            ],
        }


@router.get("/examples/{filename}")
def example_image(filename: str) -> Response:
    if filename not in EXAMPLE_FILES:
        raise MissingError
    path = Path(__file__).parent / "examples" / filename
    return Response(path.read_bytes(), media_type="image/png")


@router.post("/decode")
def decode_photos(
    metrics: Metrics,
    files: Annotated[list[UploadFile], File()],
) -> DecodeResult:
    with _tracked(metrics, "decode", pages=len(files)):
        if not files or len(files) > MAX_PAGES:
            raise ValueError("Upload between 1 and 100 photos.")
        total = 0
        decoded: list[DecodedPhoto] = []
        for file in files:
            raw = _read_upload(file)
            total += len(raw)
            if total > MAX_BOOK:
                raise ValueError("Use up to 500 MiB per book.")
            working, thumb = decode(raw)
            decoded.append(
                {
                    "working": b64encode(working).decode(),
                    "thumb": b64encode(thumb).decode(),
                }
            )
        return {"photos": decoded}


@router.post("/preview")
def preview(
    metrics: Metrics,
    book: Annotated[str, Form()],
    page_id: Annotated[str, Form()],
    working: Annotated[UploadFile, File()],
    *,
    thumbs: Annotated[list[UploadFile] | None, File()] = None,
    processed: Annotated[bool, Form()] = True,
) -> Preview:
    with _tracked(metrics, "preview") as count:
        parsed = Book.model_validate_json(book)
        count[0] = len(parsed.pages)
        page = next((p for p in parsed.pages if p.id == page_id), None)
        if page is None:
            raise MissingError
        working_bytes = _read_upload(working)
        thumb_map = _palette_thumbs(parsed, _read_photo_map(thumbs))
        markers = palette(parsed, thumb_map)
        result = convert(page, parsed, markers, working_bytes)
        source = None
        if page.edit.background is not None and page.edit.subject is not None:
            image = crop(working_bytes, page.edit, result.grid.width / result.grid.height, 420)
            source = "data:image/jpeg;base64," + b64encode(encode(image, "JPEG")).decode()
        return {
            "selection": source,
            "markers": markers,
            "grid": result.grid,
            "indices": result.indices.tolist(),
            "numbers": result.numbers,
            "processed": (
                "data:image/png;base64," + b64encode(encode(result.processed)).decode()
                if processed
                else None
            ),
        }


@router.post("/preflight")
def preflight(
    metrics: Metrics,
    book: Annotated[str, Form()],
    *,
    thumbs: Annotated[list[UploadFile] | None, File()] = None,
) -> Preflight:
    with _tracked(metrics, "preflight") as count:
        parsed = Book.model_validate_json(book)
        count[0] = len(parsed.pages)
        if not parsed.pages:
            raise ValueError("Add at least one photo.")
        thumb_map = _palette_thumbs(parsed, _read_photo_map(thumbs))
        marker_count = len(palette(parsed, thumb_map))
        area = sheet(parsed.print)
        cells = [grid(page, parsed.print, marker_count) for page in parsed.pages]
        return {
            "width": area.width / 72,
            "height": area.height / 72,
            "minimum_font": min(g.font for g in cells),
            "too_small": [i for i, g in enumerate(cells, 1) if g.font < MIN_FONT],
            "minimum_gap": min(g.pitch - g.diameter - parsed.print.outline for g in cells)
            * 25.4
            / 72,
        }


@router.post("/export/{kind}")
def export(
    metrics: Metrics,
    kind: str,
    book: Annotated[str, Form()],
    *,
    working: Annotated[list[UploadFile] | None, File()] = None,
    thumbs: Annotated[list[UploadFile] | None, File()] = None,
    originals: Annotated[list[UploadFile] | None, File()] = None,
) -> Response:
    if not is_export(kind):
        raise MissingError
    with _tracked(metrics, EXPORT_EVENTS[kind]) as count:
        parsed = Book.model_validate_json(book)
        count[0] = len(parsed.pages)
        if not parsed.pages:
            raise ValueError("Add at least one photo.")
        working_map = _read_photo_map(working)
        needed_pages = (
            parsed.pages[:1] + parsed.pages[-1:] if kind == "covers" else parsed.pages
        )
        needed = {p.photo for p in needed_pages}
        if not needed <= working_map.keys():
            raise ValueError("Missing processed photos for export.")
        thumb_map = _palette_thumbs(parsed, _read_photo_map(thumbs), fallback=working_map)
        original_map = _read_photo_map(originals)
        markers = palette(parsed, thumb_map)
        pdf = build_pdf(
            parsed.model_copy(update={"markers": markers}),
            working_map,
            covers=kind == "covers",
            originals=original_map,
            combined=kind == "combined",
        )
    return Response(
        pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="dotbook-{kind}.pdf"'},
    )


def studio() -> RedirectResponse:
    """Stays relative, because behind a proxy the app sees http where the reader uses https."""
    return RedirectResponse("studio/")


def create_app(root: Path | None = None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None)
    app.state.telemetry = Telemetry(root or Path(os.getenv("DOTBOOK_DATA", "data")))
    app.middleware("http")(private)
    app.add_exception_handler(ValueError, invalid)
    app.add_exception_handler(MissingError, missing)
    app.include_router(router)
    app.add_api_route("/studio", studio, methods=["GET", "HEAD"], include_in_schema=False)
    static = Path(__file__).resolve().parent.parent / "frontend" / "dist"
    if static.is_dir():
        app.mount("/", StaticFiles(directory=static, html=True))
    return app
