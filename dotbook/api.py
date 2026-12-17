"""Same-origin routes over the local repository. Nothing here contacts another host."""

import os
import re
from base64 import b64encode
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Annotated, Literal, TypedDict, TypeIs, cast, get_args

from fastapi import APIRouter, Depends, FastAPI, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from .archive import pack, unpack
from .document import build_pdf
from .imaging import MAX_BYTES, convert, crop, encode, palette
from .layout import MIN_FONT, Grid, grid, sheet
from .models import MAX_PAGES, Book, Marker, Page, new_id
from .proof import build_proof
from .repository import MAX_BOOK, ConflictError, Entry, MissingError, Project, Repository

EXAMPLES = ("Alpine Glow", "The Red Fox", "Desert Bloom", "Ocean Light")
POLICY = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
Export = Literal["archive", "covers", "interior", "combined"]


class Preview(TypedDict):
    selection: str | None
    markers: list[Marker]
    grid: Grid
    indices: list[list[int]]
    processed: str | None


class Preflight(TypedDict):
    width: float
    height: float
    minimum_font: float
    too_small: list[int]
    minimum_gap: float


def repository(request: Request) -> Repository:
    return cast("Repository", request.app.state.store)


Store = Annotated[Repository, Depends(repository)]
router = APIRouter(prefix="/api")


async def private(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    if (
        request.method not in {"GET", "HEAD"}
        and request.headers.get("sec-fetch-site") == "cross-site"
    ):
        return JSONResponse({"detail": "Cross-site edits are disabled."}, 403)
    response = await call_next(request)
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = POLICY
    return response


def invalid(_request: Request, err: Exception) -> JSONResponse:
    detail = "Invalid project details." if isinstance(err, ValidationError) else str(err)
    return JSONResponse({"detail": detail}, 422)


def conflict(_request: Request, _err: Exception) -> JSONResponse:
    return JSONResponse(
        {"detail": "This book changed in another tab. Reload to reopen the saved version."},
        409,
    )


def missing(_request: Request, _err: Exception) -> JSONResponse:
    return JSONResponse({"detail": "Book or photo not found."}, 404)


@router.get("/health")
def health(store: Store) -> dict[str, str]:
    with store.transaction() as db:
        db.execute("SELECT id FROM books LIMIT 1")
    return {"status": "ok"}


@router.get("/print-proof.pdf")
def proof() -> Response:
    return Response(
        build_proof(),
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="dotbook-proof.pdf"'},
    )


@router.get("/books")
def books(store: Store) -> list[Entry]:
    return store.listing()


@router.post("/books")
def create(store: Store, *, example: bool = False) -> Project:
    book = Book()
    photos = {}
    if example:
        book.title = "Wild Escapes"
        for name in EXAMPLES:
            pid = new_id()
            photos[pid] = (Path(__file__).parent / "examples" / (name + ".png")).read_bytes()
            book.pages.append(Page(name=name, photo=pid))
    return store.save(book, uploads=photos)


@router.post("/import")
def load(store: Store, file: UploadFile) -> Project:
    if file.size is None or file.size > MAX_BOOK + 2 * 1024**2:
        raise ValueError("Archive is too large.")
    book, photos = unpack(file.file.read())
    return store.save(book, uploads=photos)


@router.get("/books/{key}")
def get(store: Store, key: str) -> Project:
    book, revision = store.get(key)
    return {"id": key, "revision": revision, "book": book}


@router.put("/books/{key}")
def update(store: Store, key: str, revision: int, book: Book) -> Project:
    return store.save(book, key, revision)


@router.delete("/books/{key}")
def delete(store: Store, key: str, revision: int) -> dict[str, bool]:
    store.delete(key, revision)
    return {"deleted": True}


@router.post("/books/{key}/photos")
def upload(store: Store, key: str, revision: int, files: list[UploadFile]) -> Project:
    book, _ = store.get(key, revision)
    if len(files) + len(book.pages) > MAX_PAGES or sum(f.size or 0 for f in files) > MAX_BOOK:
        raise ValueError("Use up to 100 pages and 500 MiB per book.")
    photos = {}
    for file in files:
        pid = new_id()
        photos[pid] = file.file.read(MAX_BYTES + 1)
        name = (
            re.sub(r"[\x00-\x1f]", "", Path(file.filename or "").stem).strip()[:100] or "Photo"
        )
        book.pages.append(Page(photo=pid, name=name, edit=book.defaults))
    return store.save(book, key, revision, photos)


@router.get("/books/{key}/photos/{photo}")
def image(store: Store, key: str, photo: str, *, thumb: bool = False) -> Response:
    return Response(
        store.image(key, photo, thumb=thumb),
        media_type="image/jpeg" if thumb else "image/png",
    )


@router.get("/books/{key}/preview/{page_id}")
def preview(
    store: Store, key: str, page_id: str, revision: int, *, processed: bool = True
) -> Preview:
    book, working, thumbnails, _ = store.snapshot(
        key, revision, kind="preview", page_id=page_id
    )
    page = next(p for p in book.pages if p.id == page_id)
    markers = palette(book, thumbnails)
    result = convert(page, book, markers, working[page.photo])
    source = None
    if page.edit.background is not None and page.edit.subject is not None:
        image = crop(
            working[page.photo], page.edit, result.grid.width / result.grid.height, 420
        )
        source = "data:image/jpeg;base64," + b64encode(encode(image, "JPEG")).decode()
    return {
        "selection": source,
        "markers": markers,
        "grid": result.grid,
        "indices": result.indices.tolist(),
        "processed": (
            "data:image/png;base64," + b64encode(encode(result.processed)).decode()
            if processed
            else None
        ),
    }


@router.get("/books/{key}/preflight")
def preflight(store: Store, key: str, revision: int) -> Preflight:
    book, _, thumbs, _ = store.snapshot(key, revision, kind="preflight")
    count = len(palette(book, thumbs))
    area = sheet(book.print)
    cells = [grid(page, book.print, count) for page in book.pages]
    if not cells:
        raise ValueError("Add at least one photo.")
    return {
        "width": area.width / 72,
        "height": area.height / 72,
        "minimum_font": min(g.font for g in cells),
        "too_small": [i for i, g in enumerate(cells, 1) if g.font < MIN_FONT],
        "minimum_gap": min(g.pitch - g.diameter - book.print.outline for g in cells)
        * 25.4
        / 72,
    }


def is_export(kind: str) -> TypeIs[Export]:
    return kind in get_args(Export)


@router.get("/books/{key}/export/{kind}")
def export(store: Store, key: str, kind: str, revision: int) -> Response:
    if not is_export(kind):
        raise MissingError
    book, photos, thumbs, originals = store.snapshot(key, revision, kind=kind)
    if kind == "archive":
        return Response(pack(book, originals), media_type="application/zip")
    markers = palette(book, thumbs)
    return Response(
        build_pdf(
            book.model_copy(update={"markers": markers}),
            photos,
            covers=kind == "covers",
            originals=originals,
            combined=kind == "combined",
        ),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="dotbook-{kind}.pdf"'},
    )


def create_app(root: Path | None = None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None)
    app.state.store = Repository(root or Path(os.getenv("DOTBOOK_DATA", "data")))
    app.middleware("http")(private)
    app.add_exception_handler(ValueError, invalid)
    app.add_exception_handler(ConflictError, conflict)
    app.add_exception_handler(MissingError, missing)
    app.include_router(router)
    static = Path(__file__).resolve().parent.parent / "frontend" / "dist"
    if static.is_dir():
        app.mount("/", StaticFiles(directory=static, html=True))
    return app
