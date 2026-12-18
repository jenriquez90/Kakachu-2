import {
  GROUND_Y,
  INVINCIBLE_TICKS,
  PARALLAX,
  PLAYER_SIZE,
  PLAYER_X,
  SUPER_SIZE,
  SUPER_Y_OFFSET,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../core/constants';
import { playerTop } from '../core/collision';
import type { ActiveEntity, SimState } from '../core/sim';
import type { Images } from './assets';

/** Draws a simulation state onto a 600×400 logical canvas, sharp on high-DPI screens. */
export class Renderer {
  readonly ctx: CanvasRenderingContext2D;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly images: Images,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.resize();
  }

  /** Match the backing store to the displayed size × devicePixelRatio. */
  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = this.canvas.getBoundingClientRect();
    const scale = rect.width > 0 ? (rect.width / WORLD_WIDTH) * dpr : dpr;
    const w = Math.round(WORLD_WIDTH * scale);
    const h = Math.round(WORLD_HEIGHT * scale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.ctx.imageSmoothingQuality = 'high';
  }

  draw(state: SimState): void {
    const { ctx, images } = this;
    const d = state.distance;

    ctx.fillStyle = state.level.theme.sky;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.layer(images.clouds, d * PARALLAX.clouds.factor, PARALLAX.clouds.y);
    this.layer(images.mountains, d * PARALLAX.mountains.factor, PARALLAX.mountains.y);
    this.layer(images.ground, d * PARALLAX.ground.factor, PARALLAX.ground.y);

    if (state.level.mode === 'course') this.finishFlag(state.level.length - d);

    for (const e of state.entities) this.entity(e, state.tick);
    this.player(state);
    if (state.level.mode === 'course') this.progress(d / state.level.length);
    if (state.invincible > 0) this.invincibleBar(state.invincible);
  }

  private layer(img: HTMLImageElement, offset: number, y: number): void {
    const x = -(offset % PARALLAX.period);
    this.ctx.drawImage(img, Math.floor(x), y);
  }

  private entity(e: ActiveEntity, tick: number): void {
    const { ctx, images } = this;
    if (e.collected) return;
    const img =
      e.def.type === 'paper'
        ? images.paper
        : e.def.type === 'chili'
          ? images.chili
          : images.plunger;
    if (e.knockedAt >= 0 && e.knockPose) {
      // Knocked away by Super Kakachu: fly up and spin off.
      const dt = tick - e.knockedAt;
      const x = e.knockPose.x + dt * 3;
      const y = e.knockPose.y - dt * 7 + 0.12 * dt * dt;
      ctx.save();
      ctx.translate(x + img.width / 2, y + img.height / 2);
      ctx.rotate(dt * 0.25);
      ctx.globalAlpha = Math.max(0, 1 - dt / 90);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      ctx.restore();
      return;
    }
    ctx.drawImage(img, Math.round(e.pose.x), Math.round(e.pose.y));
  }

  private player(state: SimState): void {
    const { ctx, images } = this;
    const top = playerTop(state.jump);
    // Blink during the last two seconds of invincibility.
    const superOn =
      state.invincible > 0 &&
      (state.invincible > 120 || Math.floor(state.invincible / 8) % 2 === 0);
    if (superOn) {
      const x = PLAYER_X - (SUPER_SIZE - PLAYER_SIZE) / 2;
      ctx.drawImage(images.superKakachu, x, top + SUPER_Y_OFFSET);
    } else {
      ctx.drawImage(images.kakachu, PLAYER_X, top);
    }
  }

  /** A chequered flag drawn where the player's centre crosses the finish. */
  private finishFlag(screenOffset: number): void {
    const x = Math.round(screenOffset + PLAYER_X + PLAYER_SIZE / 2);
    if (x < -40 || x > WORLD_WIDTH + 40) return;
    const { ctx } = this;
    ctx.fillStyle = '#5b3a1a';
    ctx.fillRect(x - 2, GROUND_Y - 130, 4, 140);
    const size = 10;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#111' : '#fff';
        ctx.fillRect(x + 2 + col * size, GROUND_Y - 130 + row * size, size, size);
      }
    }
  }

  private progress(fraction: number): void {
    const { ctx } = this;
    const w = WORLD_WIDTH - 40;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(20, 12, w, 6);
    ctx.fillStyle = '#fff';
    ctx.fillRect(20, 12, w * Math.min(1, Math.max(0, fraction)), 6);
  }

  private invincibleBar(ticksLeft: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#e53935';
    ctx.fillRect(20, 22, (WORLD_WIDTH - 40) * (ticksLeft / INVINCIBLE_TICKS), 4);
  }
}
