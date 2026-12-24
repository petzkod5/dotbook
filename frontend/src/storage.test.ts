// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { packArchive, unpackArchive } from "./archive";
import {
  dbDeleteBook,
  dbGetBook,
  dbListBooks,
  dbLoadPhotos,
  dbPutBook,
  type StoredPhoto,
} from "./idb";
import { type Book, defaultBook, newId } from "./model";
import { exportArchive, saveProject } from "./storage";

interface FakeStore {
  keyPath: string;
  indexKey?: string;
  rows: Map<string, Record<string, unknown>>;
}

function makeRequest<T>(value: T): IDBRequest<T> {
  const req = {
    result: value,
    error: null,
    onsuccess: null as ((this: IDBRequest<T>, ev: Event) => unknown) | null,
    onerror: null as ((this: IDBRequest<T>, ev: Event) => unknown) | null,
  };
  queueMicrotask(() => {
    req.onsuccess?.call(req as unknown as IDBRequest<T>, new Event("success"));
  });
  return req as unknown as IDBRequest<T>;
}

function createFakeIndexedDb(): IDBFactory {
  const stores = new Map<string, FakeStore>();

  function storeHandle(store: FakeStore) {
    return {
      put(value: Record<string, unknown>) {
        const key = String(value[store.keyPath]);
        store.rows.set(key, value);
        return makeRequest(key);
      },
      get(key: string) {
        return makeRequest(store.rows.get(key));
      },
      getAll() {
        return makeRequest(Array.from(store.rows.values()));
      },
      delete(key: string) {
        store.rows.delete(key);
        return makeRequest(undefined);
      },
      createIndex(_name: string, keyPath: string) {
        store.indexKey = keyPath;
        return {};
      },
      index(_name: string) {
        const idxKey = store.indexKey ?? "";
        return {
          getAll(match: string) {
            return makeRequest(
              Array.from(store.rows.values()).filter(
                (r) => r[idxKey] === match,
              ),
            );
          },
          getAllKeys(match: string) {
            return makeRequest(
              Array.from(store.rows.entries())
                .filter(([, r]) => r[idxKey] === match)
                .map(([k]) => k),
            );
          },
        };
      },
    };
  }

  const db = {
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore(name: string, opts: { keyPath: string }) {
      const store: FakeStore = { keyPath: opts.keyPath, rows: new Map() };
      stores.set(name, store);
      return storeHandle(store);
    },
    transaction(_names: string | string[]) {
      const tx = {
        oncomplete: null as
          ((this: IDBTransaction, ev: Event) => unknown) | null,
        onerror: null as ((this: IDBTransaction, ev: Event) => unknown) | null,
        onabort: null as ((this: IDBTransaction, ev: Event) => unknown) | null,
        error: null,
        objectStore(name: string) {
          const store = stores.get(name);
          if (!store) {
            throw new Error(`Missing store ${name}`);
          }
          return storeHandle(store);
        },
      };
      setTimeout(() => {
        tx.oncomplete?.call(
          tx as unknown as IDBTransaction,
          new Event("complete"),
        );
      }, 0);
      return tx;
    },
    close() {
      // no-op
    },
  };

  return {
    open() {
      const req = {
        result: db,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
      };
      queueMicrotask(() => {
        if (stores.size === 0) {
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  } as unknown as IDBFactory;
}

function sampleBook(): { book: Book; photoId: string; photo: StoredPhoto } {
  const book = defaultBook("Mountain Trip");
  const photoId = newId();
  book.pages = [
    {
      id: newId(),
      photo: photoId,
      name: "Ridge",
      edit: structuredClone(book.defaults),
      legend: true,
    },
  ];
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  return {
    book,
    photoId,
    photo: {
      original: new Blob([bytes], { type: "image/png" }),
      working: new Blob([new Uint8Array([10, 20, 30])], { type: "image/jpeg" }),
      thumb: new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }),
    },
  };
}

describe("client-side archive and IndexedDB storage", () => {
  const originalIndexedDb = globalThis.indexedDB;

  beforeEach(() => {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: createFakeIndexedDb(),
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: originalIndexedDb,
    });
  });

  it("round-trips uploaded cover images that no page references", async () => {
    const { book, photoId, photo } = sampleBook();
    const front = newId();
    const back = newId();
    book.print.front_photo = front;
    book.print.back_photo = back;
    const cover = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9])], {
      type: "image/png",
    });
    const archive = await packArchive(book, {
      [photoId]: photo.original,
      [front]: cover,
      [back]: photo.original,
    });
    const unpacked = await unpackArchive(archive);
    expect(unpacked.book.print.front_photo).toBe(front);
    expect(Object.keys(unpacked.originals).sort()).toEqual(
      [photoId, front, back].sort(),
    );
    expect(
      Array.from(
        new Uint8Array(
          (await unpacked.originals[front]?.arrayBuffer()) ??
            new ArrayBuffer(0),
        ),
      ),
    ).toEqual([0x89, 0x50, 0x4e, 0x47, 9, 9]);
  });

  it("round-trips a .dotbook archive with exact photo bytes and rejects corruption", async () => {
    const { book, photoId, photo } = sampleBook();
    const archive = await packArchive(book, { [photoId]: photo.original });
    const unpacked = await unpackArchive(archive);

    expect(unpacked.book).toEqual(book);
    const outBytes = new Uint8Array(
      await (unpacked.originals[photoId]?.arrayBuffer() ??
        Promise.resolve(new ArrayBuffer(0))),
    );
    const inBytes = new Uint8Array(await photo.original.arrayBuffer());
    expect(Array.from(outBytes)).toEqual(Array.from(inBytes));

    const tampered = new Uint8Array(await archive.arrayBuffer());
    const mid = Math.floor(tampered.byteLength / 2);
    tampered[mid] = (tampered[mid] ?? 0) ^ 0xff;
    await expect(unpackArchive(new Blob([tampered]))).rejects.toThrow(
      /complete .dotbook archive/,
    );
  });

  it("persists, updates, exports, and deletes books and photos in IndexedDB", async () => {
    const { book, photoId, photo } = sampleBook();
    const bookId = newId();

    const created = await dbPutBook(
      { id: bookId, revision: 1, updatedAt: 100, book },
      { [photoId]: photo },
    );
    expect(created).toEqual({ id: bookId, revision: 1, book });

    const listed = await dbListBooks();
    expect(listed.map((r) => r.id)).toEqual([bookId]);

    const loadedPhotos = await dbLoadPhotos(bookId);
    expect(Object.keys(loadedPhotos)).toEqual([photoId]);

    const renamed: Book = { ...book, title: "Updated Trip" };
    const saved = await saveProject(bookId, renamed, 1);
    expect(saved.revision).toBe(2);
    expect(saved.book.title).toBe("Updated Trip");

    await expect(saveProject(bookId, renamed, 1)).rejects.toThrow(
      /another tab/,
    );

    const exported = await exportArchive(bookId, renamed);
    const unpacked = await unpackArchive(exported);
    expect(unpacked.book.title).toBe("Updated Trip");
    expect(Object.keys(unpacked.originals)).toEqual([photoId]);

    await dbDeleteBook(bookId);
    expect(await dbGetBook(bookId)).toBeUndefined();
    expect(await dbLoadPhotos(bookId)).toEqual({});
  });

  it("keeps a page's max markers and loads older pages without it", async () => {
    const { book, photoId, photo } = sampleBook();
    const [first] = book.pages;
    if (!first) {
      throw new Error("Sample book has no page.");
    }
    book.pages = [
      { ...first, max_markers: 6 },
      { ...first, id: newId() },
    ];
    const archive = await packArchive(book, { [photoId]: photo.original });
    const unpacked = await unpackArchive(archive);
    expect(unpacked.book.pages[0]?.max_markers).toBe(6);
    expect(unpacked.book.pages[1]?.max_markers ?? 0).toBe(0);
  });
});
