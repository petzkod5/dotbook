import { useEffect, useRef, useState } from "react";

import {
  api,
  type Book,
  message,
  type Page,
  type Preview,
  type Project,
} from "./model";

export interface BookSession {
  book: Book;
  change: (patch: Partial<Book>, continuous?: boolean) => void;
  page: Page | undefined;
  select: (id: string) => void;
  accept: (result: Project, pageId?: string) => void;
  saved: Project;
  error: string;
  fail: (error: string) => void;
  undo: (() => void) | undefined;
  redo: (() => void) | undefined;
  busy: boolean;
  result: Preview | undefined;
  updating: boolean;
  path: string;
}

export function useBook(initial: Project, adjusted: boolean): BookSession {
  const [book, setBook] = useState(initial.book);
  const [selected, setSelected] = useState(initial.book.pages[0]?.id);
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    data: Preview;
    page: string;
    revision: number;
  }>();
  const [past, setPast] = useState<Book[]>([]);
  const [future, setFuture] = useState<Book[]>([]);
  const [saving, setSaving] = useState(false);
  const lastEditRef = useRef(0);
  const page = book.pages.find((p) => p.id === selected) ?? book.pages[0];
  const dirty = saved.book !== book;
  const path = `books/${initial.id}`;
  function change(patch: Partial<Book>, continuous = false) {
    if (!continuous || Date.now() - lastEditRef.current > 450) {
      setPast([...past.slice(-39), book]);
    }
    lastEditRef.current = continuous ? Date.now() : 0;
    setFuture([]);
    setBook({ ...book, ...patch });
    setError("");
  }
  function undo() {
    const previous = past.at(-1);
    if (!previous) {
      return;
    }
    setFuture([...future, book]);
    setBook(previous);
    setPast(past.slice(0, -1));
    setError("");
  }
  function redo() {
    const next = future.at(-1);
    if (!next) {
      return;
    }
    setPast([...past, book]);
    setBook(next);
    setFuture(future.slice(0, -1));
    setError("");
  }
  function accept(result: Project, pageId?: string) {
    setBook(result.book);
    setSaved(result);
    setSelected(pageId ?? result.book.pages.at(-1)?.id ?? "");
    setPast([]);
    setFuture([]);
    setError("");
  }
  useEffect(() => {
    if (!dirty || saving || error) {
      return;
    }
    const timeout = setTimeout(() => {
      setSaving(true);
      api<Project>(`${path}?revision=${saved.revision}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(book),
      })
        .then((result) => setSaved({ ...result, book }))
        .catch((e: unknown) => {
          setError(message(e));
        })
        .finally(() => setSaving(false));
    }, 220);
    return () => clearTimeout(timeout);
  }, [book, dirty, saved.revision, path, error, saving]);
  useEffect(() => {
    if (!dirty && !saving) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);
  const pageId = page?.id;
  const result = preview?.page === pageId ? preview?.data : undefined;
  const ready =
    preview?.page === pageId &&
    preview?.revision === saved.revision &&
    (!adjusted || result?.processed != null);
  useEffect(() => {
    if (!pageId || dirty || saving || error || ready) {
      return;
    }
    const controller = new AbortController();
    api<Preview>(
      `${path}/preview/${pageId}?revision=${saved.revision}&processed=${String(adjusted)}`,
      {
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setPreview({ data, page: pageId, revision: saved.revision });
        }
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) {
          setError(message(e));
        }
      });
    return () => controller.abort();
  }, [pageId, saved.revision, path, dirty, saving, error, ready, adjusted]);
  return {
    book,
    change,
    page,
    select: setSelected,
    accept,
    saved,
    error,
    fail: setError,
    undo: past.length ? undo : undefined,
    redo: future.length ? redo : undefined,
    busy: dirty || saving,
    result,
    updating: dirty || saving || !ready,
    path,
  };
}
