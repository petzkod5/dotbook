import { DownloadSimpleIcon, FilePdfIcon } from "@phosphor-icons/react";
import { type JSX, useEffect, useState } from "react";

import { type Book, message, type Preflight } from "./model";
import { requestPreflight } from "./storage";
import { Modal, Select } from "./ui";

export function Export({
  bookId,
  book,
  save,
  close,
}: {
  bookId: string;
  book: Book;
  save: (kind: "interior" | "covers" | "combined") => void;
  close: () => void;
}): JSX.Element {
  const [check, setCheck] = useState<Preflight>();
  const [error, setError] = useState("");
  const [printer, setPrinter] = useState("Local print");
  useEffect(() => {
    const controller = new AbortController();
    requestPreflight(bookId, book, controller.signal)
      .then(setCheck)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) {
          setError(message(e));
        }
      });
    return () => {
      controller.abort();
    };
  }, [bookId, book]);
  const p = book.print;
  const gutter = Math.max(p.gutter, p.margin);
  const unsafe = !check || check.too_small.length > 0;
  const mixam = printer === "Mixam";
  return (
    <Modal title="Export PDF" close={close}>
      <div className="stack content export">
        <div className="stack">
          <h3>{book.title}</h3>
          <p>
            {book.pages.length} puzzles · {p.paper}{" "}
            {check &&
              `(${Number(check.width.toFixed(2))} × ${Number(
                check.height.toFixed(2),
              )} in)`}
            <br />
            {p.binding} on the {p.side} · {gutter}″ binding margin · {p.bleed}″
            bleed
          </p>
          {error ? (
            <p role="alert">{error}</p>
          ) : !check ? (
            <small>Checking all pages…</small>
          ) : unsafe ? (
            <p role="alert">
              Numbers below 4 pt on puzzle {check.too_small.join(", ")}. Reduce
              density or increase dot diameter.
            </p>
          ) : (
            <small>
              Smallest label {check.minimum_font.toFixed(2)} pt · Minimum clear
              gap {check.minimum_gap.toFixed(2)} mm
            </small>
          )}
        </div>
        <Select
          label="Print guidance"
          options={["Local print", "DocuCopies", "Mixam"]}
          value={printer}
          onChange={setPrinter}
        />
        <div className="stack">
          {mixam ? (
            <>
              {gutter < 0.6 && (
                <p role="alert">
                  Increase the binding margin to at least 0.6″ in Print.
                </p>
              )}
              {p.bleed !== 0.125 && (
                <p role="alert">
                  Check the job template. Mixam specifies 0.125″ bleed for coil
                  and Wire-O. Studio adds white bleed.
                </p>
              )}
              <p>
                Use the combined file for reading order. Verify the covers and
                every blank side in the online proof.
              </p>
            </>
          ) : printer === "DocuCopies" ? (
            <>
              <p>
                Check the order’s printed cover count, binding edge and blank
                sides. Use separate cover art when requested.
              </p>
              {p.bleed > 0 ? (
                <p role="alert">
                  Confirm the bleed option and template. Studio adds white bleed
                  only.
                </p>
              ) : (
                <small>
                  No bleed · Allow at least 0.25″ outside and 0.5″ at the
                  binding.
                </small>
              )}
            </>
          ) : (
            <p>
              Print at actual size (100%) on smooth, heavyweight uncoated paper.
              Test the pens before printing the book.
            </p>
          )}
          <small>
            Interior PDF ·{" "}
            {p.sides === "single"
              ? "Single-sided without blank pages"
              : p.sides === "blanks"
                ? "Blank backs for duplex printing"
                : "Duplex with mirrored margins"}
          </small>
        </div>
        <div className="stack">
          <button
            type="button"
            className={mixam ? "btn" : "primary"}
            disabled={unsafe}
            onClick={() => {
              save("interior");
            }}
          >
            <FilePdfIcon />
            Download interior PDF
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              save("covers");
            }}
          >
            <DownloadSimpleIcon />
            Download covers PDF
          </button>
          <button
            type="button"
            className={mixam ? "primary" : "btn"}
            disabled={unsafe}
            onClick={() => {
              save("combined");
            }}
          >
            <FilePdfIcon />
            Download combined PDF
          </button>
          <small>
            Combined PDF · Includes blank inside covers
            {p.sides === "double"
              ? " and pads an odd interior"
              : " and blank interior backs"}{" "}
            for duplex printing.
          </small>
        </div>
        <a href="/api/print-proof.pdf" download className="link">
          Download Letter proof kit · 6 pages
        </a>
      </div>
    </Modal>
  );
}
