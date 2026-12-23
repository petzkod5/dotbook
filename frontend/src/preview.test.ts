import { expect, it } from "vitest";

import { cellLabel } from "./model";

it("labels preview cells with the page's own key numbers", () => {
  // Global markers 0 and 3 are unused on this page, and marker 1 is white paper.
  const numbers = [null, null, 1, null, 2];
  expect(cellLabel(numbers, 2)).toBe("01");
  expect(cellLabel(numbers, 4)).toBe("02");
  expect(cellLabel(numbers, 1)).toBeNull();
  expect(cellLabel(numbers, 0)).toBeNull();
});

it("pads three-digit page numbers and keeps two digits below 100", () => {
  expect(cellLabel([9], 0)).toBe("09");
  expect(cellLabel([100], 0)).toBe("100");
});
