/**
 * Validates every map (schema, id = file name, unique ids, solver, community
 * signatures) and writes:
 *   public/levels/m/<id>.<hash8>.json content-hashed, cached forever
 *   public/levels/index.json          manifest, always revalidated
 *   public/schema/level.schema.json   JSON Schema for editors
 * Vite copies public/ into dist/, so the deploy picks them up.
 * Exits non-zero if any map is invalid.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Manifest, ManifestEntry } from '../src/core/manifest';
import { sha256Hex } from '../src/core/signing';
import { ROOT, formatProblems, loadAllLevels, schemaText } from './lib/levels';

const OUT_DIR = join(ROOT, 'public', 'levels');
const SCHEMA_FILE = join(ROOT, 'public', 'schema', 'level.schema.json');

async function main(): Promise<void> {
  const { levels, problems } = await loadAllLevels();
  if (problems.length > 0) {
    console.error(`Invalid maps:\n${formatProblems(problems)}`);
    process.exit(1);
  }

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(join(OUT_DIR, 'm'), { recursive: true });

  const entries: ManifestEntry[] = [];
  for (const { level, official, solve } of levels) {
    const body = JSON.stringify(level);
    const hash = (await sha256Hex(body)).slice(0, 8);
    const name = `${level.id}.${hash}.json`;
    writeFileSync(join(OUT_DIR, 'm', name), body);
    entries.push({
      id: level.id,
      name: level.name,
      author: level.author,
      description: level.description,
      mode: level.mode,
      official,
      file: `/levels/m/${name}`,
      sky: level.theme.sky,
      ...(level.mode === 'course'
        ? { length: level.length, tightestWindow: solve?.tightest?.width ?? null }
        : {}),
    });
  }

  // Official first (Classic leads), then community maps by name.
  entries.sort((a, b) =>
    a.official !== b.official
      ? a.official
        ? -1
        : 1
      : a.mode !== b.mode
        ? a.mode === 'endless'
          ? -1
          : 1
        : a.official
          ? (a.length ?? 0) - (b.length ?? 0)
          : a.name.localeCompare(b.name),
  );

  const manifest: Manifest = {
    version: 1,
    build: process.env.GITHUB_SHA?.slice(0, 12) ?? 'dev',
    levels: entries,
  };
  writeFileSync(join(OUT_DIR, 'index.json'), JSON.stringify(manifest, null, 2) + '\n');

  mkdirSync(join(ROOT, 'public', 'schema'), { recursive: true });
  writeFileSync(SCHEMA_FILE, schemaText());

  console.log(
    `Built ${entries.length} map(s) into ${relative(ROOT, OUT_DIR)}: ${entries.map((e) => e.id).join(', ')}`,
  );
}

await main();
