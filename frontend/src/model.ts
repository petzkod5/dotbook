export type Marker = { code: string; name: string; hex: string };
export type Subject = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
export type Edit = {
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
};
export type Page = {
  id: string;
  photo: string;
  name: string;
  edit: Edit;
  legend: boolean;
};
export type Print = {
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
};
export type Book = {
  title: string;
  pages: Page[];
  defaults: Edit;
  colors: number;
  markers: Marker[];
  print: Print;
};
export type Project = { id: string; revision: number; book: Book };
export type Preview = {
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
};
export const number = (i: number) => String(i + 1).padStart(2, "0");
export const photoUrl = (id: string, page: Page, thumb = false) =>
  "/api/books/" + id + "/photos/" + page.photo + (thumb ? "?thumb=true" : "");
export async function request(path: string, init?: RequestInit) {
  const result = await fetch("/api/" + path, init);
  if (!result.ok) {
    const { detail } = await result.json().catch(() => ({}));
    throw Error(
      typeof detail === "string"
        ? detail
        : (detail?.[0]?.msg ?? "Could not connect to DotBook Studio."),
    );
  }
  return result;
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json();
}
export function download(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function move(pages: Page[], from: number, to: number) {
  const next = pages.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
