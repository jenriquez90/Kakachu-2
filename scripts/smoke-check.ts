/**
 * After a deploy: confirm the live site serves the map list we just built,
 * proving that newly merged maps are published and nothing stale is cached.
 *
 *   npm run smoke -- https://kakachu.example.workers.dev
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Manifest } from '../src/core/manifest';
import { ROOT } from './lib/levels';

const base = (process.argv[2] ?? process.env.SITE_URL ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: npm run smoke -- <site url>');
  process.exit(2);
}

const expected = JSON.parse(
  readFileSync(join(ROOT, 'dist', 'levels', 'index.json'), 'utf8'),
) as Manifest;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function attempt(): Promise<string[]> {
  const problems: string[] = [];
  const home = await fetch(`${base}/`, { cache: 'no-store' });
  if (!home.ok) problems.push(`/ returned ${home.status}`);

  const res = await fetch(`${base}/levels/index.json?smoke=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) return [...problems, `/levels/index.json returned ${res.status}`];
  const live = (await res.json()) as Manifest;
  const liveFiles = new Map(live.levels.map((l) => [l.id, l.file]));
  for (const level of expected.levels) {
    const file = liveFiles.get(level.id);
    if (!file) problems.push(`map "${level.id}" missing from the live list`);
    else if (file !== level.file)
      problems.push(`map "${level.id}" is stale (${file} ≠ ${level.file})`);
  }
  for (const level of expected.levels) {
    const r = await fetch(`${base}${level.file}`);
    if (!r.ok) problems.push(`${level.file} returned ${r.status}`);
  }
  return problems;
}

// Up to ~3 minutes: a newly attached custom domain needs a moment for its certificate.
for (let i = 1; i <= 20; i++) {
  const problems = await attempt().catch((e: Error) => [e.message]);
  if (problems.length === 0) {
    console.log(
      `Live at ${base}: ${expected.levels.length} map(s): ${expected.levels.map((l) => l.id).join(', ')}`,
    );
    process.exit(0);
  }
  console.log(`Attempt ${i}: ${problems.join('; ')}`);
  await sleep(9000);
}
console.error('Smoke check failed: the live site does not match this build.');
process.exit(1);
