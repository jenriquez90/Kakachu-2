import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatLevelJson } from '../src/core/format';
import { runWithJumps } from '../src/core/sim';
import { loadAllLevels, ROOT, schemaText } from '../scripts/lib/levels';

describe('repository maps', async () => {
  const { levels, problems } = await loadAllLevels();

  it('are all valid, beatable and fair', () => {
    expect(problems).toEqual([]);
    expect(levels.map((l) => l.level.id)).toContain('classic');
  });

  it.each(levels.filter((l) => l.level.mode === 'course').map((l) => [l.level.id, l] as const))(
    '%s: the solver solution finishes the course in the game',
    (_id, loaded) => {
      expect(runWithJumps(loaded.level, loaded.solve!.jumpTicks).status).toBe('won');
    },
  );

  it.each(levels.map((l) => [l.file, l] as const))(
    '%s is in canonical format (npm run levels:format)',
    (_f, l) => {
      expect(l.raw.replace(/\r\n/g, '\n')).toBe(formatLevelJson(l.level));
    },
  );

  it('the committed JSON Schema is up to date (npm run levels)', () => {
    const committed = readFileSync(join(ROOT, 'public/schema/level.schema.json'), 'utf8').replace(
      /\r\n/g,
      '\n',
    );
    expect(committed).toBe(schemaText());
  });
});
