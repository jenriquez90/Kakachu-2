import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatLevelJson } from '../src/core/format';
import type { Level } from '../src/core/level';
import { signLevel } from '../src/core/signing';
import { course } from './helpers';

const SCRIPT = resolve(import.meta.dirname, '../scripts/check-level-pr.ts');
const TSX = resolve(import.meta.dirname, '../node_modules/tsx/dist/cli.mjs');
let repo: string;
let base: string;
let privateKey: CryptoKey;

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
}

function commitFiles(files: Record<string, string>, message: string): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
}

async function signed(level: Level): Promise<string> {
  return formatLevelJson({ ...level, submission: await signLevel(level, privateKey, 'ci-test') });
}

function check(head: string, author = 'octocat') {
  const out = mkdtempSync(join(tmpdir(), 'kakachu-result-'));
  const res = spawnSync(process.execPath, [TSX, SCRIPT], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      BASE_SHA: base,
      HEAD_SHA: head,
      PR_AUTHOR: author,
      PR_NUMBER: '7',
      OUT_DIR: out,
    },
  });
  const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8')) as {
    ok: boolean;
    checks: { name: string; ok: boolean; detail: string }[];
  };
  return {
    code: res.status,
    result,
    failed: result.checks.filter((c) => !c.ok).map((c) => c.name),
  };
}

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), 'kakachu-pr-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'ci@example.com');
  git('config', 'user.name', 'CI');
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  privateKey = pair.privateKey;
  const pub = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'ci-test' };
  base = commitFiles(
    {
      'keys/ci-test.pub.jwk': JSON.stringify(pub),
      'levels/official/classic.json': '{}',
      'README.md': 'base',
    },
    'base',
  );
}, 30000);

afterAll(() => rmSync(repo, { recursive: true, force: true }));

function branch(name: string) {
  git('checkout', '-q', '-B', name, base);
}

const map = (overrides: Partial<Level> = {}) =>
  ({ ...course([{ type: 'paper', x: 1000 }], { id: 'good-map' }), ...overrides }) as Level;

describe('check-level-pr', () => {
  it('passes a signed map from its author', async () => {
    branch('ok');
    const head = commitFiles({ 'levels/community/good-map.json': await signed(map()) }, 'add map');
    const { code, result } = check(head);
    expect(result.checks.map((c) => c.ok)).not.toContain(false);
    expect(code).toBe(0);
  }, 30000);

  it('fails when the map was edited after signing', async () => {
    branch('tampered');
    const text = (await signed(map())).replace('"x": 1000', '"x": 1500');
    const head = commitFiles({ 'levels/community/good-map.json': text }, 'tamper');
    const { code, failed } = check(head);
    expect(code).toBe(1);
    expect(failed).toEqual(['Signature']);
  }, 30000);

  it('fails when the PR author is not the map author', async () => {
    branch('other-author');
    const head = commitFiles({ 'levels/community/good-map.json': await signed(map()) }, 'add map');
    expect(check(head, 'someone-else').failed).toEqual(['Author']);
  }, 30000);

  it('fails when anything besides the map changes', async () => {
    branch('extra-file');
    const head = commitFiles(
      { 'levels/community/good-map.json': await signed(map()), 'README.md': 'pwned' },
      'sneaky',
    );
    expect(check(head).failed).toEqual(['One map file']);
  }, 30000);

  it('fails an unsigned map and an id that clashes with an official map', async () => {
    branch('unsigned');
    const level = map({ id: 'classic' });
    const head = commitFiles(
      { 'levels/community/classic.json': formatLevelJson(level) },
      'unsigned',
    );
    expect(check(head).failed.sort()).toEqual(['Signature', 'Unique id']);
  }, 30000);
});
