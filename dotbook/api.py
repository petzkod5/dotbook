import os
import re
from base64 import b64encode
from pathlib import Path

from fastapi import FastAPI, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from .archive import pack, unpack
from .document import build_pdf
from .imaging import MAX_BYTES, convert, crop, encode, palette
from .layout import grid, sheet
from .models import Book, Page, new_id
from .proof import build_proof
from .repository import MAX_BOOK, Conflict, Missing, Repository


def create_app(root: Path | None = None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None)
    store = Repository(root or Path(os.getenv("DOTBOOK_DATA", "data")))

    @app.middleware("http")
    async def private(request: Request, call_next):
        if (
            request.method not in {"GET", "HEAD"}
            and request.headers.get("sec-fetch-site") == "cross-site"
        ):
            return JSONResponse({"detail": "Cross-site edits are disabled."}, 403)
        response = await call_next(request)
        if request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
        )
        return response

    @app.exception_handler(ValueError)
    def invalid(request: Request, err: ValueError):
        return JSONResponse(
            {
                "detail": "Invalid project details."
                if isinstance(err, ValidationError)
                else str(err)
            },
            422,
        )

    @app.exception_handler(Conflict)
    def conflict(request: Request, err: Conflict):
        return JSONResponse(
            {"detail": "This book changed in another tab. Reload to reopen the saved version."},
            409,
        )

    @app.exception_handler(Missing)
    def missing(request: Request, err: Missing):
        return JSONResponse({"detail": "Book or photo not found."}, 404)

    @app.get("/api/health")
    def health():
        with store.transaction() as db:
            db.execute("SELECT id FROM books LIMIT 1")
        return {"status": "ok"}

    @app.get("/api/print-proof.pdf")
    def proof():
        return Response(
            build_proof(),
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="dotbook-proof.pdf"'},
        )

    @app.get("/api/books")
    def books():
        return store.listing()

    @app.post("/api/books")
    def create(example: bool = False):
        book = Book()
        photos = {}
        if example:
            book.title = "Wild Escapes"
            for name in ["Alpine Glow", "The Red Fox", "Desert Bloom", "Ocean Light"]:
                pid = new_id()
                photos[pid] = (
                    Path(__file__).parent / "examples" / (name + ".png")
                ).read_bytes()
                book.pages.append(Page(name=name, photo=pid))
        return store.save(book, uploads=photos)

    @app.post("/api/import")
    def load(file: UploadFile):
        if file.size is None or file.size > MAX_BOOK + 2 * 1024**2:
            raise ValueError("Archive is too large.")
        book, photos = unpack(file.file.read())
        return store.save(book, uploads=photos)

    @app.get("/api/books/{key}")
    def get(key: str):
        book, revision = store.get(key)
        return {"id": key, "revision": revision, "book": book}

    @app.put("/api/books/{key}")
    def update(key: str, revision: int, book: Book):
        return store.save(book, key, revision)

    @app.delete("/api/books/{key}")
    def delete(key: str, revision: int):
        store.delete(key, revision)
        return {"deleted": True}

    @app.post("/api/books/{key}/photos")
    def upload(key: str, revision: int, files: list[UploadFile]):
        book, _ = store.get(key, revision)
        if len(files) + len(book.pages) > 100 or sum(f.size or 0 for f in files) > MAX_BOOK:
            raise ValueError("Use up to 100 pages and 500 MiB per book.")
        photos = {}
        for file in files:
            pid = new_id()
            photos[pid] = file.file.read(MAX_BYTES + 1)
            name = (
                re.sub(r"[\x00-\x1f]", "", Path(file.filename or "").stem).strip()[:100]
                or "Photo"
            )
            book.pages.append(Page(photo=pid, name=name, edit=book.defaults))
        return store.save(book, key, revision, photos)

    @app.get("/api/books/{key}/photos/{photo}")
    def image(key: str, photo: str, thumb: bool = False):
        return Response(
            store.image(key, photo, thumb),
            media_type="image/jpeg" if thumb else "image/png",
        )

    @app.get("/api/books/{key}/preview/{page_id}")
    def preview(key: str, page_id: str, revision: int, processed: bool = True):
        book, working, thumbnails, _ = store.snapshot(key, revision, page_id=page_id)
        page = next(p for p in book.pages if p.id == page_id)
        markers = palette(book, thumbnails)
        result = convert(page, book, markers, working[page.photo])
        source = None
        if page.edit.background and page.edit.subject:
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

    @app.get("/api/books/{key}/preflight")
    def preflight(key: str, revision: int):
        book, _, thumbs, _ = store.snapshot(key, revision, preflight=True)
        count = len(palette(book, thumbs))
        area = sheet(book.print)
        cells = [grid(page, book.print, count) for page in book.pages]
        if not cells:
            raise ValueError("Add at least one photo.")
        return {
            "width": area.width / 72,
            "height": area.height / 72,
            "minimum_font": min(g.font for g in cells),
            "too_small": [i for i, g in enumerate(cells, 1) if g.font < 4],
            "minimum_gap": min(g.pitch - g.diameter - book.print.outline for g in cells)
            * 25.4
            / 72,
        }

    @app.get("/api/books/{key}/export/{kind}")
    def export(key: str, kind: str, revision: int):
        if kind not in ("archive", "covers", "interior", "combined"):
            raise Missing
        book, photos, thumbs, originals = store.snapshot(
            key,
            revision,
            covers=kind == "covers",
            archive=kind == "archive",
            combined=kind == "combined",
        )
        if kind == "archive":
            return Response(pack(book, originals), media_type="application/zip")
        markers = palette(book, thumbs)
        return Response(
            build_pdf(
                book.model_copy(update={"markers": markers}),
                photos,
                kind == "covers",
                originals=originals,
                combined=kind == "combined",
            ),
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="dotbook-{kind}.pdf"'},
        )

    static = Path(__file__).resolve().parent.parent / "frontend" / "dist"
    if static.is_dir():
        app.mount("/", StaticFiles(directory=static, html=True))
    return app
