/**
 * CI check for community map pull requests. Runs in a `pull_request`
 * workflow with no secrets. The workflow checks out the BASE commit, so this
 * script (and the public keys) always come from trusted code; the PR's files
 * are read through git from the PR head.
 *
 * Env:
 *   BASE_SHA    base commit of the PR
 *   HEAD_SHA    head commit of the PR (fetched locally)
 *   PR_AUTHOR   GitHub login that opened the PR
 *   PR_NUMBER   PR number
 *   OUT_DIR     where to write result.json (default: level-pr-result)
 *
 * Exit code 1 if any check fails. result.json feeds the comment workflow.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TICKS_PER_SECOND } from '../src/core/constants';
import { importPublicKey } from '../src/core/signing';
import { checkSignature, validateLevelText } from './lib/levels';

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export interface LevelPrResult {
  pr: number;
  ok: boolean;
  /** The PR doesn't touch any community map (normal code PR). */
  noMap: boolean;
  file: string | null;
  map: {
    id: string;
    name: string;
    author: string;
    length: number;
    entities: number;
    seconds: number;
    tightestWindow: number | null;
  } | null;
  checks: Check[];
}

const MAP_PATH = /^levels\/community\/[a-z0-9][a-z0-9-]{1,38}[a-z0-9]\.json$/;

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function gitShow(ref: string, path: string): string | null {
  try {
    return git('show', `${ref}:${path}`);
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const base = process.env.BASE_SHA;
  const head = process.env.HEAD_SHA;
  const prAuthor = process.env.PR_AUTHOR ?? '';
  const pr = Number(process.env.PR_NUMBER ?? 0);
  const outDir = process.env.OUT_DIR ?? 'level-pr-result';
  if (!base || !head || !prAuthor) throw new Error('BASE_SHA, HEAD_SHA and PR_AUTHOR are required');

  const checks: Check[] = [];
  const result: LevelPrResult = { pr, ok: false, noMap: false, file: null, map: null, checks };
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const finish = () => {
    result.ok = checks.length > 0 && checks.every((c) => c.ok);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'result.json'), JSON.stringify(result, null, 2));
    for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`);
    process.exit(result.ok ? 0 : 1);
  };

  // 1. Exactly one file, under levels/community/, added or modified.
  const changes = git('diff', '--name-status', '--no-renames', `${base}...${head}`)
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, ...rest] = line.split('\t');
      return { status: status!, path: rest.join('\t') };
    });
  const touchesMaps = changes.some((c) => /^levels\/community\/[^/]*\.json$/.test(c.path));
  if (!touchesMaps) {
    result.noMap = true;
    add('No map changes', true, 'this PR does not add or change a community map');
    return finish();
  }
  const only = changes.length === 1 ? changes[0]! : null;
  if (!only || !MAP_PATH.test(only.path) || !['A', 'M'].includes(only.status)) {
    add(
      'One map file',
      false,
      `a map PR must add or change exactly one file levels/community/<id>.json and nothing else (found: ${
        changes.map((c) => `${c.status} ${c.path}`).join(', ') || 'no changes'
      })`,
    );
    return finish();
  }
  result.file = only.path;
  add('One map file', true, `${only.status === 'A' ? 'adds' : 'updates'} ${only.path}`);

  // 2. Schema, id = file name, solver.
  const raw = gitShow(head, only.path) ?? '';
  const validated = validateLevelText(only.path, raw, false);
  if (!validated.ok) {
    add(
      'Valid map',
      false,
      validated.problem.issues.map((i) => `${i.path}: ${i.message}`).join('; '),
    );
    return finish();
  }
  const { loaded } = validated;
  const { level, solve } = loaded;
  if (level.mode !== 'course') {
    add('Valid map', false, 'community maps must be courses');
    return finish();
  }
  add('Valid map', true, 'schema OK, id matches the file name');
  add(
    'Beatable & fair',
    true,
    `finishable; trickiest jump has a ${solve?.tightest?.width ?? '∞'}-frame window`,
  );
  result.map = {
    id: level.id,
    name: level.name,
    author: level.author,
    length: level.length,
    entities: level.entities.length,
    seconds: Math.round((solve?.finishTick ?? 0) / TICKS_PER_SECOND),
    tightestWindow: solve?.tightest?.width ?? null,
  };

  // 3. Unique id (an official map with the same file name would clash).
  const officialClash = gitShow(base, `levels/official/${level.id}.json`) !== null;
  add(
    'Unique id',
    !officialClash,
    officialClash ? `"${level.id}" is an official map` : `"${level.id}" is free`,
  );

  // 4. Author is the PR author; updates only by the original author.
  const authorOk = level.author.toLowerCase() === prAuthor.toLowerCase();
  add(
    'Author',
    authorOk,
    authorOk ? `@${prAuthor}` : `map says "${level.author}" but the PR was opened by @${prAuthor}`,
  );
  if (only.status === 'M') {
    const before = gitShow(base, only.path);
    let originalAuthor = '';
    try {
      originalAuthor = String((JSON.parse(before ?? '{}') as { author?: unknown }).author ?? '');
    } catch {
      // unparseable old version: treat as no owner
    }
    const sameOwner = originalAuthor.toLowerCase() === prAuthor.toLowerCase();
    add(
      'Map owner',
      sameOwner,
      sameOwner ? 'you made the original map' : `only @${originalAuthor} can change this map`,
    );
  }

  // 5. Signature from the captcha-protected submission service (keys from the base commit).
  const keys = new Map<string, CryptoKey>();
  for (const file of git('ls-tree', '--name-only', base, 'keys/')
    .trim()
    .split('\n')
    .filter(Boolean)) {
    if (!file.endsWith('.pub.jwk')) continue;
    const jwk = JSON.parse(gitShow(base, file) ?? '{}') as JsonWebKey & { kid?: string };
    if (jwk.kid) keys.set(jwk.kid, await importPublicKey(jwk));
  }
  const sigIssue = await checkSignature(loaded, keys);
  add(
    'Signature',
    sigIssue === null,
    sigIssue ? sigIssue.message : `signed with key ${level.submission!.keyId}`,
  );

  finish();
}

await main();
