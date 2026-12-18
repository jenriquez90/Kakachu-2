import { formatLevelJson } from '../core/format';
import {
  GITHUB_HANDLE_PATTERN,
  LEVEL_ID_PATTERN,
  parseCourse,
  type CourseLevel,
  type Entity,
  type LevelIssue,
} from '../core/level';
import { solveCourse, type SolveResult } from '../core/solver';

/** The map being edited: a course without the submission block. */
export interface Draft {
  id: string;
  name: string;
  author: string;
  description: string;
  length: number;
  speed: { start: number; max: number; rampPerSec: number };
  sky: string;
  entities: Entity[];
}

const STORAGE_KEY = 'kakachu.editor.draft';
export const SCHEMA_HINT = '../../public/schema/level.schema.json';

export function newDraft(): Draft {
  return {
    id: 'my-first-map',
    name: 'My First Map',
    author: '',
    description: '',
    length: 6000,
    speed: { start: 180, max: 240, rampPerSec: 2 },
    sky: '#add8e6',
    entities: [
      { type: 'paper', x: 1000 },
      { type: 'plunger', x: 1700, arc: 'low' },
      { type: 'chili', x: 2500 },
      { type: 'paper', x: 2900 },
      { type: 'plunger', x: 3600, arc: 'high' },
      { type: 'paper', x: 4400 },
    ],
  };
}

export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug.length >= 3 ? slug : `${slug || 'map'}-map`.slice(0, 40);
}

/** Stored in map form (theme.sky, not draft.sky) because loadDraft reads it back with importLevel. */
export function saveDraft(draft: Draft): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(toLevel(draft)));
}

export function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const imported = importLevel(JSON.parse(raw));
      if (imported) return imported;
    }
  } catch {
    // ignore a corrupt draft
  }
  return newDraft();
}

/** The draft as a map object (what gets validated, played, signed and committed). */
export function toLevel(draft: Draft): CourseLevel {
  return {
    schemaVersion: 1,
    id: draft.id,
    name: draft.name,
    author: draft.author,
    description: draft.description,
    theme: { sky: draft.sky },
    mode: 'course',
    length: draft.length,
    speed: { ...draft.speed },
    entities: draft.entities.map((e) => ({ ...e })),
  };
}

/** Accept a map JSON (e.g. an imported file) as a draft, keeping whatever is usable. */
export function importLevel(json: unknown): Draft | null {
  if (!json || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  const base = newDraft();
  const speed = (o.speed ?? {}) as Record<string, unknown>;
  const theme = (o.theme ?? {}) as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const entities = Array.isArray(o.entities)
    ? (o.entities as Record<string, unknown>[]).flatMap((e): Entity[] => {
        const x = Math.round(num(e?.x, NaN));
        if (!Number.isFinite(x)) return [];
        if (e.type === 'paper' || e.type === 'chili') return [{ type: e.type, x }];
        if (e.type === 'plunger')
          return [{ type: 'plunger', x, arc: e.arc === 'high' ? 'high' : 'low' }];
        return [];
      })
    : [];
  return {
    id: str(o.id, base.id),
    name: str(o.name, base.name),
    author: str(o.author, ''),
    description: str(o.description, ''),
    length: Math.round(num(o.length, base.length)),
    speed: {
      start: Math.round(num(speed.start, base.speed.start)),
      max: Math.round(num(speed.max, base.speed.max)),
      rampPerSec: num(speed.rampPerSec, base.speed.rampPerSec),
    },
    sky: str(theme.sky, base.sky),
    // Keep every entity: over the limit, the map check says so and the author
    // picks what to remove, instead of the end of the map silently vanishing.
    entities: sortEntities(entities),
  };
}

export function sortEntities(entities: Entity[]): Entity[] {
  const order = { chili: 0, paper: 1, plunger: 2 } as const;
  return [...entities].sort((a, b) => a.x - b.x || order[a.type] - order[b.type]);
}

export function draftJson(draft: Draft): string {
  return formatLevelJson({ $schema: SCHEMA_HINT, ...toLevel(draft) });
}

export interface Analysis {
  /** Problems with the map itself (layout, speed, length). */
  mapIssues: LevelIssue[];
  /** Problems that only block submitting (id, name, author). */
  metaIssues: LevelIssue[];
  /** The map is playable (author/id problems don't matter for test play). */
  playable: CourseLevel | null;
  solve: SolveResult | null;
}

const META_FIELDS = new Set(['id', 'name', 'author', 'description']);

export function analyse(draft: Draft): Analysis {
  const level = toLevel(draft);
  // Validate the layout with placeholder metadata so a missing username doesn't block test play.
  const forPlay = parseCourse({
    ...level,
    id: 'draft',
    name: 'Draft',
    author: 'player',
    description: '',
  });
  const full = parseCourse(level);
  const metaIssues = full.ok
    ? []
    : full.issues.filter((i) => META_FIELDS.has(i.path.split('.')[0]!));
  if (!GITHUB_HANDLE_PATTERN.test(draft.author) && !metaIssues.some((i) => i.path === 'author')) {
    metaIssues.push({ path: 'author', message: 'enter your GitHub username' });
  }
  if (!LEVEL_ID_PATTERN.test(draft.id) && !metaIssues.some((i) => i.path === 'id')) {
    metaIssues.push({ path: 'id', message: 'lowercase letters, digits and hyphens (3–40)' });
  }
  if (!forPlay.ok) return { mapIssues: forPlay.issues, metaIssues, playable: null, solve: null };
  const solve = solveCourse(forPlay.level);
  return { mapIssues: [], metaIssues, playable: { ...forPlay.level, ...level }, solve };
}
