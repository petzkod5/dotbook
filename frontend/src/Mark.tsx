import "./mark.css";

import type { JSX } from "react";

export function Mark(): JSX.Element {
  return (
    <span className="mark" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
