from io import BytesIO
from zipfile import ZIP_STORED, BadZipFile, ZipFile, ZipInfo

from .imaging import MAX_BYTES
from .models import Book
from .repository import MAX_BOOK


def pack(book: Book, originals: dict[str, bytes]) -> bytes:
    output = BytesIO()
    with ZipFile(output, "w") as z:
        z.writestr(ZipInfo("book.json"), book.model_dump_json())
        for photo in sorted(book.photos):
            z.writestr(ZipInfo("photos/" + photo), originals[photo])
    return output.getvalue()


def unpack(data: bytes) -> tuple[Book, dict[str, bytes]]:
    try:
        with ZipFile(BytesIO(data)) as z:
            entries = z.infolist()
            if (
                len(entries) > 101
                or any(
                    i.compress_type != ZIP_STORED or i.file_size > MAX_BYTES or i.flag_bits & 1
                    for i in entries
                )
                or sum(i.file_size for i in entries) > MAX_BOOK + 1024**2
                or z.getinfo("book.json").file_size > 1024**2
            ):
                raise ValueError("Unexpected archive size or encoding.")
            book = Book.model_validate_json(z.read("book.json"))
            if len(entries) != len(book.photos) + 1:
                raise ValueError("Unexpected archive contents.")
            return book, {p: z.read("photos/" + p) for p in book.photos}
    except (BadZipFile, KeyError, RuntimeError, ValueError) as err:
        raise ValueError(
            "Use a complete .dotbook archive from this version of Studio."
        ) from err
