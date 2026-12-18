import { CHILI, PAPER, PLUNGER, TICKS_PER_SECOND, WORLD_WIDTH } from './constants';
import { PLAYER_HIT_MAX_X, PLAYER_HIT_MIN_X, playerHitsPlunger, playerHitsRect } from './collision';
import type { Entity, Speed } from './level';

/** Speed in px/s at a given tick. Shared by the game, the endless generator and the solver. */
export function speedAt(speed: Speed, tick: number): number {
  return Math.min(speed.max, speed.start + (speed.rampPerSec * tick) / TICKS_PER_SECOND);
}

/**
 * Distance travelled per tick for a course, precomputed once.
 * distance[t] = distance[t-1] + speedAt(t) / 60, exactly as the game advances,
 * so every consumer gets bit-identical positions.
 */
export class Timeline {
  readonly distance: Float64Array;
  /** First tick at which distance ≥ length: reaching it wins the course. */
  readonly finishTick: number;

  constructor(speed: Speed, length: number) {
    const values: number[] = [0];
    let d = 0;
    let t = 0;
    while (d < length) {
      t++;
      d += speedAt(speed, t) / TICKS_PER_SECOND;
      values.push(d);
    }
    this.distance = Float64Array.from(values);
    this.finishTick = t;
  }

  /** First tick at which an entity at world x is on screen (screen x ≤ WORLD_WIDTH). */
  appearTick(x: number): number {
    let lo = 0,
      hi = this.finishTick;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (x - this.distance[mid]! <= WORLD_WIDTH) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
}

export interface Pose {
  x: number;
  y: number;
}

/**
 * Where an entity is drawn at `tick`, given the distance travelled and the tick
 * it first appeared. Plungers hop along a sine path tied to their screen
 * position (Util.jumpAttack) and move 1px/tick faster than the ground.
 */
export function entityPose(
  entity: Entity,
  appearTick: number,
  distance: number,
  tick: number,
): Pose {
  let x = entity.x - distance;
  switch (entity.type) {
    case 'paper':
      return { x, y: PAPER.y };
    case 'chili':
      return { x, y: CHILI.y };
    case 'plunger': {
      if (tick > appearTick) x -= (tick - appearTick) * PLUNGER.extraSpeedPerTick;
      const phase = PLUNGER.phase[entity.arc];
      const s = Math.sin((phase - x) / PLUNGER.wavelength);
      return { x, y: PLUNGER.baseY + Math.round(PLUNGER.hopHeight * Math.min(0, s)) };
    }
  }
}

export function entityWidth(type: Entity['type']): number {
  return type === 'paper' ? PAPER.width : type === 'chili' ? CHILI.width : PLUNGER.width;
}

/** Could an entity at screen x touch the player at all? Cheap pre-check. */
export function nearPlayer(type: Entity['type'], screenX: number): boolean {
  return screenX < PLAYER_HIT_MAX_X && screenX + entityWidth(type) > PLAYER_HIT_MIN_X;
}

const PLUNGER_DY_MIN = Math.min(...Object.values(PLUNGER.triangle).map((p) => p.y));
const PLUNGER_DY_MAX = Math.max(...Object.values(PLUNGER.triangle).map((p) => p.y));

/** Vertical span [top, bottom] an entity's hit shape can cover at a pose. Cheap pre-check. */
export function entitySpan(type: Entity['type'], poseY: number): [number, number] {
  switch (type) {
    case 'paper':
      return [poseY, poseY + PAPER.height];
    case 'chili':
      return [poseY, poseY + CHILI.height];
    case 'plunger':
      return [poseY + PLUNGER_DY_MIN, poseY + PLUNGER_DY_MAX];
  }
}

/** Exact overlap test between the player (at a jump phase) and an entity pose. */
export function touches(type: Entity['type'], pose: Pose, jumpPhase: number): boolean {
  if (!nearPlayer(type, pose.x)) return false;
  switch (type) {
    case 'paper':
      return playerHitsRect(jumpPhase, pose.x, pose.y, PAPER.width, PAPER.height);
    case 'chili':
      return playerHitsRect(jumpPhase, pose.x, pose.y, CHILI.width, CHILI.height);
    case 'plunger':
      return playerHitsPlunger(jumpPhase, pose.x, pose.y);
  }
}

/** Entities far enough behind the player can be dropped. */
export function isGone(screenX: number): boolean {
  return screenX < -200;
}
