import type { HeroId } from '@reincarnate/shared';
import type { Lang } from './ui/i18n';
import type { IconName } from './ui/icons';

export { isHeroId, type HeroId } from '@reincarnate/shared';

export interface HeroInfo {
  id: HeroId;
  name: string;
  /** Colour of the travelling umbrella. */
  umbrella: string;
  /** The great move, and the sign of their weapon. */
  skill: string;
  weapon: IconName;
  text: Record<Lang, { path: string; about: string }>;
}

export const HEROES: readonly HeroInfo[] = [
  {
    id: 'swordswoman', name: 'Yue Lan', umbrella: '#27356f', skill: 'Starfall Blades', weapon: 'sword',
    text: {
      id: { path: 'Pendekar Pedang', about: 'Pedang bulan dari puncak berkabut. Jubah malamnya menyimpan peta bintang sekte yang hilang.' },
      en: { path: 'Swordswoman', about: 'Moon blade of the misty peaks. Her night robe holds the star map of a lost sect.' },
    },
  },
  {
    id: 'swordsman', name: 'Bai Ye', umbrella: '#2a2428', skill: 'Crimson Eclipse', weapon: 'sword',
    text: {
      id: { path: 'Pendekar Malam', about: 'Rambutnya memutih dalam satu malam gerhana. Sejak itu katananya tidak pernah masuk sarung.' },
      en: { path: 'Night Blade', about: 'His hair turned white during a single eclipse. His katana has not been sheathed since.' },
    },
  },
  {
    id: 'archer', name: 'Hong Ying', umbrella: '#9c2f2a', skill: 'Ninefold Crimson Arrow', weapon: 'bow',
    text: {
      id: { path: 'Pemanah Kuil', about: 'Penjaga kuil di tepi kolam. Satu anak panahnya cukup untuk menenangkan roh yang gelisah.' },
      en: { path: 'Shrine Archer', about: 'Keeper of the shrine by the pond. One arrow is enough to calm a restless spirit.' },
    },
  },
  {
    id: 'wanderer', name: 'Fern Willow', umbrella: '#3c6b3a', skill: 'Verdant Bloom', weapon: 'staff',
    text: {
      id: { path: 'Pengembara Padang', about: 'Peri dari padang yang jauh. Tongkatnya menuntun langkah, dan rumput berbunga di tempat ia singgah.' },
      en: { path: 'Meadow Wanderer', about: 'An elf from far meadows. Her staff leads the way, and the grass blooms wherever she rests.' },
    },
  },
  {
    id: 'priestess', name: 'Ling Xi', umbrella: '#4b4390', skill: 'Moonlit Sanctum', weapon: 'staff',
    text: {
      id: { path: 'Pendeta Bulan', about: 'Penjaga kuil cahaya bulan. Tongkat sabitnya menyimpan satu malam purnama yang tidak pernah usai.' },
      en: { path: 'Moon Priestess', about: 'Keeper of the moonlight temple. Her crescent staff holds a full moon that never ends.' },
    },
  },
];

export const heroInfo = (id: HeroId): HeroInfo => HEROES.find((h) => h.id === id)!;
