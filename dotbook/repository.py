import sqlite3
from contextlib import contextmanager
from pathlib import Path
from time import time_ns

from .imaging import decode
from .models import Book, new_id


class Conflict(Exception):
    pass


class Missing(Exception):
    pass


MAX_BOOK = 500 * 1024**2


class Repository:
    def __init__(self, root: Path):
        root.mkdir(exist_ok=True, parents=True)
        self.path = root / "studio.sqlite3"
        with self.transaction() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS books(
                  id TEXT PRIMARY KEY, manifest TEXT NOT NULL, revision INTEGER NOT NULL, modified INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS photos(
                  book TEXT REFERENCES books(id) ON DELETE CASCADE, id TEXT NOT NULL,
                  original BLOB NOT NULL, working BLOB NOT NULL, thumb BLOB NOT NULL,
                  PRIMARY KEY(book,id)
                );
                CREATE INDEX IF NOT EXISTS photos_book_id_thumb ON photos(book, id, thumb);
            """)

    @contextmanager
    def transaction(self):
        db = sqlite3.connect(self.path, timeout=15)
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                db.execute("BEGIN")
                yield db
        finally:
            db.close()

    def listing(self):
        with self.transaction() as db:
            return [
                {"id": i, "title": Book.model_validate_json(data).title}
                for i, data in db.execute(
                    "SELECT id, manifest FROM books ORDER BY modified DESC"
                )
            ]

    @staticmethod
    def _read(db: sqlite3.Connection, key: str, revision: int | None):
        row = db.execute("SELECT manifest, revision FROM books WHERE id=?", (key,)).fetchone()
        if not row:
            raise Missing
        if revision is not None and row[1] != revision:
            raise Conflict
        return Book.model_validate_json(row[0]), row[1]

    def get(self, key: str, revision: int | None = None):
        with self.transaction() as db:
            return self._read(db, key, revision)

    def snapshot(
        self,
        key: str,
        revision: int,
        *,
        page_id: str | None = None,
        covers: bool = False,
        archive: bool = False,
        preflight: bool = False,
        combined: bool = False,
    ):
        """Load the manifest and its render inputs from one consistent read."""
        with self.transaction() as db:
            book, _ = self._read(db, key, revision)
            if archive:
                originals = dict(
                    db.execute("SELECT id,original FROM photos WHERE book=?", (key,))
                )
                return book, {}, {}, originals
            pages = [] if preflight else book.pages
            if page_id:
                pages = [p for p in pages if p.id == page_id]
                if not pages:
                    raise Missing
            elif covers:
                pages = pages[:1] + pages[-1:]
            needed = {p.photo for p in pages}
            working = {
                pid: db.execute(
                    "SELECT working FROM photos WHERE book=? AND id=?", (key, pid)
                ).fetchone()[0]
                for pid in needed
            }
            thumbs = (
                {}
                if book.markers
                else dict(db.execute("SELECT id,thumb FROM photos WHERE book=?", (key,)))
            )
            originals = {}
            if covers or combined:
                originals = dict(
                    db.execute(
                        "SELECT id,original FROM photos WHERE book=? AND id IN (?,?)",
                        (key, book.print.front_photo, book.print.back_photo),
                    )
                )
            return book, working, thumbs, originals

    def image(self, key: str, photo: str, thumb: bool):
        with self.transaction() as db:
            # SQLite otherwise prefers the unique key and traverses both large
            # photo BLOBs to reach a single thumbnail.
            row = db.execute(
                "SELECT thumb FROM photos INDEXED BY photos_book_id_thumb WHERE book=? AND id=?"
                if thumb
                else "SELECT working FROM photos WHERE book=? AND id=?",
                (key, photo),
            ).fetchone()
            if not row:
                raise Missing
            return row[0]

    def save(
        self,
        book: Book,
        key: str | None = None,
        revision: int = 0,
        uploads: dict[str, bytes] | None = None,
    ):
        if len(book.pages) > 100:
            raise ValueError("A book supports up to 100 pages.")
        records = [(pid, blob, *decode(blob)) for pid, blob in (uploads or {}).items()]
        with self.transaction() as db:
            if key is None:
                key = new_id()
                db.execute(
                    "INSERT INTO books VALUES(?,?,?,?)",
                    (key, book.model_dump_json(), 1, time_ns()),
                )
            elif not db.execute(
                "UPDATE books SET manifest=?,revision=revision+1,modified=? WHERE id=? AND revision=?",
                (book.model_dump_json(), time_ns(), key, revision),
            ).rowcount:
                raise Conflict
            db.executemany(
                "INSERT INTO photos VALUES(?,?,?,?,?)", [(key, *rec) for rec in records]
            )
            sizes = dict(
                db.execute("SELECT id,length(original) FROM photos WHERE book=?", (key,))
            )
            if not book.photos <= sizes.keys():
                raise ValueError("A page references a missing photo.")
            if sum(sizes[i] for i in book.photos) > MAX_BOOK:
                raise ValueError("Source photos exceed 500 MiB per book.")
            db.executemany(
                "DELETE FROM photos WHERE book=? AND id=?",
                [(key, i) for i in sizes.keys() - book.photos],
            )
        return {"id": key, "revision": revision + 1, "book": book}

    def delete(self, key: str, revision: int):
        with self.transaction() as db:
            if not db.execute(
                "DELETE FROM books WHERE id=? AND revision=?", (key, revision)
            ).rowcount:
                raise Conflict
