import { loadSprites, type Sprites } from '../game/animation';
import { PLAYER_SIZE, PLAYER_X, TICKS_PER_SECOND } from '../core/constants';
import { formatLevelJson } from '../core/format';
import { parseCourse, type Entity, type LevelIssue } from '../core/level';
import { createSim, type SimState } from '../core/sim';
import { loadImages, type Images } from '../game/assets';
import { SoundBoard } from '../game/audio';
import { byId, h } from '../game/dom';
import { GITHUB_REPO } from '../game/levels';
import { Renderer } from '../game/renderer';
import { GameSession } from '../game/session';
import {
  SCHEMA_HINT,
  analyse,
  draftJson,
  importLevel,
  loadDraft,
  newDraft,
  saveDraft,
  slugify,
  toLevel,
  type Analysis,
  type Draft,
} from './draft';
import {
  SubmissionError,
  TURNSTILE_SITE_KEY,
  githubEditFileUrl,
  githubNewFileUrl,
  loadTurnstile,
  requestSignature,
} from './submit';
import { TimelineView, type Marker, type Tool } from './timeline';

const TESTED_KEY = 'kakachu.editor.tested';

const form = byId<HTMLFormElement>('settings');
const checksEl = byId('checks');
const selectionEl = byId('selection');
const previewCanvas = byId<HTMLCanvasElement>('preview');
const previewOverlay = byId('preview-overlay');
const testBtn = byId<HTMLButtonElement>('test-btn');
const watchBtn = byId<HTMLButtonElement>('watch-btn');
const stopBtn = byId<HTMLButtonElement>('stop-btn');
const submitBtn = byId<HTMLButtonElement>('submit-btn');
const submitStatus = byId('submit-status');
const newBtn = byId<HTMLButtonElement>('new-btn');
const handoff = byId<HTMLDialogElement>('handoff');
byId<HTMLAnchorElement>('guide-link').href =
  `https://github.com/${GITHUB_REPO}/blob/main/CONTRIBUTING.md`;

const sound = new SoundBoard();
let images: Images;
let renderer: Renderer;
let timeline: TimelineView;
let draft: Draft = loadDraft();
let analysis: Analysis = analyse(draft);
let session: GameSession | null = null;
let turnstileToken: string | null = null;
let turnstileWidget: string | null = null;
let analyseTimer = 0;
let submitting = false;

/* ---------- Draft <-> form ---------- */

function input(name: string): HTMLInputElement | HTMLTextAreaElement {
  return form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
}

function syncForm(): void {
  input('name').value = draft.name;
  input('id').value = draft.id;
  input('author').value = draft.author;
  input('description').value = draft.description;
  input('length').value = String(draft.length);
  input('speedStart').value = String(draft.speed.start);
  input('speedMax').value = String(draft.speed.max);
  input('speedRamp').value = String(draft.speed.rampPerSec);
  input('sky').value = draft.sky;
}

form.addEventListener('input', (ev) => {
  const target = ev.target as HTMLInputElement;
  const num = (v: string, fallback: number) =>
    v.trim() === '' || !Number.isFinite(Number(v)) ? fallback : Number(v);
  switch (target.name) {
    case 'name': {
      const autoId = draft.id === slugify(draft.name);
      draft.name = target.value;
      if (autoId) {
        draft.id = slugify(draft.name);
        input('id').value = draft.id;
      }
      break;
    }
    case 'id':
      draft.id = target.value.trim();
      break;
    case 'author':
      draft.author = target.value.trim();
      break;
    case 'description':
      draft.description = target.value;
      break;
    case 'length':
      draft.length = Math.round(num(target.value, draft.length));
      break;
    case 'speedStart':
      draft.speed.start = Math.round(num(target.value, draft.speed.start));
      break;
    case 'speedMax':
      draft.speed.max = Math.round(num(target.value, draft.speed.max));
      break;
    case 'speedRamp':
      draft.speed.rampPerSec = num(target.value, draft.speed.rampPerSec);
      break;
    case 'sky':
      draft.sky = target.value;
      break;
  }
  changed();
});

form.addEventListener('submit', (ev) => ev.preventDefault());

/** Call after any change to the draft. */
function changed(): void {
  saveDraft(draft);
  timeline.set(draft.length, draft.entities);
  renderSelection();
  window.clearTimeout(analyseTimer);
  analyseTimer = window.setTimeout(runAnalysis, 120);
}

/* ---------- Analysis ---------- */

function fingerprint(d: Draft): string {
  return JSON.stringify(toLevel(d));
}

function isTested(): boolean {
  return localStorage.getItem(TESTED_KEY) === fingerprint(draft);
}

function friendlyPath(path: string): string {
  const m = /^entities\.(\d+)/.exec(path);
  if (m) {
    const e = draft.entities[Number(m[1])];
    return e ? `${e.type} at x ${e.x}` : 'obstacle';
  }
  return path.replace(/^speed\./, 'speed ').replace('rampPerSec', 'ramp');
}

function runAnalysis(): void {
  analysis = analyse(draft);
  renderChecks();
  if (!session) drawIdlePreview();
}

function renderChecks(): void {
  const items: HTMLElement[] = [];
  const add = (tone: 'ok' | 'warn' | 'err', text: string, x?: number) => {
    const li = h('li', { class: tone }, text);
    if (x !== undefined) {
      li.append(
        ' ',
        h('button', { type: 'button', class: 'link', onclick: () => timeline.reveal(x) }, 'show'),
      );
    }
    items.push(li);
  };
  const issue = (tone: 'warn' | 'err', i: LevelIssue) =>
    add(tone, `${friendlyPath(i.path)}: ${i.message}`);

  analysis.mapIssues.forEach((i) => issue('err', i));
  const { solve } = analysis;
  const markers: Marker[] = [];
  if (solve) {
    if (!solve.beatable) {
      add('err', `Impossible: nobody can get past x ≈ ${solve.furthestX}.`, solve.furthestX);
      markers.push({ x: solve.furthestX, color: '#ef5350', label: 'stuck' });
    } else {
      const seconds = Math.round(solve.finishTick / TICKS_PER_SECOND);
      add('ok', `Beatable: about ${seconds} s from start to finish.`);
      if (solve.tightest) {
        const t = solve.tightest;
        add(
          solve.fair ? 'ok' : 'err',
          solve.fair
            ? `Trickiest jump (x ≈ ${t.x}) has a ${t.width}-frame window.`
            : `Too tight: the jump at x ≈ ${t.x} only works on ${t.width} frame(s); at least ${solve.minWindow} needed.`,
          t.x,
        );
        markers.push({ x: t.x, color: solve.fair ? '#66bb6a' : '#ffa726', label: `${t.width}f` });
      } else {
        add('warn', 'No jumps needed. Add some obstacles!');
      }
    }
  }
  analysis.metaIssues.forEach((i) => issue('warn', i));
  const tested = isTested();
  if (analysis.playable && solve?.beatable) {
    add(
      tested ? 'ok' : 'warn',
      tested
        ? 'You finished this version in Test play.'
        : 'Finish the map once in Test play before submitting.',
    );
  }
  add('ok', `${draft.entities.length} item(s) · ${draft.length} px.`);
  checksEl.replaceChildren(...items);
  timeline.setMarkers(markers);
  updateButtons();
}

function canSubmit(): boolean {
  return (
    !!analysis.playable &&
    !!analysis.solve?.fair &&
    analysis.metaIssues.length === 0 &&
    isTested() &&
    !!turnstileToken &&
    !submitting
  );
}

function updateButtons(): void {
  const playing = !!session && !session.isOver;
  testBtn.disabled = !analysis.playable || playing;
  watchBtn.disabled = !analysis.solve?.beatable || playing;
  stopBtn.disabled = !playing;
  submitBtn.disabled = !canSubmit();
}

/* ---------- Selection ---------- */

function renderSelection(): void {
  const index = timeline?.selected;
  const e = index === null || index === undefined ? undefined : draft.entities[index];
  if (!e) {
    selectionEl.hidden = true;
    selectionEl.replaceChildren();
    return;
  }
  const xInput = h('input', {
    type: 'number',
    value: String(e.x),
    step: '10',
    'aria-label': 'x position',
  });
  xInput.addEventListener('change', () => {
    const x = Math.round(Number(xInput.value));
    if (Number.isFinite(x)) timeline.nudgeSelected(x - e.x);
  });
  const parts: (Node | string)[] = [h('strong', {}, e.type), ' at x ', xInput];
  if (e.type === 'plunger') {
    parts.push(
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            replaceEntity(index!, { ...e, arc: e.arc === 'low' ? 'high' : 'low' });
          },
        },
        `Arc: ${e.arc} (switch)`,
      ),
    );
  }
  parts.push(h('button', { type: 'button', onclick: () => timeline.deleteSelected() }, 'Delete'));
  selectionEl.replaceChildren(...parts);
  selectionEl.hidden = false;
}

function replaceEntity(index: number, entity: Entity): void {
  draft.entities = draft.entities.map((it, i) => (i === index ? entity : it));
  changed();
}

/* ---------- Preview, test play, solver replay ---------- */

/** Show the start of the map (keeps the last frame if the map can't be built right now). */
function drawIdlePreview(): void {
  if (analysis.playable) renderer.draw(createSim(analysis.playable));
}

function startSession(mode: 'test' | 'watch'): void {
  // Flush the debounced analysis so the level played is the draft being fingerprinted.
  window.clearTimeout(analyseTimer);
  runAnalysis();
  const level = analysis.playable;
  if (!level) return;
  stopSession();
  sound.unlock();
  previewOverlay.hidden = true;
  const fp = fingerprint(draft);
  session = new GameSession({
    level,
    renderer,
    sound,
    seed: 1,
    ...(mode === 'watch' && analysis.solve ? { autoJumps: new Set(analysis.solve.jumpTicks) } : {}),
    onEnd: (state) => onSessionEnd(state, mode, fp),
  });
  session.start();
  previewCanvas.focus();
  updateButtons();
}

function onSessionEnd(state: SimState, mode: 'test' | 'watch', fp: string): void {
  const won = state.status === 'won';
  if (won && mode === 'test' && fp === fingerprint(draft)) {
    localStorage.setItem(TESTED_KEY, fp);
  }
  const x = Math.round(state.distance + PLAYER_X + PLAYER_SIZE / 2);
  previewOverlay.replaceChildren(
    ...[
      h('h2', {}, won ? (mode === 'watch' ? 'The solver made it.' : 'You made it!') : 'Crashed!'),
      won ? null : h('p', {}, `Near x ≈ ${x}`),
      mode === 'test' && won ? h('p', {}, 'This version is marked as tested.') : null,
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', onclick: () => startSession('test') }, 'Test again (T)'),
        won
          ? null
          : h('button', { type: 'button', onclick: () => timeline.reveal(x) }, 'Show on timeline'),
        h('button', { type: 'button', onclick: () => closeOverlay() }, 'Close'),
      ),
    ].filter((n) => n !== null),
  );
  previewOverlay.hidden = false;
  runAnalysis();
}

function closeOverlay(): void {
  previewOverlay.hidden = true;
  stopSession();
  drawIdlePreview();
}

function stopSession(): void {
  session?.stop();
  session = null;
  sound.stopAll();
  updateButtons();
}

testBtn.addEventListener('click', () => startSession('test'));
watchBtn.addEventListener('click', () => startSession('watch'));
stopBtn.addEventListener('click', closeOverlay);

previewCanvas.addEventListener('pointerdown', () => {
  sound.unlock();
  if (session && !session.isOver) session.pressJump();
});

/* ---------- File actions ---------- */

byId('download-btn').addEventListener('click', () => {
  const blob = new Blob([draftJson(draft)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${draft.id || 'map'}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

byId<HTMLInputElement>('import-input').addEventListener('change', async (ev) => {
  const file = (ev.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const imported = importLevel(JSON.parse(await file.text()));
    if (!imported) throw new Error('not a map');
    draft = imported;
    syncForm();
    timeline.selected = null;
    changed();
    timeline.fit();
  } catch {
    submitStatus.textContent = `Could not import ${file.name}: it isn't a Kakachu map.`;
  }
  (ev.target as HTMLInputElement).value = '';
});

let newConfirmTimer = 0;
newBtn.addEventListener('click', () => {
  if (newBtn.dataset.confirm !== '1') {
    newBtn.dataset.confirm = '1';
    newBtn.textContent = 'Click again to discard';
    newConfirmTimer = window.setTimeout(() => {
      newBtn.dataset.confirm = '';
      newBtn.textContent = 'New map';
    }, 3000);
    return;
  }
  window.clearTimeout(newConfirmTimer);
  newBtn.dataset.confirm = '';
  newBtn.textContent = 'New map';
  draft = { ...newDraft(), author: draft.author, entities: [] };
  syncForm();
  timeline.selected = null;
  changed();
  timeline.fit();
});

/* ---------- Submission ---------- */

async function setupTurnstile(): Promise<void> {
  const container = byId('captcha');
  if (!TURNSTILE_SITE_KEY) {
    submitStatus.textContent =
      'Submissions are not enabled on this site yet. Download the JSON instead.';
    return;
  }
  try {
    const turnstile = await loadTurnstile();
    turnstileWidget = turnstile.render(container, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: 'dark',
      action: 'submit-map',
      callback: (token) => {
        turnstileToken = token;
        updateButtons();
      },
      'expired-callback': () => {
        turnstileToken = null;
        updateButtons();
      },
      'error-callback': () => {
        turnstileToken = null;
        updateButtons();
      },
    });
  } catch (e) {
    submitStatus.textContent = (e as Error).message;
  }
}

function resetTurnstile(): void {
  turnstileToken = null;
  if (turnstileWidget && window.turnstile) window.turnstile.reset(turnstileWidget);
}

submitBtn.addEventListener('click', async () => {
  if (!canSubmit() || !turnstileToken) return;
  const level = toLevel(draft);
  submitting = true;
  updateButtons();
  submitStatus.textContent = 'Checking your map…';
  try {
    const { submission, update } = await requestSignature(level, turnstileToken);
    // Write the file exactly as CI reads it back (trimmed text, schema key order),
    // so it passes the canonical-format check in tests/levels.test.ts.
    const signed = parseCourse({ $schema: SCHEMA_HINT, ...level, submission });
    if (!signed.ok) throw new SubmissionError('The signed map did not validate', signed.issues);
    const json = formatLevelJson(signed.level);
    showHandoff(json, update);
    submitStatus.textContent = 'Signed! Finish on GitHub.';
  } catch (e) {
    const err = e as SubmissionError;
    submitStatus.textContent = [
      err.message,
      ...(err.issues ?? []).map((i) => `${i.path}: ${i.message}`),
    ].join(' · ');
  } finally {
    submitting = false;
    resetTurnstile();
    updateButtons();
  }
});

function showHandoff(json: string, update: boolean): void {
  const { url, prefilled } = update
    ? githubEditFileUrl(GITHUB_REPO, draft.id)
    : githubNewFileUrl(GITHUB_REPO, draft.id, json);
  void navigator.clipboard?.writeText(json).catch(() => undefined);
  byId<HTMLTextAreaElement>('handoff-json').value = json;
  byId<HTMLAnchorElement>('handoff-open').href = url;
  const steps = update
    ? [
        'This updates your published map. Your new version was copied to your clipboard (or use "Copy JSON").',
        `Click "Open GitHub" (sign in if asked). Replace everything in levels/community/${draft.id}.json with it.`,
        'Click "Commit changes…" / "Propose changes", then "Create pull request".',
        'A maintainer will play your map and merge it. Once merged it is live within a minute.',
      ]
    : prefilled
      ? [
          'Click "Open GitHub" (sign in if asked). GitHub makes a copy (fork) of the project for you.',
          `The file levels/community/${draft.id}.json is already filled in. Don't edit it: that breaks the signature.`,
          'Click "Commit changes…" / "Propose changes", then "Create pull request".',
          'A maintainer will play your map and merge it. Once merged it is live within a minute.',
        ]
      : [
          'Your map is too big to pre-fill, so it was copied to your clipboard (or use "Copy JSON").',
          `Click "Open GitHub" (sign in if asked). Paste into the empty file levels/community/${draft.id}.json.`,
          'Click "Commit changes…" / "Propose changes", then "Create pull request".',
          'A maintainer will play your map and merge it. Once merged it is live within a minute.',
        ];
  byId('handoff-steps').replaceChildren(...steps.map((s) => h('li', {}, s)));
  handoff.showModal();
}

byId('handoff-copy').addEventListener('click', () => {
  void navigator.clipboard?.writeText(byId<HTMLTextAreaElement>('handoff-json').value);
});
byId('handoff-close').addEventListener('click', () => handoff.close());

/* ---------- Tools & keyboard ---------- */

const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-tool]')];

function setTool(tool: Tool): void {
  timeline.tool = tool;
  for (const b of toolButtons) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
  timeline.render();
}

for (const b of toolButtons) b.addEventListener('click', () => setTool(b.dataset.tool as Tool));
byId('zoom-in').addEventListener('click', () => timeline.zoom(1.5));
byId('zoom-out').addEventListener('click', () => timeline.zoom(1 / 1.5));
byId('zoom-fit').addEventListener('click', () => timeline.fit());

window.addEventListener('keydown', (ev) => {
  const typing = ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement;
  if (typing || handoff.open) return;
  const playing = session && !session.isOver;
  if (playing) {
    if (ev.code === 'Space' || ev.code === 'ArrowUp' || ev.code === 'KeyW') {
      ev.preventDefault();
      session!.pressJump();
    } else if (ev.code === 'Escape') {
      closeOverlay();
    }
    return;
  }
  const tools: Record<string, Tool> = {
    Digit1: 'select',
    Digit2: 'paper',
    Digit3: 'plunger-low',
    Digit4: 'plunger-high',
    Digit5: 'chili',
    Digit6: 'erase',
  };
  if (tools[ev.code]) {
    setTool(tools[ev.code]!);
  } else if (ev.code === 'Delete' || ev.code === 'Backspace') {
    ev.preventDefault();
    timeline.deleteSelected();
  } else if (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight') {
    ev.preventDefault();
    timeline.nudgeSelected((ev.code === 'ArrowLeft' ? -10 : 10) * (ev.shiftKey ? 10 : 1));
  } else if (ev.code === 'KeyT') {
    sound.unlock();
    if (analysis.playable) startSession('test');
  } else if (ev.code === 'Escape') {
    closeOverlay();
  }
});

/* ---------- Boot ---------- */

async function boot(): Promise<void> {
  let sprites: Sprites;
  [images, sprites] = await Promise.all([loadImages(), loadSprites()]);
  renderer = new Renderer(previewCanvas, images, sprites);
  new ResizeObserver(() => {
    renderer.resize();
    if (session) renderer.draw(session.state);
    else drawIdlePreview();
  }).observe(previewCanvas);
  timeline = new TimelineView(byId<HTMLCanvasElement>('timeline'), images, {
    onChange: (entities) => {
      draft.entities = entities;
      changed();
    },
    onSelect: () => renderSelection(),
    onRefuse: (message) => {
      submitStatus.textContent = message;
    },
  });
  syncForm();
  setTool('paper');
  timeline.set(draft.length, draft.entities);
  timeline.fit();
  runAnalysis();
  void setupTurnstile();
}

void boot();
