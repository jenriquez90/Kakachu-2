import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LIMITS } from '../../src/core/constants';
import { levelJsonSchema, parseLevel, type Level, type LevelIssue } from '../../src/core/level';
import { importPublicKey, verifyLevel } from '../../src/core/signing';
import { solveCourse, type SolveResult } from '../../src/core/solver';

export const ROOT = resolve(import.meta.dirname, '..', '..');
export const OFFICIAL_DIR = join(ROOT, 'levels', 'official');
export const COMMUNITY_DIR = join(ROOT, 'levels', 'community');
export const KEYS_DIR = join(ROOT, 'keys');

export interface LoadedLevel {
  file: string;
  official: boolean;
  raw: string;
  level: Level;
  solve: SolveResult | null;
}

export interface LevelProblem {
  file: string;
  issues: LevelIssue[];
}

export function listLevelFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => join(dir, f));
}

/** Public keys by key id, read from keys/<keyId>.pub.jwk. */
export async function loadPublicKeys(
  dir = process.env.KEYS_DIR ? resolve(ROOT, process.env.KEYS_DIR) : KEYS_DIR,
): Promise<Map<string, CryptoKey>> {
  const keys = new Map<string, CryptoKey>();
  if (!existsSync(dir)) return keys;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.pub.jwk'))) {
    const jwk = JSON.parse(readFileSync(join(dir, f), 'utf8')) as JsonWebKey & { kid?: string };
    keys.set(jwk.kid ?? basename(f, '.pub.jwk'), await importPublicKey(jwk));
  }
  return keys;
}

/**
 * Full validation of one map file: size, JSON, schema, id = file name,
 * community rules and the solver. Signatures are checked separately.
 */
export function validateLevelText(
  file: string,
  raw: string,
  official: boolean,
): { ok: true; loaded: LoadedLevel } | { ok: false; problem: LevelProblem } {
  const fail = (path: string, message: string) => ({
    ok: false as const,
    problem: { file, issues: [{ path, message }] },
  });
  if (Buffer.byteLength(raw, 'utf8') > LIMITS.maxFileBytes) {
    return fail('(file)', `larger than ${LIMITS.maxFileBytes} bytes`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    return fail('(file)', `not valid JSON: ${(e as Error).message}`);
  }
  const parsed = parseLevel(json);
  if (!parsed.ok) return { ok: false, problem: { file, issues: parsed.issues } };
  const level = parsed.level;
  if (basename(file, '.json') !== level.id) {
    return fail('id', `must match the file name (${basename(file)})`);
  }
  if (!official && level.mode !== 'course') return fail('mode', 'community maps must be "course"');

  let solve: SolveResult | null = null;
  if (level.mode === 'course') {
    solve = solveCourse(level);
    if (!solve.beatable) {
      return fail('entities', `impossible to finish: no way past x ≈ ${solve.furthestX}`);
    }
    if (!solve.fair) {
      return fail(
        'entities',
        `too tight: a jump near x ≈ ${solve.tightest!.x} only works on ${solve.tightest!.width} frame(s); at least ${solve.minWindow} needed`,
      );
    }
  }
  return { ok: true, loaded: { file, official, raw, level, solve } };
}

export async function checkSignature(
  loaded: LoadedLevel,
  keys: Map<string, CryptoKey>,
): Promise<LevelIssue | null> {
  const { submission } = loaded.level;
  if (!submission)
    return { path: 'submission', message: 'missing: submit the map through the editor' };
  const key = keys.get(submission.keyId);
  if (!key) return { path: 'submission.keyId', message: `unknown key "${submission.keyId}"` };
  if (!(await verifyLevel(loaded.level, key))) {
    return {
      path: 'submission.sig',
      message: 'signature does not match the map; it was changed after signing',
    };
  }
  return null;
}

/** Load and validate every map in the repo. */
export async function loadAllLevels(): Promise<{
  levels: LoadedLevel[];
  problems: LevelProblem[];
}> {
  const levels: LoadedLevel[] = [];
  const problems: LevelProblem[] = [];
  const keys = await loadPublicKeys();
  const seen = new Map<string, string>();

  const sources = [
    ...listLevelFiles(OFFICIAL_DIR).map((f) => [f, true] as const),
    ...listLevelFiles(COMMUNITY_DIR).map((f) => [f, false] as const),
  ];
  for (const [file, official] of sources) {
    const result = validateLevelText(file, readFileSync(file, 'utf8'), official);
    if (!result.ok) {
      problems.push(result.problem);
      continue;
    }
    const { loaded } = result;
    const other = seen.get(loaded.level.id);
    if (other) {
      problems.push({ file, issues: [{ path: 'id', message: `already used by ${other}` }] });
      continue;
    }
    seen.set(loaded.level.id, file);
    if (!official) {
      const sigIssue = await checkSignature(loaded, keys);
      if (sigIssue) {
        problems.push({ file, issues: [sigIssue] });
        continue;
      }
    }
    levels.push(loaded);
  }
  return { levels, problems };
}

export function formatProblems(problems: LevelProblem[]): string {
  return problems
    .map((p) => `${p.file}\n${p.issues.map((i) => `  - ${i.path}: ${i.message}`).join('\n')}`)
    .join('\n');
}

/** The JSON Schema file content (public/schema/level.schema.json). */
export function schemaText(): string {
  return JSON.stringify(levelJsonSchema(), null, 2) + '\n';
}
