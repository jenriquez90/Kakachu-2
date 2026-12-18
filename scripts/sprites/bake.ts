/**
 * Renders the animation frames (sprite sheets) from the original art. Runs in
 * a browser page (see scripts/generate-sprites.ts) and is self-contained: no
 * imports, so it can be transpiled and injected as-is.
 *
 * The output PNGs are committed under public/assets/sprites/. They are plain
 * frame strips, so an artist can redraw any frame by hand: keep each sheet's
 * size and frame order.
 */

export interface Eye {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface Rig {
  file: string;
  eyes: Eye[];
  /** A skin pixel (sprite coordinates) the eyelid colour is sampled from. */
  skin: [number, number];
}

/** Eye positions in each sprite's own pixels, measured from the original art. */
export const RIGS = {
  kakachu: {
    file: 'Kakachu.png',
    eyes: [
      { cx: 31.5, cy: 32.5, rx: 5.5, ry: 6.5 },
      { cx: 41, cy: 32, rx: 4.5, ry: 6 },
    ],
    skin: [30, 55],
  },
  superKakachu: {
    file: 'SuperKakachu.png',
    eyes: [
      { cx: 41, cy: 73, rx: 8.5, ry: 5.5 },
      { cx: 80, cy: 74, rx: 8, ry: 5 },
    ],
    skin: [30, 60],
  },
  paper: {
    file: 'Paper.png',
    eyes: [
      { cx: 35, cy: 10, rx: 1.8, ry: 2.2 },
      { cx: 40, cy: 10, rx: 1.8, ry: 2.4 },
    ],
    skin: [31, 11],
  },
  plunger: {
    file: 'Plunger.png',
    eyes: [
      { cx: 8.5, cy: 63.5, rx: 3.5, ry: 6.2 },
      { cx: 15.5, cy: 63, rx: 4, ry: 6.2 },
    ],
    skin: [17, 71],
  },
  chili: {
    file: 'ChiliMx.png',
    eyes: [
      { cx: 29, cy: 30.5, rx: 5.5, ry: 5 },
      { cx: 18, cy: 32, rx: 3, ry: 2 },
    ],
    skin: [20, 45],
  },
} satisfies Record<string, Rig>;

export type CharacterName = keyof typeof RIGS;

/** Kakachu's flies: their boxes in Kakachu.png (x, y, w, h). */
export const FLY_BOXES: readonly [number, number, number, number][] = [
  [38, 4, 11, 8],
  [11, 16, 10, 8],
];

/** Frames per character sheet: 0 = open, BLINK_FRAMES-1 = shut. */
export const BLINK_FRAMES = 4;
const LASH = 'rgba(30,18,10,0.85)';

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function context(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D context');
  return ctx;
}

/** Average colour of a 3×3 patch, as a CSS colour. */
function sampleSkin(img: HTMLImageElement, [x, y]: readonly [number, number]): string {
  const ctx = context(canvas(img.width, img.height));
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
  if (n === 0) throw new Error(`no skin pixels at ${x},${y}`);
  return `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`;
}

/** Draws an eyelid `closed` (0..1) of the way down over an eye. */
export function drawLid(
  ctx: CanvasRenderingContext2D,
  eye: Eye,
  closed: number,
  colour: string,
): void {
  if (closed <= 0) return;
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

/** An eye found in a background image, with the group (cloud) it belongs to. */
export interface FoundEye extends Eye {
  group: number;
  /** x of the group's first eye. */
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

export interface BakeResult {
  /** PNG data URLs keyed by output file name. */
  files: Record<string, string>;
  characters: Record<CharacterName, { file: string; w: number; h: number }>;
  flies: {
    file: string;
    cellW: number;
    cellH: number;
    /** Per fly: where it sits in Kakachu's sprite. Cells: 2i = facing right, 2i+1 = left. */
    list: { x: number; y: number; w: number; h: number }[];
  };
  cloudLid: {
    file: string;
    w: number;
    h: number;
    /** Top-left of the lid patch for each cloud eye, in Clouds.png pixels. */
    eyes: { x: number; y: number; groupX: number }[];
  };
}

/** Renders every sheet. `images` are the original PNGs keyed by file name. */
export function bakeSprites(images: Record<string, HTMLImageElement>): BakeResult {
  const img = (file: string) => {
    const i = images[file];
    if (!i) throw new Error(`missing image ${file}`);
    return i;
  };
  const files: Record<string, string> = {};
  const characters = {} as BakeResult['characters'];

  for (const [name, rig] of Object.entries(RIGS) as [CharacterName, Rig][]) {
    const src = img(rig.file);
    const { width: w, height: h } = src;
    const colour = sampleSkin(src, rig.skin);
    const sheet = canvas(w * BLINK_FRAMES, h);
    const ctx = context(sheet);
    for (let f = 0; f < BLINK_FRAMES; f++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(f * w, 0, w, h);
      ctx.clip();
      ctx.translate(f * w, 0);
      ctx.drawImage(src, 0, 0);
      // Kakachu's flies are drawn separately, so they can buzz around.
      if (name === 'kakachu') for (const [x, y, fw, fh] of FLY_BOXES) ctx.clearRect(x, y, fw, fh);
      for (const eye of rig.eyes) drawLid(ctx, eye, f / (BLINK_FRAMES - 1), colour);
      ctx.restore();
    }
    const file = `${name}.png`;
    files[file] = sheet.toDataURL('image/png');
    characters[name] = { file, w, h };
  }

  // Flies: each one facing right, then mirrored.
  const kakachu = img(RIGS.kakachu.file);
  const cellW = Math.max(...FLY_BOXES.map((b) => b[2]));
  const cellH = Math.max(...FLY_BOXES.map((b) => b[3]));
  const fliesSheet = canvas(cellW * FLY_BOXES.length * 2, cellH);
  const fctx = context(fliesSheet);
  FLY_BOXES.forEach(([x, y, w, h], i) => {
    fctx.drawImage(kakachu, x, y, w, h, 2 * i * cellW, 0, w, h);
    fctx.save();
    fctx.translate((2 * i + 1) * cellW + w, 0);
    fctx.scale(-1, 1);
    fctx.drawImage(kakachu, x, y, w, h, 0, 0, w, h);
    fctx.restore();
  });
  files['flies.png'] = fliesSheet.toDataURL('image/png');

  // Cloud eyelids: one small patch per closing frame, placed over each eye.
  const clouds = img('Clouds.png');
  const cctx = context(canvas(clouds.width, clouds.height));
  cctx.drawImage(clouds, 0, 0);
  const found = findEyes(
    cctx.getImageData(0, 0, clouds.width, clouds.height).data,
    clouds.width,
    clouds.height,
  );
  if (found.length === 0) throw new Error('no cloud eyes found');
  const first = found[0]!;
  for (const e of found) {
    if (
      e.rx !== first.rx ||
      e.ry !== first.ry ||
      e.cx % 1 !== first.cx % 1 ||
      e.cy % 1 !== first.cy % 1
    )
      throw new Error('cloud eyes differ in size; the lid patch assumes they are all alike');
  }
  const pad = 2;
  const ox = Math.floor(first.cx - first.rx - pad);
  const oy = Math.floor(first.cy - first.ry - pad);
  const pw = Math.ceil(first.cx + first.rx + pad) - ox;
  const ph = Math.ceil(first.cy + first.ry + pad) - oy;
  const lidFrames = BLINK_FRAMES - 1;
  const lidSheet = canvas(pw * lidFrames, ph);
  const lctx = context(lidSheet);
  const local: Eye = { cx: first.cx - ox, cy: first.cy - oy, rx: first.rx, ry: first.ry };
  for (let f = 1; f <= lidFrames; f++) {
    lctx.save();
    lctx.beginPath();
    lctx.rect((f - 1) * pw, 0, pw, ph);
    lctx.clip();
    lctx.translate((f - 1) * pw, 0);
    drawLid(lctx, local, f / lidFrames, '#fff');
    lctx.restore();
  }
  files['cloud-lid.png'] = lidSheet.toDataURL('image/png');

  return {
    files,
    characters,
    flies: {
      file: 'flies.png',
      cellW,
      cellH,
      list: FLY_BOXES.map(([x, y, w, h]) => ({ x, y, w, h })),
    },
    cloudLid: {
      file: 'cloud-lid.png',
      w: pw,
      h: ph,
      eyes: found.map((e) => ({
        x: Math.floor(e.cx - e.rx - pad),
        y: Math.floor(e.cy - e.ry - pad),
        groupX: e.groupX,
      })),
    },
  };
}
