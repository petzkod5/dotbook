/**
 * Client-side ZIP_STORED .dotbook archive packer and unpacker.
 * Format matches dotbook/archive.py byte for byte: book.json + photos/<id>,
 * uncompressed (method 0), fixed DOS date 1980-01-01 00:00:00.
 */

import { type Book, MAX_BOOK, MAX_BYTES, MAX_PAGES } from "./model";

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const DOS_DATE_1980 = 0x0021;
const PHOTO_ID = /^[a-f0-9]{32}$/;
/** Page photos plus uploaded cover images, which no page references. */
export function bookPhotoIds(book: Pick<Book, "pages" | "print">): string[] {
  const covers = [book.print.front_photo, book.print.back_photo].filter(
    (id): id is string => typeof id === "string",
  );
  return Array.from(new Set([...book.pages.map((p) => p.photo), ...covers]));
}

const ARCHIVE_ERROR =
  "Use a complete .dotbook archive from this version of Studio.";

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

interface ZipRecord {
  nameBytes: Uint8Array;
  data: Uint8Array;
  crc: number;
  offset: number;
}

export async function packArchive(
  book: Book,
  originals: Record<string, Blob>,
): Promise<Blob> {
  const uniquePhotos = bookPhotoIds(book).sort();
  const entries: { name: string; data: Uint8Array }[] = [
    {
      name: "book.json",
      data: encoder.encode(JSON.stringify({ ...book, version: 1 })),
    },
  ];
  for (const id of uniquePhotos) {
    const blob = originals[id];
    if (!blob) {
      throw new Error("Missing original photograph for archive export.");
    }
    entries.push({
      name: `photos/${id}`,
      data: new Uint8Array(await blob.arrayBuffer()),
    });
  }

  const records: ZipRecord[] = [];
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.byteLength;
    const header = new Uint8Array(30 + nameBytes.byteLength);
    const view = new DataView(header.buffer);
    view.setUint32(0, LOCAL_SIG, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, DOS_DATE_1980, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.byteLength, true);
    view.setUint16(28, 0, true);
    header.set(nameBytes, 30);

    records.push({ nameBytes, data: entry.data, crc, offset });
    const dataCopy = new Uint8Array(size);
    dataCopy.set(entry.data);
    parts.push(header, dataCopy);
    offset += header.byteLength + size;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const rec of records) {
    const size = rec.data.byteLength;
    const header = new Uint8Array(46 + rec.nameBytes.byteLength);
    const view = new DataView(header.buffer);
    view.setUint32(0, CENTRAL_SIG, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 20, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint16(14, DOS_DATE_1980, true);
    view.setUint32(16, rec.crc, true);
    view.setUint32(20, size, true);
    view.setUint32(24, size, true);
    view.setUint16(28, rec.nameBytes.byteLength, true);
    view.setUint16(30, 0, true);
    view.setUint16(32, 0, true);
    view.setUint16(34, 0, true);
    view.setUint16(36, 0, true);
    view.setUint32(38, 0, true);
    view.setUint32(42, rec.offset, true);
    header.set(rec.nameBytes, 46);
    parts.push(header);
    cdSize += header.byteLength;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, EOCD_SIG, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, records.length, true);
  eocdView.setUint16(10, records.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, cdStart, true);
  eocdView.setUint16(20, 0, true);
  parts.push(eocd);

  return new Blob(parts, { type: "application/zip" });
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  const minPos = Math.max(0, bytes.byteLength - 65557);
  for (let pos = bytes.byteLength - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) === EOCD_SIG) {
      return pos;
    }
  }
  throw new Error(ARCHIVE_ERROR);
}

function isValidBook(value: unknown): value is Book {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<Book>;
  return (
    candidate.version === 1 &&
    typeof candidate.title === "string" &&
    candidate.title.trim().length > 0 &&
    Array.isArray(candidate.pages) &&
    candidate.pages.length <= MAX_PAGES &&
    candidate.pages.every(
      (p) =>
        typeof p === "object" &&
        typeof p.id === "string" &&
        PHOTO_ID.test(p.id) &&
        typeof p.photo === "string" &&
        PHOTO_ID.test(p.photo),
    )
  );
}

export async function unpackArchive(
  blob: Blob,
): Promise<{ book: Book; originals: Record<string, Blob> }> {
  if (blob.size > MAX_BOOK + 2 * 1024 * 1024) {
    throw new Error("Archive is too large.");
  }
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.byteLength < 22) {
    throw new Error(ARCHIVE_ERROR);
  }
  const eocdPos = findEocd(bytes, view);
  const entryCount = view.getUint16(eocdPos + 10, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  if (entryCount > MAX_PAGES + 3 || cdOffset >= bytes.byteLength) {
    throw new Error(ARCHIVE_ERROR);
  }

  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  let totalSize = 0;
  let pos = cdOffset;

  for (let i = 0; i < entryCount; i++) {
    if (
      pos + 46 > bytes.byteLength ||
      view.getUint32(pos, true) !== CENTRAL_SIG
    ) {
      throw new Error(ARCHIVE_ERROR);
    }
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const expectedCrc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);

    if (
      method !== 0 ||
      (flags & 1) !== 0 ||
      compSize !== uncompSize ||
      uncompSize > MAX_BYTES
    ) {
      throw new Error(ARCHIVE_ERROR);
    }
    totalSize += uncompSize;
    if (totalSize > MAX_BOOK + 1024 * 1024) {
      throw new Error(ARCHIVE_ERROR);
    }

    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (
      localOffset + 30 > bytes.byteLength ||
      view.getUint32(localOffset, true) !== LOCAL_SIG
    ) {
      throw new Error(ARCHIVE_ERROR);
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + uncompSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(ARCHIVE_ERROR);
    }
    const slice = bytes.slice(dataStart, dataEnd);
    if (crc32(slice) !== expectedCrc) {
      throw new Error(ARCHIVE_ERROR);
    }
    files.set(name, slice);
  }

  const manifestBytes = files.get("book.json");
  if (!manifestBytes || manifestBytes.byteLength > 1024 * 1024) {
    throw new Error(ARCHIVE_ERROR);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(manifestBytes));
  } catch {
    throw new Error(ARCHIVE_ERROR);
  }
  if (!isValidBook(parsed)) {
    throw new Error(ARCHIVE_ERROR);
  }
  const uniquePhotos = bookPhotoIds(parsed);
  if (files.size !== uniquePhotos.length + 1) {
    throw new Error(ARCHIVE_ERROR);
  }
  const originals: Record<string, Blob> = {};
  for (const id of uniquePhotos) {
    const raw = files.get(`photos/${id}`);
    if (!raw) {
      throw new Error(ARCHIVE_ERROR);
    }
    originals[id] = new Blob([raw]);
  }
  return { book: parsed, originals };
}
