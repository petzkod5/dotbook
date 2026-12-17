// @vitest-environment jsdom
import { SubjectBox, inset } from "./SubjectBox";
import { expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { Slider, Toggle } from "./ui";
import { Palette, parsePalette } from "./Palette";
import { move, type Page } from "./model";

it("exposes the actual grid and toggle values", () => {
  const adjust = vi.fn();
  const view = render(
    <>
      <Slider label="Columns" value={45} onChange={adjust} />
      <Toggle label="Dither" value={true} onChange={adjust} />
    </>,
  );
  fireEvent.change(view.getByRole("slider"), { target: { value: "48" } });
  expect(adjust).toHaveBeenCalledWith(48);
  fireEvent.click(view.getByRole("checkbox"));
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
it("edits a real marker without changing another number", () => {
  const apply = vi.fn();
  const colors = parsePalette("FFFFFF,000000");
  const view = render(
    <Palette markers={colors} apply={apply} close={vi.fn()} />,
  );
  fireEvent.change(view.getByLabelText("Code 02"), { target: { value: "N5" } });
  fireEvent.change(view.getByLabelText("R 02"), { target: { value: "255" } });
  fireEvent.click(view.getByText("Apply fixed palette"));
  expect(apply).toHaveBeenCalledWith([
    colors[0],
    { code: "N5", name: "", hex: "#FF0000" },
  ]);
});
it("reorders without mutating the undo snapshot", () => {
  const pages = [{ id: "a" }, { id: "b" }, { id: "c" }] as Page[];
  expect(move(pages, 0, 2).map((p) => p.id)).toEqual(["b", "c", "a"]);
  expect(pages[0].id).toBe("a");
});

it("constrains subject bounds and resets a selection", () => {
  const change = vi.fn();
  const view = render(
    <SubjectBox change={change} box={{ ...inset, left: 0.25 }} />,
  );
  fireEvent.change(view.getByLabelText("Box right"), {
    target: { value: "27" },
  });
  expect(change).not.toHaveBeenCalled();
  expect(view.getByRole("alert").textContent).toContain("Enclose the subject");
  fireEvent.click(view.getByText("Reset selection"));
  expect(change).toHaveBeenCalledWith(inset);
});
