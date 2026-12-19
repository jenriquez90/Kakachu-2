import { loadSprites, type Sprites } from './animation';
import type { Level } from '../core/level';
import type { ManifestEntry } from '../core/manifest';
import type { SimState } from '../core/sim';
import { IMAGE_BASE, loadImages, type Images } from './assets';
import { SoundBoard } from './audio';
import { byId, h } from './dom';
import { GITHUB_REPO, fetchLevel, fetchManifest, fetchReviewLevel } from './levels';
import { Renderer } from './renderer';
import { GameSession } from './session';
import { getBest, isCleared, markCleared, recordScore } from './storage';

/** How long after a death before Space/Enter can restart (avoids accidental restarts). */
const RESTART_GUARD_MS = 600;

interface Current {
  level: Level;
  /** Where the map came from, for "back" and for storing scores. */
  source: 'manifest' | 'review';
  entry?: ManifestEntry;
}

const overlay = byId('overlay');
const banner = byId('banner');
const canvas = byId<HTMLCanvasElement>('game');
const stage = byId('stage');
const scoreEl = byId('score');
const bestEl = byId('best');
const mapNameEl = byId('map-name');
const pauseBtn = byId<HTMLButtonElement>('pause-btn');
const muteBtn = byId<HTMLButtonElement>('mute-btn');
byId<HTMLAnchorElement>('repo-link').href = `https://github.com/${GITHUB_REPO}`;

const sound = new SoundBoard();
let images: Images;
let renderer: Renderer;
let session: GameSession | null = null;
let current: Current | null = null;
let endedAt = 0;

function showOverlay(...children: (Node | string | null)[]): void {
  overlay.replaceChildren(...children.filter((c): c is Node | string => c !== null));
  overlay.hidden = false;
}

function hideOverlay(): void {
  overlay.hidden = true;
  overlay.replaceChildren();
}

function setBanner(lines: string[], tone: 'info' | 'warn' = 'info'): void {
  banner.replaceChildren(...lines.map((line) => h('p', {}, line)));
  banner.dataset.tone = tone;
  banner.hidden = lines.length === 0;
}

function updateMute(): void {
  muteBtn.textContent = sound.muted ? 'Sound: off' : 'Sound: on';
  muteBtn.setAttribute('aria-pressed', String(!sound.muted));
}

function difficulty(entry: ManifestEntry): string {
  if (entry.mode === 'endless') return 'Endless';
  const w = entry.tightestWindow;
  if (w === null || w === undefined || w >= 15) return 'Easy';
  return w >= 9 ? 'Medium' : 'Hard';
}

/* ---------- Screens ---------- */

async function showMenu(): Promise<void> {
  stopSession();
  current = null;
  setBanner([]);
  history.replaceState(null, '', location.pathname);
  mapNameEl.textContent = '-';
  showOverlay(h('p', { class: 'overlay-note' }, 'Loading maps…'));
  let entries: ManifestEntry[];
  try {
    entries = (await fetchManifest()).levels;
  } catch (e) {
    showOverlay(
      h('h2', {}, 'Could not load the maps'),
      h('p', {}, (e as Error).message),
      h('button', { type: 'button', onclick: () => void showMenu() }, 'Try again'),
    );
    return;
  }

  const list = (items: ManifestEntry[]) =>
    h(
      'ul',
      { class: 'map-list' },
      ...items.map((entry) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              class: 'map-card',
              'data-level': entry.id,
              onclick: () => void playEntry(entry),
            },
            h('span', { class: 'swatch', style: `background:${entry.sky}` }),
            h(
              'span',
              { class: 'map-text' },
              h('strong', {}, entry.name, isCleared(entry.id) ? ' ✓' : ''),
              h('small', {}, `by ${entry.author} · ${difficulty(entry)}`),
              entry.description ? h('span', { class: 'desc' }, entry.description) : null,
            ),
            h('span', { class: 'map-best' }, getBest(entry.id) ? `Best ${getBest(entry.id)}` : ''),
          ),
        ),
      ),
    );

  const official = entries.filter((e) => e.official);
  const community = entries.filter((e) => !e.official);
  showOverlay(
    h('img', {
      class: 'splash',
      src: `${IMAGE_BASE}LogoAlpha.png`,
      alt: '',
      width: '300',
      height: '100',
    }),
    h('h2', {}, 'Pick a map'),
    list(official),
    h('h3', {}, `Community maps (${community.length})`),
    community.length > 0
      ? list(community)
      : h('p', { class: 'overlay-note' }, 'No community maps yet. Be the first!'),
    h('a', { class: 'button', href: 'editor.html' }, 'Make a map'),
  );
  overlay.querySelector<HTMLButtonElement>('.map-card')?.focus();
}

async function playEntry(entry: ManifestEntry): Promise<void> {
  sound.unlock();
  showOverlay(h('p', { class: 'overlay-note' }, `Loading ${entry.name}…`));
  try {
    const level = await fetchLevel(entry);
    history.replaceState(null, '', `?level=${encodeURIComponent(entry.id)}`);
    startLevel({ level, source: 'manifest', entry });
  } catch (e) {
    showOverlay(
      h('h2', {}, 'Could not load the map'),
      h('p', {}, (e as Error).message),
      h('button', { type: 'button', onclick: () => void showMenu() }, 'Back to maps'),
    );
  }
}

function startLevel(next: Current): void {
  stopSession();
  current = next;
  mapNameEl.textContent = next.level.name;
  bestEl.textContent = String(next.source === 'manifest' ? getBest(next.level.id) : 0);
  scoreEl.textContent = '0';
  hideOverlay();
  session = new GameSession({
    level: next.level,
    renderer,
    sound,
    onTick: onTick,
    onEnd: onEnd,
  });
  session.start();
  pauseBtn.disabled = false;
  pauseBtn.textContent = 'Pause';
  canvas.focus();
}

let lastScore = -1;
function onTick(state: SimState): void {
  if (state.score !== lastScore && state.tick % 3 === 0) {
    lastScore = state.score;
    scoreEl.textContent = String(state.score);
  }
}

function onEnd(state: SimState): void {
  if (!current) return;
  endedAt = performance.now();
  pauseBtn.disabled = true;
  scoreEl.textContent = String(state.score);
  const won = state.status === 'won';
  let record = false;
  if (current.source === 'manifest') {
    record = recordScore(current.level.id, state.score);
    if (won) markCleared(current.level.id);
    bestEl.textContent = String(getBest(current.level.id));
  }
  const level = current.level;
  showOverlay(
    h('h2', {}, won ? 'You made it!' : 'Game over!'),
    h('p', { class: 'final-score' }, `Score: ${state.score}`),
    record ? h('p', { class: 'record' }, 'New best!') : null,
    state.knocks > 0 ? h('p', {}, `Obstacles knocked away: ${state.knocks}`) : null,
    level.mode === 'course' && !won
      ? h('p', {}, `Reached ${Math.round((state.distance / level.length) * 100)}% of the course`)
      : null,
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'button', id: 'retry-btn', onclick: retry }, 'Play again (Enter)'),
      h('button', { type: 'button', onclick: () => void showMenu() }, 'Maps (Esc)'),
    ),
  );
  byId('retry-btn').focus();
}

function retry(): void {
  if (current) startLevel(current);
}

function stopSession(): void {
  session?.stop();
  session = null;
  sound.stopAll();
  pauseBtn.disabled = true;
}

function togglePause(): void {
  if (!session || session.isOver) return;
  if (session.isPaused) {
    hideOverlay();
    session.resume();
    pauseBtn.textContent = 'Pause';
    canvas.focus();
  } else {
    session.pause();
    pauseBtn.textContent = 'Resume';
    showOverlay(
      h('h2', {}, 'Paused'),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', onclick: togglePause }, 'Resume (P)'),
        h('button', { type: 'button', onclick: () => void showMenu() }, 'Maps (Esc)'),
      ),
    );
  }
}

/* ---------- Input ---------- */

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

window.addEventListener('keydown', (event) => {
  if (isTyping(event.target)) return;
  const playing = session && !session.isOver && !session.isPaused;
  switch (event.code) {
    case 'Space':
    case 'ArrowUp':
    case 'KeyW':
      sound.unlock();
      if (playing) {
        event.preventDefault();
        session!.pressJump();
      } else if (session?.isOver && event.code === 'Space') {
        event.preventDefault();
        if (performance.now() - endedAt > RESTART_GUARD_MS) retry();
      }
      break;
    case 'Enter':
      if (session?.isOver && performance.now() - endedAt > RESTART_GUARD_MS) {
        event.preventDefault();
        retry();
      }
      break;
    case 'KeyP':
      togglePause();
      break;
    case 'Escape':
      if (playing) togglePause();
      else if (current) void showMenu();
      break;
    case 'KeyM':
      sound.unlock();
      sound.setMuted(!sound.muted);
      updateMute();
      break;
  }
});

stage.addEventListener('pointerdown', (event) => {
  if (event.target !== canvas) return;
  sound.unlock();
  if (session && !session.isOver && !session.isPaused) {
    event.preventDefault();
    session.pressJump();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && session && !session.isOver && !session.isPaused) togglePause();
});

pauseBtn.addEventListener('click', togglePause);
muteBtn.addEventListener('click', () => {
  sound.unlock();
  sound.setMuted(!sound.muted);
  updateMute();
});

new ResizeObserver(() => {
  if (!renderer) return;
  renderer.resize();
  if (session) renderer.draw(session.state);
}).observe(canvas);

/* ---------- Boot ---------- */

async function boot(): Promise<void> {
  updateMute();
  showOverlay(h('p', { class: 'overlay-note' }, 'Loading…'));
  let sprites: Sprites;
  [images, sprites] = await Promise.all([loadImages(), loadSprites()]);
  renderer = new Renderer(canvas, images, sprites);

  const params = new URLSearchParams(location.search);
  const review = Number(params.get('review'));
  const levelId = params.get('level');

  if (Number.isInteger(review) && review > 0) {
    await bootReview(review);
    return;
  }
  if (levelId) {
    try {
      const entry = (await fetchManifest()).levels.find((e) => e.id === levelId);
      if (entry) {
        showOverlay(
          h('h2', {}, entry.name),
          h('p', {}, `by ${entry.author}`),
          entry.description ? h('p', {}, entry.description) : null,
          h('button', { type: 'button', onclick: () => void playEntry(entry) }, 'Play'),
          h('button', { type: 'button', onclick: () => void showMenu() }, 'All maps'),
        );
        overlay.querySelector('button')?.focus();
        return;
      }
    } catch {
      // fall through to the menu
    }
  }
  await showMenu();
}

async function bootReview(pr: number): Promise<void> {
  showOverlay(h('p', { class: 'overlay-note' }, `Loading the map from PR #${pr}…`));
  try {
    const review = await fetchReviewLevel(pr);
    const lines = [
      `Reviewing PR #${review.pr} by @${review.prAuthor}: ${review.title}`,
      `${review.path}. This map is NOT merged yet; scores aren't saved.`,
      ...review.issues.map((i) => `Problem: ${i.path}: ${i.message}`),
    ];
    setBanner(lines, review.issues.length > 0 ? 'warn' : 'info');
    if (!review.level) {
      showOverlay(
        h('h2', {}, 'This map has problems'),
        h('p', {}, 'See the list below the game.'),
        h('button', { type: 'button', onclick: () => void showMenu() }, 'All maps'),
      );
      return;
    }
    const level = review.level;
    mapNameEl.textContent = level.name;
    showOverlay(
      h('h2', {}, level.name),
      h('p', {}, `by ${level.author}`),
      level.description ? h('p', {}, level.description) : null,
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            sound.unlock();
            startLevel({ level, source: 'review' });
          },
        },
        'Play this map',
      ),
    );
    overlay.querySelector('button')?.focus();
  } catch (e) {
    setBanner([(e as Error).message], 'warn');
    showOverlay(
      h('h2', {}, `Could not load PR #${pr}`),
      h('button', { type: 'button', onclick: () => void showMenu() }, 'All maps'),
    );
  }
}

void boot();
