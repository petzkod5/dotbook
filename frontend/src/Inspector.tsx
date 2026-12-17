import { useState } from "react";
import {
  ArrowCounterClockwise,
  CaretDown,
  CirclesFour,
  FadersHorizontal,
  FileText,
  SlidersHorizontal,
  Swatches,
} from "@phosphor-icons/react";
import {
  type Book,
  type Page,
  type Edit,
  type Print,
  type Preview,
  number,
} from "./model";
import { SubjectBox, inset } from "./SubjectBox";
import { Slider, Toggle, Select } from "./ui";

type Props = {
  page?: Page;
  book: Book;
  result?: Preview;
  change: (patch: Partial<Book>, continuous?: boolean) => void;
  palette: () => void;
};
export function Inspector({ page, book, result, change, palette }: Props) {
  const [tab, show] = useState("Mosaic");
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
    if (page) update({ edit: next }, continuous);
    else change({ defaults: next }, continuous);
  }
  const diameter = ((g?.diameter ?? 0) * 25.4) / 72;
  const space = (((g?.pitch ?? 0) - (g?.diameter ?? 0)) * 25.4) / 72;
  const print = (patch: Partial<Print>, continuous = false) =>
    change({ print: { ...book.print, ...patch } }, continuous);
  return (
    <aside className="inspector">
      <nav className="tabs row">
        {Object.entries({
          Mosaic: CirclesFour,
          Photo: SlidersHorizontal,
          Print: FileText,
        }).map(([key, Icon]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => show(key)}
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
                  <ArrowCounterClockwise />
                </button>
              </h3>
              <div className="shapes">
                {(["circle", "staggered", "square", "hexagon"] as const).map(
                  (shape) => (
                    <button
                      key={shape}
                      aria-pressed={edit.shape === shape}
                      onClick={() => tune({ shape })}
                    >
                      <span className={"pattern " + shape}>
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
                    hint={
                      g ? g.cols + " across · " + g.rows + " rows" : undefined
                    }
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
                        ? diameter.toFixed(2) +
                          " mm diameter · " +
                          space.toFixed(2) +
                          " mm gap"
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
                <button onClick={palette} className="link">
                  Edit palette
                </button>
              </h3>
              <button className="palette-type row" onClick={palette}>
                <Swatches />
                {book.markers.length ? "Fixed markers" : "Auto from photos"}
                <CaretDown className="ml-auto" />
              </button>
              {!book.markers.length && (
                <Slider
                  label="Colors"
                  min={2}
                  max={48}
                  value={book.colors}
                  onChange={(v) => change({ colors: v }, true)}
                />
              )}
              <div className="swatches">
                {colors.map((m, i) => (
                  <button
                    key={i}
                    aria-label={"Marker " + number(i) + " " + m.hex}
                    onClick={palette}
                    title={[number(i), m.code, m.name, m.hex].join(" ")}
                    style={{
                      background: m.hex,
                      color:
                        [1, 3, 5].reduce(
                          (a, c, j) =>
                            a +
                            parseInt(m.hex.slice(c, c + 2), 16) *
                              [0.299, 0.587, 0.114][j],
                          0,
                        ) > 149
                          ? "#192429"
                          : "white",
                    }}
                  >
                    {number(i)}
                  </button>
                ))}
              </div>
              <small>Shared across all pages</small>
            </section>
            <section>
              <h3 className="row">
                <FadersHorizontal /> Details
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
              {(
                [
                  "brightness",
                  "contrast",
                  "saturation",
                  "sharpness",
                  "simplify",
                ] as const
              ).map((key) => (
                <Slider
                  key={key}
                  label={key[0].toUpperCase() + key.slice(1)}
                  min={["brightness", "contrast"].includes(key) ? 25 : 0}
                  max={
                    key === "simplify" ? 100 : key === "sharpness" ? 300 : 200
                  }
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
          />
        )}
        {tab !== "Print" && page && (
          <section>
            <button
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
}: {
  pages: Page[];
  p: Print;
  update: (patch: Partial<Print>, continuous?: boolean) => void;
  font?: number;
}) {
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
        {(["gutter", "margin", "bleed"] as const).map((k, i) => (
          <Slider
            key={k}
            label={["Binding margin", "Other margins", "Bleed"][i]}
            value={p[k]}
            min={[0.5, 0.25, 0][i]}
            max={[1.5, 1, 0.25][i]}
            step={0.025}
            unit=" in"
            onChange={(v) => update({ [k]: v }, true)}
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
            font
              ? "Fitted to " + font.toFixed(1) + " pt on this page"
              : undefined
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
                pages.map((page) => [page.photo, "Photo · " + page.name]),
              ),
            }}
            onChange={(v) => update({ [key]: v || null })}
          />
        ))}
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
