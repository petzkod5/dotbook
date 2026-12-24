/** Pure timing and geometry for the home page. One unit of scroll is one screen height. */
import art from "./art.json" with { type: "json" };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Where a page of dots sits: its top left corner and the distance between dots. */
export interface Camera {
  x: number;
  y: number;
  pitch: number;
}
export type Chapter = 0 | 1 | 2 | 3;
export interface Moment {
  chapter: Chapter;
  /** The marker being dabbed. */
  marker: number;
  /** How far the dark and the yellow paint have risen up the screen. */
  night: number;
  sun: number;
  /** The name's way from the hero to the header. */
  dock: number;
  /** Close-up to whole page, then whole page to its place in the book. */
  fit: number;
  shrink: number;
  /** How much of the fox page, its color and the other pages has arrived. */
  drop: number;
  fill: number;
  rise: number;
}
export interface Size {
  width: number;
  /** The visible height with browser toolbars showing. */
  height: number;
}

export const { cols: COLS, rows: ROWS, markers: MARKERS } = art;
export const PAGES: { name: string; marks: number[] }[] = art.pages.map(
  ({ name, cells }) => ({
    name,
    marks: Array.from(cells, (c) => Number.parseInt(c, 16)),
  }),
);
/** The hero starts on the fox. The other pages join it at the end. */
export const FOX = 1;
/** Screens of scrolling before the hero comes to rest. */
export const LENGTH = 4.5;

const clamp = (v: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, v));
const span = (v: number, from: number, to: number) =>
  clamp((v - from) / (to - from));
const ease = (v: number) => v * v * (3 - 2 * v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export function moment(screens: number): Moment {
  const night = span(screens, 0.05, 0.9);
  const fill = span(screens, 1.1, 2.5);
  const sun = span(screens, 3, 3.8);
  let chapter: Chapter = 0;
  if (sun > 0.5) {
    chapter = 3;
  } else if (fill === 1) {
    chapter = 2;
  } else if (screens > 0.95) {
    chapter = 1;
  }
  return {
    chapter,
    marker: Math.min(MARKERS.length - 1, Math.floor(fill * MARKERS.length)),
    night,
    sun,
    // Ends well before the dark paint reaches the header.
    dock: ease(span(screens, 0.04, 0.46)),
    fit: ease(span(screens, 0.2, 1)),
    shrink: ease(span(screens, 3.05, 3.55)),
    drop: span(screens, 0.72, 1.2),
    fill,
    rise: span(screens, 3.45, 4.1),
  };
}

/** A part of the name: its place in the hero and in the header. */
export interface Flight {
  from: Rect;
  to: Rect;
}

/**
 * How far a part of the name has moved and shrunk. It keeps its place beside the first part.
 * On upright screens it starts below that part, moves out to the right, then up into line.
 */
export function fly(
  first: Flight,
  { from, to }: Flight,
  t: number,
): { x: number; y: number; scale: number } {
  const end = to.h / from.h;
  const scale = mix(1, end, t);
  const right = mix(
    from.x - first.from.x,
    (to.x - first.to.x) / end,
    ease(span(t, 0.05, 0.6)),
  );
  const down = mix(
    from.y - first.from.y,
    (to.y - first.to.y) / end,
    ease(span(t, 0.6, 1)),
  );
  // The name shrinks first and climbs later, to pass under the header button on a phone.
  return {
    x: mix(first.from.x, first.to.x, t) + right * scale - from.x,
    y: mix(first.from.y, first.to.y, t ** 6) + down * scale - from.y,
    scale,
  };
}

/** With reduced motion each chapter shows its finished state instead of moving there. */
export function rest(screens: number): number {
  const { chapter } = moment(screens);
  if (chapter === 0) {
    return 0;
  }
  if (chapter === 1) {
    return Math.max(screens, 1.25);
  }
  return chapter === 2 ? 2.8 : LENGTH;
}

/** Fits a whole page of dots in the middle of a box. */
export function contain(box: Rect): Camera {
  const pitch = Math.max(1, Math.min(box.w / COLS, box.h / ROWS));
  return {
    x: box.x + (box.w - pitch * COLS) / 2,
    y: box.y + (box.h - pitch * ROWS) / 2,
    pitch,
  };
}

/** The opening close-up. Dots run off the sides and the bottom of any screen. */
export function closeUp({ width, height }: Size): Camera {
  const pitch = Math.max(
    clamp(Math.sqrt(width * height) / 21, 30, 64),
    width / (COLS - 2),
  );
  const focus = width > height ? width * 0.82 : width / 2;
  return {
    x: clamp(focus - 20.5 * pitch, width - COLS * pitch, 0),
    y: height - 35.6 * pitch,
    pitch,
  };
}

/** Lays pages in one row or two, whichever makes them larger. */
export function shelf(box: Rect, count: number): Camera[] {
  const layouts = [1, 2].map((rows) => {
    const cols = Math.ceil(count / rows);
    const gap = clamp(box.w * 0.025, 10, 32);
    const cell = contain({
      x: 0,
      y: 0,
      w: (box.w - gap * (cols - 1)) / cols,
      h: (box.h - gap * (rows - 1)) / rows,
    });
    return { rows, cols, gap, pitch: cell.pitch };
  });
  const [wide, tall] = layouts;
  const best = wide && tall && tall.pitch > wide.pitch ? tall : wide;
  if (!best) {
    return [];
  }
  const { cols, rows, gap, pitch } = best;
  const w = pitch * COLS + gap;
  const h = pitch * ROWS + gap;
  const left = box.x + (box.w - (w * cols - gap)) / 2;
  const top = box.y + (box.h - (h * rows - gap)) / 2;
  return Array.from({ length: count }, (_, i) => ({
    x: left + w * (i % cols),
    y: top + h * Math.floor(i / cols),
    pitch,
  }));
}

/** Moves between two cameras. Pitch changes by ratio, so the zoom speed looks constant. */
export function travel(a: Camera, b: Camera, t: number): Camera {
  if (t === 0) {
    return a;
  }
  const pitch = a.pitch * (b.pitch / a.pitch) ** t;
  const middle = (c: Camera, edge: number, count: number) =>
    edge + (c.pitch * count) / 2;
  return {
    x: mix(middle(a, a.x, COLS), middle(b, b.x, COLS), t) - (pitch * COLS) / 2,
    y: mix(middle(a, a.y, ROWS), middle(b, b.y, ROWS), t) - (pitch * ROWS) / 2,
    pitch,
  };
}

/** A repeatable value from 0 to 1 for each integer. */
export function noise(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * How high each column of the opening pile may reach without touching the words. Columns
 * past the edge of the screen copy the edge, because the words are still there when they
 * come into view.
 */
export function skyline(
  camera: Camera,
  words: Rect[],
  top: number,
  width: number,
): number[] {
  const gap = camera.pitch * 0.55;
  return Array.from({ length: COLS }, (_, col) => {
    const left = clamp(camera.x + col * camera.pitch, 0, width - camera.pitch);
    const right = left + camera.pitch;
    const clear = words
      .filter((r) => r.x - gap < right && r.x + r.w + gap > left)
      .map((r) => r.y + r.h + gap);
    return (
      Math.max(top, ...clear) + Math.floor(noise(col) * 2.6) * camera.pitch
    );
  });
}
