import { useState, type PointerEvent } from "react";
import type { Subject } from "./model";
import { Slider } from "./ui";

export const inset = { left: 0.05, top: 0.05, right: 0.95, bottom: 0.95 };

function point(e: PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  const clamp = (v: number) =>
    Math.min(1, Math.max(0, Math.round(v * 100) / 100));
  return {
    x: clamp((e.clientX - r.left) / r.width),
    y: clamp((e.clientY - r.top) / r.height),
  };
}

export function SubjectBox({
  image,
  box,
  change,
}: {
  image?: string | null;
  box: Subject;
  change: (box: Subject) => void;
}) {
  const [anchor, start] = useState<{ x: number; y: number }>();
  const [draft, draw] = useState<Subject>();
  const [error, warn] = useState("");
  const b = draft ?? box;
  function select(next: Subject) {
    if (
      next.right - next.left < 0.04999 ||
      next.bottom - next.top < 0.04999 ||
      (next.right - next.left === 1 && next.bottom - next.top === 1)
    ) {
      warn("Enclose the subject and leave some background outside.");
      return;
    }
    warn("");
    change(next);
  }
  return (
    <>
      <small>
        Draw a box around the subject. Anything outside it becomes background.
        Check the edges in Adjusted.
      </small>
      {image && (
        <div
          className="subject"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            start(point(e));
          }}
          onPointerMove={(e) => {
            if (!anchor) return;
            const p = point(e);
            draw({
              left: Math.min(p.x, anchor.x),
              top: Math.min(p.y, anchor.y),
              right: Math.max(p.x, anchor.x),
              bottom: Math.max(p.y, anchor.y),
            });
          }}
          onPointerUp={() => {
            if (draft) select(draft);
            start(undefined);
            draw(undefined);
          }}
          onPointerCancel={() => {
            start(undefined);
            draw(undefined);
          }}
        >
          <img src={image} alt="Subject selection" draggable={false} />
          <span
            style={{
              inset: [b.top, 1 - b.right, 1 - b.bottom, b.left]
                .map((v) => v * 100 + "%")
                .join(" "),
            }}
          />
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      <details>
        <summary>Box position</summary>
        {(["left", "top", "right", "bottom"] as const).map((edge) => (
          <Slider
            key={edge}
            label={"Box " + edge}
            value={box[edge] * 100}
            unit="%"
            onChange={(v) => select({ ...box, [edge]: v / 100 })}
          />
        ))}
      </details>
      <button className="btn" onClick={() => select(inset)}>
        Reset selection
      </button>
    </>
  );
}
