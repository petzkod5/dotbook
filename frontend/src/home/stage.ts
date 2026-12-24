/** Draws the home page dots. The words and controls stay in HTML (Home.tsx). */
import { number } from "../number";
import {
  type Camera,
  closeUp,
  COLS,
  contain,
  FOX,
  MARKERS,
  mix,
  type Moment,
  moment,
  noise,
  PAGES,
  type Rect,
  rest,
  ROWS,
  shelf,
  type Size,
  skyline,
  travel,
} from "./story";

export type Ground = "coral" | "night" | "sun";
export const GROUNDS: Record<Ground, string> = {
  coral: "#ed5937",
  night: "#071f2e",
  sun: "#fdc25a",
};
export interface Layout extends Size {
  /** The height with browser toolbars hidden. */
  full: number;
  /** The bottom of the header. */
  top: number;
  words: Rect[];
  page: Rect;
  shelf: Rect;
}
export interface Report {
  moment: Moment;
  /** Dots of the fox page that have ink, by scrolling or by hand. */
  colored: number;
  /** The color behind the header. */
  ground: Ground;
  /** Where each paint edge crosses the screen. Words below it belong to the new color. */
  night: number;
  sun: number;
}
interface Dot {
  col: number;
  row: number;
  marker: number;
  /** Story progress at which this dot arrives and is colored. */
  arrive: number;
  color: number;
  /** Part of the opening pile. */
  pile: boolean;
  here: boolean;
  /** Pixels above its place on the page, and their rate of change. */
  lift: number;
  speed: number;
  wait: number;
  size: number;
  dabbed: boolean;
  ink: number;
  inkWait: number;
}
/** A column of the fox page, sliding like beads on a wire. */
interface Column {
  shift: number;
  speed: number;
  reach: number;
}
/** One column of a finished page. Drawn as a slice, because phones cannot move 6,000 dots. */
interface Slice {
  page: number;
  col: number;
  arrive: number;
  here: boolean;
  lift: number;
  speed: number;
}
interface Scene {
  layout: Layout;
  close: Camera;
  page: Camera;
  places: Camera[];
}

const FACE = '"DM Sans Variable", sans-serif';
const SPRITES = [16, 32, 64, 128];
const BOUNCE = 0.22;
const NOSE = { col: 20, row: 33 };
const EYES = [11, 25];
const EYE_TOP = 21;
const FUR = 2;
const PUPIL = 0;
const GLINT = MARKERS.length - 1;

const pop = (t: number) => 1 + 2.9 * (t - 1) ** 3 + 1.9 * (t - 1) ** 2;

function makeDots(): Dot[] {
  return (PAGES[FOX]?.marks ?? []).map((marker, i) => {
    const row = Math.floor(i / COLS);
    const luck = noise(i);
    return {
      col: i % COLS,
      row,
      marker,
      arrive: (1 - row / ROWS) * 0.8 + luck * 0.19,
      color: (marker + (row / ROWS) * 0.72 + luck * 0.27) / MARKERS.length,
      pile: false,
      here: false,
      lift: 0,
      speed: 0,
      wait: 0,
      size: 0,
      dabbed: false,
      ink: 0,
      inkWait: 0,
    };
  });
}

function makeSlices(): Slice[] {
  return PAGES.flatMap((_, page) =>
    Array.from({ length: page === FOX ? 0 : COLS }, (_column, col) => ({
      page,
      col,
      arrive:
        (page / PAGES.length) * 0.35 +
        (col / COLS) * 0.4 +
        noise(col + page * 97) * 0.2,
      here: false,
      lift: 0,
      speed: 0,
    })),
  );
}

/** One strip per size: numbered blanks above, inked dots below. */
function makeSprites(): { size: number; strip: HTMLCanvasElement }[] {
  return SPRITES.map((size) => {
    const strip = document.createElement("canvas");
    strip.width = size * MARKERS.length;
    strip.height = size * 2;
    const ctx = strip.getContext("2d");
    if (ctx) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 ${size * 0.42}px ${FACE}`;
      MARKERS.forEach((hex, i) => {
        const x = (i + 0.5) * size;
        for (const [y, color] of [
          [size / 2, "#fff"],
          [size * 1.5, hex],
        ] as const) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(x, y, size * 0.455, 0, 7);
          ctx.fill();
        }
        ctx.fillStyle = GROUNDS.night;
        ctx.fillText(number(i), x, size * 0.525);
      });
    }
    return { size, strip };
  });
}

export class Stage {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly report: (r: Report) => void;
  /** Reduced motion: jump between finished states. */
  private readonly still: boolean;
  private readonly fox = makeDots();
  private readonly slices = makeSlices();
  private readonly columns = Array.from({ length: COLS }, (_, i): Column => ({
    shift: 0,
    speed: 0,
    reach: 0.2 + noise(i * 3 + 5) * 0.8,
  }));
  private sprites = makeSprites();
  private prints: HTMLCanvasElement[] = [];
  private scene: Scene | undefined;
  private ratio = 1;
  private target = 0;
  private screens = -1;
  private last = 0;
  private frame = 0;
  private time = 0;
  private dirty = true;
  private filled = false;
  private colored = 0;
  private touched = false;
  private readonly pointer = { x: 0, y: 0, on: false, force: 0 };
  private nextHop = 3.2;
  private nextBlink = 2;
  private closed = false;

  constructor(
    ctx: CanvasRenderingContext2D,
    still: boolean,
    report: (r: Report) => void,
  ) {
    this.ctx = ctx;
    this.still = still;
    this.report = report;
    this.frame = requestAnimationFrame(this.tick);
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
  }

  /** Redraws the numbers once the web font is ready. */
  refresh(): void {
    this.sprites = makeSprites();
    this.print();
    this.dirty = true;
  }

  scroll(screens: number): void {
    this.target = screens;
  }

  resize(layout: Layout): void {
    const { width, height, full } = layout;
    const canvas = this.ctx.canvas;
    // Three device pixels per CSS pixel on phones, fewer on very large displays.
    const ratio = Math.min(
      window.devicePixelRatio,
      3,
      Math.sqrt(9e6 / (width * full)),
    );
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(full * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.ratio = ratio;
    const first = !this.scene;
    const close = closeUp({ width, height });
    this.scene = {
      layout,
      close,
      page: contain(layout.page),
      places: shelf(layout.shelf, PAGES.length),
    };
    this.print();
    const limits = skyline(close, layout.words, layout.top, width);
    const rain = first && !this.still && this.target < 0.3;
    for (const dot of this.fox) {
      const y = close.y + dot.row * close.pitch;
      dot.pile = y >= (limits[dot.col] ?? 0);
      if (dot.pile && !dot.here) {
        dot.here = true;
        dot.size = 1;
        if (rain) {
          const luck = noise(dot.row * COLS + dot.col);
          const above = Math.max(0, (height - y) / close.pitch);
          dot.lift = y + close.pitch * (2 + luck * 3);
          dot.wait = above * 0.022 + luck * 0.14 + noise(dot.col) * 0.1;
        }
      }
    }
    this.dirty = true;
  }

  /** Draws each finished page once at the size it has in the book. */
  private print(): void {
    const pitch = this.scene?.places[0]?.pitch ?? 0;
    const cell = Math.max(1, Math.round(pitch * this.ratio));
    const sprite = this.sprites.find((s) => s.size >= cell);
    this.prints = PAGES.map(({ marks }) => {
      const sheet = document.createElement("canvas");
      const ctx = sheet.getContext("2d");
      sheet.width = cell * COLS;
      sheet.height = cell * ROWS;
      if (ctx && sprite) {
        const { strip, size } = sprite;
        marks.forEach((marker, i) => {
          const x = (i % COLS) * cell;
          const y = Math.floor(i / COLS) * cell;
          const from = marker * size;
          ctx.drawImage(strip, from, size, size, size, x, y, cell, cell);
        });
      }
      return sheet;
    });
  }

  /** Colors the dots under a pointer, including those between two samples. */
  brush(x: number, y: number): void {
    const { pointer } = this;
    const from = pointer.on ? { x: pointer.x, y: pointer.y } : { x, y };
    this.touched = true;
    Object.assign(pointer, { x, y, on: true });
    const pitch = this.camera().pitch;
    const steps = Math.ceil(Math.hypot(x - from.x, y - from.y) / pitch) || 1;
    for (let i = 1; i <= steps; i += 1) {
      this.dab(
        mix(from.x, x, i / steps),
        mix(from.y, y, i / steps),
        Math.max(pitch * 0.9, 12),
      );
    }
  }

  leave(): void {
    this.pointer.on = false;
  }

  /** A press sends a ring of color and small hops outward. */
  splash(x: number, y: number): void {
    this.touched = true;
    const { pitch } = this.camera();
    this.dab(x, y, Math.max(pitch * 3.6, 44), true);
  }

  /** Colors every dot of one marker, top to bottom. */
  dabAll(marker: number): void {
    this.touched = true;
    const { pitch } = this.camera();
    for (const dot of this.fox) {
      if (dot.marker === marker && dot.here) {
        this.hop(dot, pitch * 1.4, dot.row * 0.012);
        if (!dot.dabbed) {
          dot.dabbed = true;
          dot.inkWait = dot.row * 0.012;
        }
      }
    }
  }

  private camera(): Camera {
    const { scene } = this;
    if (!scene) {
      return { x: 0, y: 0, pitch: 1 };
    }
    const { fit, shrink } = moment(Math.max(0, this.screens));
    const page = travel(scene.close, scene.page, fit);
    return travel(page, scene.places[FOX] ?? scene.page, shrink);
  }

  private gravity(): number {
    return (this.scene?.layout.height ?? 0) * 4.4;
  }

  private hop(dot: Dot, height: number, wait: number): void {
    if (!this.still && dot.lift === 0 && dot.speed === 0) {
      dot.speed = Math.sqrt(2 * this.gravity() * height);
      dot.wait = wait;
    }
  }

  private dab(x: number, y: number, radius: number, ring = false): void {
    const camera = this.camera();
    for (const dot of this.fox) {
      const gap = Math.hypot(
        camera.x + (dot.col + 0.5) * camera.pitch - x,
        camera.y + (dot.row + 0.5) * camera.pitch - y,
      );
      if (gap < radius && dot.here) {
        const wait = ring ? gap / 700 : 0;
        if (ring) {
          this.hop(dot, camera.pitch * 0.8 * (1 - gap / radius), wait);
        }
        if (!dot.dabbed) {
          dot.dabbed = true;
          dot.inkWait = wait;
        }
      }
    }
  }

  private readonly tick = (clock: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const { scene } = this;
    if (!scene) {
      return;
    }
    const dt = Math.min((clock - this.last) / 1000, 1 / 30);
    this.last = clock;
    this.time += dt;
    const goal = this.still ? rest(this.target) : this.target;
    const from = this.screens < 0 ? goal : this.screens;
    const step = (goal - from) * (1 - Math.exp(-dt * 12));
    const next =
      this.still || Math.abs(goal - from) < 0.0005 ? goal : from + step;
    const scrolled = next !== this.screens;
    this.screens = next;
    const now = moment(next);
    this.idle(now, scene);
    let moving = this.sway(
      this.still ? 0 : (next - from) / Math.max(dt, 1e-3),
      dt,
    );
    const camera = this.camera();
    moving = this.moveFox(now, camera, dt) || moving;
    moving = this.moveSlices(now, scene, dt) || moving;
    const { pointer } = this;
    const force = mix(
      pointer.force,
      pointer.on ? 1 : 0,
      1 - Math.exp(-dt * 14),
    );
    moving ||= Math.abs(force - pointer.force) > 0.002;
    pointer.force = force;
    if (moving || scrolled || this.dirty) {
      this.dirty = false;
      this.draw(now, camera, scene);
    }
  };

  /** Small unprompted moves, so the pile feels alive before anyone touches it. */
  private idle({ chapter, fill }: Moment, { layout, close }: Scene): void {
    if (fill === 1 && !this.filled) {
      const { pitch } = this.camera();
      for (const dot of this.fox) {
        const gap = Math.hypot(dot.col - NOSE.col, dot.row - NOSE.row);
        this.hop(dot, pitch * 1.6, gap * 0.02);
      }
      this.nextBlink = this.time + 1.4;
    }
    this.filled = fill === 1;
    const demo = this.still ? 1 : (this.time - 1.3) / 1.3;
    if (chapter === 0 && !this.touched && demo > 0) {
      const { width, height } = layout;
      const reach = close.pitch * 1.3;
      for (let t = this.still ? 0 : demo; t <= Math.max(demo, 0); t += 0.02) {
        const wide = width > height;
        this.dab(
          mix(-0.05, 1.05, t) * width,
          height * (mix(0.94, wide ? 0.42 : 0.74, t) + Math.sin(t * 9) * 0.05),
          reach,
        );
      }
      this.touched = demo >= 1;
    }
    if (this.still) {
      return;
    }
    if (this.time > this.nextHop) {
      this.nextHop = this.time + 0.7 + Math.random() * 0.9;
      const { x, y, pitch } = this.camera();
      const col = Math.floor((Math.random() * layout.width - x) / pitch);
      const row = Math.floor((Math.random() * layout.height - y) / pitch);
      for (const dot of this.fox) {
        if (dot.col === col && dot.row <= row && dot.row > row - 7) {
          this.hop(dot, pitch * 0.55, (row - dot.row) * 0.045);
        }
      }
    }
    if (this.time > this.nextBlink) {
      this.closed = !this.closed;
      this.nextBlink =
        this.time + (this.closed ? 0.14 : 1.6 + Math.random() * 2.6);
      this.dirty ||= fill === 1;
    }
  }

  /** Columns slide like beads when the page scrolls. */
  private sway(velocity: number, dt: number): boolean {
    let moving = false;
    const push = Math.max(-1.7, Math.min(1.7, velocity * 0.55));
    for (const column of this.columns) {
      const pull = (push * column.reach - column.shift) * 130;
      column.speed += (pull - column.speed * 11) * dt;
      column.shift += column.speed * dt;
      if (Math.abs(column.shift) + Math.abs(column.speed) < 0.01) {
        column.shift = 0;
        column.speed = 0;
      } else {
        moving = true;
      }
    }
    return moving;
  }

  private moveFox(
    { drop, fill }: Moment,
    { pitch }: Camera,
    dt: number,
  ): boolean {
    let moving = false;
    let colored = 0;
    const gravity = this.gravity();
    for (const dot of this.fox) {
      const here = dot.pile || drop > dot.arrive;
      if (here && !dot.here && dot.size === 0) {
        dot.lift = this.still ? 0 : pitch * 6.5;
        dot.speed = 0;
      }
      dot.here = here;
      const size = here ? 1 : 0;
      if (dot.size !== size) {
        moving = true;
        dot.size = this.still
          ? size
          : Math.max(0, Math.min(1, dot.size + (here ? 7 : -7) * dt));
      }
      if (dot.wait > 0) {
        dot.wait -= dt;
        moving = true;
      } else if (dot.lift !== 0 || dot.speed !== 0) {
        moving = true;
        dot.speed -= gravity * dt;
        dot.lift += dot.speed * dt;
        if (dot.lift <= 0) {
          dot.lift = 0;
          dot.speed = dot.speed < -gravity / 9 ? -dot.speed * BOUNCE : 0;
        }
      }
      const inked = dot.dabbed || fill > dot.color;
      colored += Number(inked && here);
      if (dot.inkWait > 0) {
        dot.inkWait -= dt;
        moving = true;
      } else if (dot.ink !== (inked ? 1 : 0)) {
        moving = true;
        dot.ink = this.still
          ? Number(inked)
          : Math.max(0, Math.min(1, dot.ink + (inked ? 4.5 : -6) * dt));
      }
    }
    this.colored = colored;
    return moving;
  }

  /** The other three pages spring up from below the screen, column by column. */
  private moveSlices(
    { rise }: Moment,
    { layout, places }: Scene,
    dt: number,
  ): boolean {
    let moving = false;
    const { pointer } = this;
    for (const slice of this.slices) {
      const place = places[slice.page];
      const wanted = rise > slice.arrive;
      if (!place || (!wanted && !slice.here)) {
        continue;
      }
      const below = place.y - layout.full - place.pitch * 4;
      if (!slice.here) {
        slice.here = true;
        slice.lift = this.still ? 0 : below;
        slice.speed = 0;
      }
      const left = place.x + slice.col * place.pitch;
      if (
        wanted &&
        !this.still &&
        pointer.on &&
        Math.abs(slice.lift) < 1 &&
        Math.abs(pointer.x - left) < place.pitch &&
        pointer.y > place.y &&
        pointer.y < place.y + place.pitch * ROWS
      ) {
        slice.speed = place.pitch * 26;
      }
      const goal = wanted ? 0 : below;
      if (slice.lift === goal && slice.speed === 0) {
        continue;
      }
      moving = true;
      slice.speed += ((goal - slice.lift) * 95 - slice.speed * 13) * dt;
      slice.lift += slice.speed * dt;
      if (!wanted && (this.still || slice.lift < below * 0.97)) {
        slice.here = false;
      } else if (Math.abs(slice.lift - goal) + Math.abs(slice.speed) < 3) {
        slice.lift = goal;
        slice.speed = 0;
      }
    }
    return moving;
  }

  private draw(now: Moment, camera: Camera, scene: Scene): void {
    const { ctx } = this;
    const { width, full } = scene.layout;
    ctx.fillStyle = GROUNDS.coral;
    ctx.fillRect(0, 0, width, full);
    const night = this.paint("night", now.night, scene.layout);
    const sun = this.paint("sun", now.sun, scene.layout);
    const eyes = now.fill === 1 ? this.eyes(camera) : undefined;
    for (const { page, col, here, lift } of this.slices) {
      const place = scene.places[page];
      const sheet = this.prints[page];
      if (here && place && sheet) {
        const { x, y, pitch } = place;
        const cell = sheet.width / COLS;
        const from = col * cell;
        const left = x + col * pitch;
        const tall = pitch * ROWS;
        ctx.drawImage(
          sheet,
          from,
          0,
          cell,
          sheet.height,
          left,
          y - lift,
          pitch,
          tall,
        );
      }
    }
    for (const dot of this.fox) {
      if (dot.size > 0) {
        this.drawDot(dot, camera, scene.layout, eyes);
      }
    }
    const middle = scene.layout.top / 2;
    let ground: Ground = "coral";
    if (sun < middle) {
      ground = "sun";
    } else if (night < middle) {
      ground = "night";
    }
    this.report({ moment: now, colored: this.colored, ground, night, sun });
  }

  /** Raises a color from the bottom with a dotted edge. Returns the height of that edge. */
  private paint(color: Ground, t: number, { width, full }: Layout): number {
    const { ctx } = this;
    const r = Math.max(20, Math.min(52, width / 24));
    const y = mix(full + r * 2, -r * 2, t);
    if (t > 0) {
      ctx.fillStyle = GROUNDS[color];
      ctx.beginPath();
      ctx.rect(0, y, width, Math.max(0, full - y) + 1);
      if (t < 1) {
        const count = Math.ceil(width / (r * 1.7)) + 1;
        for (let i = 0; i < count; i += 1) {
          const x = i * r * 1.7;
          const bob = Math.sin(i * 2.1 + t * 16) * r * 0.22;
          ctx.moveTo(x + r, y + bob);
          ctx.arc(x, y + bob, r, 0, 7);
        }
      }
      ctx.fill();
    }
    return y - r * 0.4;
  }

  /** The finished fox blinks and looks toward the pointer. Maps cells to markers. */
  private eyes({ x, y, pitch }: Camera): Map<number, number> {
    const cells = new Map<number, number>();
    const { pointer } = this;
    for (const left of EYES) {
      const lookRight = !pointer.on || pointer.x > x + (left + 2) * pitch;
      const lookDown = pointer.on && pointer.y > y + (EYE_TOP + 2) * pitch;
      for (let row = 0; row < 5; row += 1) {
        for (let col = -1; col < 5; col += 1) {
          const cell = (EYE_TOP + row) * COLS + left + col;
          const drawn = PAGES[FOX]?.marks[cell];
          if (this.closed) {
            cells.set(cell, row === 2 && col >= 0 && col < 4 ? PUPIL : FUR);
          } else if (drawn === 3) {
            cells.set(cell, PUPIL);
          }
        }
      }
      if (!this.closed) {
        const row = EYE_TOP + (lookDown ? 2 : 1);
        cells.set(row * COLS + left + (lookRight ? 2 : 1), GLINT);
      }
    }
    return cells;
  }

  private drawDot(
    dot: Dot,
    { x: left, y: top, pitch }: Camera,
    { width, full }: Layout,
    eyes: Map<number, number> | undefined,
  ): void {
    const { ctx, pointer } = this;
    const shift = this.columns[dot.col]?.shift ?? 0;
    let x = left + (dot.col + 0.5) * pitch;
    let y = top + (dot.row + 0.5 - shift) * pitch - dot.lift;
    if (y < -pitch || y > full + pitch || x < -pitch || x > width + pitch) {
      return;
    }
    let size = pitch * dot.size;
    if (pointer.force > 0.01) {
      const reach = Math.max(pitch * 3, 64);
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const gap = Math.hypot(dx, dy);
      if (gap < reach) {
        const near = (1 - gap / reach) ** 2 * pointer.force;
        size *= 1 + near * 0.35;
        x += (dx / reach) * near * pitch * 1.6;
        y += (dy / reach) * near * pitch * 1.6;
      }
    }
    const pixels = size * this.ratio;
    const sprite =
      this.sprites.find((s) => s.size >= pixels) ?? this.sprites.at(-1);
    if (!sprite) {
      return;
    }
    const { strip, size: cell } = sprite;
    const seen = eyes?.get(dot.row * COLS + dot.col);
    const marker = seen ?? dot.marker;
    if (dot.ink < 1) {
      const at = dot.marker * cell;
      ctx.drawImage(
        strip,
        at,
        0,
        cell,
        cell,
        x - size / 2,
        y - size / 2,
        size,
        size,
      );
    }
    if (dot.ink > 0) {
      const ink = size * (dot.ink < 1 ? pop(dot.ink) : 1);
      const at = marker * cell;
      ctx.drawImage(
        strip,
        at,
        cell,
        cell,
        cell,
        x - ink / 2,
        y - ink / 2,
        ink,
        ink,
      );
    }
  }
}
