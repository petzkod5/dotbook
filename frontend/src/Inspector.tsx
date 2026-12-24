import {
  ArrowCounterClockwiseIcon,
  CaretDownIcon,
  CirclesFourIcon,
  FadersHorizontalIcon,
  FileTextIcon,
  SlidersHorizontalIcon,
  SwatchesIcon,
} from "@phosphor-icons/react";
import { type JSX, useState } from "react";

import {
  type Book,
  type Edit,
  MAX_MARKERS,
  type Page,
  type Preview,
  type Print,
  rgb,
} from "./model";
import { number } from "./number";
import { inset, SubjectBox } from "./SubjectBox";
import { Select, Slider, Toggle } from "./ui";

const adjustments = [
  { key: "brightness", label: "Brightness", min: 25, max: 200 },
  { key: "contrast", label: "Contrast", min: 25, max: 200 },
  { key: "saturation", label: "Saturation", min: 0, max: 200 },
  { key: "sharpness", label: "Sharpness", min: 0, max: 300 },
  { key: "simplify", label: "Simplify", min: 0, max: 100 },
] as const;
const margins = [
  { key: "gutter", label: "Binding margin", min: 0.5, max: 1.5 },
  { key: "margin", label: "Other margins", min: 0.25, max: 1 },
  { key: "bleed", label: "Bleed", min: 0, max: 0.25 },
] as const;
/** Dark text on light swatches, using Rec. 601 luma. */
function ink(hex: string) {
  const [r, g, b] = rgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 149 ? "#192429" : "white";
}

interface Props {
  page: Page | undefined;
  book: Book;
  result: Preview | undefined;
  change: (patch: Partial<Book>, continuous?: boolean) => void;
  palette: () => void;
  uploadCover: (key: "front_photo" | "back_photo", file: File) => void;
  coverThumbs: Record<string, string>;
}
export function Inspector({
  page,
  book,
  result,
  change,
  palette,
  uploadCover,
  coverThumbs,
}: Props): JSX.Element {
  const [tab, setTab] = useState("Mosaic");
  const edit = page?.edit ?? book.defaults;
  const g = result?.grid;
  const colors = book.markers.length ? book.markers : (result?.markers ?? []);
  function update(patch: Partial<Page>, continuous = false) {
    change(
      { pages: book.pages.map((p) => (p === page ? { ...p, ...patch } : p)) },
      continuous,
    );
  }
  function tune(patch: Partial<Edit>, continuous = false) {
    const next = { ...edit, ...patch };
    if (page) {
      update({ edit: next }, continuous);
    } else {
      change({ defaults: next }, continuous);
    }
  }
  const diameter = ((g?.diameter ?? 0) * 25.4) / 72;
  const space = (((g?.pitch ?? 0) - (g?.diameter ?? 0)) * 25.4) / 72;
  const print = (patch: Partial<Print>, continuous = false) => {
    change({ print: { ...book.print, ...patch } }, continuous);
  };
  return (
    <aside className="inspector">
      <nav className="tabs row">
        {Object.entries({
          Mosaic: CirclesFourIcon,
          Photo: SlidersHorizontalIcon,
          Print: FileTextIcon,
        }).map(([key, Icon]) => (
          <button
            type="button"
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
            }}
          >
            <Icon />
            {key}
          </button>
        ))}
      </nav>
      <div className="settings" key={tab}>
        {tab === "Mosaic" ? (
          <>
            <section>
              <h3 className="row spread">
                Dot grid
                <button
                  type="button"
                  title="Reset grid"
                  aria-label="Reset grid"
                  className="icon"
                  onClick={() =>
                    tune({
                      physical: false,
                      diameter_mm: 3.5,
                      gap_mm: 0.5,
                      size: 0.9,
                      columns: 48,
                      shape: "circle",
                      dither: false,
                    })
                  }
                >
                  <ArrowCounterClockwiseIcon />
                </button>
              </h3>
              <div className="shapes">
                {(["circle", "staggered", "square", "hexagon"] as const).map(
                  (shape) => (
                    <button
                      type="button"
                      key={shape}
                      aria-pressed={edit.shape === shape}
                      onClick={() => tune({ shape })}
                    >
                      <span className={`pattern ${shape}`}>
                        {Array.from({ length: 9 }, (_, i) => (
                          <i key={i} />
                        ))}
                      </span>
                      {shape === "hexagon"
                        ? "Hex"
                        : shape === "staggered"
                          ? "Offset"
                          : shape === "square"
                            ? "Square"
                            : "Circle"}
                    </button>
                  ),
                )}
              </div>
              {edit.physical ? (
                <>
                  <Slider
                    label="Dot diameter"
                    unit=" mm"
                    min={2.5}
                    max={8}
                    step={0.1}
                    value={edit.diameter_mm}
                    onChange={(v) => tune({ diameter_mm: v }, true)}
                  />
                  <Slider
                    label="Dot spacing"
                    unit=" mm"
                    min={0.4}
                    max={4}
                    step={0.05}
                    value={edit.gap_mm}
                    onChange={(v) => tune({ gap_mm: v }, true)}
                    hint={g ? `${g.cols} across · ${g.rows} rows` : undefined}
                  />
                </>
              ) : (
                <>
                  {" "}
                  <Slider
                    label="Dots across"
                    min={16}
                    max={90}
                    value={edit.columns}
                    onChange={(v) => tune({ columns: v }, true)}
                  />
                  <Slider
                    label="Dot size"
                    min={50}
                    max={96}
                    unit="%"
                    value={edit.size * 100}
                    onChange={(v) => tune({ size: v / 100 }, true)}
                    hint={
                      g
                        ? `${diameter.toFixed(2)} mm diameter · ${space.toFixed(
                            2,
                          )} mm gap`
                        : undefined
                    }
                  />
                </>
              )}
              <Toggle
                label="Set dimensions in mm"
                value={edit.physical}
                onChange={(physical) => tune({ physical })}
              />
              {g && g.font < 4 && (
                <p role="alert">
                  Numbers below 4 pt. Reduce dots across or increase dot size to
                  export.
                </p>
              )}
            </section>
            <section>
              <h3 className="row spread">
                Color palette
                <button type="button" onClick={palette} className="link">
                  Edit palette
                </button>
              </h3>
              <button
                type="button"
                className="palette-type row"
                onClick={palette}
              >
                <SwatchesIcon />
                {book.markers.length ? "Fixed markers" : "Auto from photos"}
                <CaretDownIcon className="ml-auto" />
              </button>
              {!book.markers.length && (
                <Slider
                  label="Colors"
                  min={2}
                  max={MAX_MARKERS}
                  value={book.colors}
                  onChange={(v) => change({ colors: v }, true)}
                />
              )}
              <div className="swatches">
                {colors.map((m, i) => (
                  <button
                    type="button"
                    key={m.code}
                    aria-label={`Marker ${number(i)} ${m.hex}`}
                    onClick={palette}
                    title={[number(i), m.code, m.name, m.hex].join(" ")}
                    style={{ background: m.hex, color: ink(m.hex) }}
                  >
                    {number(i)}
                  </button>
                ))}
              </div>
              <small>Shared across all pages</small>
            </section>
            <section>
              <h3 className="row">
                <FadersHorizontalIcon /> Details
              </h3>
              <Toggle
                label="Dithering"
                value={edit.dither}
                onChange={(dither) => tune({ dither })}
              />
              <Toggle
                label="Preserve faces"
                value={edit.faces}
                onChange={(faces) => tune({ faces })}
              />
              {page && (
                <Toggle
                  label="Page color legend"
                  value={page.legend}
                  onChange={(legend) => update({ legend })}
                />
              )}
              {page && (
                <label className="stack">
                  Max markers on this page
                  <input
                    type="number"
                    min={0}
                    max={MAX_MARKERS}
                    step={1}
                    value={page.max_markers ?? 0}
                    onChange={(e) => {
                      const v = e.target.valueAsNumber;
                      if (Number.isInteger(v)) {
                        update({
                          max_markers: Math.min(MAX_MARKERS, Math.max(0, v)),
                        });
                      }
                    }}
                  />
                  <small>
                    0 uses the whole palette. White paper does not count.
                  </small>
                </label>
              )}
            </section>
          </>
        ) : tab === "Photo" ? (
          <>
            <section>
              <h3>Crop & position</h3>
              <Select
                label="Framing"
                value={edit.fit}
                options={{ fill: "Crop to fill", fit: "Fit entire photo" }}
                onChange={(v) => tune({ fit: v as Edit["fit"] })}
              />
              {edit.fit === "fill" && (
                <Slider
                  label="Crop zoom"
                  min={100}
                  max={500}
                  unit="%"
                  value={edit.zoom * 100}
                  onChange={(v) => tune({ zoom: v / 100 }, true)}
                />
              )}
              <Slider
                label="Horizontal position"
                unit="%"
                value={edit.x * 100}
                onChange={(v) => tune({ x: v / 100 }, true)}
              />
              <Slider
                label="Vertical position"
                unit="%"
                value={edit.y * 100}
                onChange={(v) => tune({ y: v / 100 }, true)}
              />
            </section>
            <section>
              <h3>Adjustments</h3>
              {adjustments.map(({ key, label, min, max }) => (
                <Slider
                  key={key}
                  label={label}
                  min={min}
                  max={max}
                  unit="%"
                  value={edit[key] * 100}
                  onChange={(v) => tune({ [key]: v / 100 }, true)}
                />
              ))}
              <Toggle
                label="Replace background"
                value={!!edit.background}
                onChange={(v) => tune({ background: v ? "#FFFFFF" : null })}
              />
              {edit.background && (
                <>
                  <Select
                    label="Background method"
                    value={edit.subject ? "subject" : "corners"}
                    options={{
                      corners: "Plain backdrop",
                      subject: "Select subject",
                    }}
                    onChange={(v) =>
                      tune({ subject: v === "subject" ? inset : null })
                    }
                  />
                  <label className="row spread">
                    Background
                    <input
                      type="color"
                      value={edit.background}
                      onChange={(e) => tune({ background: e.target.value })}
                    />
                  </label>
                  {edit.subject ? (
                    <SubjectBox
                      image={result?.selection}
                      box={edit.subject}
                      change={(subject) => tune({ subject })}
                    />
                  ) : (
                    <>
                      <small>
                        Replaces similar colors connected to the corners.
                      </small>
                      <Slider
                        label="Tolerance"
                        max={150}
                        value={edit.tolerance}
                        onChange={(v) => tune({ tolerance: v }, true)}
                      />
                    </>
                  )}
                </>
              )}
            </section>
          </>
        ) : (
          <PrintSettings
            pages={book.pages}
            p={book.print}
            update={print}
            font={g?.font}
            uploadCover={uploadCover}
            coverThumbs={coverThumbs}
          />
        )}
        {tab !== "Print" && page && (
          <section>
            <button
              type="button"
              className="btn w-full"
              onClick={() =>
                change({
                  defaults: edit,
                  pages: book.pages.map((p) => ({ ...p, edit })),
                })
              }
            >
              Apply edits to all pages
            </button>
            <button
              type="button"
              className="link self-center"
              onClick={() => update({ edit: book.defaults })}
            >
              Restore book defaults
            </button>
          </section>
        )}
      </div>
    </aside>
  );
}

function PrintSettings({
  pages,
  p,
  update,
  font,
  uploadCover,
  coverThumbs,
}: {
  pages: Page[];
  p: Print;
  update: (patch: Partial<Print>, continuous?: boolean) => void;
  font: number | undefined;
  uploadCover: (key: "front_photo" | "back_photo", file: File) => void;
  coverThumbs: Record<string, string>;
}): JSX.Element {
  return (
    <>
      <section>
        <h3>Book setup</h3>
        <Select
          label="Trim size"
          options={["Letter", "A4", "A5", "8 × 8", "Custom"]}
          value={p.paper}
          onChange={(paper) => update({ paper })}
        />
        {p.paper === "Custom" && (
          <>
            {(["width", "height"] as const).map((k) => (
              <Slider
                key={k}
                label={k === "width" ? "Width" : "Height"}
                min={5}
                max={18}
                step={0.125}
                unit=" in"
                value={p[k]}
                onChange={(v) => update({ [k]: v }, true)}
              />
            ))}
          </>
        )}
        <Select
          label="Orientation"
          value={p.landscape ? "Landscape" : "Portrait"}
          options={["Portrait", "Landscape"]}
          onChange={(v) => update({ landscape: v === "Landscape" })}
        />
        <div className="row">
          <Select
            label="Binding"
            value={p.binding}
            options={["Wire-O", "Spiral"]}
            onChange={(binding) => update({ binding })}
          />
          <Select
            label="Edge"
            value={p.side}
            options={{
              left: "Left",
              right: "Right",
              top: "Top",
              bottom: "Bottom",
            }}
            onChange={(side) => update({ side })}
          />
        </div>
        <Select
          label="Printing"
          options={{
            single: "Single-sided",
            double: "Duplex · mirrored margins",
            blanks: "Duplex · blank backs",
          }}
          value={p.sides}
          onChange={(sides) => update({ sides })}
        />
        {margins.map(({ key, label, min, max }) => (
          <Slider
            key={key}
            label={label}
            value={p[key]}
            min={min}
            max={max}
            step={0.025}
            unit=" in"
            onChange={(v) => {
              update({ [key]: v }, true);
            }}
          />
        ))}
      </section>
      <section>
        <h3>Numbers & lines</h3>
        <Slider
          label="Outline"
          min={0.2}
          max={1}
          step={0.05}
          unit=" pt"
          value={p.outline}
          onChange={(outline) => update({ outline }, true)}
        />
        <Slider
          label="Maximum type size"
          min={4}
          max={12}
          step={0.25}
          unit=" pt"
          value={p.font}
          onChange={(font) => update({ font }, true)}
          hint={
            font ? `Fitted to ${font.toFixed(1)} pt on this page` : undefined
          }
        />
        <Slider
          label="Number opacity"
          min={20}
          unit="%"
          value={p.opacity * 100}
          onChange={(v) => update({ opacity: v / 100 }, true)}
        />
      </section>
      <section>
        <h3>Book sections</h3>
        <label className="stack">
          Dedication
          <textarea
            maxLength={400}
            placeholder="Leave blank to omit"
            value={p.dedication}
            onChange={(e) => update({ dedication: e.target.value }, true)}
          />
        </label>
        <Toggle
          label="Instructions"
          value={p.instructions}
          onChange={(instructions) => update({ instructions })}
        />
        <Toggle
          label="Marker reference"
          value={p.reference}
          onChange={(reference) => update({ reference })}
        />
        <small>
          Marker codes and names automatically include a reference sheet.
        </small>
        <Select
          label="Answer key"
          options={{
            0: "Off",
            1: "One per sheet",
            4: "Four per sheet",
            9: "Nine per sheet",
          }}
          value={String(p.answers)}
          onChange={(v) => update({ answers: Number(v) })}
        />
      </section>
      <section>
        <h3>Cover artwork</h3>
        {(["front_photo", "back_photo"] as const).map((key, i) => (
          <Select
            key={key}
            label={i ? "Back cover" : "Front cover"}
            value={p[key] ?? ""}
            options={{
              "": i ? "Last mosaic" : "First mosaic",
              ...Object.fromEntries(
                pages.map((page) => [page.photo, `Photo · ${page.name}`]),
              ),
              ...(p[key] && !pages.some((page) => page.photo === p[key])
                ? { [p[key]]: "Uploaded image" }
                : {}),
            }}
            onChange={(v) => update({ [key]: v || null })}
          />
        ))}
        {(["front_photo", "back_photo"] as const).map((key, i) => {
          const id = p[key];
          const uploaded =
            id !== null && !pages.some((page) => page.photo === id);
          const thumb = uploaded ? coverThumbs[id] : undefined;
          return (
            <div className="stack" key={key}>
              <label className="stack">
                {i ? "Upload back cover image" : "Upload front cover image"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      uploadCover(key, file);
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              {thumb && (
                <img
                  src={thumb}
                  alt={i ? "Uploaded back cover" : "Uploaded front cover"}
                  className="cover-thumb"
                />
              )}
            </div>
          );
        })}
        <label className="stack">
          Back cover message
          <textarea
            value={p.back}
            maxLength={240}
            onChange={(e) => update({ back: e.target.value }, true)}
          />
        </label>
        <small>
          Photos use the uncropped original at 300 ppi or higher. Small images
          print smaller.
        </small>
      </section>
    </>
  );
}
