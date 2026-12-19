import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IMAGE_FILES, SOUND_FILES } from '../src/game/assets';

const root = join(import.meta.dirname, '..');
const images = readdirSync(join(root, 'public/assets/image'));
const sounds = readdirSync(join(root, 'public/assets/sound'));

describe('assets', () => {
  it('every image and sound the game loads exists with exactly that name (case matters on the host)', () => {
    for (const f of Object.values(IMAGE_FILES)) expect(images).toContain(f);
    for (const f of Object.values(SOUND_FILES)) expect(sounds).toContain(f);
  });

  it('every original asset is still used somewhere', () => {
    const sources = [
      'index.html',
      'editor.html',
      'src/game/assets.ts',
      'src/game/main.ts',
      'scripts/sprites/bake.ts',
    ]
      .map((f) => readFileSync(join(root, f), 'utf8'))
      .join('\n');
    for (const f of [...images, ...sounds]) expect(sources, f).toContain(f);
  });
});
