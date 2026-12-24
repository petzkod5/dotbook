import {
  type CSSProperties,
  type JSX,
  useEffect,
  useRef,
  useState,
} from "react";

import { Mark } from "../Mark";
import { number } from "../number";
import { copy } from "./copy";
import { type Ground, GROUNDS, Stage } from "./stage";
import { type Chapter, type Flight, fly, MARKERS, type Rect } from "./story";

const DARK = new Set([0, 1, 5, 6, 7, 10]);
/** The marker of the two dots in the name. */
const TINT = 8;
const TINTS: CSSProperties & Record<`--${string}`, string | undefined> = {
  "--tint": MARKERS[TINT],
  "--number": `"${number(TINT)}"`,
};

function rect(node: Element): Rect {
  const { left, top, width, height } = node.getBoundingClientRect();
  return { x: left, y: top, w: width, h: height };
}

function StudioLink({ live = true }: { live?: boolean }): JSX.Element {
  return (
    <a className="go" href="/studio/" tabIndex={live ? undefined : -1}>
      <span>{copy.studio}</span>
    </a>
  );
}

/**
 * copy.name drawn as a logo. The two o's in "Book" are dots of the page: one to color, one
 * colored. Upright screens stack the two parts.
 */
function Name({
  colored = true,
  onTouch,
}: {
  colored?: boolean;
  onTouch?: () => void;
}): JSX.Element {
  return (
    <>
      <span className="part">
        <span>Dot</span>
      </span>
      <span className="part">
        <span>B</span>
        <i className={`dot ${colored ? "inked" : ""}`} onPointerEnter={onTouch}>
          o
        </i>
        <i className="dot inked" onPointerEnter={onTouch}>
          o
        </i>
        <span>k</span>
      </span>
    </>
  );
}

export function Home(): JSX.Element {
  const [chapter, setChapter] = useState<Chapter>(0);
  const [marker, setMarker] = useState(0);
  const [colored, setColored] = useState(0);
  const [ground, setGround] = useState<Ground>("coral");
  const [docked, setDocked] = useState(false);
  const [inked, setInked] = useState(false);
  const [touched, setTouched] = useState(false);
  const screenRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage>(null);

  useEffect(() => {
    const drawing = canvasRef.current;
    const frame = screenRef.current;
    const ctx = drawing?.getContext("2d", { alpha: false });
    if (!drawing || !frame || !ctx) {
      return;
    }
    const find = (name: string) => {
      const node = frame.querySelector<HTMLElement>(name);
      if (!node) {
        throw new Error(`The home page needs ${name}.`);
      }
      return node;
    };
    const opening = find(".opening");
    const middle = find(".middle");
    const finale = find(".finale");
    const name = find("h1");
    const parts = Array.from(name.querySelectorAll<HTMLElement>(".part"));
    const places = Array.from(frame.querySelectorAll(".brand .part"));
    let flights: Flight[] = [];
    // Each paint edge uncovers the next words, so no two sets ever overlap. Clipping keeps
    // every chapter readable to a screen reader.
    const cut = (node: HTMLElement, from: number, to: number) => {
      const { offsetTop: top, offsetHeight: height } = node;
      const above = Math.max(0, from - top);
      const below = Math.max(0, top + height - to);
      node.style.clipPath =
        above + below > 0
          ? `inset(${above > 0 ? `${above}px` : "-100vh"} -100vw ${below}px)`
          : "";
    };
    const current = new Stage(
      ctx,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      ({ moment, colored: count, ground: next, night, sun }) => {
        cut(opening, 0, night);
        cut(middle, night, sun);
        cut(finale, sun, Infinity);
        const { dock } = moment;
        const [first] = flights;
        parts.forEach((part, i) => {
          const flight = flights[i];
          if (first && flight) {
            const { x, y, scale } = fly(first, flight, dock);
            part.style.transform =
              dock > 0 ? `translate(${x}px, ${y}px) scale(${scale})` : "";
          }
        });
        setInked(dock > 0.3);
        setDocked(dock === 1);
        setChapter(moment.chapter);
        setMarker(moment.marker);
        setColored(count);
        setGround(next);
      },
    );
    stageRef.current = current;
    let height = frame.offsetHeight;
    let place = window.scrollY / height;
    const scroll = () => {
      // When a rotation shortens the page, the browser moves the scroll position before
      // the new size is measured. That is not a move by the reader.
      if (frame.offsetHeight === height) {
        place = window.scrollY / height;
        current.scroll(place);
      }
    };
    const measure = () => {
      if (frame.offsetHeight !== height) {
        // Rotating the screen keeps its place in the story.
        height = frame.offsetHeight;
        window.scrollTo(0, place * height);
      }
      flights = parts.map((part, i) => {
        part.style.transform = "";
        return { from: rect(part), to: rect(places[i] ?? part) };
      });
      scroll();
      current.resize({
        width: frame.offsetWidth,
        height,
        full: drawing.offsetHeight,
        top: find("header").offsetHeight,
        // Edge to edge, so no dots climb past the name beside a notch.
        words: [{ ...rect(opening), x: 0, w: frame.offsetWidth }],
        page: rect(find(".slot")),
        shelf: rect(find(".shelf")),
      });
    };
    const resized = new ResizeObserver(measure);
    resized.observe(frame);
    resized.observe(opening);
    resized.observe(middle);
    window.addEventListener("scroll", scroll, { passive: true });
    // One finger colors dots until the page is zoomed. Then it moves the view.
    const viewport = window.visualViewport;
    const zoom = () => {
      drawing.style.touchAction = (viewport?.scale ?? 1) > 1.01 ? "auto" : "";
    };
    viewport?.addEventListener("resize", zoom);
    void document.fonts.load('700 20px "DM Sans Variable"').then(() => {
      current.refresh();
      measure();
    });
    return () => {
      window.removeEventListener("scroll", scroll);
      viewport?.removeEventListener("resize", zoom);
      resized.disconnect();
      current.destroy();
    };
  }, []);

  useEffect(() => {
    // The page behind the canvas and the phone status bar match the paint.
    document.documentElement.style.background = GROUNDS[ground];
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", GROUNDS[ground]);
  }, [ground]);

  let talk = "talk";
  if (chapter > 0) {
    talk = chapter === 1 ? "talk on" : "talk on done";
  }
  return (
    <div className={`home ${ground}`} style={TINTS}>
      <div className="stage">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={copy.labels.picture}
          onPointerDown={(e) => {
            stageRef.current?.splash(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            stageRef.current?.brush(e.clientX, e.clientY);
          }}
          onPointerLeave={() => {
            stageRef.current?.leave();
          }}
          onPointerCancel={() => {
            stageRef.current?.leave();
          }}
        />
        <div className="screen" ref={screenRef}>
          <header>
            <a
              className={`brand ${docked ? "on" : ""}`}
              href="/"
              aria-label={copy.name}
            >
              <Mark />
              <b>
                <Name />
              </b>
            </a>
            <StudioLink />
          </header>
          <main>
            <section className="opening">
              <h1 className={docked ? "docked" : ""} aria-label={copy.name}>
                <Name
                  colored={inked || touched}
                  onTouch={() => {
                    setTouched(true);
                  }}
                />
              </h1>
            </section>
            <section className="middle">
              <div className={talk}>
                <p className="count">
                  <span
                    className={`chip ${DARK.has(marker) ? "dark" : ""}`}
                    style={{ background: MARKERS[marker] }}
                  >
                    <span key={marker}>{number(marker)}</span>
                  </span>
                  <b>{colored.toLocaleString("en-US")}</b> {copy.colored}
                </p>
              </div>
              <div className="slot" />
              <div
                className={`pens ${chapter === 1 || chapter === 2 ? "out" : ""}`}
                role="group"
                aria-label={copy.labels.markers}
              >
                {MARKERS.map((hex, i) => (
                  <button
                    type="button"
                    key={hex}
                    className={`${DARK.has(i) ? "dark " : ""}${
                      chapter === 1 && i === marker ? "using" : ""
                    }`}
                    style={{ background: hex }}
                    aria-label={copy.labels.marker(number(i))}
                    onClick={() => {
                      stageRef.current?.dabAll(i);
                    }}
                  >
                    {number(i)}
                  </button>
                ))}
              </div>
            </section>
            <section className="finale">
              <h2>{copy.book.title}</h2>
              <div className="ask">
                <p>{copy.book.line}</p>
                <StudioLink live={chapter === 3} />
              </div>
              <div className="shelf" />
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
