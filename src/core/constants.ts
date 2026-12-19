/**
 * World constants. Pixel values come from the original 2016 game
 * (Main.js, EnemyManager.js, Util.js, game.less) so the rebuild keeps its feel.
 * Everything runs on a fixed 60 Hz tick.
 */

/**
 * URL path the site is served under (https://jenriquez.dev/kakachu/), with a
 * trailing slash. The domain's root belongs to another site. Vite's `base`,
 * the Worker and wrangler.jsonc's `assets.base_path` and route use it too.
 */
export const SITE_BASE = '/kakachu/';

export const TICKS_PER_SECOND = 60;

/** Logical canvas size (the original 600×400 canvas). */
export const WORLD_WIDTH = 600;
export const WORLD_HEIGHT = 400;

/** Top of the ground strip (Ground.png sits at top: 350px). */
export const GROUND_Y = 350;

/** Player sprite and position. The original drew Kakachu at x 0; a little room helps on small screens. */
export const PLAYER_X = 40;
export const PLAYER_Y = 280;
export const PLAYER_SIZE = 75;
/** SuperKakachu.png is 100×100 and was drawn 20px higher (Main.js: y = 260). */
export const SUPER_SIZE = 100;
export const SUPER_Y_OFFSET = -20;

/**
 * Jump: the original used a sine arc 100px high lasting ~1 s
 * (100 steps of π/100 every 10ms). At 60 Hz that's a 60-tick arc.
 */
export const JUMP_TICKS = 60;
export const JUMP_HEIGHT = 100;

/** Invincibility lasts as long as powerup.ogg (measured: 10.00 s). */
export const INVINCIBLE_TICKS = 10 * TICKS_PER_SECOND;

/**
 * Player hit points relative to the 75×75 sprite. The original used the three
 * triangle corners (Main.js getVertices); the edge midpoints are added so thin
 * obstacles can't slip between them.
 */
export const PLAYER_HIT_POINTS: ReadonlyArray<readonly [number, number]> = [
  [35, 20],
  [15, 65],
  [60, 65],
  [25, 42],
  [47, 42],
  [37, 65],
];

/** Obstacle sprites (natural image sizes) and resting y positions. */
export const PAPER = { width: 75, height: 42, y: 312 } as const;
export const CHILI = { width: 55, height: 70, y: 285 } as const;
export const PLUNGER = {
  width: 45,
  height: 85,
  /** Ground line of the hop arc (Util.jumpAttack: y = 270 + 165·min(0, sin(…))). */
  baseY: 270,
  hopHeight: 165,
  /** Sine wavelength factor from the original: sin((phase − x) / 63.66). */
  wavelength: 63.66,
  /** Phase offsets: the original's `top` flag picked 100 or 300. */
  phase: { low: 100, high: 300 },
  /** The plunger also moves 1px/tick on its own (Util.jumpAttack's `this.x--`). */
  extraSpeedPerTick: 1,
  /** Collision triangle relative to the sprite (Util.unclogger). */
  triangle: {
    a: { x: 43, y: 3 },
    b: { x: 1, y: 76 },
    c: { x: 29, y: 84 },
  },
} as const;

/** Original obstacle speed: 3px per ~17ms tick ≈ 180 px/s. */
export const DEFAULT_SPEED = 180;

/** Course limits shared by the schema, editor and solver. */
export const LIMITS = {
  minLength: 1800,
  /**
   * The Worker solves every submitted map within the Workers Free plan's 10 ms CPU
   * budget. Solve time grows with length and with how long something is within
   * reach of the player: at min speed a 24,000 px map takes ≈1 ms empty and ≈6 ms
   * packed with 150 chilis or plungers (warm, desktop CPU; the first solve in a
   * fresh isolate is ~3× slower). Re-measure with a packed map before raising it.
   */
  maxLength: 24000,
  /** The original game's speed. Slower than ~150 px/s a paper can't be jumped at all. */
  minSpeed: 180,
  maxSpeed: 600,
  maxRampPerSec: 30,
  maxEntities: 150,
  /** The first obstacle must start off-screen to the right. */
  firstEntityX: WORLD_WIDTH,
  /** No entity in the last stretch before the finish flag. */
  finishClearance: 100,
  /** Chilis this far apart can never both be touching the player (keeps the solver small). */
  minChiliSpacing: 150,
  maxFileBytes: 16 * 1024,
} as const;

/** Solver: a map must leave at least this many ticks to react to every forced jump. */
export const MIN_TIMING_WINDOW_TICKS = 5;

/** Parallax: fraction of world speed each background layer moves at. */
export const PARALLAX = {
  clouds: { y: 0, height: 150, factor: 0.1 },
  mountains: { y: 100, height: 250, factor: 0.3 },
  ground: { y: GROUND_Y, height: 50, factor: 1 },
  /** The 1800px-wide layers repeat every 1200px (the old CSS animated left: 0 → -1200px). */
  period: 1200,
} as const;

/** Scoring. Classic keeps the original +1 per tick. */
export const SCORE = {
  perTick: 1,
  knockBonus: 250,
  finishBonus: 1000,
} as const;
