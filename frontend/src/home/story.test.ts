import { expect, it } from "vitest";

import {
  closeUp,
  COLS,
  contain,
  fly,
  FOX,
  LENGTH,
  MARKERS,
  moment,
  PAGES,
  rest,
  ROWS,
  shelf,
  skyline,
  travel,
} from "./story";

const sizes = [
  { width: 360, height: 560 },
  { width: 390, height: 664 },
  { width: 834, height: 1112 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
  { width: 3440, height: 1440 },
];

it("ships whole pages that share one marker table", () => {
  expect(PAGES[FOX]?.name).toBe("The Red Fox");
  for (const { marks } of PAGES) {
    expect(marks).toHaveLength(COLS * ROWS);
    expect(marks.every((m) => m >= 0 && m < MARKERS.length)).toBe(true);
  }
});
it("moves through the chapters and markers in order", () => {
  const story = Array.from({ length: 91 }, (_, i) => moment(i / 20));
  const chapters = story.map((m) => m.chapter);
  const markers = story.map((m) => m.marker);
  expect(chapters).toEqual(chapters.slice().sort());
  expect([...new Set(chapters)]).toEqual([0, 1, 2, 3]);
  expect([...new Set(markers)]).toEqual(MARKERS.map((_, i) => i));
  expect(moment(0)).toMatchObject({
    night: 0,
    sun: 0,
    dock: 0,
    fit: 0,
    fill: 0,
  });
  expect(moment(LENGTH)).toMatchObject({ sun: 1, dock: 1, shrink: 1, rise: 1 });
});
it("rests on finished states when motion is reduced", () => {
  expect(rest(0.5)).toBe(0);
  expect(moment(rest(1))).toMatchObject({ night: 1, dock: 1, fit: 1, drop: 1 });
  expect(moment(rest(2.9))).toMatchObject({ fill: 1, sun: 0, shrink: 0 });
  expect(moment(rest(3.6))).toEqual(moment(LENGTH));
});
it.each(sizes)("fills a $width × $height screen", (size) => {
  const { x, y, pitch } = closeUp(size);
  expect(x).toBeLessThanOrEqual(0);
  expect(x + COLS * pitch).toBeGreaterThanOrEqual(size.width);
  expect(y + ROWS * pitch).toBeGreaterThan(size.height);
  expect(pitch).toBeGreaterThanOrEqual(30);
});
it.each(sizes)("keeps book pages apart at $width × $height", (size) => {
  const box = { x: 20, y: 200, w: size.width - 40, h: size.height / 2 };
  const places = shelf(box, PAGES.length);
  for (const { x, y, pitch } of places) {
    expect(x).toBeGreaterThanOrEqual(box.x - 0.01);
    expect(y).toBeGreaterThanOrEqual(box.y - 0.01);
    expect(x + COLS * pitch).toBeLessThanOrEqual(box.x + box.w + 0.01);
    expect(y + ROWS * pitch).toBeLessThanOrEqual(box.y + box.h + 0.01);
  }
  expect(new Set(places.map((p) => `${p.x} ${p.y}`)).size).toBe(4);
});
it("piles dots around the words, including columns still off screen", () => {
  const camera = { x: -300, y: 0, pitch: 30 };
  const words = { x: 20, y: 100, w: 350, h: 200 };
  const limits = skyline(camera, [words], 60, 390);
  expect(limits).toHaveLength(COLS);
  expect(Math.min(...limits)).toBeGreaterThan(words.y + words.h);
});
it("starts and ends a camera move exactly on its two places", () => {
  const a = closeUp({ width: 390, height: 664 });
  const b = contain({ x: 20, y: 180, w: 350, h: 420 });
  expect(travel(a, b, 0)).toEqual(a);
  const end = travel(a, b, 1);
  expect(end.x).toBeCloseTo(b.x);
  expect(end.y).toBeCloseTo(b.y);
  expect(end.pitch).toBeCloseTo(b.pitch);
});

it("moves the stacked name into one line without the parts touching", () => {
  const dot = {
    from: { x: 10, y: 70, w: 240, h: 140 },
    to: { x: 57, y: 20, w: 34, h: 20 },
  };
  const book = {
    from: { x: 10, y: 196, w: 354, h: 140 },
    to: { x: 91, y: 20, w: 50, h: 20 },
  };
  expect(fly(dot, book, 0)).toEqual({ x: 0, y: 0, scale: 1 });
  const end = fly(dot, book, 1);
  expect(book.from.x + end.x).toBeCloseTo(book.to.x);
  expect(book.from.y + end.y).toBeCloseTo(book.to.y);
  expect(book.from.h * end.scale).toBeCloseTo(book.to.h);
  for (let t = 0; t <= 1; t += 0.05) {
    const a = fly(dot, dot, t);
    const b = fly(dot, book, t);
    const right = book.from.x + b.x - (dot.from.x + a.x + dot.from.w * a.scale);
    const below = book.from.y + b.y - (dot.from.y + a.y);
    // Beside the first part, or a whole line below it.
    expect(right > -1 || below > 125 * a.scale).toBe(true);
  }
});
