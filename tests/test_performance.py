"""An opt-in, repeatable book workload. Print timing separately from correctness."""

import os
from time import perf_counter

import pymupdf
import pytest
from PIL import Image

from dotbook.document import build_pdf
from dotbook.imaging import encode
from dotbook.models import Book, Page, Print, new_id


@pytest.mark.skipif(
    not os.getenv("DOTBOOK_BENCH", ""), reason="Set DOTBOOK_BENCH=1 to benchmark"
)
def test_large_book() -> None:
    source = Image.linear_gradient("L").convert("RGB").resize((520, 740))
    photos = {new_id(): encode(source.rotate(i * 7)) for i in range(50)}
    book = Book(pages=[Page(photo=k, name="Gradient") for k in photos], print=Print(answers=4))
    start = perf_counter()
    data = build_pdf(book, photos)
    duration = perf_counter() - start
    print(f"50 puzzles + 13 answers in {duration:.2f}s, {len(data) / 1024**2:.2f} MiB")
    with pymupdf.open(stream=data, filetype="pdf") as pdf:
        assert len(pdf) == 63
        assert "MYSTERY   /   50" in pdf[49].get_text()
        assert "Key 50" in pdf[62].get_text()
