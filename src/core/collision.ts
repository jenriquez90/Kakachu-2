import {
  JUMP_HEIGHT,
  JUMP_TICKS,
  PLAYER_HIT_POINTS,
  PLAYER_X,
  PLAYER_Y,
  PLUNGER,
} from './constants';

/**
 * Jump arc: height above the resting position for each jump phase.
 * Index 0 = on the ground; 1..JUMP_TICKS-1 = airborne.
 * Values are rounded so that Math.sin differences between JS engines can't
 * change a collision result (the solver and the game must always agree).
 */
export const JUMP_ARC: readonly number[] = Array.from({ length: JUMP_TICKS }, (_, j) =>
  j === 0 ? 0 : Math.round(JUMP_HEIGHT * Math.sin((Math.PI * j) / JUMP_TICKS)),
);

/** Top of the player sprite for a jump phase (0 = grounded). */
export function playerTop(jumpPhase: number): number {
  return PLAYER_Y - JUMP_ARC[jumpPhase]!;
}

/** Point strictly inside an axis-aligned rectangle (Util.rectangle). */
export function pointInRect(
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  return px > x && px < x + w && py > y && py < y + h;
}

/** Point inside the plunger's collision triangle (Util.unclogger, same maths). */
export function pointInPlunger(px: number, py: number, ox: number, oy: number): boolean {
  const { a, b, c } = PLUNGER.triangle;
  const ax = ox + a.x,
    ay = oy + a.y,
    bx = ox + b.x,
    by = oy + b.y,
    cx = ox + c.x,
    cy = oy + c.y;
  if (px >= bx && py <= by && px <= cx && py <= cy && py >= ay) {
    return (
      (bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0 &&
      (cx - ax) * (py - ay) - (cy - ay) * (px - ax) > 0
    );
  }
  return false;
}

/** Does any of the player's hit points fall inside the rectangle? */
export function playerHitsRect(
  jumpPhase: number,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const top = playerTop(jumpPhase);
  for (const [dx, dy] of PLAYER_HIT_POINTS) {
    if (pointInRect(PLAYER_X + dx, top + dy, x, y, w, h)) return true;
  }
  return false;
}

/** Does any of the player's hit points fall inside a plunger drawn at (x, y)? */
export function playerHitsPlunger(jumpPhase: number, x: number, y: number): boolean {
  const top = playerTop(jumpPhase);
  for (const [dx, dy] of PLAYER_HIT_POINTS) {
    if (pointInPlunger(PLAYER_X + dx, top + dy, x, y)) return true;
  }
  return false;
}

const HIT_DY_MIN = Math.min(...PLAYER_HIT_POINTS.map(([, dy]) => dy));
const HIT_DY_MAX = Math.max(...PLAYER_HIT_POINTS.map(([, dy]) => dy));

/** Vertical span [top, bottom] of the player's hit points at a jump phase. */
export function playerHitSpan(jumpPhase: number): [number, number] {
  const top = playerTop(jumpPhase);
  return [top + HIT_DY_MIN, top + HIT_DY_MAX];
}

/** Horizontal span of the player's hit points, used to skip far-away entities quickly. */
export const PLAYER_HIT_MIN_X = PLAYER_X + Math.min(...PLAYER_HIT_POINTS.map(([dx]) => dx));
export const PLAYER_HIT_MAX_X = PLAYER_X + Math.max(...PLAYER_HIT_POINTS.map(([dx]) => dx));
