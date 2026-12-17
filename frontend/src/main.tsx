import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CaretDown,
  Check,
  CheckCircle,
  Copy,
  DotsSixVertical,
  DotsThree,
  DownloadSimple,
  FileArrowUp,
  FilePdf,
  FolderOpen,
  GridFour,
  Images,
  Moon,
  PencilSimple,
  Plus,
  Sidebar,
  SlidersHorizontal,
  Sun,
  Trash,
  X,
} from "@phosphor-icons/react";
import "@fontsource-variable/dm-sans";
import "./style.css";
import {
  type Project,
  api,
  download,
  request,
  photoUrl,
  move,
  number,
} from "./model";
import { useBook } from "./useBook";
import { Divider, Dropdown, Item, Modal } from "./ui";
import { Inspector } from "./Inspector";
import { Workspace } from "./Workspace";
import { Palette } from "./Palette";

type Entry = Pick<Project, "id"> & { title: string };
const list = () => api<Entry[]>("books");
const create = (example = false) =>
  api<Project>("books?example=" + example, { method: "POST" });
const openProject = (id: string) => api<Project>("books/" + id);

async function boot() {
  const entries = await list();
  const current =
    entries.find((b) => b.id === localStorage.lastBook) ?? entries[0];
  return current ? openProject(current.id) : create(!localStorage.started);
}
function App() {
  const [initial, load] = useState<Project>();
  const [error, fail] = useState("");
  const [dark, theme] = useState(localStorage.theme === "dark");
  useEffect(() => {
    boot()
      .then(load)
      .catch((e) => fail(e.message));
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    if (initial) {
      localStorage.lastBook = initial.id;
      localStorage.started = "1";
    }
  }, [initial]);
  if (!initial)
    return (
      <div className="boot">
        {error ? (
          <>
            {error}
            <button className="btn" onClick={() => location.reload()}>
              Retry
            </button>
          </>
        ) : (
          <>
            <i className="loading" /> Opening DotBook Studio
          </>
        )}
      </div>
    );
  return (
    <Studio
      key={initial.id}
      initial={initial}
      load={load}
      dark={dark}
      toggle={() => theme(!dark)}
    />
  );
}

function Studio({
  initial,
  load,
  dark,
  toggle,
}: {
  initial: Project;
  load: (p: Project) => void;
  dark: boolean;
  toggle: () => void;
}) {
  const {
    book,
    page,
    change,
    select,
    saved,
    accept,
    undo,
    redo,
    path,
    result,
    error,
    fail,
    busy,
    updating,
  } = useBook(initial);
  const [projects, setProjects] = useState<Entry[]>([]);
  const [modal, open] = useState("");
  const [pending, working] = useState("");
  const [focus, expand] = useState(false);
  const [drawer, show] = useState("");
  const [drag, dragging] = useState(-1);
  const [over, hover] = useState(-1);
  const upload = useRef<HTMLInputElement>(null);
  const backup = useRef<HTMLInputElement>(null);
  const index = book.pages.indexOf(page);
  const revision = "?revision=" + saved.revision;
  const close = () => open("");
  const add = () => upload.current?.click();
  const locked = busy || !!pending;
  async function action(message: string, fn: () => Promise<void>) {
    if (locked) return;
    fail("");
    working(message);
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working("");
    }
  }
  async function photos(files: FileList) {
    const form = new FormData();
    Array.from(files).forEach((f) => form.append("files", f));
    await action("Adding photos", async () => {
      const result = await api<Project>(path + "/photos" + revision, {
        method: "POST",
        body: form,
      });
      accept(result, result.book.pages[book.pages.length].id);
      show("");
    });
  }
  function save(kind: string) {
    close();
    void action("Preparing download", async () => {
      const response = await request(path + "/export/" + kind + revision);
      download(
        await response.blob(),
        book.title + (kind === "archive" ? ".dotbook" : "-" + kind + ".pdf"),
      );
    });
  }
  function choose(id: string) {
    select(id);
    close();
    show("");
  }
  function reposition(i: number, to: number) {
    if (i !== to) change({ pages: move(book.pages, i, to) });
  }
  function duplicate(i: number) {
    const p = book.pages[i],
      copy = {
        ...p,
        id: crypto.randomUUID().replaceAll("-", ""),
        name: p.name.slice(0, 95) + " copy",
      };
    const pages = book.pages.slice();
    pages.splice(i + 1, 0, copy);
    change({ pages });
    select(copy.id);
  }
  function remove() {
    const pages = book.pages.filter((p) => p !== page);
    const print = { ...book.print };
    if (!pages.some((p) => p.photo === page.photo)) {
      if (print.front_photo === page.photo) print.front_photo = null;
      if (print.back_photo === page.photo) print.back_photo = null;
    }
    close();
    void action("Removing page", async () => {
      const response = await api<Project>(path + revision, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...book, pages, print }),
      });
      accept(response, pages[Math.min(index, pages.length - 1)]?.id);
    });
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        modal ||
        pending ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === "Escape") {
        expand(false);
        show("");
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        (e.shiftKey ? redo : undo)?.();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, pending, redo, undo]);
  return (
    <div
      className={"studio " + (focus ? "focus " : "") + drawer}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) void photos(e.dataTransfer.files);
      }}
    >
      <input
        hidden
        type="file"
        ref={upload}
        aria-label="Add photo files"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        onChange={(e) => {
          if (e.target.files?.length) void photos(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        ref={backup}
        aria-label="Import book file"
        accept=".dotbook"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const form = new FormData();
          form.append("file", file);
          e.target.value = "";
          void action("Opening project", async () =>
            load(await api<Project>("import", { method: "POST", body: form })),
          );
        }}
      />
      <header className="row">
        <div className="brand row">
          <div className="mark">
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <strong>
            DotBook <span>Studio</span>
          </strong>
        </div>
        <button
          className="icon pages-trigger"
          aria-label="Show pages"
          onClick={() => {
            show("pages-open");
            expand(false);
          }}
        >
          <Sidebar />
        </button>
        <Dropdown
          trigger={
            <button
              className="project"
              onPointerDown={() =>
                void list()
                  .then(setProjects)
                  .catch((e) => fail(e.message))
              }
              onFocus={() =>
                void list()
                  .then(setProjects)
                  .catch((e) => fail(e.message))
              }
            >
              <FolderOpen />
              <span>{book.title}</span>
              <CaretDown />
            </button>
          }
        >
          <Item
            disabled={locked}
            onSelect={() =>
              void action("Creating book", async () => load(await create()))
            }
          >
            <Plus />
            New book
          </Item>
          <Item onSelect={() => open("Rename book")}>
            <PencilSimple />
            Rename book
          </Item>
          <Item disabled={locked} onSelect={() => backup.current?.click()}>
            <FileArrowUp />
            Import project
          </Item>
          <Item disabled={locked} onSelect={() => save("archive")}>
            <DownloadSimple />
            Save project file
          </Item>
          <Divider />
          {projects.map((b) => (
            <Item
              key={b.id}
              disabled={locked || initial.id === b.id}
              onSelect={() =>
                void action("Opening book", async () =>
                  load(await openProject(b.id)),
                )
              }
            >
              <BookOpen />
              {b.title}
              {initial.id === b.id && <Check />}
            </Item>
          ))}
          <Item
            disabled={locked}
            onSelect={() =>
              void action("Opening example", async () =>
                load(await create(true)),
              )
            }
          >
            <Images />
            New example book
          </Item>
          <Divider />
          <Item
            className="danger"
            disabled={locked}
            onSelect={() => open("Delete book")}
          >
            <Trash />
            Delete book
          </Item>
        </Dropdown>
        <span className="status row">
          {busy ? (
            <>
              <i className="loading" />
              {error ? "Unsaved" : "Saving"}
            </>
          ) : (
            <>
              <CheckCircle weight="fill" />
              Saved
            </>
          )}
        </span>
        <div className="actions row ml-auto">
          <button
            className="icon history"
            aria-label="Undo"
            title="Undo"
            disabled={!undo}
            onClick={undo}
          >
            <ArrowCounterClockwise />
          </button>
          <button
            className="icon history"
            aria-label="Redo"
            title="Redo"
            disabled={!redo}
            onClick={redo}
          >
            <ArrowClockwise />
          </button>
          <i />
          <button
            className="icon"
            aria-label="Toggle color theme"
            title="Toggle color theme"
            onClick={toggle}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="icon settings-trigger"
            aria-label="Show settings"
            onClick={() => {
              show("settings-open");
              expand(false);
            }}
          >
            <SlidersHorizontal />
          </button>
          <button
            className="primary"
            disabled={!page || locked}
            onClick={() => open("Export PDF")}
          >
            <DownloadSimple />
            <span>
              Export <span>PDF</span>
            </span>
          </button>
        </div>
      </header>
      {drawer && (
        <button
          className="scrim"
          aria-label="Close sidebar"
          onClick={() => show("")}
        />
      )}
      <aside className="pages">
        <div className="pages-head row">
          <h2>Book pages</h2>
          <span className="badge">{book.pages.length}</span>
          <button
            className="icon ml-auto"
            disabled={!page}
            title="Page overview"
            aria-label="Page overview"
            onClick={() => open("Page overview")}
          >
            <GridFour />
          </button>
        </div>
        <button className="add btn" onClick={add} disabled={locked}>
          <Plus weight="bold" />
          Add photos
        </button>
        <div className="page-list">
          {book.pages.map((p, i) => (
            <div
              key={p.id}
              className={
                "page row " +
                (p === page ? "selected " : "") +
                (over === i ? "over" : "")
              }
              draggable
              onDragStart={(e) => {
                dragging(i);
                e.dataTransfer.setData("text/plain", p.id);
              }}
              onDragOver={(e) => {
                if (drag >= 0) {
                  e.preventDefault();
                  hover(i);
                }
              }}
              onDragEnd={() => {
                dragging(-1);
                hover(-1);
              }}
              onDrop={(e) => {
                if (drag >= 0) {
                  e.preventDefault();
                  reposition(drag, i);
                  dragging(-1);
                  hover(-1);
                }
              }}
            >
              <DotsSixVertical className="handle" weight="bold" />
              <button
                className="page-target"
                aria-current={p === page ? "page" : undefined}
                onClick={() => choose(p.id)}
              >
                <img
                  alt=""
                  src={photoUrl(initial.id, p, true)}
                  draggable={false}
                  loading="lazy"
                />
                <span>
                  <b>{p.name}</b>
                  <small>Page {number(i)}</small>
                </span>
              </button>
              <Dropdown
                trigger={
                  <button
                    className="icon"
                    aria-label={"Page " + number(i) + " options"}
                  >
                    <DotsThree weight="bold" />
                  </button>
                }
              >
                <Item
                  onSelect={() => {
                    select(p.id);
                    open("Rename page");
                  }}
                >
                  <PencilSimple />
                  Rename page
                </Item>
                <Item
                  disabled={book.pages.length >= 100}
                  onSelect={() => duplicate(i)}
                >
                  <Copy />
                  Duplicate
                </Item>
                <Item disabled={!i} onSelect={() => reposition(i, i - 1)}>
                  <ArrowUp />
                  Move up
                </Item>
                <Item
                  disabled={i === book.pages.length - 1}
                  onSelect={() => reposition(i, i + 1)}
                >
                  <ArrowDown />
                  Move down
                </Item>
                <Divider />
                <Item
                  className="danger"
                  disabled={locked}
                  onSelect={() => {
                    select(p.id);
                    open("Delete page");
                  }}
                >
                  <Trash />
                  Delete page
                </Item>
              </Dropdown>
            </div>
          ))}
        </div>
        <button
          className="book-footer row"
          disabled={locked}
          onClick={() =>
            void action("Creating book", async () => load(await create()))
          }
        >
          <BookOpen />
          <span>New book</span>
          <Plus className="ml-auto" />
        </button>
      </aside>
      <Workspace
        page={page}
        source={page ? photoUrl(initial.id, page) : ""}
        result={result}
        style={book.print}
        updating={updating}
        add={add}
        focus={focus}
        expand={() => expand(!focus)}
      />
      <Inspector
        page={page}
        book={book}
        result={result}
        change={change}
        palette={() => open("palette")}
      />
      {modal === "palette" && (
        <Palette
          markers={book.markers.length ? book.markers : (result?.markers ?? [])}
          apply={(markers) => {
            change({ markers });
            close();
          }}
          close={close}
        />
      )}
      {modal === "Page overview" && (
        <Modal title="Page overview" close={close} wide>
          <div className="overview content">
            {book.pages.map((p, i) => (
              <button key={p.id} onClick={() => choose(p.id)}>
                <img src={photoUrl(initial.id, p, true)} alt="" />
                <span>
                  {number(i)} · {p.name}
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal.startsWith("Rename") && (
        <Modal title={modal} close={close}>
          <form
            className="stack content"
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(
                new FormData(e.currentTarget).get("title"),
              ).trim();
              if (!value) return;
              if (modal === "Rename book") change({ title: value });
              else
                change({
                  pages: book.pages.map((p) =>
                    p === page ? { ...p, name: value } : p,
                  ),
                });
              close();
            }}
          >
            <input
              name="title"
              aria-label="Title"
              autoFocus
              required
              maxLength={100}
              defaultValue={modal === "Rename book" ? book.title : page.name}
            />
            <button className="primary">Save name</button>
          </form>
        </Modal>
      )}
      {modal.startsWith("Delete") && (
        <Modal title={modal + "?"} close={close}>
          <div className="content stack">
            <p>
              {modal === "Delete book"
                ? "Remove “" +
                  book.title +
                  "” and all of its photos from this instance?"
                : "Remove “" + page.name + "” from this book?"}{" "}
              This cannot be undone.
            </p>
            <div className="row justify-end">
              <button className="btn" onClick={close}>
                Cancel
              </button>
              <button
                className="primary destroy"
                onClick={() => {
                  if (modal === "Delete page") remove();
                  else {
                    close();
                    void action("Deleting book", async () => {
                      await request(path + revision, { method: "DELETE" });
                      load(await boot());
                    });
                  }
                }}
              >
                {modal}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal === "Export PDF" && (
        <Modal title="Export PDF" close={close}>
          <div className="stack content">
            <h3>{book.title}</h3>
            <p>
              {book.pages.length} puzzles · {book.print.paper} ·{" "}
              {book.print.landscape ? "Landscape" : "Portrait"}
              <br />
              {book.print.binding} on the {book.print.side} ·{" "}
              {Math.max(book.print.gutter, book.print.margin)}″ binding margin
            </p>
            <p>
              {book.print.sides === "single"
                ? "Print single-sided"
                : book.print.sides === "blanks"
                  ? "Includes blank backs for duplex printing"
                  : "Duplex with mirrored margins"}
              . Use actual size (100%) and proof on smooth, heavyweight uncoated
              paper.
            </p>
            <button className="primary" onClick={() => save("interior")}>
              <FilePdf />
              Download interior PDF
            </button>
            <button className="btn" onClick={() => save("covers")}>
              <DownloadSimple />
              Download covers PDF
            </button>
            <small>
              Change cover artwork, trim, answer keys and interior sections in
              Print.
            </small>
          </div>
        </Modal>
      )}
      {error && (
        <div className="notice row" role="alert">
          {error}
          <button
            className="icon"
            aria-label="Dismiss"
            onClick={() => fail("")}
          >
            <X />
          </button>
        </div>
      )}
      {pending && (
        <div className="blocking row">
          <span className="loading" />
          {pending}…
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
