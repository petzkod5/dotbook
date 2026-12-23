import "@fontsource-variable/dm-sans";
import "./style.css";

import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BookOpenIcon,
  CaretDownIcon,
  CheckCircleIcon,
  CheckIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  FileArrowUpIcon,
  FolderOpenIcon,
  GridFourIcon,
  ImagesIcon,
  MoonIcon,
  PencilSimpleIcon,
  PlusIcon,
  SidebarIcon,
  SlidersHorizontalIcon,
  SunIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { type JSX, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { Export } from "./Export";
import { Inspector } from "./Inspector";
import { download, message, move, number, type Project } from "./model";
import { Palette } from "./Palette";
import {
  addPhotos,
  createProject,
  deleteProject,
  exportArchive,
  type ExportKind,
  importArchive,
  listProjects,
  openProject,
  type ProjectEntry,
  requestExport,
  saveProject,
  setCoverPhoto,
} from "./storage";
import { Divider, Dropdown, Item, Modal } from "./ui";
import { useBook } from "./useBook";
import { type Mode, Workspace } from "./Workspace";

/** Opens the last book, else the first, else a new one: an example on the very first visit. */
async function boot(): Promise<Project> {
  const entries = await listProjects();
  const last = localStorage.getItem("lastBook");
  const current = entries.find((b) => b.id === last) ?? entries[0];
  return current
    ? openProject(current.id)
    : createProject(localStorage.getItem("started") === null);
}
function App(): JSX.Element {
  const [initial, setInitial] = useState<Project>();
  const [error, setError] = useState("");
  const [dark, setDark] = useState(localStorage.getItem("theme") === "dark");
  useEffect(() => {
    boot()
      .then(setInitial)
      .catch((e: unknown) => {
        setError(message(e));
      });
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    if (initial) {
      localStorage.setItem("lastBook", initial.id);
      localStorage.setItem("started", "1");
    }
  }, [initial]);
  if (!initial) {
    return (
      <div className="boot">
        {error ? (
          <>
            {error}
            <button
              type="button"
              className="btn"
              onClick={() => {
                window.location.reload();
              }}
            >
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
  }
  return (
    <Studio
      key={initial.id}
      initial={initial}
      load={setInitial}
      dark={dark}
      toggle={() => {
        setDark(!dark);
      }}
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
}): JSX.Element {
  const [mode, setMode] = useState<Mode>("Mosaic");
  const {
    book,
    page,
    change,
    select,
    saved,
    accept,
    undo,
    redo,
    thumbUrls,
    workingUrls,
    result,
    error,
    fail,
    busy,
    updating,
  } = useBook(initial, mode === "Adjusted");
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [modal, setModal] = useState("");
  const [pending, setPending] = useState("");
  const [focus, setFocus] = useState(false);
  const [drawer, setDrawer] = useState("");
  const [drag, setDrag] = useState(-1);
  const [over, setOver] = useState(-1);
  const uploadRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const index = page ? book.pages.indexOf(page) : -1;
  const close = () => {
    setModal("");
  };
  const add = () => {
    uploadRef.current?.click();
  };
  const locked = busy || !!pending;
  const refresh = () => {
    listProjects()
      .then(setProjects)
      .catch((e: unknown) => {
        fail(message(e));
      });
  };
  async function action(label: string, fn: () => Promise<void>) {
    if (locked) {
      return;
    }
    fail("");
    setPending(label);
    try {
      await fn();
    } catch (e) {
      fail(message(e));
    } finally {
      setPending("");
    }
  }
  async function photos(files: FileList) {
    await action("Adding photos", async () => {
      const nextProject = await addPhotos(
        initial.id,
        book,
        saved.revision,
        Array.from(files),
      );
      accept(nextProject, nextProject.book.pages[book.pages.length]?.id);
      setDrawer("");
    });
  }
  function uploadCover(key: "front_photo" | "back_photo", file: File) {
    void action("Adding cover image", async () => {
      accept(
        await setCoverPhoto(initial.id, book, saved.revision, key, file),
        page?.id,
      );
    });
  }
  function save(kind: ExportKind | "archive") {
    close();
    void action("Preparing download", async () => {
      const blob =
        kind === "archive"
          ? await exportArchive(initial.id, book)
          : await requestExport(initial.id, book, kind);
      download(
        blob,
        book.title + (kind === "archive" ? ".dotbook" : `-${kind}.pdf`),
      );
    });
  }
  function choose(id: string) {
    select(id);
    close();
    setDrawer("");
  }
  function reposition(i: number, to: number) {
    if (i !== to) {
      change({ pages: move(book.pages, i, to) });
    }
  }
  function duplicate(i: number) {
    const p = book.pages[i];
    if (!p) {
      return;
    }
    const copy = {
      ...p,
      id: crypto.randomUUID().replaceAll("-", ""),
      name: `${p.name.slice(0, 95)} copy`,
    };
    const pages = book.pages.slice();
    pages.splice(i + 1, 0, copy);
    change({ pages });
    select(copy.id);
  }
  function remove() {
    if (!page) {
      return;
    }
    const pages = book.pages.filter((p) => p !== page);
    const print = { ...book.print };
    if (!pages.some((p) => p.photo === page.photo)) {
      if (print.front_photo === page.photo) {
        print.front_photo = null;
      }
      if (print.back_photo === page.photo) {
        print.back_photo = null;
      }
    }
    close();
    void action("Removing page", async () => {
      const response = await saveProject(
        initial.id,
        { ...book, pages, print },
        saved.revision,
      );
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
      ) {
        return;
      }
      if (e.key === "Escape") {
        setFocus(false);
        setDrawer("");
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        (e.shiftKey ? redo : undo)?.();
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
    };
  }, [modal, pending, redo, undo]);
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Dropping photos anywhere repeats the Add photos button.
    <div
      className={`studio ${focus ? "focus " : ""}${drawer}`}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) {
          void photos(e.dataTransfer.files);
        }
      }}
    >
      <input
        hidden
        type="file"
        ref={uploadRef}
        aria-label="Add photo files"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        onChange={(e) => {
          if (e.target.files?.length) {
            void photos(e.target.files);
          }
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        ref={backupRef}
        aria-label="Import book file"
        accept=".dotbook"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) {
            return;
          }
          e.target.value = "";
          void action("Opening project", async () => {
            load(await importArchive(file));
          });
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
          type="button"
          className="icon pages-trigger"
          aria-label="Show pages"
          onClick={() => {
            setDrawer("pages-open");
            setFocus(false);
          }}
        >
          <SidebarIcon />
        </button>
        <Dropdown
          trigger={
            <button
              type="button"
              className="project"
              onPointerDown={refresh}
              onFocus={refresh}
            >
              <FolderOpenIcon />
              <span>{book.title}</span>
              <CaretDownIcon />
            </button>
          }
        >
          <Item
            disabled={locked}
            onSelect={() =>
              void action("Creating book", async () => {
                load(await createProject());
              })
            }
          >
            <PlusIcon />
            New book
          </Item>
          <Item
            onSelect={() => {
              setModal("Rename book");
            }}
          >
            <PencilSimpleIcon />
            Rename book
          </Item>
          <Item
            disabled={locked}
            onSelect={() => {
              backupRef.current?.click();
            }}
          >
            <FileArrowUpIcon />
            Import project
          </Item>
          <Item
            disabled={locked}
            onSelect={() => {
              save("archive");
            }}
          >
            <DownloadSimpleIcon />
            Save project file
          </Item>
          <Divider />
          {projects.map((b) => (
            <Item
              key={b.id}
              disabled={locked || initial.id === b.id}
              onSelect={() =>
                void action("Opening book", async () => {
                  load(await openProject(b.id));
                })
              }
            >
              <BookOpenIcon />
              {b.title}
              {initial.id === b.id && <CheckIcon />}
            </Item>
          ))}
          <Item
            disabled={locked}
            onSelect={() =>
              void action("Opening example", async () => {
                load(await createProject(true));
              })
            }
          >
            <ImagesIcon />
            New example book
          </Item>
          <Divider />
          <Item
            className="danger"
            disabled={locked}
            onSelect={() => {
              setModal("Delete book");
            }}
          >
            <TrashIcon />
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
              <CheckCircleIcon weight="fill" />
              Saved
            </>
          )}
        </span>
        <div className="actions row ml-auto">
          <button
            type="button"
            className="icon history"
            aria-label="Undo"
            title="Undo"
            disabled={!undo}
            onClick={undo}
          >
            <ArrowCounterClockwiseIcon />
          </button>
          <button
            type="button"
            className="icon history"
            aria-label="Redo"
            title="Redo"
            disabled={!redo}
            onClick={redo}
          >
            <ArrowClockwiseIcon />
          </button>
          <i />
          <button
            type="button"
            className="icon"
            aria-label="Toggle color theme"
            title="Toggle color theme"
            onClick={toggle}
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </button>
          <button
            type="button"
            className="icon settings-trigger"
            aria-label="Show settings"
            onClick={() => {
              setDrawer("settings-open");
              setFocus(false);
            }}
          >
            <SlidersHorizontalIcon />
          </button>
          <button
            type="button"
            className="primary"
            disabled={!page || locked}
            onClick={() => {
              setModal("Export PDF");
            }}
          >
            <DownloadSimpleIcon />
            <span>
              Export <span>PDF</span>
            </span>
          </button>
        </div>
      </header>
      {drawer && (
        <button
          type="button"
          className="scrim"
          aria-label="Close sidebar"
          onClick={() => {
            setDrawer("");
          }}
        />
      )}
      <aside className="pages">
        <div className="pages-head row">
          <h2>Book pages</h2>
          <span className="badge">{book.pages.length}</span>
          <button
            type="button"
            className="icon ml-auto"
            disabled={!page}
            title="Page overview"
            aria-label="Page overview"
            onClick={() => {
              setModal("Page overview");
            }}
          >
            <GridFourIcon />
          </button>
        </div>
        <button
          type="button"
          className="add btn"
          onClick={add}
          disabled={locked}
        >
          <PlusIcon weight="bold" />
          Add photos
        </button>
        <div className="page-list">
          {book.pages.map((p, i) => (
            // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Drag reordering repeats the Move up and Move down menu items.
            <div
              key={p.id}
              className={`page row ${
                p === page ? "selected " : ""
              }${over === i ? "over" : ""}`}
              draggable
              onDragStart={(e) => {
                setDrag(i);
                e.dataTransfer.setData("text/plain", p.id);
              }}
              onDragOver={(e) => {
                if (drag >= 0) {
                  e.preventDefault();
                  setOver(i);
                }
              }}
              onDragEnd={() => {
                setDrag(-1);
                setOver(-1);
              }}
              onDrop={(e) => {
                if (drag >= 0) {
                  e.preventDefault();
                  reposition(drag, i);
                  setDrag(-1);
                  setOver(-1);
                }
              }}
            >
              <DotsSixVerticalIcon className="handle" weight="bold" />
              <button
                type="button"
                className="page-target"
                aria-current={p === page ? "page" : undefined}
                onClick={() => {
                  choose(p.id);
                }}
              >
                <img
                  alt=""
                  src={thumbUrls[p.photo] ?? ""}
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
                    type="button"
                    className="icon"
                    aria-label={`Page ${number(i)} options`}
                  >
                    <DotsThreeIcon weight="bold" />
                  </button>
                }
              >
                <Item
                  onSelect={() => {
                    select(p.id);
                    setModal("Rename page");
                  }}
                >
                  <PencilSimpleIcon />
                  Rename page
                </Item>
                <Item
                  disabled={book.pages.length >= 100}
                  onSelect={() => {
                    duplicate(i);
                  }}
                >
                  <CopyIcon />
                  Duplicate
                </Item>
                <Item
                  disabled={i === 0}
                  onSelect={() => {
                    reposition(i, i - 1);
                  }}
                >
                  <ArrowUpIcon />
                  Move up
                </Item>
                <Item
                  disabled={i === book.pages.length - 1}
                  onSelect={() => {
                    reposition(i, i + 1);
                  }}
                >
                  <ArrowDownIcon />
                  Move down
                </Item>
                <Divider />
                <Item
                  className="danger"
                  disabled={locked}
                  onSelect={() => {
                    select(p.id);
                    setModal("Delete page");
                  }}
                >
                  <TrashIcon />
                  Delete page
                </Item>
              </Dropdown>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="book-footer row"
          disabled={locked}
          onClick={() =>
            void action("Creating book", async () => {
              load(await createProject());
            })
          }
        >
          <BookOpenIcon />
          <span>New book</span>
          <PlusIcon className="ml-auto" />
        </button>
      </aside>
      <Workspace
        mode={mode}
        setMode={setMode}
        page={page}
        source={page ? (workingUrls[page.photo] ?? "") : ""}
        result={result}
        style={book.print}
        updating={updating}
        add={add}
        focus={focus}
        expand={() => {
          setFocus(!focus);
        }}
      />
      <Inspector
        page={page}
        book={book}
        result={result}
        change={change}
        palette={() => {
          setModal("palette");
        }}
        uploadCover={uploadCover}
        coverThumbs={thumbUrls}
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
              <button
                type="button"
                key={p.id}
                onClick={() => {
                  choose(p.id);
                }}
              >
                <img src={thumbUrls[p.photo] ?? ""} alt="" />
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
              const title = new FormData(e.currentTarget).get("title");
              const value = typeof title === "string" ? title.trim() : "";
              if (!value) {
                return;
              }
              if (modal === "Rename book") {
                change({ title: value });
              } else {
                change({
                  pages: book.pages.map((p) =>
                    p === page ? { ...p, name: value } : p,
                  ),
                });
              }
              close();
            }}
          >
            <input
              name="title"
              aria-label="Title"
              // eslint-disable-next-line jsx-a11y-x/no-autofocus -- A dialog focuses its first field (WAI-ARIA dialog pattern).
              autoFocus
              required
              maxLength={100}
              defaultValue={
                modal === "Rename book" ? book.title : (page?.name ?? "")
              }
            />
            <button type="submit" className="primary">
              Save name
            </button>
          </form>
        </Modal>
      )}
      {modal.startsWith("Delete") && (
        <Modal title={`${modal}?`} close={close}>
          <div className="content stack">
            <p>
              {modal === "Delete book"
                ? `Remove “${
                    book.title
                  }” and all of its photos from this browser?`
                : `Remove “${page?.name ?? ""}” from this book?`}{" "}
              This cannot be undone.
            </p>
            <div className="row justify-end">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                className="primary destroy"
                onClick={() => {
                  if (modal === "Delete page") {
                    remove();
                  } else {
                    close();
                    void action("Deleting book", async () => {
                      await deleteProject(initial.id);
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
        <Export bookId={initial.id} book={book} save={save} close={close} />
      )}
      {error && (
        <div className="notice row" role="alert">
          {error}
          <button
            type="button"
            className="icon"
            aria-label="Dismiss"
            onClick={() => {
              fail("");
            }}
          >
            <XIcon />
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
const root = document.getElementById("root");
if (!root) {
  throw new Error("index.html needs a #root element.");
}
createRoot(root).render(<App />);
