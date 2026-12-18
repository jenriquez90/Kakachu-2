import { parseCourse, type CourseLevel, type Entity } from '../src/core/level';

/** Build a valid course for tests. */
export function course(entities: Entity[], overrides: Partial<CourseLevel> = {}): CourseLevel {
  const result = parseCourse({
    schemaVersion: 1,
    id: 'test-map',
    name: 'Test map',
    author: 'octocat',
    description: '',
    theme: { sky: '#add8e6' },
    mode: 'course',
    length: 4000,
    speed: { start: 180, max: 180, rampPerSec: 0 },
    entities,
    ...overrides,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.level;
}
