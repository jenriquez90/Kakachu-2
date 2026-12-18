import { describe, expect, it } from 'vitest';
import { parseLevel } from '../src/core/level';
import { formatLevelJson } from '../src/core/format';
import { course } from './helpers';

const valid = () =>
  JSON.parse(JSON.stringify(course([{ type: 'paper', x: 1000 }]))) as Record<string, unknown>;

describe('map schema', () => {
  it('accepts a valid course', () => {
    expect(parseLevel(valid()).ok).toBe(true);
  });

  it.each([
    ['unknown key', (l: Record<string, unknown>) => (l.extra = 1)],
    ['bad id', (l: Record<string, unknown>) => (l.id = 'Bad Id')],
    ['bad author', (l: Record<string, unknown>) => (l.author = 'not a user!')],
    ['html in name', (l: Record<string, unknown>) => (l.name = '<img src=x onerror=alert(1)>')],
    [
      'too slow',
      (l: Record<string, unknown>) => (l.speed = { start: 100, max: 200, rampPerSec: 0 }),
    ],
    [
      'unsorted',
      (l: Record<string, unknown>) =>
        (l.entities = [
          { type: 'paper', x: 2000 },
          { type: 'paper', x: 1000 },
        ]),
    ],
    [
      'on the first screen',
      (l: Record<string, unknown>) => (l.entities = [{ type: 'paper', x: 100 }]),
    ],
    [
      'past the finish',
      (l: Record<string, unknown>) => (l.entities = [{ type: 'paper', x: 3990 }]),
    ],
    [
      'chilis too close',
      (l: Record<string, unknown>) =>
        (l.entities = [
          { type: 'chili', x: 1000 },
          { type: 'chili', x: 1100 },
        ]),
    ],
    [
      'unknown entity',
      (l: Record<string, unknown>) => (l.entities = [{ type: 'banana', x: 1000 }]),
    ],
    [
      'bad signature',
      (l: Record<string, unknown>) =>
        (l.submission = { sig: 'abc', keyId: 'k', issuedAt: '2026-01-01T00:00:00Z' }),
    ],
  ])('rejects %s', (_name, mutate) => {
    const l = valid();
    mutate(l);
    expect(parseLevel(l).ok).toBe(false);
  });

  it('formats one entity per line and round-trips', () => {
    const level = course([
      { type: 'paper', x: 1000 },
      { type: 'plunger', x: 1600, arc: 'low' },
    ]);
    const text = formatLevelJson(level);
    expect(text).toContain('    { "type": "plunger", "x": 1600, "arc": "low" }');
    expect(JSON.parse(text)).toEqual(level);
  });
});
