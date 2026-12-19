import { describe, expect, it } from 'vitest';
import { runWithJumps } from '../src/core/sim';
import { solveCourse } from '../src/core/solver';
import { course } from './helpers';

describe('solver', () => {
  it('needs no jumps on an empty course', () => {
    const r = solveCourse(course([]));
    expect(r.beatable).toBe(true);
    expect(r.jumpTicks).toEqual([]);
  });

  it('finds a jump over a paper, and replaying it wins in the game', () => {
    const level = course([{ type: 'paper', x: 1000 }]);
    const r = solveCourse(level);
    expect(r.beatable && r.fair).toBe(true);
    expect(r.jumpTicks).toHaveLength(1);
    expect(runWithJumps(level, r.jumpTicks).status).toBe('won');
  });

  it('knows a high plunger leaps over you', () => {
    const r = solveCourse(course([{ type: 'plunger', x: 1000, arc: 'high' }]));
    expect(r.beatable).toBe(true);
    expect(r.jumpTicks).toEqual([]);
  });

  it('rejects a wall of papers and reports where you get stuck', () => {
    const wall = Array.from({ length: 10 }, (_, i) => ({
      type: 'paper' as const,
      x: 1000 + i * 80,
    }));
    const r = solveCourse(course(wall));
    expect(r.beatable).toBe(false);
    expect(r.furthestX).toBeGreaterThan(900);
    expect(r.furthestX).toBeLessThan(1200);
  });

  it('a chili makes the same wall passable', () => {
    const wall = Array.from({ length: 10 }, (_, i) => ({
      type: 'paper' as const,
      x: 1000 + i * 80,
    }));
    const level = course([{ type: 'chili', x: 900 }, ...wall]);
    const r = solveCourse(level);
    expect(r.beatable).toBe(true);
    expect(runWithJumps(level, r.jumpTicks).status).toBe('won');
  });

  it('flags frame-perfect maps as unfair', () => {
    // Two papers just far enough apart to be possible only with precise timing.
    let found = false;
    for (let gap = 140; gap <= 260 && !found; gap += 5) {
      const r = solveCourse(
        course([
          { type: 'paper', x: 1000 },
          { type: 'paper', x: 1000 + gap },
        ]),
      );
      if (r.beatable && !r.fair) found = true;
    }
    expect(found).toBe(true);
  });

  it('every reference solution replays to a win on ramped speed courses', () => {
    const entities = [
      { type: 'paper' as const, x: 900 },
      { type: 'plunger' as const, x: 1500, arc: 'low' as const },
      { type: 'chili' as const, x: 2100 },
      { type: 'paper' as const, x: 2600 },
      { type: 'plunger' as const, x: 3300, arc: 'high' as const },
      { type: 'paper' as const, x: 4100 },
    ];
    const level = course(entities, {
      length: 5000,
      speed: { start: 200, max: 400, rampPerSec: 10 },
    });
    const r = solveCourse(level);
    expect(r.beatable).toBe(true);
    expect(runWithJumps(level, r.jumpTicks).status).toBe('won');
  });
});
