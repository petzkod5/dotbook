import { useEffect, useRef, useState } from "react";
import {
  ArrowsIn,
  ArrowsOut,
  CornersOut,
  DotsNine,
  Image as Photo,
  Images,
  Minus,
  Plus,
  SlidersHorizontal,
  SquareSplitHorizontal,
  TextAa,
} from "@phosphor-icons/react";
import { number, type Page, type Preview, type Print } from "./model";

const modes = {
  Original: Photo,
  Adjusted: SlidersHorizontal,
  Mosaic: DotsNine,
  Puzzle: TextAa,
  Compare: SquareSplitHorizontal,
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
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const { grid: g, markers, indices } = result;
    const scale = Math.min(5, 4000 / Math.max(g.width, g.height));
    canvas.width = Math.round(g.width * scale);
    canvas.height = Math.round(g.height * scale);
    ctx.scale(scale, scale);
    ctx.lineWidth = style.outline;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#9e9e9e";
    ctx.textAlign = "center";
    ctx.font = g.font + "px Arial, sans-serif";
    const r = g.diameter / 2;
    const dot = new Path2D();
    if (page.edit.shape === "square") dot.rect(-r, -r, 2 * r, 2 * r);
    else if (page.edit.shape === "hexagon") {
      for (let i = 0; i < 6; i++)
        dot.lineTo(
          r * Math.sin((i * Math.PI) / 3),
          r * Math.cos((i * Math.PI) / 3),
        );
      dot.closePath();
    } else dot.arc(0, 0, r, 0, 2 * Math.PI);
    indices.forEach((row, y) =>
      row.forEach((index, x) => {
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
          ctx.fillStyle = "rgba(0,0,0," + style.opacity + ")";
          ctx.fillText(number(index), 0, g.font * 0.36);
        } else {
          ctx.fillStyle = markers[index].hex;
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

type Props = {
  mode: Mode;
  view: (mode: Mode) => void;
  page?: Page;
  result?: Preview;
  source: string;
  style: Print;
  updating: boolean;
  add: () => void;
  focus: boolean;
  expand: () => void;
};
export function Workspace({
  mode,
  view,
  page,
  result,
  source,
  style,
  updating,
  add,
  focus,
  expand,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const [offset, pan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [area, resize] = useState({ w: 0, h: 0 });
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = frame.current!;
    const observer = new ResizeObserver(([e]) =>
      resize({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  function scale(v: number) {
    setZoom(Math.min(8, Math.max(0.5, v)));
    if (v <= 1) pan({ x: 0, y: 0 });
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
              key={name}
              title={name}
              aria-label={name}
              aria-pressed={name === mode}
              onClick={() => {
                view(name as Mode);
                reset();
              }}
            >
              <Icon />
              <span>{name}</span>
            </button>
          ))}
        </div>
      )}
      <div
        className="viewport"
        ref={frame}
        onWheel={(e) => {
          if (page) scale(zoom * Math.exp(-e.deltaY * 0.002));
        }}
        onPointerDown={(e) => {
          if (page) {
            drag.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          if (drag.current)
            pan({
              x: e.clientX - drag.current.x,
              y: e.clientY - drag.current.y,
            });
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={reset}
      >
        {!page ? (
          <button className="empty" onClick={add}>
            <Images size={44} />
            <strong>Add your first photo</strong>
            <span>Drop photos here or click to browse</span>
            <small>JPEG, PNG, WebP or HEIC · Up to 25 MB each</small>
          </button>
        ) : (
          <div
            className="artwork row"
            style={{
              transform:
                "translate(" +
                offset.x +
                "px," +
                offset.y +
                "px) scale(" +
                zoom +
                ")",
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
                  result.processed && (
                    <img
                      src={result.processed}
                      alt="Adjusted photo"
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
              className="icon"
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => scale(zoom / 1.25)}
            >
              <Minus />
            </button>
            <button title="Reset zoom" onClick={reset}>
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="icon"
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => scale(zoom * 1.25)}
            >
              <Plus />
            </button>
            <i />
            <button
              className="icon"
              title="Fit to workspace"
              aria-label="Fit to workspace"
              onClick={reset}
            >
              <CornersOut />
            </button>
          </div>
          <button
            className="icon expand"
            title={focus ? "Exit focus mode" : "Focus mode"}
            aria-label="Toggle focus mode"
            onClick={expand}
          >
            {focus ? <ArrowsIn /> : <ArrowsOut />}
          </button>
        </div>
      )}
    </main>
  );
}
