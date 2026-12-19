import { SITE_BASE } from '../core/constants';
/** Every image and sound the game loads (characters come from the sprite sheets in animation.ts). File names must match public/assets exactly (case matters on the host). */
export const IMAGE_FILES = {
  chili: 'ChiliMx.png',
  paper: 'Paper.png',
  plunger: 'Plunger.png',
  clouds: 'Clouds.png',
  mountains: 'Mountains.png',
  ground: 'Ground.png',
} as const;

export const SOUND_FILES = {
  jump: 'jump.ogg',
  powerup: 'powerup.ogg',
  gameOver: 'gameOver.ogg',
} as const;

export const IMAGE_BASE = `${SITE_BASE}assets/image/`;
export const SOUND_BASE = `${SITE_BASE}assets/sound/`;

export type ImageName = keyof typeof IMAGE_FILES;
export type SoundName = keyof typeof SOUND_FILES;
export type Images = Record<ImageName, HTMLImageElement>;

export async function loadImages(): Promise<Images> {
  const entries = await Promise.all(
    (Object.keys(IMAGE_FILES) as ImageName[]).map(async (name) => {
      const img = new Image();
      img.src = IMAGE_BASE + IMAGE_FILES[name];
      await img.decode();
      return [name, img] as const;
    }),
  );
  return Object.fromEntries(entries) as Images;
}
