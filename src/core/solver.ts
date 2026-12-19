import {
  INVINCIBLE_TICKS,
  JUMP_TICKS,
  MIN_TIMING_WINDOW_TICKS,
  PLAYER_SIZE,
  PLAYER_X,
} from './constants';
import { playerHitSpan } from './collision';
import { Timeline, entityPose, entitySpan, nearPlayer, touches } from './entities';
import type { CourseLevel } from './level';

/**
 * Decides whether a course can be finished, and how forgiving it is.
 *
 * The only decision a player makes is *when* to jump while on the ground, and
 * the world moves the same way whatever the player does. So the state at a tick
 * is (jump phase, invincibility left, whether the chili currently in reach was
 * taken). A backward pass computes, for every (tick, phase, chili) state, the
 * minimum invincibility needed to still win from there. This is exact because
 * more invincibility never hurts.
 *
 * Model note: in the game an obstacle hit while invincible is knocked away and
 * can't hurt you any more; the solver keeps it dangerous after invincibility
 * runs out. That can only make the solver stricter, never more lenient, so
 * "beatable" here always means beatable in the game.
 *
 * Then a reference player walks the course, jumping in the middle of each
 * window of ticks where a jump works. The narrowest window it meets is the
 * map's "tightest timing window".
 */

const INF = 30000;
const PHASES = JUMP_TICKS;
/** Vertical span of the player's hit points for each jump phase. */
const SPAN_TOP = new Float64Array(PHASES);
const SPAN_BOTTOM = new Float64Array(PHASES);
for (let j = 0; j < PHASES; j++) [SPAN_TOP[j], SPAN_BOTTOM[j]] = playerHitSpan(j);

export interface TimingWindow {
  /** Tick the reference player jumps. */
  tick: number;
  /** Number of consecutive ticks at which that jump would have worked. */
  width: number;
  /** Map x of the player's centre at that tick (where the editor points). */
  x: number;
}

export interface SolveResult {
  beatable: boolean;
  /** Beatable and no window narrower than the minimum. */
  fair: boolean;
  finishTick: number;
  /** Furthest world x a player can reach alive (= course length when beatable). */
  furthestX: number;
  tightest: TimingWindow | null;
  windows: TimingWindow[];
  /** Ticks at which the reference player jumps; replaying them finishes the course. */
  jumpTicks: number[];
  minWindow: number;
}

interface Prepared {
  timeline: Timeline;
  T: number;
  /** hit[t*PHASES + j] = 1 if an obstacle touches the player at tick t, phase j. */
  hit: Uint8Array;
  /** Index of the chili that can touch the player at tick t, or -1. */
  chiliAt: Int32Array;
  /** chiliTouch[t*PHASES + j] = 1 if that chili touches the player. */
  chiliTouch: Uint8Array;
  /** quiet[t] = 1 if nothing (obstacle or chili) can touch the player at tick t. */
  quiet: Uint8Array;
}

function prepare(level: CourseLevel): Prepared {
  const timeline = new Timeline(level.speed, level.length);
  const T = timeline.finishTick;
  const hit = new Uint8Array((T + 1) * PHASES);
  const chiliAt = new Int32Array(T + 1).fill(-1);
  const chiliTouch = new Uint8Array((T + 1) * PHASES);

  level.entities.forEach((entity, index) => {
    const appear = timeline.appearTick(entity.x);
    const isChili = entity.type === 'chili';
    const marks = isChili ? chiliTouch : hit;
    for (let t = appear; t <= T; t++) {
      const pose = entityPose(entity, appear, timeline.distance[t]!, t);
      if (!nearPlayer(entity.type, pose.x)) {
        if (pose.x < 0) break; // already past the player
        continue;
      }
      if (isChili) {
        if (chiliAt[t] !== -1 && chiliAt[t] !== index) {
          throw new Error('two chilis in reach at once; the schema should have rejected this map');
        }
        chiliAt[t] = index;
      }
      // Only phases whose hit points overlap the entity vertically can touch it.
      const [eTop, eBottom] = entitySpan(entity.type, pose.y);
      for (let j = 0; j < PHASES; j++) {
        if (SPAN_BOTTOM[j]! < eTop || SPAN_TOP[j]! > eBottom) continue;
        if (touches(entity.type, pose, j)) marks[t * PHASES + j] = 1;
      }
    }
  });
  const quiet = new Uint8Array(T + 1);
  for (let t = 0; t <= T; t++) {
    if (chiliAt[t] !== -1) continue;
    let any = 0;
    for (let j = 0; j < PHASES; j++) any |= hit[t * PHASES + j]!;
    quiet[t] = any ? 0 : 1;
  }
  return { timeline, T, hit, chiliAt, chiliTouch, quiet };
}

interface Next {
  j: number;
  c: number;
  inv: number;
  dead: boolean;
}

/** One tick of the solver model; mirrors sim.step. */
function transition(
  p: Prepared,
  t: number,
  j: number,
  c: number,
  inv: number,
  jumpNow: boolean,
): Next {
  const nj = j === 0 ? (jumpNow ? 1 : 0) : j + 1 >= PHASES ? 0 : j + 1;
  const u = t + 1;
  const k = p.chiliAt[u]!;
  const cPrev = k !== -1 && k === p.chiliAt[t] ? c : 0;
  let ninv = inv > 0 ? inv - 1 : 0;
  let nc = cPrev;
  if (k !== -1 && cPrev === 0 && p.chiliTouch[u * PHASES + nj]) {
    nc = 1;
    ninv = INVINCIBLE_TICKS;
  }
  const dead = p.hit[u * PHASES + nj] === 1 && ninv === 0;
  return { j: nj, c: nc, inv: ninv, dead };
}

/** need[(t*2 + c)*PHASES + j]: least invincibility that still wins from that state. */
function computeNeed(p: Prepared): Int16Array {
  const { T, hit, chiliAt, chiliTouch, quiet } = p;
  const ROW = 2 * PHASES;
  const need = new Int16Array((T + 1) * 2 * PHASES).fill(INF);
  for (let c = 0; c < 2; c++) for (let j = 0; j < PHASES; j++) need[(T * 2 + c) * PHASES + j] = 0;

  // Shortcuts, each giving exactly what the full update below would:
  // - nothing can touch the player at u and every state there wins with no
  //   invincibility: so does every state at t (most ticks of a map);
  // - no chili at u: nothing to take, so both chili halves of row t are the
  //   same and one cheap pass over the phases fills them;
  // - every state at t is lost: so is every earlier state, and those rows
  //   already hold INF (an unbeatable map would otherwise cost a full pass).
  let nextRowZero = true;
  for (let t = T - 1; t >= 0; t--) {
    const u = t + 1;
    const k = chiliAt[u]!;
    let rowZero = true;
    let rowLost = true;
    if (k === -1) {
      if (nextRowZero && quiet[u]) {
        need.fill(0, t * ROW, u * ROW);
        continue;
      }
      const from = u * ROW; // the c = 0 half of row u
      const hits = u * PHASES;
      const to = t * ROW;
      for (let j = 0; j < PHASES; j++) {
        // Least need over the moves from phase j (wait or jump on the ground), counting a hit as 1.
        const nj = j === 0 ? 0 : j + 1 >= PHASES ? 0 : j + 1;
        let r = Math.max(need[from + nj]!, hit[hits + nj]!);
        if (j === 0) r = Math.min(r, Math.max(need[from + 1]!, hit[hits + 1]!));
        const value = r === 0 ? 0 : r >= INVINCIBLE_TICKS ? INF : r + 1;
        need[to + j] = value;
        if (value !== 0) rowZero = false;
        if (value !== INF) rowLost = false;
      }
      need.copyWithin(to + PHASES, to, to + PHASES);
      if (rowLost) break;
      nextRowZero = rowZero;
      continue;
    }
    // A chili is in reach at u.
    const sameChili = k === chiliAt[t];
    for (let c = 0; c < 2; c++) {
      const cPrev = sameChili ? c : 0;
      for (let j = 0; j < PHASES; j++) {
        let best = INF;
        const options = j === 0 ? 2 : 1;
        for (let a = 0; a < options; a++) {
          const nj = j === 0 ? a : j + 1 >= PHASES ? 0 : j + 1;
          const collected = cPrev === 0 && chiliTouch[u * PHASES + nj] === 1;
          const nc = collected ? 1 : cPrev;
          const nn = need[(u * 2 + nc) * PHASES + nj]!;
          let req: number;
          if (collected) {
            req = INVINCIBLE_TICKS >= nn ? 0 : INF;
          } else {
            const r = Math.max(nn, hit[u * PHASES + nj] === 1 ? 1 : 0);
            req = r === 0 ? 0 : r >= INF ? INF : r + 1;
          }
          if (req < best) best = req;
        }
        // Invincibility never exceeds INVINCIBLE_TICKS, so a larger need is unreachable.
        const value = best > INVINCIBLE_TICKS ? INF : best;
        need[(t * 2 + c) * PHASES + j] = value;
        if (value !== 0) rowZero = false;
        if (value !== INF) rowLost = false;
      }
    }
    if (rowLost) break;
    nextRowZero = rowZero;
  }
  return need;
}

/**
 * Furthest tick reachable alive, keeping the most invincibility per state.
 * Runs on every unbeatable map, so it applies transition() inline and reuses
 * two buffers instead of allocating per state and per tick.
 */
function furthestTick(p: Prepared): number {
  const { T, hit, chiliAt, chiliTouch } = p;
  let cur = new Int16Array(2 * PHASES).fill(-1);
  let next = new Int16Array(2 * PHASES);
  cur[0] = 0;
  for (let t = 0; t < T; t++) {
    next.fill(-1);
    const u = t + 1;
    const k = chiliAt[u]!;
    const sameChili = k !== -1 && k === chiliAt[t];
    let any = false;
    for (let c = 0; c < 2; c++) {
      const cPrev = sameChili ? c : 0;
      for (let j = 0; j < PHASES; j++) {
        const inv = cur[c * PHASES + j]!;
        if (inv < 0) continue;
        const options = j === 0 ? 2 : 1;
        for (let a = 0; a < options; a++) {
          const nj = j === 0 ? a : j + 1 >= PHASES ? 0 : j + 1;
          let ninv = inv > 0 ? inv - 1 : 0;
          let nc = cPrev;
          if (k !== -1 && cPrev === 0 && chiliTouch[u * PHASES + nj] === 1) {
            nc = 1;
            ninv = INVINCIBLE_TICKS;
          }
          if (hit[u * PHASES + nj] === 1 && ninv === 0) continue; // dead
          const idx = nc * PHASES + nj;
          if (ninv > next[idx]!) next[idx] = ninv;
          any = true;
        }
      }
    }
    if (!any) return t;
    [cur, next] = [next, cur];
  }
  return T;
}

export function solveCourse(level: CourseLevel, minWindow = MIN_TIMING_WINDOW_TICKS): SolveResult {
  const p = prepare(level);
  const need = computeNeed(p);
  const needAt = (t: number, c: number, j: number) => need[(t * 2 + c) * PHASES + j]!;
  // Map x of the player's centre at tick t: the same coordinates entities use.
  const xAt = (t: number) =>
    Math.round(p.timeline.distance[Math.min(t, p.T)]! + PLAYER_X + PLAYER_SIZE / 2);

  const beatable = needAt(0, 0, 0) === 0;
  if (!beatable) {
    return {
      beatable: false,
      fair: false,
      finishTick: p.T,
      furthestX: xAt(furthestTick(p)),
      tightest: null,
      windows: [],
      jumpTicks: [],
      minWindow,
    };
  }

  // Does this action keep the run winnable? Returns the next state if so.
  const ok = (t: number, j: number, c: number, inv: number, jumpNow: boolean): Next | null => {
    const n = transition(p, t, j, c, inv, jumpNow);
    if (n.dead || n.inv < needAt(t + 1, n.c, n.j)) return null;
    return n;
  };

  const windows: TimingWindow[] = [];
  const jumpTicks: number[] = [];
  let t = 0,
    j = 0,
    c = 0,
    inv = 0;

  while (t < p.T) {
    if (j !== 0) {
      const n = ok(t, j, c, inv, false)!;
      ({ j, c, inv } = n);
      t++;
      continue;
    }
    // On the ground: look ahead along "keep waiting" until waiting stops working.
    const jumpable: boolean[] = [];
    let s = { j, c, inv };
    let deadline = -1;
    for (let d = 0; t + d < p.T; d++) {
      jumpable.push(ok(t + d, s.j, s.c, s.inv, true) !== null);
      const w = ok(t + d, s.j, s.c, s.inv, false);
      if (!w) {
        deadline = d;
        break;
      }
      s = w;
    }
    if (deadline === -1) break; // waiting all the way to the finish works

    let start = deadline;
    while (start > 0 && jumpable[start - 1]) start--;
    const width = deadline - start + 1;
    const jumpAt = deadline - Math.floor((width - 1) / 2);

    // Wait until jumpAt, then jump.
    for (let d = 0; d < jumpAt; d++) {
      ({ j, c, inv } = ok(t, j, c, inv, false)!);
      t++;
    }
    windows.push({ tick: t, width, x: xAt(t) });
    jumpTicks.push(t);
    ({ j, c, inv } = ok(t, j, c, inv, true)!);
    t++;
  }

  const tightest = windows.reduce<TimingWindow | null>(
    (min, w) => (min === null || w.width < min.width ? w : min),
    null,
  );
  return {
    beatable: true,
    fair: tightest === null || tightest.width >= minWindow,
    finishTick: p.T,
    furthestX: level.length,
    tightest,
    windows,
    jumpTicks,
    minWindow,
  };
}
