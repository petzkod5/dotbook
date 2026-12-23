// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { move, type Page } from "./model";
import { Palette, parsePalette } from "./Palette";
import { inset, SubjectBox } from "./SubjectBox";
import { Slider, Toggle } from "./ui";

it("exposes the actual grid and toggle values", () => {
  const adjust = vi.fn();
  render(
    <>
      <Slider label="Columns" value={45} onChange={adjust} />
      <Toggle label="Dither" value={true} onChange={adjust} />
    </>,
  );
  fireEvent.change(screen.getByRole("slider"), { target: { value: "48" } });
  expect(adjust).toHaveBeenCalledWith(48);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(adjust).toHaveBeenCalledWith(false);
});
it("preserves CSV codes, commas, names and hex values across formats", () => {
  const rows = parsePalette(
    'code,name,hex\nB01,"Sky, light",#aabbcc\n35,Deep,#223355',
  );
  expect(rows[0]).toEqual({ code: "B01", name: "Sky, light", hex: "#AABBCC" });
  expect(parsePalette(JSON.stringify(rows))).toEqual(rows);
  expect(() => parsePalette(JSON.stringify([rows[0], rows[0]]))).toThrow();
  expect(() => parsePalette("#000000, nope")).toThrow();
});
it("accepts 128 palette markers and rejects 129", () => {
  const hexes = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      (i * 7919).toString(16).padStart(6, "0"),
    ).join(",");
  expect(parsePalette(hexes(128))).toHaveLength(128);
  expect(() => parsePalette(hexes(129))).toThrow("Use 1–128 markers.");
});
it("edits a real marker without changing another number", () => {
  const apply = vi.fn();
  const colors = parsePalette("FFFFFF,000000");
  render(<Palette markers={colors} apply={apply} close={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Code 02"), {
    target: { value: "N5" },
  });
  fireEvent.change(screen.getByLabelText("R 02"), { target: { value: "255" } });
  fireEvent.click(screen.getByText("Apply fixed palette"));
  expect(apply).toHaveBeenCalledWith([
    colors[0],
    { code: "N5", name: "", hex: "#FF0000" },
  ]);
});
it("reorders without mutating the undo snapshot", () => {
  const pages = [{ id: "a" }, { id: "b" }, { id: "c" }] as Page[];
  expect(move(pages, 0, 2).map((p) => p.id)).toEqual(["b", "c", "a"]);
  expect(pages[0]?.id).toBe("a");
});

it("constrains subject bounds and resets a selection", () => {
  const change = vi.fn();
  render(<SubjectBox change={change} box={{ ...inset, left: 0.25 }} />);
  fireEvent.change(screen.getByLabelText("Box right"), {
    target: { value: "27" },
  });
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain(
    "Enclose the subject",
  );
  fireEvent.click(screen.getByText("Reset selection"));
  expect(change).toHaveBeenCalledWith(inset);
});
