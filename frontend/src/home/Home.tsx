import { type JSX, useEffect, useRef, useState } from "react";

import { Mark } from "../Mark";
import { number } from "../number";
import { copy } from "./copy";
import { type Ground, GROUNDS, Stage } from "./stage";
import { type Chapter, LENGTH, MARKERS, mix, type Rect } from "./story";

const DARK = new Set([0, 1, 5, 6, 7, 10]);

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

export function Home(): JSX.Element {
  const [chapter, setChapter] = useState<Chapter>(0);
  const [marker, setMarker] = useState(0);
  const [colored, setColored] = useState(0);
  const [ground, setGround] = useState<Ground>("coral");
  const [docked, setDocked] = useState(false);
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
    const logo = find(".brand b");
    // From the name in the hero to the same word in the header, and the line up to its edge.
    const flight = { x: 0, y: 0, scale: 1, lift: 0 };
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
        const { x, y, scale, lift } = flight;
        // Shrink first and climb later, to pass under the header button on a phone.
        const climb = dock ** 4;
        name.style.transform =
          dock > 0
            ? `translate(${x * dock}px, ${y * climb}px) scale(${mix(1, scale, dock)})`
            : "";
        // The line and the button follow, so the name leaves no hole behind.
        opening.style.setProperty("--lift", `${-lift * climb}px`);
        setDocked(dock === 1);
        setChapter(moment.chapter);
        setMarker(moment.marker);
        setColored(count);
        setGround(next);
      },
    );
    stageRef.current = current;
    const scroll = () => {
      current.scroll(window.scrollY / frame.offsetHeight);
    };
    let height = frame.offsetHeight;
    const measure = () => {
      if (frame.offsetHeight !== height) {
        // Rotating a tablet keeps its place in the story.
        const place = window.scrollY / height;
        height = frame.offsetHeight;
        window.scrollTo(0, place * height);
      }
      name.style.transform = "";
      const from = rect(name);
      const to = rect(logo);
      flight.x = to.x - from.x;
      flight.y = to.y - from.y;
      flight.scale = to.h / from.h;
      // Offsets ignore the entrance animation, so dots pile up around the final positions.
      const words = Array.from(
        opening.querySelectorAll<HTMLElement>("h1, p, .go"),
        (node) => ({
          x: opening.offsetLeft + node.offsetLeft,
          y: opening.offsetTop + node.offsetTop,
          w: node.offsetWidth,
          h: node.offsetHeight,
        }),
      );
      const top = find("header").offsetHeight;
      flight.lift = opening.offsetTop + find(".opening p").offsetTop - top;
      scroll();
      current.resize({
        width: frame.offsetWidth,
        height,
        full: drawing.offsetHeight,
        top,
        words,
        page: rect(find(".slot")),
        shelf: rect(find(".shelf")),
      });
    };
    const resized = new ResizeObserver(measure);
    resized.observe(frame);
    resized.observe(opening);
    resized.observe(middle);
    window.addEventListener("scroll", scroll, { passive: true });
    void document.fonts.load('700 20px "DM Sans Variable"').then(() => {
      current.refresh();
      measure();
    });
    return () => {
      window.removeEventListener("scroll", scroll);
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
    <div
      className={`home ${ground}`}
      style={{ height: `calc(${LENGTH} * 100svh + 100lvh)` }}
    >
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
            <a className={`brand ${docked ? "on" : ""}`} href="/">
              <Mark />
              <b>{copy.name}</b>
            </a>
            <StudioLink />
          </header>
          <main>
            <section className="opening">
              <h1 className={docked ? "docked" : ""}>
                <span>{copy.name}</span>
              </h1>
              <p>{copy.line}</p>
              <StudioLink live={chapter === 0} />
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
