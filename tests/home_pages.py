"""Write the home page mosaics with the real converter, so the hero shows a genuine book.

Run `uv run --locked python -m tests.home_pages` after changing the examples or conversion.
"""

import json
from pathlib import Path

from dotbook.api import EXAMPLES
from dotbook.imaging import convert, decode, palette
from dotbook.models import Book, Edit, Page, new_id

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "frontend" / "src" / "home" / "art.json"
COLUMNS = 40
# One hex digit stores one marker index.
COLORS = 14


def build() -> dict[str, object]:
    ids = [new_id() for _ in EXAMPLES]
    files = [ROOT / "dotbook" / "examples" / f"{name}.png" for name in EXAMPLES]
    photos = {i: decode(file.read_bytes()) for i, file in zip(ids, files, strict=True)}
    pages = [
        Page(photo=i, name=name, edit=Edit(columns=COLUMNS))
        for i, name in zip(ids, EXAMPLES, strict=True)
    ]
    book = Book(title="Wild Escapes", colors=COLORS, pages=pages)
    markers = palette(book, {i: thumb for i, (_, thumb) in photos.items()})
    mosaics = [convert(page, book, markers, photos[page.photo][0]) for page in pages]
    return {
        "cols": mosaics[0].grid.cols,
        "rows": mosaics[0].grid.rows,
        "markers": [m.hex for m in markers],
        "pages": [
            {
                "name": page.name,
                "cells": "".join(f"{v:x}" for v in mosaic.indices.flat),
            }
            for page, mosaic in zip(pages, mosaics, strict=True)
        ],
    }


if __name__ == "__main__":
    OUTPUT.write_text(json.dumps(build(), indent=2) + "\n")
