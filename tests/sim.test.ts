import { describe, expect, it } from 'vitest';
import { INVINCIBLE_TICKS, JUMP_TICKS } from '../src/core/constants';
import { parseLevel, type EndlessLevel } from '../src/core/level';
import { createSim, runWithJumps, step } from '../src/core/sim';
import { course } from './helpers';
import classicJson from '../levels/official/classic.json';

const classic = (() => {
  const r = parseLevel(classicJson);
  if (!r.ok) throw new Error('classic.json invalid');
  return r.level as EndlessLevel;
})();

function hash(state: ReturnType<typeof createSim>): string {
  return JSON.stringify([
    state.tick,
    state.distance,
    state.jump,
    state.invincible,
    state.score,
    state.status,
    state.entities.map((e) => [e.def, e.pose, e.collected, e.knockedAt]),
  ]);
}

describe('simulation', () => {
  it('is deterministic for the same seed and inputs (Classic)', () => {
    const run = (seed: number) => {
      const s = createSim(classic, seed);
      for (let t = 0; t < 3000; t++) step(s, t % 97 === 0);
      return hash(s);
    };
    expect(run(7)).toBe(run(7));
    expect(run(7)).not.toBe(run(8));
  });

  it('Classic spawns obstacles and never stops on its own', () => {
    const s = createSim(classic, 3);
    let spawned = 0;
    for (let t = 0; t < 2000 && s.status === 'running'; t++) {
      const before = s.spawnCount;
      step(s, false);
      spawned += s.spawnCount - before;
    }
    expect(spawned).toBeGreaterThan(0);
  });

  it('an empty course is won without jumping, with the finish bonus', () => {
    const s = runWithJumps(course([]), []);
    expect(s.status).toBe('won');
    expect(s.score).toBeGreaterThan(1000);
  });

  it('running into a paper ends the game', () => {
    const s = runWithJumps(course([{ type: 'paper', x: 1000 }]), []);
    expect(s.status).toBe('dead');
  });

  it('a jump lasts exactly JUMP_TICKS ticks', () => {
    const s = createSim(course([]));
    step(s, true);
    expect(s.jump).toBe(1);
    expect(s.events).toContain('jump');
    for (let i = 1; i < JUMP_TICKS - 1; i++) step(s, true);
    expect(s.jump).toBe(JUMP_TICKS - 1);
    step(s, false);
    expect(s.jump).toBe(0);
  });

  it('a chili gives 10 s of invincibility and obstacles get knocked away', () => {
    const s = runWithJumps(
      course([
        { type: 'chili', x: 900 },
        { type: 'paper', x: 1200 },
      ]),
      [],
    );
    expect(s.status).toBe('won');
    expect(s.knocks).toBe(1);
    const t = createSim(course([{ type: 'chili', x: 900 }]));
    while (!t.events.includes('powerup')) step(t, false);
    expect(t.invincible).toBe(INVINCIBLE_TICKS);
  });
});
