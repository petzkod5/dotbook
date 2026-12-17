import { useEffect, useState, useRef } from "react";
import { api, type Book, type Project, type Preview } from "./model";

export function useBook(initial: Project, adjusted: boolean) {
  const [book, setBook] = useState(initial.book);
  const [selected, select] = useState(initial.book.pages[0]?.id);
  const [saved, setSaved] = useState(initial);
  const [error, fail] = useState("");
  const [preview, setPreview] = useState<{
    data: Preview;
    page: string;
    revision: number;
  }>();
  const [past, setPast] = useState<Book[]>([]);
  const [future, setFuture] = useState<Book[]>([]);
  const [saving, setSaving] = useState(false);
  const lastEdit = useRef(0);
  const page = book.pages.find((p) => p.id === selected) ?? book.pages[0];
  const dirty = saved.book !== book;
  const path = "books/" + initial.id;
  function change(patch: Partial<Book>, continuous = false) {
    if (!continuous || Date.now() - lastEdit.current > 450)
      setPast([...past.slice(-39), book]);
    lastEdit.current = continuous ? Date.now() : 0;
    setFuture([]);
    setBook({ ...book, ...patch });
    fail("");
  }
  function undo() {
    if (!past.length) return;
    setFuture([...future, book]);
    setBook(past[past.length - 1]);
    setPast(past.slice(0, -1));
    fail("");
  }
  function redo() {
    if (!future.length) return;
    setPast([...past, book]);
    setBook(future[future.length - 1]);
    setFuture(future.slice(0, -1));
    fail("");
  }
  function accept(result: Project, pageId?: string) {
    setBook(result.book);
    setSaved(result);
    select(pageId ?? result.book.pages.at(-1)?.id ?? "");
    setPast([]);
    setFuture([]);
    fail("");
  }
  useEffect(() => {
    if (!dirty || saving || error) return;
    const timeout = setTimeout(() => {
      setSaving(true);
      api<Project>(path + "?revision=" + saved.revision, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(book),
      })
        .then((result) => setSaved({ ...result, book }))
        .catch((e) => fail(e.message))
        .finally(() => setSaving(false));
    }, 220);
    return () => clearTimeout(timeout);
  }, [book, dirty, saved.revision, path, error, saving]);
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);
  const pageId = page?.id;
  const result = preview?.page === pageId ? preview?.data : undefined;
  const ready =
    preview?.page === pageId &&
    preview?.revision === saved.revision &&
    (!adjusted || !!result?.processed);
  useEffect(() => {
    if (!pageId || dirty || saving || error || ready) return;
    const controller = new AbortController();
    api<Preview>(
      `${path}/preview/${pageId}?revision=${saved.revision}&processed=${adjusted}`,
      {
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted)
          setPreview({ data, page: pageId, revision: saved.revision });
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [pageId, saved.revision, path, dirty, saving, error, ready, adjusted]);
  return {
    book,
    change,
    page,
    select,
    accept,
    saved,
    error,
    fail,
    undo: past.length ? undo : undefined,
    redo: future.length ? redo : undefined,
    busy: dirty || saving,
    result,
    updating: dirty || saving || !ready,
    path,
  };
}
