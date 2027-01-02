// Collects the line icons the game uses (Lucide, ISC licence) into one small module.
//   npm pack lucide-static && tar xzf lucide-static-*.tgz && node tools/icons.mjs <unpacked package>/icons
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAMES = {
  sword: 'sword', bow: 'bow-arrow', staff: 'wand-sparkles', skill: 'sparkles', jump: 'chevrons-up', sprint: 'wind', hand: 'hand', bag: 'backpack', gold: 'coins', gem: 'gem', heart: 'heart', mana: 'droplet',
  settings: 'settings', menu: 'menu', axe: 'axe', pick: 'pickaxe', hammer: 'hammer', talk: 'message-circle', bed: 'bed', fire: 'flame', sit: 'armchair', tea: 'coffee', umbrella: 'umbrella', smile: 'smile', close: 'x',
  logout: 'log-out', user: 'user', home: 'house', turn: 'rotate-cw', check: 'check', shop: 'store', peace: 'shield', duel: 'swords', leaf: 'leaf', down: 'arrow-down-to-line', up: 'person-standing', trash: 'trash-2', sell: 'hand-coins',
  trade: 'repeat', star: 'star', play: 'play', data: 'download', pin: 'map-pin', users: 'users', lock: 'lock', food: 'apple', edit: 'pencil', craft: 'anvil', cloud: 'cloud-check',
  door: 'door-open', cook: 'cooking-pot', kitchen: 'chef-hat', bench: 'wrench', kiln: 'flame-kindling', power: 'zap',
  plus: 'plus', minus: 'minus', locate: 'locate-fixed', sun: 'sun', moon: 'moon', cloudy: 'cloud', rain: 'cloud-rain', scroll: 'scroll-text', portal: 'sparkles',
};
const out = Object.entries(NAMES).map(([key, file]) => {
  const svg = readFileSync(join(process.argv[2], `${file}.svg`), 'utf8');
  const inner = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/<svg[\s\S]*?>/, '').replace('</svg>', '').replace(/\s*\n\s*/g, '').replaceAll(' />', '/>').trim();
  return `  ${key}: '${inner}',`;
});
writeFileSync(new URL('../client/src/ui/icons.ts', import.meta.url), `/** Line icons from Lucide (lucide.dev, ISC licence), collected by tools/icons.mjs. */
const ICONS = {
${out.join('\n')}
} as const;
export type IconName = keyof typeof ICONS;
export const icon = (name: IconName): string => \`<svg viewBox="0 0 24 24" aria-hidden="true">\${ICONS[name]}</svg>\`;

/** Draws an icon into an element, unless it is there already. */
export function setIcon(el: HTMLElement, name: IconName): void {
  const old = el.querySelector(':scope > svg');
  if (el.dataset.icon === name && old) return;
  el.dataset.icon = name;
  if (old) old.outerHTML = icon(name);
  else el.insertAdjacentHTML('afterbegin', icon(name));
}
/** Fills every [data-icon] of the page. */
export function drawIcons(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) setIcon(el, el.dataset.icon as IconName);
}
`);
