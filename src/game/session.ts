import { TICKS_PER_SECOND } from '../core/constants';
import type { Level } from '../core/level';
import { createSim, step, type SimState } from '../core/sim';
import type { SoundBoard } from './audio';
import type { Renderer } from './renderer';

const STEP_MS = 1000 / TICKS_PER_SECOND;
/** A press up to this many ticks before landing still counts (feels fairer). */
const JUMP_BUFFER_TICKS = 6;
/** Never simulate more than this many ticks per frame (after a long stall). */
const MAX_STEPS_PER_FRAME = 8;

export interface SessionOptions {
  level: Level;
  renderer: Renderer;
  sound: SoundBoard;
  seed?: number;
  /** Play these jump ticks automatically instead of reading input (solver replay). */
  autoJumps?: ReadonlySet<number>;
  onTick?: (state: SimState) => void;
  onEnd?: (state: SimState) => void;
}

/**
 * Runs one play-through: a requestAnimationFrame loop driving the fixed 60 Hz
 * simulation, plus sound effects from simulation events.
 */
export class GameSession {
  readonly state: SimState;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private buffered = 0;
  private paused = false;
  private stopped = false;

  constructor(private readonly opts: SessionOptions) {
    this.state = createSim(opts.level, opts.seed ?? randomSeed());
    opts.renderer.draw(this.state);
  }

  start(): void {
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  pressJump(): void {
    this.buffered = JUMP_BUFFER_TICKS;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isOver(): boolean {
    return this.state.status !== 'running' || this.stopped;
  }

  pause(): void {
    if (this.paused || this.isOver) return;
    this.paused = true;
    cancelAnimationFrame(this.raf);
    this.opts.sound.suspend();
  }

  resume(): void {
    if (!this.paused || this.isOver) return;
    this.paused = false;
    this.opts.sound.resume();
    this.last = performance.now();
    this.acc = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.opts.sound.stop('powerup');
  }

  private readonly frame = (now: number): void => {
    if (this.stopped || this.paused) return;
    this.acc += Math.min(now - this.last, STEP_MS * MAX_STEPS_PER_FRAME);
    this.last = now;
    const { state } = this;
    while (this.acc >= STEP_MS && state.status === 'running') {
      this.acc -= STEP_MS;
      const auto = this.opts.autoJumps;
      const press = auto ? auto.has(state.tick) : this.buffered > 0 && state.jump === 0;
      if (this.buffered > 0) this.buffered--;
      if (press) this.buffered = 0;
      step(state, press);
      this.playEvents();
      this.opts.onTick?.(state);
    }
    this.opts.renderer.draw(state);
    if (state.status === 'running') {
      this.raf = requestAnimationFrame(this.frame);
    } else {
      this.opts.onEnd?.(state);
    }
  };

  private playEvents(): void {
    const { sound } = this.opts;
    for (const event of this.state.events) {
      if (event === 'jump') sound.play('jump');
      else if (event === 'powerup') sound.play('powerup');
      else if (event === 'dead') {
        sound.stop('powerup');
        sound.play('gameOver');
      } else if (event === 'won') sound.stop('powerup');
    }
  }
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! | 0;
}
