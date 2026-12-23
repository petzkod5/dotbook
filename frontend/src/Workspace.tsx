import {
  ArrowsInIcon,
  ArrowsOutIcon,
  CornersOutIcon,
  DotsNineIcon,
  ImageIcon as Photo,
  ImagesIcon,
  MinusIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SquareSplitHorizontalIcon,
  TextAaIcon,
} from "@phosphor-icons/react";
import { type JSX, useEffect, useRef, useState } from "react";

import { cellLabel, type Page, type Preview, type Print } from "./model";

const modes = {
  Original: Photo,
  Adjusted: SlidersHorizontalIcon,
  Mosaic: DotsNineIcon,
  Puzzle: TextAaIcon,
  Compare: SquareSplitHorizontalIcon,
};
export type Mode = keyof typeof modes;
function Art({
  result,
  page,
  style,
  puzzle,
}: {
  result: Preview;
  page: Page;
  style: Print;
  puzzle: boolean;
}): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }
    const { grid: g, markers, indices } = result;
    const scale = Math.min(5, 4000 / Math.max(g.width, g.height));
    canvas.width = Math.round(g.width * scale);
    canvas.height = Math.round(g.height * scale);
    ctx.scale(scale, scale);
    ctx.lineWidth = style.outline;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#9e9e9e";
    ctx.textAlign = "center";
    ctx.font = `${g.font}px Arial, sans-serif`;
    const r = g.diameter / 2;
    const dot = new Path2D();
    if (page.edit.shape === "square") {
      dot.rect(-r, -r, 2 * r, 2 * r);
    } else if (page.edit.shape === "hexagon") {
      for (let i = 0; i < 6; i++) {
        dot.lineTo(
          r * Math.sin((i * Math.PI) / 3),
          r * Math.cos((i * Math.PI) / 3),
        );
      }
      dot.closePath();
    } else {
      dot.arc(0, 0, r, 0, 2 * Math.PI);
    }
    indices.forEach((row, y) =>
      row.forEach((index, x) => {
        const label = cellLabel(result.numbers, index);
        if (label === null) {
          return;
        }
        ctx.setTransform(
          scale,
          0,
          0,
          scale,
          (x + 0.5 + (g.stagger && y % 2 ? 0.5 : 0)) * g.pitch * scale,
          (g.pitch * 0.5 + y * g.step) * scale,
        );
        if (puzzle) {
          ctx.stroke(dot);
          ctx.fillStyle = `rgba(0,0,0,${style.opacity})`;
          ctx.fillText(label, 0, g.font * 0.36);
        } else {
          ctx.fillStyle = markers[index]?.hex ?? "transparent";
          ctx.fill(dot);
        }
      }),
    );
  }, [page.edit.shape, puzzle, result, style.opacity, style.outline]);
  return (
    <canvas
      ref={ref}
      aria-label={puzzle ? "Numbered puzzle" : "Colored mosaic"}
      role="img"
    />
  );
}

interface Props {
  mode: Mode;
  setMode: (mode: Mode) => void;
  page: Page | undefined;
  result: Preview | undefined;
  source: string;
  style: Print;
  updating: boolean;
  add: () => void;
  focus: boolean;
  expand: () => void;
}
export function Workspace({
  mode,
  setMode,
  page,
  result,
  source,
  style,
  updating,
  add,
  focus,
  expand,
}: Props): JSX.Element {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const frameRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = frameRef.current;
    if (!box) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setArea({ w: entry.contentRect.width, h: entry.contentRect.height });
      }
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  function scale(v: number) {
    setZoom(Math.min(8, Math.max(0.5, v)));
    if (v <= 1) {
      setOffset({ x: 0, y: 0 });
    }
  }
  function reset() {
    scale(1);
  }
  const g = result?.grid;
  const ratio = g ? g.width / g.height : 0.78;
  const compare = mode === "Compare";
  const padding = Math.min(22, area.h * 0.03, area.w * (compare ? 0.02 : 0.04));
  const height = Math.max(
    0,
    Math.min(
      area.h - 2 * padding,
      ((area.w - (compare ? 20 : 0)) / (compare ? 2 : 1) - 2 * padding) / ratio,
    ),
  );
  const paper = { height, width: height * ratio, padding };
  return (
    <main className="workspace">
      {page && (
        <div className="viewbar row" aria-label="Preview modes">
          {Object.entries(modes).map(([name, Icon]) => (
            <button
              type="button"
              key={name}
              title={name}
              aria-label={name}
              aria-pressed={name === mode}
              onClick={() => {
                setMode(name as Mode);
                reset();
              }}
            >
              <Icon />
              <span>{name}</span>
            </button>
          ))}
        </div>
      )}
      {/* eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Pointer pan and zoom repeat the zoom and reset buttons below. */}
      <div
        className="viewport"
        ref={frameRef}
        onWheel={(e) => {
          if (page) {
            scale(zoom * Math.exp(-e.deltaY * 0.002));
          }
        }}
        onPointerDown={(e) => {
          if (page) {
            dragRef.current = {
              x: e.clientX - offset.x,
              y: e.clientY - offset.y,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          if (dragRef.current) {
            setOffset({
              x: e.clientX - dragRef.current.x,
              y: e.clientY - dragRef.current.y,
            });
          }
        }}
        onLostPointerCapture={() => {
          dragRef.current = null;
        }}
        onDoubleClick={reset}
      >
        {!page ? (
          <button type="button" className="empty" onClick={add}>
            <ImagesIcon size={44} />
            <strong>Add your first photo</strong>
            <span>Drop photos here or click to browse</span>
            <small>JPEG, PNG, WebP or HEIC · Up to 25 MB each</small>
          </button>
        ) : (
          <div
            className="artwork row"
            style={{
              transform: `translate(${offset.x}px,${offset.y}px) scale(${
                zoom
              })`,
            }}
          >
            {(mode === "Original" || compare) && (
              <div className="paper" style={paper}>
                <img
                  className="original"
                  src={source}
                  alt={page.name}
                  draggable={false}
                />
              </div>
            )}
            {mode !== "Original" && result && (
              <div className="paper" style={paper}>
                {mode === "Adjusted" ? (
                  result.processed !== null && (
                    <img
                      src={result.processed}
                      alt="Adjusted preview"
                      draggable={false}
                    />
                  )
                ) : (
                  <Art
                    page={page}
                    style={style}
                    puzzle={mode === "Puzzle"}
                    result={result}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {page && (
        <div className="canvas-foot row spread">
          <div className="counts">
            {g && (
              <>
                {g.cols} × {g.rows} <span>·</span>{" "}
                {(g.cols * g.rows).toLocaleString("en-US")} dots
              </>
            )}
            {updating && <span className="loading" aria-label="Rendering" />}
          </div>
          <div className="zoom row">
            <button
              type="button"
              className="icon"
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => scale(zoom / 1.25)}
            >
              <MinusIcon />
            </button>
            <button type="button" title="Reset zoom" onClick={reset}>
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="icon"
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => scale(zoom * 1.25)}
            >
              <PlusIcon />
            </button>
            <i />
            <button
              type="button"
              className="icon"
              title="Fit to workspace"
              aria-label="Fit to workspace"
              onClick={reset}
            >
              <CornersOutIcon />
            </button>
          </div>
          <button
            type="button"
            className="icon expand"
            title={focus ? "Exit focus mode" : "Focus mode"}
            aria-label="Toggle focus mode"
            onClick={expand}
          >
            {focus ? <ArrowsInIcon /> : <ArrowsOutIcon />}
          </button>
        </div>
      )}
    </main>
  );
}
