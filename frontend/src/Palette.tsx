import { useRef, useState } from "react";
import Papa from "papaparse";
import { Eyedropper, Plus, Trash, UploadSimple } from "@phosphor-icons/react";
import { type Marker, download, number } from "./model";
import { Modal } from "./ui";

export function parsePalette(text: string): Marker[] {
  const raw = text.trim();
  let rows: Marker[];
  if (raw.startsWith("[")) rows = JSON.parse(raw);
  else if (raw.toLowerCase().startsWith("code,")) {
    const parsed = Papa.parse<Marker>(raw, {
      header: true,
      skipEmptyLines: true,
    });
    if (parsed.errors.length) throw Error("Check the CSV columns and quoting.");
    rows = parsed.data;
  } else
    rows = raw.split(",").map((value, i) => ({
      code: number(i),
      name: "",
      hex: "#" + value.trim().replace(/^#/, ""),
    }));
  return validate(rows);
}
function validate(rows: Marker[]) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 48)
    throw Error("Use 1–48 markers.");
  const codes = new Set<string>();
  return rows.map(({ code, name, hex }, i) => {
    code = String(code ?? "").trim();
    name = String(name ?? "").trim();
    if (
      !/^[\p{L}\p{N}_][\p{L}\p{N}_ ./-]{0,15}$/u.test(code) ||
      codes.has(code.toLowerCase())
    )
      throw Error("Enter a unique marker code for " + number(i) + ".");
    codes.add(code.toLowerCase());
    if (name.length > 48 || Array.from(name).some((c) => c.charCodeAt(0) < 32))
      throw Error("Use a shorter single-line name for " + number(i) + ".");
    if (!/^#[0-9a-f]{6}$/i.test(hex))
      throw Error("Enter a six-digit hex color for " + number(i) + ".");
    return { code, name, hex: hex.toUpperCase() };
  });
}
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
const toHex = (values: number[]) =>
  "#" +
  values
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

export function Palette({
  markers,
  apply,
  close,
}: {
  markers: Marker[];
  apply: (m: Marker[]) => void;
  close: () => void;
}) {
  const [rows, set] = useState(markers);
  const [error, fail] = useState("");
  const [target, select] = useState(0);
  const [calibrate, show] = useState(false);
  const [paste, write] = useState("");
  const [image, setImage] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  function update(i: number, patch: Partial<Marker>) {
    set(rows.map((m, n) => (n === i ? { ...m, ...patch } : m)));
  }
  function safely(fn: () => void) {
    try {
      fail("");
      fn();
    } catch (e) {
      fail((e as Error).message);
    }
  }
  function load(value: string) {
    safely(() => {
      set(parsePalette(value));
      select(0);
      write("");
    });
  }
  async function swatch(file: File) {
    try {
      const img = await createImageBitmap(file);
      const el = canvas.current!;
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      el.width = img.width * scale;
      el.height = img.height * scale;
      el.getContext("2d")!.drawImage(img, 0, 0, el.width, el.height);
      img.close();
      setImage(true);
    } catch {
      fail("Choose a JPEG, PNG or WebP swatch photo.");
    }
  }
  return (
    <Modal title="Book palette" close={close} wide>
      <div className="content stack">
        <p>
          Each dot number maps to one marker across the book. Use your own
          measured colors for physical pens.
        </p>
        <div className="row flex-wrap">
          <label className="btn">
            <UploadSimple /> Import
            <input
              type="file"
              className="sr-only"
              accept=".json,.csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void f.text().then(load);
                e.target.value = "";
              }}
            />
          </label>
          {["JSON", "CSV"].map((format) => (
            <button
              key={format}
              className="btn"
              onClick={() =>
                safely(() => {
                  const valid = validate(rows);
                  const csv = Papa.unparse(valid, { escapeFormulae: true });
                  download(
                    new Blob([
                      format === "CSV" ? csv : JSON.stringify(valid, null, 2),
                    ]),
                    "markers." + format.toLowerCase(),
                  );
                })
              }
            >
              Save {format}
            </button>
          ))}
          <button
            className="btn"
            aria-pressed={calibrate}
            onClick={() => show(!calibrate)}
          >
            <Eyedropper /> Calibrate
          </button>
        </div>
        <div className="row">
          <input
            className="grow"
            aria-label="Paste hex colors"
            placeholder="Paste hex colors, separated by commas"
            value={paste}
            onChange={(e) => write(e.target.value)}
          />
          <button className="btn" disabled={!paste} onClick={() => load(paste)}>
            Load
          </button>
        </div>
        {calibrate && (
          <div className="stack calibration">
            <div className="row">
              <select
                aria-label="Swatch marker"
                value={target}
                onChange={(e) => select(Number(e.target.value))}
              >
                {rows.map((m, i) => (
                  <option key={i} value={i}>
                    {number(i)} · {m.code}
                  </option>
                ))}
              </select>
              <input
                type="file"
                aria-label="Swatch image"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void swatch(f);
                }}
              />
            </div>
            <small>
              Choose a marker and click its swatch in a well-lit photo. Lighting
              and paper affect the sampled RGB.
            </small>
            <canvas
              ref={canvas}
              hidden={!image}
              onClick={(e) => {
                const el = e.currentTarget,
                  b = el.getBoundingClientRect();
                const data = el
                  .getContext("2d")!
                  .getImageData(
                    ((e.clientX - b.left) * el.width) / b.width,
                    ((e.clientY - b.top) * el.height) / b.height,
                    1,
                    1,
                  ).data;
                update(target, { hex: toHex([...data.slice(0, 3)]) });
              }}
            />
          </div>
        )}
        <div className="table-wrap">
          <div className="marker-row">
            <span>No.</span>
            <span>Ink</span>
            <span>Code</span>
            <span>Name</span>
            <span>Hex</span>
            <span>RGB</span>
          </div>
          {rows.map((m, i) => (
            <div key={i} className="marker-row">
              <b>{number(i)}</b>
              <input
                type="color"
                aria-label={"Ink " + number(i)}
                value={/^#[a-f0-9]{6}$/i.test(m.hex) ? m.hex : "#000000"}
                onChange={(e) => update(i, { hex: e.target.value })}
              />
              <input
                aria-label={"Code " + number(i)}
                value={m.code}
                maxLength={16}
                onChange={(e) => update(i, { code: e.target.value })}
              />
              <input
                aria-label={"Name " + number(i)}
                value={m.name}
                maxLength={48}
                onChange={(e) => update(i, { name: e.target.value })}
              />
              <input
                aria-label={"Hex " + number(i)}
                value={m.hex}
                maxLength={7}
                onChange={(e) => update(i, { hex: e.target.value })}
              />
              <div className="row rgb">
                {rgb(m.hex).map((v, n) => (
                  <input
                    key={n}
                    aria-label={"RGB"[n] + " " + number(i)}
                    type="number"
                    min={0}
                    max={255}
                    value={v}
                    onChange={(e) =>
                      update(i, {
                        hex: toHex(
                          rgb(m.hex).map((val, j) =>
                            n === j
                              ? Math.max(
                                  0,
                                  Math.min(255, Math.round(+e.target.value)),
                                )
                              : val,
                          ),
                        ),
                      })
                    }
                  />
                ))}
              </div>
              <button
                className="icon"
                aria-label={"Remove " + number(i)}
                onClick={() => {
                  set(rows.filter((_, j) => i !== j));
                  select(0);
                }}
              >
                <Trash />
              </button>
            </div>
          ))}
        </div>
        <button
          className="btn self-start"
          disabled={rows.length >= 48}
          onClick={() =>
            set([
              ...rows,
              { name: "", code: number(rows.length), hex: "#BBBBBB" },
            ])
          }
        >
          <Plus /> Add marker
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="modal-foot row spread">
        <button className="btn" onClick={() => apply([])}>
          Use automatic colors
        </button>
        <button
          className="primary"
          onClick={() => safely(() => apply(validate(rows)))}
        >
          Apply fixed palette
        </button>
      </div>
    </Modal>
  );
}
