import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FLY_BOXES, RIGS, findEyes } from '../scripts/sprites/bake';
import { SHUT, blinkAmount, blinkFrame, flyOffset } from '../src/game/animation';
import { SPRITE_ATLAS } from '../src/game/sprite-atlas';

describe('blinking', () => {
  it('stays between open and shut, and blinks every few seconds', () => {
    for (const seed of [0, 700, 1234, 59999]) {
      let blinks = 0;
      let prev = 0;
      for (let t = 0; t < 60 * 60; t++) {
        const f = blinkAmount(t, seed);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1);
        if (f === 1 && prev < 1) blinks++;
        prev = f;
      }
      // One minute: a blink every 3–5 s.
      expect(blinks).toBeGreaterThanOrEqual(12);
      expect(blinks).toBeLessThanOrEqual(21);
    }
  });

  it('gives neighbouring obstacles different rhythms', () => {
    const shutAt = (seed: number) =>
      Array.from({ length: 600 }, (_, t) => t).filter((t) => blinkAmount(t, seed) === 1);
    expect(shutAt(1000)).not.toEqual(shutAt(1400));
  });

  it('has eyes for every character', () => {
    expect(Object.keys(RIGS).sort()).toEqual(
      ['chili', 'kakachu', 'paper', 'plunger', 'superKakachu'].sort(),
    );
  });
});

describe('flies', () => {
  it('buzz near their spot and keep moving', () => {
    expect(FLY_BOXES).toHaveLength(2);
    for (let i = 0; i < FLY_BOXES.length; i++) {
      const seen = new Set<string>();
      for (let t = 0; t < 600; t++) {
        const { dx, dy } = flyOffset(i, t);
        expect(Math.abs(dx)).toBeLessThanOrEqual(9);
        expect(Math.abs(dy)).toBeLessThanOrEqual(6.5);
        seen.add(`${Math.round(dx)},${Math.round(dy)}`);
      }
      expect(seen.size).toBeGreaterThan(40);
    }
  });
});

describe('cloud eyes', () => {
  it('finds dark blobs and pairs neighbours', () => {
    const w = 120,
      h = 30;
    const data = new Uint8ClampedArray(w * h * 4).fill(255); // white, opaque
    const blob = (x0: number, y0: number, bw: number, bh: number) => {
      for (let y = y0; y < y0 + bh; y++)
        for (let x = x0; x < x0 + bw; x++) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    };
    blob(10, 5, 3, 9);
    blob(16, 5, 3, 9); // pair with the first
    blob(80, 10, 3, 9); // another cloud
    blob(50, 2, 1, 2); // speck: ignored
    blob(30, 0, 40, 25); // big dark shape: ignored
    const eyes = findEyes(data, w, h);
    expect(eyes.map((e) => [e.cx, e.cy, e.group])).toEqual([
      [11.5, 9.5, 0],
      [17.5, 9.5, 0],
      [81.5, 14.5, 1],
    ]);
  });
});

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file: string): [number, number] {
  const b = readFileSync(join(import.meta.dirname, '..', 'public', 'assets', 'sprites', file));
  expect(b.subarray(1, 4).toString()).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('sprite sheets', () => {
  it('blink frames run from open (0) to shut', () => {
    const seen = new Set<number>();
    for (let t = 0; t < 600; t++) seen.add(blinkFrame(t, 42));
    expect([...seen].sort()).toEqual(Array.from({ length: SHUT + 1 }, (_, i) => i));
  });

  it('every sheet exists and matches the atlas (so hand-drawn frames line up)', () => {
    const { blinkFrames, characters, flies, cloudLid } = SPRITE_ATLAS;
    for (const c of Object.values(characters)) {
      expect(pngSize(c.file), c.file).toEqual([c.w * blinkFrames, c.h]);
    }
    expect(pngSize(flies.file)).toEqual([flies.cellW * flies.list.length * 2, flies.cellH]);
    expect(pngSize(cloudLid.file)).toEqual([cloudLid.w * (blinkFrames - 1), cloudLid.h]);
  });

  it('the atlas matches the rigs it was generated from', () => {
    expect(Object.keys(SPRITE_ATLAS.characters).sort()).toEqual(Object.keys(RIGS).sort());
    expect(SPRITE_ATLAS.flies.list.map((f) => [f.x, f.y, f.w, f.h])).toEqual(FLY_BOXES);
  });
});
