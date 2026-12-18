import { LIMITS, WORLD_WIDTH } from '../core/constants';
import type { Entity } from '../core/level';
import type { Images } from '../game/assets';
import { sortEntities } from './draft';

export type Tool = 'select' | 'paper' | 'plunger-low' | 'plunger-high' | 'chili' | 'erase';

export interface Marker {
  x: number;
  color: string;
  label: string;
}

export interface TimelineCallbacks {
  /** Entities changed (already sorted). */
  onChange(entities: Entity[]): void;
  onSelect(index: number | null): void;
  /** A placement was refused (e.g. too many entities). */
  onRefuse(message: string): void;
}

const HEIGHT = 150;
const GROUND = 120;
const ICON_SCALE = 0.55;
const SNAP = 10;
const MIN_SCALE = 0.04;
const MAX_SCALE = 1.2;

/**
 * The course laid out on a horizontal strip. Click to place the chosen
 * obstacle, drag to move it, erase or Delete to remove it. Scroll to pan;
 * Ctrl/⌘ + scroll to zoom.
 */
export class TimelineView {
  private readonly ctx: CanvasRenderingContext2D;
  private entities: Entity[] = [];
  private length = 6000;
  private markers: Marker[] = [];
  tool: Tool = 'select';
  selected: number | null = null;
  /** World x at the left edge, and timeline px per world px. */
  viewX = 0;
  scale = 0.2;
  private drag: { index: number; offset: number; moved: boolean; original: Entity[] } | null = null;
  private pan: { startX: number; viewX: number } | null = null;
  private hoverX: number | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly images: Images,
    private readonly cb: TimelineCallbacks,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', () => {
      this.hoverX = null;
      this.render();
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    new ResizeObserver(() => this.render()).observe(canvas);
  }

  set(length: number, entities: Entity[]): void {
    this.length = length;
    this.entities = entities;
    if (this.selected !== null && this.selected >= entities.length) this.selected = null;
    this.clampView();
    this.render();
  }

  setMarkers(markers: Marker[]): void {
    this.markers = markers;
    this.render();
  }

  /** Scroll so a world x is visible. */
  reveal(x: number): void {
    const width = this.widthPx() / this.scale;
    if (x < this.viewX + width * 0.1 || x > this.viewX + width * 0.9) this.viewX = x - width / 2;
    this.clampView();
    this.render();
  }

  zoom(factor: number, anchorPx = this.widthPx() / 2): void {
    const worldAtAnchor = this.viewX + anchorPx / this.scale;
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
    this.viewX = worldAtAnchor - anchorPx / this.scale;
    this.clampView();
    this.render();
  }

  fit(): void {
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.widthPx() / (this.length + 200)));
    this.viewX = -100;
    this.render();
  }

  /** Move the selected entity by dx (keyboard nudging). */
  nudgeSelected(dx: number): void {
    if (this.selected === null) return;
    const e = this.entities[this.selected]!;
    this.commitMove(this.selected, e.x + dx);
  }

  deleteSelected(): void {
    if (this.selected === null) return;
    const next = this.entities.filter((_, i) => i !== this.selected);
    this.selected = null;
    this.cb.onSelect(null);
    this.cb.onChange(next);
  }

  private widthPx(): number {
    return this.canvas.getBoundingClientRect().width || 800;
  }

  private clampView(): void {
    const visible = this.widthPx() / this.scale;
    this.viewX = Math.max(-200, Math.min(this.viewX, this.length + 200 - visible * 0.5));
  }

  private toWorld(px: number): number {
    return this.viewX + px / this.scale;
  }

  private toPx(x: number): number {
    return (x - this.viewX) * this.scale;
  }

  private iconFor(e: Entity): { img: HTMLImageElement; w: number; h: number; lift: number } {
    const img =
      e.type === 'paper'
        ? this.images.paper
        : e.type === 'chili'
          ? this.images.chili
          : this.images.plunger;
    const lift = e.type === 'plunger' && e.arc === 'high' ? 28 : 0;
    return { img, w: img.width * ICON_SCALE, h: img.height * ICON_SCALE, lift };
  }

  private hitTest(px: number, py: number): number | null {
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i]!;
      const { w, h, lift } = this.iconFor(e);
      const left = this.toPx(e.x);
      const iconW = Math.max(w * Math.min(1, this.scale * 2.5), 10);
      if (
        px >= left - 2 &&
        px <= left + iconW + 2 &&
        py >= GROUND - h - lift - 4 &&
        py <= GROUND + 4
      )
        return i;
    }
    return null;
  }

  private snap(x: number): number {
    return Math.round(x / SNAP) * SNAP;
  }

  private clampX(x: number): number {
    return Math.max(LIMITS.firstEntityX, Math.min(this.length - LIMITS.finishClearance, x));
  }

  private place(px: number): void {
    if (this.entities.length >= LIMITS.maxEntities) {
      this.cb.onRefuse(`A map can have at most ${LIMITS.maxEntities} obstacles and chilis.`);
      return;
    }
    const x = this.clampX(this.snap(this.toWorld(px)));
    const entity: Entity =
      this.tool === 'paper'
        ? { type: 'paper', x }
        : this.tool === 'chili'
          ? { type: 'chili', x }
          : { type: 'plunger', x, arc: this.tool === 'plunger-high' ? 'high' : 'low' };
    if (this.entities.some((e) => e.type === entity.type && e.x === x)) return;
    const next = sortEntities([...this.entities, entity]);
    this.selected = next.indexOf(entity);
    this.cb.onSelect(this.selected);
    this.cb.onChange(next);
  }

  /** Returns false (and changes nothing) if the spot is taken by the same kind of item. */
  private commitMove(index: number, x: number): boolean {
    const moved = { ...this.entities[index]!, x: this.clampX(this.snap(x)) } as Entity;
    const others = this.entities.filter((_, i) => i !== index);
    if (others.some((e) => e.type === moved.type && e.x === moved.x)) return false;
    const next = sortEntities([...others, moved]);
    this.selected = next.indexOf(moved);
    this.cb.onSelect(this.selected);
    this.cb.onChange(next);
    return true;
  }

  private readonly onDown = (ev: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    const hit = this.hitTest(px, py);
    this.canvas.setPointerCapture(ev.pointerId);
    if (this.tool === 'erase') {
      if (hit !== null) {
        this.selected = hit;
        this.deleteSelected();
      }
      return;
    }
    if (hit !== null) {
      this.selected = hit;
      this.cb.onSelect(hit);
      this.drag = {
        index: hit,
        offset: this.toWorld(px) - this.entities[hit]!.x,
        moved: false,
        original: this.entities,
      };
      this.render();
      return;
    }
    if (this.tool === 'select') {
      this.selected = null;
      this.cb.onSelect(null);
      this.pan = { startX: px, viewX: this.viewX };
      this.render();
      return;
    }
    this.place(px);
  };

  private readonly onMove = (ev: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    this.hoverX = px;
    if (this.drag) {
      const x = this.clampX(this.snap(this.toWorld(px) - this.drag.offset));
      const e = this.entities[this.drag.index]!;
      if (x !== e.x) {
        this.drag.moved = true;
        // Preview the move without re-sorting until the pointer is released.
        this.entities = this.entities.map((it, i) =>
          i === this.drag!.index ? ({ ...it, x } as Entity) : it,
        );
      }
    } else if (this.pan) {
      this.viewX = this.pan.viewX - (px - this.pan.startX) / this.scale;
      this.clampView();
    }
    this.render();
  };

  private readonly onUp = (): void => {
    const drag = this.drag;
    this.drag = null;
    this.pan = null;
    if (drag?.moved && !this.commitMove(drag.index, this.entities[drag.index]!.x)) {
      // Refused (same item already there): drop the drag preview so the view matches the draft.
      this.entities = drag.original;
      this.render();
    }
  };

  private readonly onWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    if (ev.ctrlKey || ev.metaKey) {
      this.zoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - rect.left);
      return;
    }
    const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
    this.viewX += delta / this.scale;
    this.clampView();
    this.render();
  };

  render(): void {
    const { ctx, canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const width = this.widthPx();
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(HEIGHT * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(HEIGHT * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);

    // Off-course regions.
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, width, HEIGHT);
    const start = this.toPx(0);
    const end = this.toPx(this.length);
    ctx.fillStyle = '#26323d';
    ctx.fillRect(start, 0, end - start, HEIGHT);
    // First screen: nothing can be placed before x 600.
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(start, 0, this.toPx(WORLD_WIDTH) - start, HEIGHT);

    // Ruler.
    ctx.fillStyle = '#9e9e9e';
    ctx.font = '11px Menlo, Consolas, monospace';
    const stepWorld =
      this.scale > 0.5 ? 200 : this.scale > 0.15 ? 500 : this.scale > 0.07 ? 1000 : 2000;
    const first = Math.ceil(this.viewX / stepWorld) * stepWorld;
    for (
      let x = Math.max(0, first);
      x <= Math.min(this.length, this.viewX + width / this.scale);
      x += stepWorld
    ) {
      const px = this.toPx(x);
      ctx.fillRect(px, 0, 1, 8);
      ctx.fillText(String(x), px + 3, 12);
    }

    // Ground.
    ctx.fillStyle = '#7cb342';
    ctx.fillRect(start, GROUND, end - start, 3);
    ctx.fillStyle = '#8d6e63';
    ctx.fillRect(start, GROUND + 3, end - start, HEIGHT - GROUND - 3);

    // Finish flag.
    ctx.fillStyle = '#fff';
    ctx.fillRect(end - 1, 18, 2, GROUND - 18);
    ctx.fillText('finish', end + 4, 30);

    // Markers from the solver.
    for (const m of this.markers) {
      const px = this.toPx(m.x);
      ctx.fillStyle = m.color;
      ctx.fillRect(px - 1, 14, 3, GROUND - 14);
      ctx.fillText(m.label, px + 5, 44);
    }

    // Entities.
    const squash = Math.min(1, this.scale * 2.5);
    this.entities.forEach((e, i) => {
      const { img, w, h, lift } = this.iconFor(e);
      const px = this.toPx(e.x);
      if (px + w < -10 || px > width + 10) return;
      const drawW = Math.max(w * squash, 10);
      ctx.drawImage(img, px, GROUND - h - lift, drawW, h);
      if (lift) {
        ctx.fillStyle = '#ffd54f';
        ctx.fillText('high', px, GROUND - h - lift - 3);
      }
      if (i === this.selected) {
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 2;
        ctx.strokeRect(px - 2, GROUND - h - lift - 2, drawW + 4, h + lift + 4);
      }
    });

    // Placement ghost.
    if (this.hoverX !== null && this.tool !== 'select' && this.tool !== 'erase' && !this.drag) {
      const x = this.clampX(this.snap(this.toWorld(this.hoverX)));
      const px = this.toPx(x);
      ctx.fillStyle = 'rgba(255,213,79,0.6)';
      ctx.fillRect(px, 14, 1, GROUND - 14);
      ctx.fillText(String(x), px + 4, HEIGHT - 8);
    }
  }
}
