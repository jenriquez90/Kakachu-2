import { PARALLAX } from '../core/constants';
import type { ImageName, Images } from './assets';

/**
 * Cosmetic animation layered on the original sprites: blinking eyelids for
 * every character and Kakachu's two flies buzzing around. The art itself is
 * unchanged; lids are drawn over the eyes in a colour sampled from each
 * sprite, and the flies are cut out of Kakachu.png and moved. Everything is a
 * pure function of the game tick, so replays look the same and the
 * simulation is never affected.
 */

export interface Eye {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface Rig {
  eyes: Eye[];
  /** A skin pixel (sprite coordinates) the eyelid colour is sampled from. */
  skin: [number, number];
}

/** Eye positions in each sprite's own pixels, measured from the original art. */
export const RIGS: Partial<Record<ImageName, Rig>> = {
  kakachu: {
    eyes: [
      { cx: 31.5, cy: 32.5, rx: 5.5, ry: 6.5 },
      { cx: 41, cy: 32, rx: 4.5, ry: 6 },
    ],
    skin: [30, 55],
  },
  superKakachu: {
    eyes: [
      { cx: 41, cy: 73, rx: 8.5, ry: 5.5 },
      { cx: 80, cy: 74, rx: 8, ry: 5 },
    ],
    skin: [30, 60],
  },
  paper: {
    eyes: [
      { cx: 35, cy: 10, rx: 1.8, ry: 2.2 },
      { cx: 40, cy: 10, rx: 1.8, ry: 2.4 },
    ],
    skin: [31, 11],
  },
  plunger: {
    eyes: [
      { cx: 8.5, cy: 63.5, rx: 3.5, ry: 6.2 },
      { cx: 15.5, cy: 63, rx: 4, ry: 6.2 },
    ],
    skin: [17, 71],
  },
  chili: {
    eyes: [
      { cx: 29, cy: 30.5, rx: 5.5, ry: 5 },
      { cx: 18, cy: 32, rx: 3, ry: 2 },
    ],
    skin: [20, 45],
  },
};

/** Kakachu's flies: their boxes in Kakachu.png (x, y, w, h). */
export const FLY_BOXES: readonly [number, number, number, number][] = [
  [38, 4, 11, 8],
  [11, 16, 10, 8],
];

const BLINK_TICKS = 10;
const LASH = 'rgba(30,18,10,0.85)';

/**
 * How closed the eyes are at `tick` (0 = open, 1 = shut). Each `seed` gets its
 * own rhythm (one blink every ~3–5 s) so characters don't blink in unison.
 */
export function blinkAmount(tick: number, seed: number): number {
  const s = Math.abs(Math.floor(seed)) % 997;
  const period = 180 + ((s * 53) % 120);
  const local = (((tick + s * 31) % period) + period) % period;
  if (local >= BLINK_TICKS) return 0;
  // 3 ticks closing, 3 shut, 4 opening.
  if (local < 3) return (local + 1) / 3;
  if (local < 6) return 1;
  return 1 - (local - 5) / 5;
}

/** Offset of fly `i` from its spot in the sprite at `tick`: an erratic buzz. */
export function flyOffset(
  i: number,
  tick: number,
): { dx: number; dy: number; facingLeft: boolean } {
  const p = i * 2.4;
  const dx = 7 * Math.sin(tick * 0.09 + p) + 2 * Math.sin(tick * 0.41 + p * 3);
  const dy = 5 * Math.sin(tick * 0.13 + p * 2) + 1.5 * Math.sin(tick * 0.57 + p);
  const vx = 0.63 * Math.cos(tick * 0.09 + p) + 0.82 * Math.cos(tick * 0.41 + p * 3);
  return { dx, dy, facingLeft: vx < 0 };
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Average colour of a 3×3 patch, as a CSS colour. */
function sampleSkin(img: HTMLImageElement, [x, y]: [number, number]): string {
  try {
    const c = canvas(img.width, img.height);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '#7a4a22';
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(x - 1, y - 1, 3, 3).data;
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let k = 0; k < d.length; k += 4) {
      if (d[k + 3]! < 128) continue;
      r += d[k]!;
      g += d[k + 1]!;
      b += d[k + 2]!;
      n++;
    }
    if (n === 0) return '#7a4a22';
    return `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`;
  } catch {
    return '#7a4a22';
  }
}

/** An eye found in a background image, with the group (cloud) it belongs to. */
export interface FoundEye extends Eye {
  group: number;
  /** x of the group's first eye: the same cloud repeats every PARALLAX.period px. */
  groupX: number;
}

/**
 * Finds the dark eye blobs in an image (the clouds: their eyes are the only
 * dark pixels). Blobs closer than `pairGap` px share a group, so a cloud's two
 * eyes blink together.
 */
export function findEyes(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  pairGap = 24,
): FoundEye[] {
  const dark = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const k = i * 4;
    if (data[k + 3]! > 128 && data[k]! + data[k + 1]! + data[k + 2]! < 240) dark[i] = 1;
  }
  const eyes: Eye[] = [];
  const stack: number[] = [];
  for (let start = 0; start < dark.length; start++) {
    if (!dark[start]) continue;
    let x0 = width,
      y0 = height,
      x1 = -1,
      y1 = -1,
      n = 0;
    dark[start] = 0;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width,
        y = (i - x) / width;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j < 0 || j >= dark.length || !dark[j]) continue;
        if ((j === i - 1 || j === i + 1) && Math.floor(j / width) !== y) continue;
        dark[j] = 0;
        stack.push(j);
      }
    }
    // Eyes are small, upright blobs; skip specks and anything big.
    const w = x1 - x0 + 1,
      h = y1 - y0 + 1;
    if (n < 6 || w > 14 || h > 20) continue;
    eyes.push({ cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, rx: w / 2 + 1, ry: h / 2 + 1 });
  }
  eyes.sort((a, b) => a.cx - b.cx);
  let group = 0;
  let groupX = eyes[0]?.cx ?? 0;
  return eyes.map((e, i) => {
    if (i > 0 && e.cx - eyes[i - 1]!.cx > pairGap) {
      group++;
      groupX = e.cx;
    }
    return { ...e, group, groupX };
  });
}

/** Prepared sprite pieces: lid colours, Kakachu without flies, and the fly cut-outs. */
export class Animator {
  private readonly lidColour = new Map<ImageName, string>();
  /** Kakachu.png with the flies erased (they're drawn separately). */
  readonly kakachuBody: CanvasImageSource;
  readonly flies: { img: HTMLCanvasElement; x: number; y: number }[];
  /** Eyes of the clouds in Clouds.png. */
  readonly cloudEyes: FoundEye[] = [];

  constructor(private readonly images: Images) {
    for (const name of Object.keys(RIGS) as ImageName[]) {
      this.lidColour.set(name, sampleSkin(images[name], RIGS[name]!.skin));
    }
    try {
      const clouds = images.clouds;
      const c = canvas(clouds.width, clouds.height);
      const cctx = c.getContext('2d', { willReadFrequently: true });
      if (cctx) {
        cctx.drawImage(clouds, 0, 0);
        const { data } = cctx.getImageData(0, 0, clouds.width, clouds.height);
        this.cloudEyes = findEyes(data, clouds.width, clouds.height);
      }
    } catch {
      // No blinking clouds; not worth failing over.
    }
    const src = images.kakachu;
    const body = canvas(src.width, src.height);
    const bctx = body.getContext('2d');
    this.flies = [];
    if (!bctx) {
      this.kakachuBody = src;
      return;
    }
    bctx.drawImage(src, 0, 0);
    for (const [x, y, w, h] of FLY_BOXES) {
      const fly = canvas(w, h);
      fly.getContext('2d')?.drawImage(src, x, y, w, h, 0, 0, w, h);
      this.flies.push({ img: fly, x, y });
      bctx.clearRect(x, y, w, h);
    }
    this.kakachuBody = body;
  }

  /** Draws eyelids over a sprite already drawn with its top-left at the current origin. */
  lids(ctx: CanvasRenderingContext2D, name: ImageName, closed: number): void {
    const rig = RIGS[name];
    if (!rig || closed <= 0) return;
    const colour = this.lidColour.get(name) ?? '#7a4a22';
    for (const eye of rig.eyes) this.lid(ctx, eye, closed, colour);
  }

  private lid(ctx: CanvasRenderingContext2D, eye: Eye, closed: number, colour: string): void {
    const shut = closed >= 1;
    const top = eye.cy - eye.ry - 1;
    const edge = shut ? eye.cy + eye.ry + 1 : top + (eye.ry * 2 + 2) * closed;
    ctx.save();
    ctx.beginPath();
    // A little bigger than the eye, to cover its anti-aliased outline.
    ctx.ellipse(eye.cx, eye.cy, eye.rx + 1, eye.ry + 1, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = colour;
    ctx.fillRect(eye.cx - eye.rx - 2, top - 1, eye.rx * 2 + 4, edge - top + 1);
    if (!shut) {
      // The lid's edge, sliding down.
      ctx.strokeStyle = LASH;
      ctx.lineWidth = Math.max(0.8, eye.ry / 5);
      ctx.beginPath();
      ctx.moveTo(eye.cx - eye.rx - 1, edge);
      ctx.lineTo(eye.cx + eye.rx + 1, edge);
      ctx.stroke();
    }
    ctx.restore();
    if (shut) {
      // A closed eye: a small curve just below the middle.
      const y = eye.cy + eye.ry * 0.25;
      const half = Math.max(eye.rx + 0.5, 2);
      ctx.save();
      ctx.strokeStyle = LASH;
      ctx.lineWidth = Math.max(0.9, eye.ry / 4.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eye.cx - half, y);
      ctx.quadraticCurveTo(eye.cx, y + Math.max(1.2, eye.ry * 0.45), eye.cx + half, y);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Draws a sprite at (x, y) with its eyelids for this tick. */
  sprite(
    ctx: CanvasRenderingContext2D,
    name: ImageName,
    x: number,
    y: number,
    closed: number,
    image: CanvasImageSource = this.images[name],
  ): void {
    ctx.drawImage(image, x, y);
    if (closed <= 0 || !RIGS[name]) return;
    ctx.save();
    ctx.translate(x, y);
    this.lids(ctx, name, closed);
    ctx.restore();
  }

  /** Blinks the clouds' eyes; (x, y) is where Clouds.png was drawn. */
  cloudLids(ctx: CanvasRenderingContext2D, x: number, y: number, tick: number): void {
    for (const eye of this.cloudEyes) {
      // Seeded by position within one repeat, so a cloud keeps its rhythm across the wrap.
      const closed = blinkAmount(tick, 500 + Math.round(eye.groupX % PARALLAX.period));
      if (closed <= 0) continue;
      const sx = x + eye.cx;
      if (sx < -20 || sx > 620) continue;
      ctx.save();
      ctx.translate(x, y);
      this.lid(ctx, eye, closed, '#fff');
      ctx.restore();
    }
  }

  /** Draws Kakachu's flies around a Kakachu drawn at (x, y). */
  drawFlies(ctx: CanvasRenderingContext2D, x: number, y: number, tick: number): void {
    this.flies.forEach((fly, i) => {
      const { dx, dy, facingLeft } = flyOffset(i, tick);
      const fx = Math.round(x + fly.x + dx);
      const fy = Math.round(y + fly.y + dy);
      if (facingLeft) {
        ctx.save();
        ctx.translate(fx + fly.img.width, fy);
        ctx.scale(-1, 1);
        ctx.drawImage(fly.img, 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(fly.img, fx, fy);
      }
    });
  }
}
