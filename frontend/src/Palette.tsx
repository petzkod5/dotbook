import {
  EyedropperIcon,
  PlusIcon,
  TrashIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";
import Papa from "papaparse";
import { type JSX, useRef, useState } from "react";

import { download, type Marker, MAX_MARKERS, message, rgb } from "./model";
import { number } from "./number";
import { Modal } from "./ui";

/** Reads a JSON array, a CSV with a `code` header or comma-separated hex colors. */
export function parsePalette(text: string): Marker[] {
  const raw = text.trim();
  if (raw.startsWith("[")) {
    return validate(JSON.parse(raw));
  }
  if (raw.toLowerCase().startsWith("code,")) {
    const parsed = Papa.parse<unknown>(raw, {
      header: true,
      skipEmptyLines: true,
    });
    if (parsed.errors.length > 0) {
      throw new Error("Check the CSV columns and quoting.");
    }
    return validate(parsed.data);
  }
  return validate(
    raw.split(",").map((value, i) => ({
      code: number(i),
      name: "",
      hex: `#${value.trim().replace(/^#/, "")}`,
    })),
  );
}
/** A code or name cell. CSV gives strings and JSON may give numbers; anything else is blank. */
const cell = (value: unknown): string =>
  typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
function validate(rows: unknown): Marker[] {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_MARKERS) {
    throw new Error(`Use 1–${MAX_MARKERS} markers.`);
  }
  const codes = new Set<string>();
  return rows.map((row: unknown, i) => {
    const fields: Partial<Record<keyof Marker, unknown>> =
      typeof row === "object" && row !== null ? row : {};
    const code = cell(fields.code);
    const name = cell(fields.name);
    const { hex } = fields;
    if (
      !/^[\p{L}\p{N}_][\p{L}\p{N}_ ./-]{0,15}$/u.test(code) ||
      codes.has(code.toLowerCase())
    ) {
      throw new Error(`Enter a unique marker code for ${number(i)}.`);
    }
    codes.add(code.toLowerCase());
    if (
      name.length > 48 ||
      Array.from(name).some((c) => c.charCodeAt(0) < 32)
    ) {
      throw new Error(`Use a shorter single-line name for ${number(i)}.`);
    }
    if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) {
      throw new Error(`Enter a six-digit hex color for ${number(i)}.`);
    }
    return { code, name, hex: hex.toUpperCase() };
  });
}
const toHex = (values: readonly number[]): string =>
  `#${values
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
const channels = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return [
    ["R", r],
    ["G", g],
    ["B", b],
  ] as const;
};

/** An editor row. The id keeps React state on the right row when rows are removed. */
interface Row extends Marker {
  readonly id: number;
}
let nextId = 0;
const withId = (marker: Marker): Row => ({ ...marker, id: nextId++ });

export function Palette({
  markers,
  apply,
  close,
}: {
  markers: Marker[];
  apply: (m: Marker[]) => void;
  close: () => void;
}): JSX.Element {
  const [rows, setRows] = useState(() => markers.map(withId));
  const [error, setError] = useState("");
  const [target, setTarget] = useState(0);
  const [calibrate, setCalibrate] = useState(false);
  const [paste, setPaste] = useState("");
  const [image, setImage] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  function update(i: number, patch: Partial<Marker>) {
    setRows(rows.map((m, n) => (n === i ? { ...m, ...patch } : m)));
  }
  function safely(fn: () => void) {
    try {
      setError("");
      fn();
    } catch (e) {
      setError(message(e));
    }
  }
  function load(value: string) {
    safely(() => {
      setRows(parsePalette(value).map(withId));
      setTarget(0);
      setPaste("");
    });
  }
  async function swatch(file: File) {
    try {
      const img = await createImageBitmap(file);
      const el = canvasRef.current;
      const context = el?.getContext("2d");
      if (!el || !context) {
        img.close();
        return;
      }
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      el.width = img.width * scale;
      el.height = img.height * scale;
      context.drawImage(img, 0, 0, el.width, el.height);
      img.close();
      setImage(true);
    } catch {
      setError("Choose a JPEG, PNG or WebP swatch photo.");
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
            <UploadSimpleIcon /> Import
            <input
              type="file"
              className="sr-only"
              accept=".json,.csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void f.text().then(load);
                }
                e.target.value = "";
              }}
            />
          </label>
          {["JSON", "CSV"].map((format) => (
            <button
              type="button"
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
                    `markers.${format.toLowerCase()}`,
                  );
                })
              }
            >
              Save {format}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            aria-pressed={calibrate}
            onClick={() => {
              setCalibrate(!calibrate);
            }}
          >
            <EyedropperIcon /> Calibrate
          </button>
        </div>
        <div className="row">
          <input
            className="grow"
            aria-label="Paste hex colors"
            placeholder="Paste hex colors, separated by commas"
            value={paste}
            onChange={(e) => {
              setPaste(e.target.value);
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={!paste}
            onClick={() => {
              load(paste);
            }}
          >
            Load
          </button>
        </div>
        {calibrate && (
          <div className="stack calibration">
            <div className="row">
              <select
                aria-label="Swatch marker"
                value={target}
                onChange={(e) => {
                  setTarget(Number(e.target.value));
                }}
              >
                {rows.map((m, i) => (
                  <option key={m.id} value={i}>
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
                  if (f) {
                    void swatch(f);
                  }
                }}
              />
            </div>
            <small>
              Choose a marker and click its swatch in a well-lit photo. Lighting
              and paper affect the sampled RGB.
            </small>
            <canvas
              ref={canvasRef}
              hidden={!image}
              onClick={(e) => {
                const el = e.currentTarget;
                const context = el.getContext("2d");
                if (!context) {
                  return;
                }
                const b = el.getBoundingClientRect();
                const { data } = context.getImageData(
                  ((e.clientX - b.left) * el.width) / b.width,
                  ((e.clientY - b.top) * el.height) / b.height,
                  1,
                  1,
                );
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
            <div key={m.id} className="marker-row">
              <b>{number(i)}</b>
              <input
                type="color"
                aria-label={`Ink ${number(i)}`}
                value={/^#[a-f0-9]{6}$/i.test(m.hex) ? m.hex : "#000000"}
                onChange={(e) => update(i, { hex: e.target.value })}
              />
              <input
                aria-label={`Code ${number(i)}`}
                value={m.code}
                maxLength={16}
                onChange={(e) => update(i, { code: e.target.value })}
              />
              <input
                aria-label={`Name ${number(i)}`}
                value={m.name}
                maxLength={48}
                onChange={(e) => update(i, { name: e.target.value })}
              />
              <input
                aria-label={`Hex ${number(i)}`}
                value={m.hex}
                maxLength={7}
                onChange={(e) => update(i, { hex: e.target.value })}
              />
              <div className="row rgb">
                {channels(m.hex).map(([channel, v], n) => (
                  <input
                    key={channel}
                    aria-label={`${channel} ${number(i)}`}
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
                                  Math.min(
                                    255,
                                    Math.round(Number(e.target.value)),
                                  ),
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
                type="button"
                className="icon"
                aria-label={`Remove ${number(i)}`}
                onClick={() => {
                  setRows(rows.filter((row) => row.id !== m.id));
                  setTarget(0);
                }}
              >
                <TrashIcon />
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn self-start"
          disabled={rows.length >= MAX_MARKERS}
          onClick={() =>
            setRows([
              ...rows,
              withId({ name: "", code: number(rows.length), hex: "#BBBBBB" }),
            ])
          }
        >
          <PlusIcon /> Add marker
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="modal-foot row spread">
        <button type="button" className="btn" onClick={() => apply([])}>
          Use automatic colors
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => safely(() => apply(validate(rows)))}
        >
          Apply fixed palette
        </button>
      </div>
    </Modal>
  );
}
