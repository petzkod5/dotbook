import type { Book, Project } from "./model";

const DB_NAME = "dotbook-studio";
const DB_VERSION = 1;
const BOOKS_STORE = "books";
const PHOTOS_STORE = "photos";
const BY_BOOK_INDEX = "by_book";

export interface StoredPhoto {
  original: Blob;
  working: Blob;
  thumb: Blob;
}

export interface BookRecord {
  id: string;
  revision: number;
  updatedAt: number;
  book: Book;
}

interface PhotoRecord extends StoredPhoto {
  key: string;
  bookId: string;
  photoId: string;
}

function photoKey(bookId: string, photoId: string): string {
  return `${bookId}/${photoId}`;
}

function settle<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("Browser storage request failed."));
    };
  });
}

function finish(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(tx.error ?? new Error("Browser storage transaction failed."));
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error("Browser storage transaction aborted."));
    };
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BOOKS_STORE)) {
        db.createObjectStore(BOOKS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
        const photos = db.createObjectStore(PHOTOS_STORE, { keyPath: "key" });
        photos.createIndex(BY_BOOK_INDEX, "bookId", { unique: false });
      }
    };
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("Could not open browser storage."));
    };
  });
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDb();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

export function dbListBooks(): Promise<BookRecord[]> {
  return withDb(async (db) => {
    const tx = db.transaction(BOOKS_STORE, "readonly");
    const rows = (await settle(
      tx.objectStore(BOOKS_STORE).getAll(),
    )) as BookRecord[];
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

export function dbGetBook(id: string): Promise<BookRecord | undefined> {
  return withDb(async (db) => {
    const tx = db.transaction(BOOKS_STORE, "readonly");
    return (await settle(tx.objectStore(BOOKS_STORE).get(id))) as
      BookRecord | undefined;
  });
}

export function dbPutBook(
  record: BookRecord,
  photos: Record<string, StoredPhoto> = {},
): Promise<Project> {
  return withDb(async (db) => {
    const tx = db.transaction([BOOKS_STORE, PHOTOS_STORE], "readwrite");
    tx.objectStore(BOOKS_STORE).put(record);
    const store = tx.objectStore(PHOTOS_STORE);
    for (const [photoId, blobs] of Object.entries(photos)) {
      const entry: PhotoRecord = {
        key: photoKey(record.id, photoId),
        bookId: record.id,
        photoId,
        ...blobs,
      };
      store.put(entry);
    }
    await finish(tx);
    return { id: record.id, revision: record.revision, book: record.book };
  });
}

export function dbLoadPhotos(
  bookId: string,
): Promise<Record<string, StoredPhoto>> {
  return withDb(async (db) => {
    const tx = db.transaction(PHOTOS_STORE, "readonly");
    const index = tx.objectStore(PHOTOS_STORE).index(BY_BOOK_INDEX);
    const rows = (await settle(index.getAll(bookId))) as PhotoRecord[];
    const result: Record<string, StoredPhoto> = {};
    for (const row of rows) {
      result[row.photoId] = {
        original: row.original,
        working: row.working,
        thumb: row.thumb,
      };
    }
    return result;
  });
}

export function dbDeleteBook(bookId: string): Promise<void> {
  return withDb(async (db) => {
    const tx = db.transaction([BOOKS_STORE, PHOTOS_STORE], "readwrite");
    const done = finish(tx);
    tx.objectStore(BOOKS_STORE).delete(bookId);
    const store = tx.objectStore(PHOTOS_STORE);
    const keys = await settle(store.index(BY_BOOK_INDEX).getAllKeys(bookId));
    for (const key of keys) {
      store.delete(key);
    }
    await done;
  });
}
