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
/** FastAPI reports a message string or a list of validation errors. */
interface Failure {
  detail?: string | { msg?: string }[];
}
export const number = (i: number): string => String(i + 1).padStart(2, "0");
export const photoUrl = (id: string, page: Page, thumb = false): string =>
  `/api/books/${id}/photos/${page.photo}${thumb ? "?thumb=true" : ""}`;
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
