/** Rewrites every map file in the canonical layout (one entity per line). Run: npm run levels:format */
import { readFileSync, writeFileSync } from 'node:fs';
import { formatLevelJson } from '../src/core/format';
import { parseLevel } from '../src/core/level';
import { COMMUNITY_DIR, OFFICIAL_DIR, listLevelFiles } from './lib/levels';

let failed = false;
for (const file of [...listLevelFiles(OFFICIAL_DIR), ...listLevelFiles(COMMUNITY_DIR)]) {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const parsed = parseLevel(raw);
  if (!parsed.ok) {
    console.error(`${file}: invalid, skipped`);
    failed = true;
    continue;
  }
  // Keep the $schema hint and key order of the parsed (normalised) map.
  writeFileSync(file, formatLevelJson(parsed.level));
}
process.exit(failed ? 1 : 0);
