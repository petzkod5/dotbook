import { bookPhotoIds, packArchive, unpackArchive } from "./archive";
import {
  dbDeleteBook,
  dbGetBook,
  dbListBooks,
  dbLoadPhotos,
  dbPutBook,
  type StoredPhoto,
} from "./idb";
import {
  api,
  type Book,
  defaultBook,
  MAX_BOOK,
  MAX_BYTES,
  MAX_PAGES,
  newId,
  type Page,
  type Preflight,
  type Preview,
  type Project,
  request,
} from "./model";
import { photoUpload } from "./upload";

export type ExportKind = "interior" | "covers" | "combined";
export type ProjectEntry = Pick<Project, "id"> & { title: string };

interface DecodedPhoto {
  working: string;
  thumb: string;
}

interface DecodeResponse {
  photos: DecodedPhoto[];
}

interface ExampleManifest {
  title: string;
  photos: { name: string; url: string }[];
}

function fromBase64(data: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: "image/jpeg" });
}

function stripExtension(filename: string): string {
  const base = filename.replace(/\.[^./\\]+$/, "").trim();
  return (base || "Photo").slice(0, 100);
}

async function decodeBlobs(blobs: Blob[]): Promise<StoredPhoto[]> {
  if (blobs.length === 0) {
    return [];
  }
  const form = new FormData();
  for (const [index, blob] of blobs.entries()) {
    form.append("files", await photoUpload(blob), `photo-${index}`);
  }
  const { photos } = await api<DecodeResponse>("decode", {
    method: "POST",
    body: form,
  });
  if (photos.length !== blobs.length) {
    throw new Error("Photo decoding returned an unexpected count.");
  }
  return blobs.map((original, i) => {
    const decoded = photos[i];
    if (!decoded) {
      throw new Error("Photo decoding returned an incomplete response.");
    }
    return {
      original,
      working: fromBase64(decoded.working),
      thumb: fromBase64(decoded.thumb),
    };
  });
}

export async function listProjects(): Promise<ProjectEntry[]> {
  const records = await dbListBooks();
  return records.map((r) => ({ id: r.id, title: r.book.title }));
}

export async function openProject(id: string): Promise<Project> {
  const record = await dbGetBook(id);
  if (!record) {
    throw new Error("Book not found in browser storage.");
  }
  return { id: record.id, revision: record.revision, book: record.book };
}

export async function saveProject(
  bookId: string,
  book: Book,
  expectedRevision: number,
): Promise<Project> {
  const existing = await dbGetBook(bookId);
  if (!existing) {
    throw new Error("Book not found in browser storage.");
  }
  if (existing.revision !== expectedRevision) {
    throw new Error("Book changed in another tab. Reload to continue.");
  }
  return dbPutBook({
    id: bookId,
    revision: existing.revision + 1,
    updatedAt: Date.now(),
    book,
  });
}

export function deleteProject(bookId: string): Promise<void> {
  return dbDeleteBook(bookId);
}

export function loadBookPhotos(
  bookId: string,
): Promise<Record<string, StoredPhoto>> {
  return dbLoadPhotos(bookId);
}

export async function createProject(example = false): Promise<Project> {
  const id = newId();
  if (!example) {
    return dbPutBook({
      id,
      revision: 1,
      updatedAt: Date.now(),
      book: defaultBook(),
    });
  }
  const manifest = await api<ExampleManifest>("examples");
  const blobs = await Promise.all(
    manifest.photos.map(async (item) => {
      const path = item.url.replace(/^\/api\//, "");
      return (await request(path)).blob();
    }),
  );
  const decoded = await decodeBlobs(blobs);
  const book = defaultBook(manifest.title);
  const photos: Record<string, StoredPhoto> = {};
  const pages: Page[] = manifest.photos.map((item, i) => {
    const photoId = newId();
    const stored = decoded[i];
    if (!stored) {
      throw new Error("Missing decoded example photo.");
    }
    photos[photoId] = stored;
    return {
      id: newId(),
      photo: photoId,
      name: item.name,
      edit: structuredClone(book.defaults),
      legend: true,
    };
  });
  return dbPutBook(
    {
      id,
      revision: 1,
      updatedAt: Date.now(),
      book: { ...book, pages },
    },
    photos,
  );
}

export async function addPhotos(
  bookId: string,
  book: Book,
  expectedRevision: number,
  files: File[],
): Promise<Project> {
  if (files.length === 0) {
    throw new Error("Select at least one photo.");
  }
  if (book.pages.length + files.length > MAX_PAGES) {
    throw new Error("Use up to 100 pages per book.");
  }
  let total = 0;
  for (const file of files) {
    if (file.size > MAX_BYTES) {
      throw new Error("Photo exceeds 25 MiB.");
    }
    total += file.size;
  }
  if (total > MAX_BOOK) {
    throw new Error("Use up to 500 MiB per book.");
  }
  const existing = await dbGetBook(bookId);
  if (existing?.revision !== expectedRevision) {
    throw new Error("Book changed in another tab. Reload to continue.");
  }
  const decoded = await decodeBlobs(files);
  const stored: Record<string, StoredPhoto> = {};
  const added: Page[] = files.map((file, i) => {
    const photoId = newId();
    const photo = decoded[i];
    if (!photo) {
      throw new Error("Missing decoded photo.");
    }
    stored[photoId] = photo;
    return {
      id: newId(),
      photo: photoId,
      name: stripExtension(file.name),
      edit: structuredClone(book.defaults),
      legend: true,
    };
  });
  return dbPutBook(
    {
      id: bookId,
      revision: existing.revision + 1,
      updatedAt: Date.now(),
      book: { ...book, pages: [...book.pages, ...added] },
    },
    stored,
  );
}

export async function setCoverPhoto(
  bookId: string,
  book: Book,
  expectedRevision: number,
  key: "front_photo" | "back_photo",
  file: File,
): Promise<Project> {
  if (file.size > MAX_BYTES) {
    throw new Error("Photo exceeds 25 MiB.");
  }
  const existing = await dbGetBook(bookId);
  if (existing?.revision !== expectedRevision) {
    throw new Error("Book changed in another tab. Reload to continue.");
  }
  const [photo] = await decodeBlobs([file]);
  if (!photo) {
    throw new Error("Photo decoding returned an incomplete response.");
  }
  const photoId = newId();
  return dbPutBook(
    {
      id: bookId,
      revision: existing.revision + 1,
      updatedAt: Date.now(),
      book: { ...book, print: { ...book.print, [key]: photoId } },
    },
    { [photoId]: photo },
  );
}

export async function exportArchive(bookId: string, book: Book): Promise<Blob> {
  const stored = await dbLoadPhotos(bookId);
  const originals: Record<string, Blob> = {};
  for (const id of bookPhotoIds(book)) {
    const photo = stored[id];
    if (!photo) {
      throw new Error("Missing original photograph for archive export.");
    }
    originals[id] = photo.original;
  }
  return packArchive(book, originals);
}

export async function importArchive(file: Blob): Promise<Project> {
  const { book, originals } = await unpackArchive(file);
  const ids = Object.keys(originals).sort();
  const blobs = ids.map((id) => {
    const blob = originals[id];
    if (!blob) {
      throw new Error("Missing photograph in archive.");
    }
    return blob;
  });
  const decoded = await decodeBlobs(blobs);
  const photos: Record<string, StoredPhoto> = {};
  for (const [i, id] of ids.entries()) {
    const photo = decoded[i];
    if (!photo) {
      throw new Error("Missing decoded photograph.");
    }
    photos[id] = photo;
  }
  return dbPutBook(
    {
      id: newId(),
      revision: 1,
      updatedAt: Date.now(),
      book,
    },
    photos,
  );
}

function appendThumbs(
  form: FormData,
  book: Book,
  photos: Record<string, StoredPhoto>,
): void {
  if (book.markers.length > 0) {
    return;
  }
  for (const id of new Set(book.pages.map((p) => p.photo))) {
    const photo = photos[id];
    if (!photo) {
      throw new Error("Missing photo thumbnail for palette.");
    }
    form.append("thumbs", photo.thumb, id);
  }
}

export async function requestPreview(
  bookId: string,
  book: Book,
  pageId: string,
  processed: boolean,
  signal?: AbortSignal,
): Promise<Preview> {
  const page = book.pages.find((p) => p.id === pageId);
  if (!page) {
    throw new Error("Page not found.");
  }
  const photos = await dbLoadPhotos(bookId);
  const current = photos[page.photo];
  if (!current) {
    throw new Error("Photo not found in browser storage.");
  }
  const form = new FormData();
  form.append("book", JSON.stringify(book));
  form.append("page_id", pageId);
  form.append("processed", String(processed));
  form.append("working", current.working, page.photo);
  appendThumbs(form, book, photos);
  return api<Preview>("preview", {
    method: "POST",
    body: form,
    signal: signal ?? null,
  });
}

export async function requestPreflight(
  bookId: string,
  book: Book,
  signal?: AbortSignal,
): Promise<Preflight> {
  const photos = await dbLoadPhotos(bookId);
  const form = new FormData();
  form.append("book", JSON.stringify(book));
  appendThumbs(form, book, photos);
  return api<Preflight>("preflight", {
    method: "POST",
    body: form,
    signal: signal ?? null,
  });
}

export async function requestExport(
  bookId: string,
  book: Book,
  kind: ExportKind,
): Promise<Blob> {
  const photos = await dbLoadPhotos(bookId);
  const form = new FormData();
  form.append("book", JSON.stringify(book));
  const neededPages =
    kind === "covers"
      ? [...book.pages.slice(0, 1), ...book.pages.slice(-1)]
      : book.pages;
  for (const id of new Set(neededPages.map((p) => p.photo))) {
    const photo = photos[id];
    if (!photo) {
      throw new Error("Missing processed photo for export.");
    }
    form.append("working", photo.working, id);
  }
  appendThumbs(form, book, photos);
  if (kind !== "interior") {
    const coverIds = [book.print.front_photo, book.print.back_photo].filter(
      (id): id is string => id !== null,
    );
    for (const id of new Set(coverIds)) {
      const photo = photos[id];
      if (photo) {
        form.append(
          "originals",
          await photoUpload(photo.original, book.print),
          id,
        );
      }
    }
  }
  const response = await request(`export/${kind}`, {
    method: "POST",
    body: form,
  });
  return response.blob();
}
