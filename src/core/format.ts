import type { Level } from './level';

/**
 * Pretty-prints a map the way it is committed: 2-space indentation, but one
 * entity per line so diffs and reviews stay readable.
 */
export function formatLevelJson(level: Level): string {
  const { entities, ...rest } = level as Level & { entities?: unknown[] };
  if (!entities) return JSON.stringify(level, null, 2) + '\n';
  const placeholder = '__ENTITIES__';
  const body = JSON.stringify({ ...rest, entities: placeholder }, null, 2);
  const lines =
    entities.length === 0
      ? '[]'
      : `[\n${entities.map((e) => `    ${JSON.stringify(e).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }')}`).join(',\n')}\n  ]`;
  return body.replace(`"${placeholder}"`, lines) + '\n';
}
