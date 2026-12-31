import type { Lang } from './ui/i18n';

export type HeroId = 'swordswoman' | 'archer';

export interface HeroInfo {
  id: HeroId;
  name: string;
  /** Colour of the travelling umbrella. */
  umbrella: string;
  text: Record<Lang, { path: string; about: string }>;
  /** The licence of the source model asks for this to be shown. */
  credit: { title: string; author: string; url: string };
}

export const HEROES: readonly HeroInfo[] = [
  {
    id: 'swordswoman', name: 'Yue Lan', umbrella: '#27356f',
    text: {
      id: { path: 'Pendekar Pedang', about: 'Pedang bulan dari puncak berkabut. Jubah malamnya menyimpan peta bintang sekte yang hilang.' },
      en: { path: 'Swordswoman', about: 'Moon blade of the misty peaks. Her night robe holds the star map of a lost sect.' },
    },
    credit: {
      title: 'Anime Swordswoman - Image to 3D - SupaVoxel', author: 'Xavi Vidal',
      url: 'https://sketchfab.com/3d-models/anime-swordswoman-image-to-3d-supavoxel-3f6e6154eaaa4e2d9693c621c8889bb0',
    },
  },
  {
    id: 'archer', name: 'Hong Ying', umbrella: '#9c2f2a',
    text: {
      id: { path: 'Pemanah Kuil', about: 'Penjaga kuil di tepi kolam. Satu anak panahnya cukup untuk menenangkan roh yang gelisah.' },
      en: { path: 'Shrine Archer', about: 'Keeper of the shrine by the pond. One arrow is enough to calm a restless spirit.' },
    },
    credit: {
      title: 'Shrine Maiden Archer - Image to 3D - Snapshapy', author: 'Yara Visser',
      url: 'https://sketchfab.com/3d-models/shrine-maiden-archer-image-to-3d-snapshapy-fbe4ff55cc5c4c869a5524669a23eba1',
    },
  },
];

export const heroInfo = (id: HeroId): HeroInfo => HEROES.find((h) => h.id === id)!;
export const isHeroId = (v: unknown): v is HeroId => HEROES.some((h) => h.id === v);
