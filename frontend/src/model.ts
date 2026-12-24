export interface Marker {
  code: string;
  name: string;
  hex: string;
}
export interface Subject {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Edit {
  physical: boolean;
  diameter_mm: number;
  gap_mm: number;
  columns: number;
  size: number;
  shape: "circle" | "staggered" | "square" | "hexagon";
  dither: boolean;
  fit: "fill" | "fit";
  zoom: number;
  x: number;
  y: number;
  brightness: number;
  contrast: number;
  saturation: number;
  sharpness: number;
  simplify: number;
  faces: boolean;
  background: string | null;
  subject: Subject | null;
  tolerance: number;
}
export interface Page {
  id: string;
  photo: string;
  name: string;
  edit: Edit;
  legend: boolean;
  /** Most palette markers this page may use, not counting paper. 0 or missing means no limit. */
  max_markers?: number;
}
export interface Print {
  paper: string;
  width: number;
  height: number;
  landscape: boolean;
  binding: string;
  side: string;
  gutter: number;
  margin: number;
  bleed: number;
  sides: string;
  outline: number;
  font: number;
  opacity: number;
  answers: number;
  instructions: boolean;
  reference: boolean;
  dedication: string;
  front_photo: string | null;
  back_photo: string | null;
  back: string;
}
export interface Book {
  version: 1;
  title: string;
  pages: Page[];
  defaults: Edit;
  colors: number;
  markers: Marker[];
  print: Print;
}
export interface Project {
  id: string;
  revision: number;
  book: Book;
}
export interface Preview {
  markers: Marker[];
  indices: number[][];
  /** Local key number per global marker, or null when the page prints no dot. */
  numbers: (number | null)[];
  processed: string | null;
  selection: string | null;
  grid: {
    cols: number;
    rows: number;
    pitch: number;
    step: number;
    diameter: number;
    width: number;
    height: number;
    font: number;
    stagger: boolean;
  };
}
export interface Preflight {
  width: number;
  height: number;
  minimum_font: number;
  minimum_gap: number;
  too_small: number[];
}
/** FastAPI reports a message string or a list of validation errors. */
interface Failure {
  detail?: string | { msg?: string }[];
}
export const MAX_PAGES = 100;
export const MAX_MARKERS = 128;
export const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_BOOK = 500 * 1024 * 1024;

export function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function defaultEdit(): Edit {
  return {
    physical: false,
    diameter_mm: 3.5,
    gap_mm: 0.5,
    columns: 48,
    size: 0.9,
    shape: "circle",
    dither: false,
    fit: "fill",
    zoom: 1,
    x: 0.5,
    y: 0.5,
    brightness: 1,
    contrast: 1.08,
    saturation: 1.08,
    sharpness: 1.3,
    simplify: 0,
    faces: false,
    background: null,
    subject: null,
    tolerance: 35,
  };
}

export function defaultPrint(): Print {
  return {
    paper: "Letter",
    width: 8.5,
    height: 11,
    landscape: false,
    binding: "Wire-O",
    side: "left",
    gutter: 0.75,
    margin: 0.375,
    bleed: 0,
    sides: "single",
    outline: 0.45,
    font: 6,
    opacity: 0.55,
    answers: 0,
    instructions: false,
    reference: false,
    dedication: "",
    front_photo: null,
    back_photo: null,
    back: "",
  };
}

export function defaultBook(title = "Untitled book"): Book {
  return {
    version: 1,
    title,
    pages: [],
    defaults: defaultEdit(),
    colors: 16,
    markers: [],
    print: defaultPrint(),
  };
}

/** The label a page prints for a global marker, or null for paper and unused markers. */
export function cellLabel(
  numbers: (number | null)[],
  index: number,
): string | null {
  const local = numbers[index];
  return local == null ? null : String(local).padStart(2, "0");
}
/** The text to show for a rejected promise or caught exception. */
export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
export function rgb(hex: string): [number, number, number] {
  const channel = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16) || 0;
  return [channel(1), channel(3), channel(5)];
}
export async function request(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const result = await fetch(`/api/${path}`, init);
  if (!result.ok) {
    const { detail } = (await result.json().catch(() => ({}))) as Failure;
    throw new Error(
      typeof detail === "string"
        ? detail
        : (detail?.[0]?.msg ?? "Could not connect to DotBook Studio."),
    );
  }
  return result;
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>;
}
export function download(file: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 30000);
}
export function move(pages: Page[], from: number, to: number): Page[] {
  const next = pages.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
