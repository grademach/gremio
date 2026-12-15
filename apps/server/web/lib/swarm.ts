/**
 * The swarm: a few thousand ink grains that gather into a shape wherever the page puts an anchor
 * (`data-swarm="<shape>"`). Grains live in the active anchor's own coordinates, so they ride along with
 * it when the page scrolls (or when the anchor is sticky) and only travel when the shape changes.
 * One fixed canvas, one rAF loop; it slows to a murmur once the grains settle and stops when hidden.
 */

export type Tone = "light" | "dark";
type Pt = { x: number; y: number };

const INK = [21, 25, 22];
const CHALK = [236, 232, 220];
const ACCENT = "#e2532d";
const ACCENT_SHARE = 0.05;
/** Grains print at three strengths, so a shape has tonal depth where grains pile up instead of one flat grey. */
const TIERS = [1, 0.72, 0.45];
const grainSize = () => (window.innerWidth < 720 ? 2 : 2.4);
/** How long the entrance scrambles before the grains settle into the first shape. */
const INTRO_MS = 4600;

/* ── Shapes ────────────────────────────────────────────────────────────────── */

const SANS = '"Geist", system-ui, sans-serif';
const SERIF = '"EB Garamond", Georgia, serif';

/** A shape draws itself in ink on a canvas of the given size; grains are sampled from the ink. */
type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** Fit a `vw`×`vh` drawing into `w`×`h`, centred, and hand over a context in drawing units. */
function fit(ctx: CanvasRenderingContext2D, w: number, h: number, vw: number, vh: number) {
  const s = Math.min(w / vw, h / vh);
  ctx.translate((w - vw * s) / 2, (h - vh * s) / 2);
  ctx.scale(s, s);
}

function text(word: string, font: string, weight: number, italic = false): Painter {
  return (ctx, w, h) => {
    const probe = 200;
    ctx.font = `${italic ? "italic " : ""}${weight} ${probe}px ${font}`;
    const m = ctx.measureText(word);
    const tw = m.width;
    const asc = m.actualBoundingBoxAscent;
    const desc = m.actualBoundingBoxDescent;
    const size = probe * Math.min((w * 0.98) / tw, (h * 0.96) / (asc + desc));
    ctx.font = `${italic ? "italic " : ""}${weight} ${size}px ${font}`;
    const k = size / probe;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(word, (w - tw * k) / 2, (h - (asc + desc) * k) / 2 + asc * k);
  };
}

/** A card: rounded outline holding its escrow's price in USDC, and a tick beside it once it is paid. */
function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, price: string, paid: boolean) {
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 34);
  ctx.stroke();
  ctx.textBaseline = "alphabetic";
  ctx.font = `800 120px ${SANS}`;
  const nw = ctx.measureText(price).width;
  const tickW = paid ? 110 : 0;
  let cx = x + (w - nw - tickW) / 2;
  const base = y + h / 2 + 43;
  ctx.fillText(price, cx, base);
  if (paid) {
    cx += nw + 40;
    ctx.lineWidth = 20;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx, base - 44);
    ctx.lineTo(cx + 24, base - 16);
    ctx.lineTo(cx + 70, base - 84);
    ctx.stroke();
  }
}

/** The delegation tree the swarm draws: 1 = one hire, 2 = it hires two more, 3 = all three paid. */
function tree(stage: 1 | 2 | 3): Painter {
  return (ctx, w, h) => {
    const VW = 1000;
    const VH = 640;
    fit(ctx, w, h, VW, VH);
    ctx.strokeStyle = ctx.fillStyle = "#000";
    const cw = 330;
    const ch = 180;
    card(ctx, (VW - cw) / 2, 20, cw, ch, "6", stage === 3);
    if (stage === 1) return;
    ctx.lineWidth = 12;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(VW / 2, 20 + ch);
    ctx.lineTo(VW / 2, 300);
    ctx.moveTo(VW * 0.25, 300);
    ctx.lineTo(VW * 0.75, 300);
    ctx.moveTo(VW * 0.25, 294);
    ctx.lineTo(VW * 0.25, 400);
    ctx.moveTo(VW * 0.75, 294);
    ctx.lineTo(VW * 0.75, 400);
    ctx.stroke();
    card(ctx, VW * 0.25 - cw / 2 + 10, 420, cw - 20, ch, "2", stage === 3);
    card(ctx, VW * 0.75 - cw / 2 + 10, 420, cw - 20, ch, "1", stage === 3);
  };
}

/** A padlock: the money waits in escrow. */
const lock: Painter = (ctx, w, h) => {
  fit(ctx, w, h, 600, 640);
  ctx.strokeStyle = ctx.fillStyle = "#000";
  ctx.lineWidth = 58;
  ctx.beginPath();
  ctx.arc(300, 250, 150, Math.PI, 0);
  ctx.lineTo(450, 300);
  ctx.moveTo(150, 250);
  ctx.lineTo(150, 300);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(70, 290, 460, 340, 56);
  ctx.fill();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(300, 430, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(282, 440, 36, 110);
  ctx.globalCompositeOperation = "source-over";
};

/** A tick: approved, released. */
const tick: Painter = (ctx, w, h) => {
  fit(ctx, w, h, 700, 520);
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 92;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(70, 290);
  ctx.lineTo(260, 450);
  ctx.lineTo(630, 70);
  ctx.stroke();
};

export const SHAPES: Record<string, Painter> = {
  word: text("gremio.", SANS, 800),
  "tree-1": tree(1),
  "tree-2": tree(2),
  "tree-3": tree(3),
  lock,
  tick,
  ask: text("¿?", SERIF, 400, true),
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`n${n}`, text(String(n), SERIF, 400, true)])),
};

/** Fonts the shapes are set in; sample only after they load, or the grains spell the fallback face. */
export const SHAPE_FONTS = ['800 100px "Geist"', 'italic 400 100px "EB Garamond"'];

const sampleCache = new Map<string, Pt[]>();

/** `n` points (in px, relative to the anchor's top-left) where the shape has ink. */
export function sample(shape: string, w: number, h: number, n: number): Pt[] {
  const key = `${shape}:${Math.round(w)}x${Math.round(h)}:${n}`;
  const hit = sampleCache.get(key);
  if (hit) return hit;
  const paint = SHAPES[shape];
  // Sample at a bounded resolution: the grid only needs to be finer than a grain.
  const s = Math.min(1, 720 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = ctx.strokeStyle = "#000";
  paint?.(ctx, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const inked: number[] = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (data[(y * cw + x) * 4 + 3]! > 128) inked.push(x, y);
  const out: Pt[] = [];
  const count = inked.length / 2;
  for (let i = 0; i < n; i++) {
    if (!count) {
      out.push({ x: Math.random() * w, y: Math.random() * h });
      continue;
    }
    const j = Math.floor(Math.random() * count) * 2;
    out.push({ x: (inked[j]! + Math.random()) / s, y: (inked[j + 1]! + Math.random()) / s });
  }
  sampleCache.set(key, out);
  return out;
}

/** Draw a shape once, still: the reduced-motion swarm. */
export function drawStill(canvas: HTMLCanvasElement, shape: string, tone: Tone, n: number) {
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  const pts = sample(shape, r.width, r.height, n);
  const ink = (tone === "dark" ? CHALK : INK).join(",");
  const size = grainSize();
  const every = Math.round(1 / ACCENT_SHARE);
  ctx.fillStyle = ACCENT;
  pts.forEach((p, i) => {
    if (i % every === 0) ctx.fillRect(p.x, p.y, size + 0.3, size + 0.3);
  });
  for (let tier = TIERS.length - 1; tier >= 0; tier--) {
    ctx.fillStyle = `rgba(${ink}, ${TIERS[tier]})`;
    pts.forEach((p, i) => {
      if (i % every !== 0 && i % TIERS.length === tier) ctx.fillRect(p.x, p.y, size, size);
    });
  }
}

/* ── The live swarm ────────────────────────────────────────────────────────── */

interface Grain {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  /** Spring stiffness: a spread of values makes the swarm arrive as a flock, not a block. */
  k: number;
  /** Frames to wait before leaving for a new shape. */
  wait: number;
  phase: number;
  accent: boolean;
  tier: number;
}

export interface SwarmHandle {
  stop(): void;
}

/** Start the swarm on a fixed full-viewport canvas, gathering at the anchors found under `root`. */
export function startSwarm(canvas: HTMLCanvasElement, root: HTMLElement, count: number): SwarmHandle {
  const ctx = canvas.getContext("2d")!;
  const grains: Grain[] = Array.from({ length: count }, (_, i) => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    k: 0.018 + Math.random() * 0.04,
    wait: 0,
    phase: Math.random() * Math.PI * 2,
    accent: i % Math.round(1 / ACCENT_SHARE) === 0,
    tier: i % TIERS.length,
  }));

  let anchor: HTMLElement | null = null;
  let shapeKey = "";
  let rect = { left: 0, top: 0, width: 0, height: 0 };
  let tone = 0; // 0 light ground (ink grains), 1 dark ground (chalk grains)
  let toneTarget = 0;
  let dpr = 1;
  let vw = 0;
  let vh = 0;
  let raf = 0;
  let last = 0;
  let calm = 0;
  let pointer: Pt | null = null;
  let started = false;
  /** When the first shape was set: the entrance scrambles for INTRO_MS, then the grains settle in. */
  let introAt = 0;
  /** This frame's share of the entrance still to run, 1 → 0. */
  let intro = 0;

  function resize() {
    dpr = Math.min(1.75, window.devicePixelRatio || 1);
    vw = window.innerWidth;
    vh = window.innerHeight;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    shapeKey = ""; // re-sample at the new size
    wake();
  }

  /** The anchor nearest the middle of the viewport, among those on screen; else keep the current one. */
  function pick(): HTMLElement | null {
    let best: HTMLElement | null = null;
    let bestD = Infinity;
    for (const el of root.querySelectorAll<HTMLElement>("[data-swarm]")) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < 0 || r.top > vh) continue;
      const d = Math.abs(r.top + r.height / 2 - vh / 2);
      if (d < bestD) {
        bestD = d;
        best = el;
      }
    }
    return best ?? anchor;
  }

  function retarget(next: HTMLElement) {
    const r = next.getBoundingClientRect();
    const key = `${next.dataset.swarm}:${Math.round(r.width)}x${Math.round(r.height)}`;
    if (next === anchor && key === shapeKey) return;
    // Carry the grains over into the new anchor's coordinates, so nothing jumps.
    const dx = rect.left - r.left;
    const dy = rect.top - r.top;
    const fresh = !started;
    const pts = sample(next.dataset.swarm ?? "", r.width, r.height, count);
    grains.forEach((g, i) => {
      if (fresh) {
        // First paint: the grains start as a scattered haze across the top of the page, then gather.
        g.x = -r.left + Math.random() * vw;
        g.y = -r.top + Math.random() * (r.top + r.height + 20);
        g.vx = (Math.random() - 0.5) * 6;
        g.vy = (Math.random() - 0.5) * 6;
      } else if (next !== anchor) {
        g.x += dx;
        g.y += dy;
      }
      g.tx = pts[i]!.x;
      g.ty = pts[i]!.y;
      g.wait = fresh ? Math.random() * 30 : next === anchor ? Math.random() * 12 : Math.random() * 24;
    });
    if (fresh) introAt = performance.now();
    started = true;
    anchor = next;
    shapeKey = key;
    rect = { left: r.left, top: r.top, width: r.width, height: r.height };
    toneTarget = next.dataset.swarmTone === "dark" ? 1 : 0;
    calm = 0;
  }

  function frame(now: number) {
    raf = 0;
    const settled = calm > 90;
    // Settled grains only murmur: about 16 frames a second is plenty.
    if (settled && now - last < 60) {
      raf = requestAnimationFrame(frame);
      return;
    }
    last = now;
    const next = pick();
    if (!next) {
      raf = requestAnimationFrame(frame);
      return;
    }
    retarget(next);
    const r = next.getBoundingClientRect();
    rect = { left: r.left, top: r.top, width: r.width, height: r.height };
    tone += (toneTarget - tone) * 0.08;

    const t = now / 1000;
    const jitter = Math.max(0.6, Math.min(r.width, r.height) * 0.004);
    // 1 at first paint, easing to 0: while it lasts the pull is weak and a flow field stirs the grains.
    intro = introAt ? Math.max(0, 1 - (now - introAt) / INTRO_MS) ** 1.5 : 0;
    const pull = 1 - 0.94 * intro;
    const stir = 1.7 * intro;
    let moving = 0;
    for (const g of grains) {
      if (g.wait > 0) {
        g.wait--;
        continue;
      }
      const tx = g.tx + Math.sin(t * 1.3 + g.phase) * jitter;
      const ty = g.ty + Math.cos(t * 1.1 + g.phase * 1.7) * jitter;
      const ax = tx - g.x;
      const ay = ty - g.y;
      // Spring toward the target plus a sideways swirl, so paths curve like a flock's.
      g.vx = (g.vx + ax * g.k * pull - ay * 0.004) * 0.86;
      g.vy = (g.vy + ay * g.k * pull + ax * 0.004) * 0.86;
      if (stir) {
        g.vx += Math.sin(g.y * 0.011 + t * 1.9 + g.phase) * stir;
        g.vy += Math.cos(g.x * 0.009 - t * 1.6 + g.phase) * stir;
      }
      if (pointer) {
        const px = g.x + rect.left - pointer.x;
        const py = g.y + rect.top - pointer.y;
        const d2 = px * px + py * py;
        if (d2 < 8100 && d2 > 1) {
          const f = (1 - d2 / 8100) * 2.4;
          const d = Math.sqrt(d2);
          g.vx += (px / d) * f;
          g.vy += (py / d) * f;
        }
      }
      g.x += g.vx;
      g.y += g.vy;
      if (Math.abs(g.vx) + Math.abs(g.vy) > 0.25) moving++;
    }
    calm = moving < count * 0.01 ? calm + 1 : 0;
    const onScreen = draw();
    // Settled and out of sight: sleep until the next scroll, resize or pointer move.
    if (calm > 90 && !onScreen) return;
    raf = requestAnimationFrame(frame);
  }

  /** Paint the grains; false when the swarm is off screen and nothing was drawn. */
  function draw(): boolean {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    const ox = rect.left;
    const oy = rect.top;
    if (oy > vh + 200 || oy + rect.height < -200) return false;
    const c = INK.map((v, i) => Math.round(v + (CHALK[i]! - v) * tone)).join(",");
    const size = grainSize();
    // One path for the accent and one per strength: thousands of rects, four fills. The accent goes
    // under the ink, so where grains pile up it shows as specks rather than a persimmon crust.
    ctx.beginPath();
    for (const g of grains) if (g.accent) ctx.rect(g.x + ox, g.y + oy, size + 0.3, size + 0.3);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    for (let tier = TIERS.length - 1; tier >= 0; tier--) {
      ctx.beginPath();
      for (const g of grains) if (!g.accent && g.tier === tier) ctx.rect(g.x + ox, g.y + oy, size, size);
      ctx.fillStyle = `rgba(${c}, ${TIERS[tier]})`;
      ctx.fill();
    }
    if (intro > 0) {
      // While the entrance scrambles, fade out any grain that strays below the shape, so the copy stays clean.
      const edge = oy + rect.height + 12;
      const fade = ctx.createLinearGradient(0, edge - 24, 0, edge + 24);
      fade.addColorStop(0, "rgb(0 0 0 / 0)");
      fade.addColorStop(1, `rgb(0 0 0 / ${Math.min(1, intro * 4)})`);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = fade;
      ctx.fillRect(0, edge - 24, vw, vh);
      ctx.globalCompositeOperation = "source-over";
    }
    return true;
  }

  function wake() {
    calm = 0;
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  }

  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    pointer = { x: e.clientX, y: e.clientY };
    wake();
  };
  const onLeave = () => {
    pointer = null;
  };
  const onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
    } else wake();
  };

  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("scroll", wake, { passive: true });
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("pointerleave", onLeave);
  document.addEventListener("visibilitychange", onVisibility);
  wake();

  return {
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
