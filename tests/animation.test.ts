import { describe, expect, it } from 'vitest';
import { FLY_BOXES, RIGS, blinkAmount, flyOffset } from '../src/game/animation';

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
  it('finds dark blobs and pairs neighbours', async () => {
    const { findEyes } = await import('../src/game/animation');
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
