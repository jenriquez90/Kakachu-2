import { describe, expect, it } from 'vitest';
import { pointInPlunger, pointInRect } from '../src/core/collision';
import { nextRandom } from '../src/core/sim';

/* The original 2016 implementations (src/assets/script/Util.js), kept verbatim as a reference. */
function originalUnclogger(this: { x: number; y: number }, points: { x: number; y: number }[]) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias -- verbatim 2016 code
  const context = this;
  let x: number, y: number;
  const vertices = {
    A: { x: context.x + 43, y: context.y + 3 },
    B: { x: context.x + 1, y: context.y + 76 },
    C: { x: context.x + 29, y: context.y + 84 },
  };
  for (let i = 0; i < points.length; i++) {
    x = points[i]!.x;
    y = points[i]!.y;
    if (
      x >= vertices.B.x &&
      y <= vertices.B.y &&
      x <= vertices.C.x &&
      y <= vertices.C.y &&
      y >= vertices.A.y
    )
      if (
        (vertices.B.x - vertices.A.x) * (y - vertices.A.y) -
          (vertices.B.y - vertices.A.y) * (x - vertices.A.x) <
          0 &&
        (vertices.C.x - vertices.A.x) * (y - vertices.A.y) -
          (vertices.C.y - vertices.A.y) * (x - vertices.A.x) >
          0
      )
        return true;
  }
  return false;
}

function originalRectangle(
  this: { x: number; y: number; width: number; height: number },
  points: { x: number; y: number }[],
) {
  for (let i = 0; i < points.length; i++) {
    if (
      points[i]!.x > this.x &&
      points[i]!.x < this.x + this.width &&
      points[i]!.y > this.y &&
      points[i]!.y < this.y + this.height
    )
      return true;
  }
  return false;
}

describe('collision parity with the 2016 game', () => {
  let seed = 42;
  const rand = (min: number, max: number) => {
    let r: number;
    [r, seed] = nextRandom(seed);
    return Math.floor(min + r * (max - min));
  };

  it('plunger triangle matches Util.unclogger on 20,000 random points', () => {
    for (let i = 0; i < 20000; i++) {
      const ox = rand(-50, 150),
        oy = rand(150, 300);
      const p = { x: rand(-60, 220), y: rand(120, 420) };
      expect(pointInPlunger(p.x, p.y, ox, oy)).toBe(originalUnclogger.call({ x: ox, y: oy }, [p]));
    }
  });

  it('rectangle matches Util.rectangle on 20,000 random points', () => {
    for (let i = 0; i < 20000; i++) {
      const r = { x: rand(-50, 150), y: rand(250, 330), width: 75, height: 42 };
      const p = { x: rand(-60, 250), y: rand(220, 380) };
      expect(pointInRect(p.x, p.y, r.x, r.y, r.width, r.height)).toBe(
        originalRectangle.call(r, [p]),
      );
    }
  });

  it('the plunger triangle actually contains points (sanity)', () => {
    expect(pointInPlunger(20, 70, 0, 0)).toBe(true);
    expect(pointInPlunger(40, 70, 0, 0)).toBe(false);
  });
});

describe('solver pre-checks', () => {
  it('never skip a real touch: a hit always lies inside both vertical spans', async () => {
    const { playerHitSpan } = await import('../src/core/collision');
    const { entitySpan, touches } = await import('../src/core/entities');
    const types = ['paper', 'chili', 'plunger'] as const;
    let hits = 0;
    for (let x = 0; x < 140; x += 0.5) {
      for (let y = 150; y < 360; y += 3) {
        for (const type of types) {
          const [eTop, eBottom] = entitySpan(type, y);
          for (let j = 0; j < 60; j++) {
            if (!touches(type, { x, y }, j)) continue;
            hits++;
            const [pTop, pBottom] = playerHitSpan(j);
            expect(pBottom >= eTop && pTop <= eBottom).toBe(true);
          }
        }
      }
    }
    expect(hits).toBeGreaterThan(1000);
  });
});
