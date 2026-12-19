import { INVINCIBLE_TICKS, JUMP_TICKS, SCORE, TICKS_PER_SECOND, WORLD_WIDTH } from './constants';
import { Timeline, entityPose, isGone, speedAt, touches, type Pose } from './entities';
import type { Entity, Level } from './level';

/**
 * Deterministic game simulation. No DOM, no wall clock, no Math.random:
 * the same level, seed and inputs always give the same result, so the game,
 * the editor's test-play, the solver and CI all agree.
 */

export type SimEvent = 'jump' | 'powerup' | 'knock' | 'dead' | 'won';
export type SimStatus = 'running' | 'dead' | 'won';

export interface ActiveEntity {
  def: Entity;
  appearTick: number;
  pose: Pose;
  /** Chili picked up. */
  collected: boolean;
  /** Tick the obstacle was knocked away by an invincible Kakachu (-1 = not knocked). */
  knockedAt: number;
  knockPose: Pose | null;
}

export interface SimState {
  readonly level: Level;
  readonly timeline: Timeline | null;
  tick: number;
  distance: number;
  /** Current speed, px/s. */
  speed: number;
  /** 0 = on the ground, 1..JUMP_TICKS-1 = airborne phase. */
  jump: number;
  /** Ticks of invincibility left. */
  invincible: number;
  status: SimStatus;
  score: number;
  knocks: number;
  entities: ActiveEntity[];
  /** Course: index of the next entity to bring on screen. */
  nextIndex: number;
  /** Endless: PRNG state and spawn bookkeeping. */
  rng: number;
  lastSpawnTick: number;
  spawnCount: number;
  /** Events produced by the most recent step (sounds, effects). */
  events: SimEvent[];
}

/** mulberry32: tiny, fast, deterministic PRNG. Returns [value in [0,1), next state]. */
export function nextRandom(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

export function createSim(level: Level, seed = 1): SimState {
  const timeline = level.mode === 'course' ? new Timeline(level.speed, level.length) : null;
  const state: SimState = {
    level,
    timeline,
    tick: 0,
    distance: 0,
    speed: speedAt(level.speed, 0),
    jump: 0,
    invincible: 0,
    status: 'running',
    score: 0,
    knocks: 0,
    entities: [],
    nextIndex: 0,
    rng: seed | 0,
    lastSpawnTick: -Infinity,
    spawnCount: 0,
    events: [],
  };
  activateCourseEntities(state);
  return state;
}

/** Advance one fixed tick (1/60 s). `jumpPressed` is the input for this tick. */
export function step(state: SimState, jumpPressed: boolean): void {
  state.events = [];
  if (state.status !== 'running') return;
  const { level } = state;

  // 1. Player.
  if (state.jump === 0) {
    if (jumpPressed) {
      state.jump = 1;
      state.events.push('jump');
    }
  } else {
    state.jump++;
    if (state.jump >= JUMP_TICKS) state.jump = 0;
  }

  // 2. Time and distance.
  state.tick++;
  state.speed = speedAt(level.speed, state.tick);
  state.distance = state.timeline
    ? state.timeline.distance[state.tick]!
    : state.distance + state.speed / TICKS_PER_SECOND;

  // 3. Invincibility wears off.
  if (state.invincible > 0) state.invincible--;

  // 4. New entities.
  if (level.mode === 'course') activateCourseEntities(state);
  else spawnEndless(state);

  // 5. Positions, then collisions: chilis first, then obstacles.
  for (const e of state.entities) {
    e.pose = entityPose(e.def, e.appearTick, state.distance, state.tick);
  }
  for (const e of state.entities) {
    if (e.def.type === 'chili' && !e.collected && touches('chili', e.pose, state.jump)) {
      e.collected = true;
      state.invincible = INVINCIBLE_TICKS;
      state.events.push('powerup');
    }
  }
  for (const e of state.entities) {
    if (e.def.type === 'chili' || e.knockedAt >= 0) continue;
    if (!touches(e.def.type, e.pose, state.jump)) continue;
    if (state.invincible > 0) {
      e.knockedAt = state.tick;
      e.knockPose = { ...e.pose };
      state.knocks++;
      state.score += SCORE.knockBonus;
      state.events.push('knock');
    } else {
      state.status = 'dead';
      state.events.push('dead');
      return;
    }
  }

  // 6. Score, finish, clean-up.
  state.score += SCORE.perTick;
  if (state.timeline && state.tick >= state.timeline.finishTick) {
    state.status = 'won';
    state.score += SCORE.finishBonus;
    state.events.push('won');
  }
  state.entities = state.entities.filter(
    (e) => !isGone(e.pose.x) && !(e.knockedAt >= 0 && state.tick - e.knockedAt > 90),
  );
}

function activateCourseEntities(state: SimState): void {
  const { level } = state;
  if (level.mode !== 'course') return;
  while (
    state.nextIndex < level.entities.length &&
    level.entities[state.nextIndex]!.x - state.distance <= WORLD_WIDTH
  ) {
    const def = level.entities[state.nextIndex++]!;
    state.entities.push(newActive(def, state));
  }
}

/**
 * Classic mode, ported from EnemyManager.addEnemy: every `everyTicks` ticks
 * roll `chance`; spawns alternate plunger / paper, and a chili sometimes
 * follows a plunger. `minGapTicks` stops impossible back-to-back spawns.
 */
function spawnEndless(state: SimState): void {
  const { level } = state;
  if (level.mode !== 'endless') return;
  const { everyTicks, chance, chiliChance, minGapTicks } = level.spawn;
  if (state.tick % everyTicks !== 0) return;
  let roll: number;
  [roll, state.rng] = nextRandom(state.rng);
  if (roll >= chance || state.tick - state.lastSpawnTick < minGapTicks) return;

  const x = Math.round(state.distance) + WORLD_WIDTH;
  let r: number;
  [r, state.rng] = nextRandom(state.rng);
  if (state.spawnCount % 2 === 0) {
    state.entities.push(newActive({ type: 'plunger', x, arc: r > 0.5 ? 'low' : 'high' }, state));
    if (r < chiliChance) state.entities.push(newActive({ type: 'chili', x: x + 150 }, state));
  } else {
    state.entities.push(newActive({ type: 'paper', x }, state));
  }
  state.spawnCount++;
  state.lastSpawnTick = state.tick;
}

function newActive(def: Entity, state: SimState): ActiveEntity {
  return {
    def,
    appearTick: state.tick,
    pose: entityPose(def, state.tick, state.distance, state.tick),
    collected: false,
    knockedAt: -1,
    knockPose: null,
  };
}

/** Run a whole course with a fixed list of jump ticks (used by tests and replays). */
export function runWithJumps(
  level: Level,
  jumpTicks: Iterable<number>,
  maxTicks = 200_000,
): SimState {
  const jumps = new Set(jumpTicks);
  const state = createSim(level);
  while (state.status === 'running' && state.tick < maxTicks) step(state, jumps.has(state.tick));
  return state;
}
