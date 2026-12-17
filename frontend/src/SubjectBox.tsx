import { type JSX, type PointerEvent, useState } from "react";

import type { Subject } from "./model";
import { Slider } from "./ui";

export const inset: Subject = {
  left: 0.05,
  top: 0.05,
  right: 0.95,
  bottom: 0.95,
};
// The same 5% minimum as MIN_SUBJECT_SPAN in dotbook/models.py.
const MIN_SPAN = 0.04999;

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
  image?: string | null | undefined;
  box: Subject;
  change: (box: Subject) => void;
}): JSX.Element {
  const [anchor, setAnchor] = useState<{ x: number; y: number }>();
  const [draft, setDraft] = useState<Subject>();
  const [error, setError] = useState("");
  const b = draft ?? box;
  function select(next: Subject) {
    if (
      next.right - next.left < MIN_SPAN ||
      next.bottom - next.top < MIN_SPAN ||
      (next.right - next.left === 1 && next.bottom - next.top === 1)
    ) {
      setError("Enclose the subject and leave some background outside.");
      return;
    }
    setError("");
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
            setAnchor(point(e));
          }}
          onPointerMove={(e) => {
            if (!anchor) {
              return;
            }
            const p = point(e);
            setDraft({
              left: Math.min(p.x, anchor.x),
              top: Math.min(p.y, anchor.y),
              right: Math.max(p.x, anchor.x),
              bottom: Math.max(p.y, anchor.y),
            });
          }}
          onPointerUp={() => {
            if (draft) {
              select(draft);
            }
            setAnchor(undefined);
            setDraft(undefined);
          }}
          onPointerCancel={() => {
            setAnchor(undefined);
            setDraft(undefined);
          }}
        >
          <img src={image} alt="Subject selection" draggable={false} />
          <span
            style={{
              inset: [b.top, 1 - b.right, 1 - b.bottom, b.left]
                .map((v) => `${v * 100}%`)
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
            label={`Box ${edge}`}
            value={box[edge] * 100}
            unit="%"
            onChange={(v) => select({ ...box, [edge]: v / 100 })}
          />
        ))}
      </details>
      <button type="button" className="btn" onClick={() => select(inset)}>
        Reset selection
      </button>
    </>
  );
}
