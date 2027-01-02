import { COSTS, ITEMS, PIECES, STACK, WORKPLACE, TOOLS, canMake, count, isTool, isGear, GEAR, FORGED, MAX_ENCHANT, canEnchant, canRepair, orbsFor, type GearId, type ItemId, type PieceKind, type Problem, type Recipe, type Station, type Stock, type ToolId } from '@reincarnate/shared';
import type { WebGLRenderer } from 'three';
import { gearModel, itemModel, pieceModel, toolModel } from '../survival/models';
import { picture } from '../survival/pictures';
import type { Survival, Target } from '../survival/survival';
import type { Trouble } from '../survival/survival';
import { t, type Lang, type StringKey } from './i18n';
import { icon, setIcon, type IconName } from './icons';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
type Tab = 'bag' | 'craft' | 'trade';

const TREES: readonly StringKey[] = ['chopPeach', 'chop', 'chopPine', 'chopBamboo', 'chop', 'chopSakura', 'chop'];
const PLACE_ICON = { bed: 'bed', stove: 'fire', range: 'cook', kitchen: 'kitchen', workbench: 'bench', kiln: 'kiln', anvil: 'craft', generator: 'power' } as const satisfies Record<string, IconName>;
/** Something that stands for each workplace in the list of recipes. */
const FACE: Partial<Record<Station, PieceKind>> = { stove: 'range', kitchen: 'kitchen', workbench: 'workbench', kiln: 'kiln', anvil: 'anvil' };
/** The sign on the small button for what is within reach. */
export function useIcon(x: Target): IconName {
  if (x.kind === 'find') return 'hand';
  if (x.kind === 'stele') return 'scroll';
  if (x.kind === 'dweller') return x.who.role.trades ? 'trade' : 'talk';
  if (x.kind === 'source') return x.source.work === 'pluck' ? 'hand' : x.source.work === 'mine' ? 'pick' : 'axe';
  return PLACE_ICON[x.kind];
}
/** Gold and diamonds, wherever the page shows a purse. */
export function fillPurses(gold: number, gems: number): void {
  const key = `${gold},${gems}`;
  for (const p of document.querySelectorAll<HTMLElement>('.purse')) {
    if (p.dataset.now === key) continue;
    p.dataset.now = key;
    p.innerHTML = `<span class="gold">${icon('gold')}${gold.toLocaleString('id')}</span><span class="gem">${icon('gem')}${gems.toLocaleString('id')}</span>`;
  }
}
/** The bamboo one carries has a name of its own; that word alone means the forest. */
export const named = (id: ItemId | ToolId | GearId): StringKey => (id === 'bamboo' ? 'cane' : id);
/** What the use button says. */
export function useLabel(lang: Lang, x: Target): string {
  if (x.kind === 'find') return `${t(lang, 'take')} ${t(lang, named(x.find.item)).toLowerCase()}`;
  if (x.kind === 'dweller') return `${t(lang, 'talk')} ${x.who.role.name[lang]}`;
  if (x.kind === 'stele') return t(lang, 'readStele');
  if (x.kind === 'source') {
    if (x.lacks) return t(lang, x.source.tool === 'pick' ? 'needPick' : 'needAxe');
    return t(lang, x.source.work === 'pluck' ? 'pluck' : x.source.work === 'mine' ? (x.source.item === 'obsidian' ? 'mineGlass' : x.source.item === 'everice' ? 'mineIce' : 'mine') : TREES[x.source.kind]!);
  }
  return t(lang, x.kind === 'bed' ? 'sleep' : x.kind === 'stove' || x.kind === 'range' ? 'cook' : x.kind);
}

/** The bag with its recipes, and the building palette. */
export class Bag {
  /** The panel opened or closed. */
  onOpen: (open: boolean) => void = () => {};
  onHome: () => void = () => {};
  onShop: () => void = () => {};
  /** The player put something into a quick slot, or took it out. */
  onPin: (id: ItemId) => void = () => {};
  pinned: readonly ItemId[] = [];
  weapon: IconName = 'sword';
  private tab: Tab = 'bag';
  private work: readonly Station[] | null = null;
  private drawn = '';
  private tipTimer = 0;
  private plan = '';

  constructor(private readonly s: Survival, private readonly renderer: WebGLRenderer, private lang: Lang) {
    $('bag-open').addEventListener('click', () => this.toggle());
    $('bag-close').addEventListener('click', () => this.close());
    $('build-open').addEventListener('click', () => this.build());
    $('build-close').addEventListener('click', () => this.build(null));
    $('bag-shop').addEventListener('click', () => {
      this.close();
      this.onShop();
    });
    $('go-home').addEventListener('click', () => {
      this.close();
      this.onHome();
    });
    for (const b of document.querySelectorAll<HTMLElement>('#bag [role=tab]')) b.addEventListener('click', () => this.open(b.dataset.tab as Tab));
    for (const kind of [...PIECES, 'remove'] as const) {
      const b = el('button');
      b.type = 'button';
      b.dataset.piece = kind;
      b.addEventListener('click', () => this.build(kind));
      $('pieces').append(b);
    }
    s.onPlan = (why) => this.verdict(why);
    this.translate(lang);
  }

  get isOpen(): boolean { return !$('bag').hidden; }

  translate(lang: Lang): void {
    this.lang = lang;
    this.s.lang = lang;
    this.drawn = '';
    this.plan = '';
    this.refresh();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open('bag');
  }

  /** `at`: the workplace somebody stands at; only what it makes is shown. */
  open(tab: Tab, at?: PieceKind): void {
    this.work = at ? WORKPLACE[at] ?? null : null;
    if (this.s.plan) this.build(null);
    if (tab === 'trade' && !this.s.stations.includes('merchant')) tab = 'bag';
    this.tab = tab;
    const was = this.isOpen;
    $('bag').hidden = false;
    $('bag-open').setAttribute('aria-expanded', 'true');
    this.drawn = '';
    this.refresh();
    if (!was) this.onOpen(true);
  }

  close(): void {
    if (!this.isOpen) return;
    $('bag').hidden = true;
    $('bag-open').setAttribute('aria-expanded', 'false');
    this.onOpen(false);
  }

  /** Opens the palette, picks a piece from it, or (null) closes it. */
  build(kind?: PieceKind | 'remove' | null): void {
    const { s } = this;
    if (kind !== null && !s.pack.tools.includes('hammer')) {
      this.tip('needHammer');
      this.open('craft');
      return;
    }
    if (kind !== null && s.inside) {
      this.tip('sacred');
      return;
    }
    if (kind !== null && !s.alone) {
      this.tip('aloneOnly');
      return;
    }
    this.close();
    if (kind === undefined) kind = s.plan ? null : s.pack.homes.length ? 'wall' : 'floor';
    s.build(kind);
    this.plan = '';
    document.body.classList.toggle('building', kind !== null);
    // The fighting buttons place and turn for as long as the hammer is out.
    for (const [id, key, sign] of [['attack', kind ? 'place' : 'attack', kind ? 'check' : this.weapon], ['skill', kind ? 'turn' : 'skill', kind ? 'turn' : 'skill']] as const) {
      $(id).dataset.tLabel = key;
      $(id).setAttribute('aria-label', t(this.lang, key));
      setIcon($(id), sign);
    }
    $('palette').hidden = kind === null;
    for (const b of $('pieces').children as unknown as HTMLElement[]) b.setAttribute('aria-pressed', String(b.dataset.piece === kind));
    if (kind) {
      this.refresh();
      $('pieces').querySelector(`[data-piece=${kind}]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }

  /** A short remark, for instance why something does not work. */
  tip(key: StringKey, extra = ''): void { this.note(t(this.lang, key) + extra); }
  note(text: string): void {
    const tip = $('tip');
    tip.textContent = text;
    tip.classList.add('show');
    clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => tip.classList.remove('show'), 2600);
  }
  made(id: ItemId | ToolId | GearId, n: number): void {
    this.note(`${t(this.lang, named(id))}${n > 1 ? ` ×${n}` : ''} ${t(this.lang, 'done')}`);
    this.refresh();
  }
  gained(id: ItemId, n: number): void { this.note(`+${n} ${t(this.lang, named(id))}`); }
  problem(why: Trouble): void { this.tip(why); }

  private verdict(why: Problem | 'costs' | null): void {
    const { plan } = this.s;
    const key = `${plan}${why}`;
    if (key === this.plan) return;
    this.plan = key;
    const say = $('verdict');
    const remove = plan === 'remove';
    say.textContent = why ? (remove && why === 'needFloor' ? t(this.lang, 'pointAt') : t(this.lang, why)) : t(this.lang, remove ? 'removeHint' : 'placeHint');
    say.classList.toggle('bad', why !== null);
  }

  face(id: ItemId | ToolId | GearId | PieceKind): HTMLImageElement {
    const img = new Image(64, 64);
    img.alt = '';
    img.src = picture(this.renderer, id, () => (isGear(id) ? gearModel(id) : isTool(id) ? toolModel(id) : (ITEMS as readonly string[]).includes(id) ? itemModel(id as ItemId) : pieceModel(id as PieceKind)));
    return img;
  }

  private price(needs: Stock): HTMLElement {
    const row = el('span', 'price');
    for (const id of ITEMS) {
      const n = needs[id];
      if (!n) continue;
      const have = count(this.s.pack, id);
      const one = el('span', have < n ? 'short' : '', `${Math.min(have, n)}/${n}`);
      one.title = t(this.lang, named(id));
      one.prepend(this.face(id));
      row.append(one);
    }
    return row;
  }

  /** Draws what changed. Cheap when nothing did. */
  refresh(): void {
    const { s, lang } = this;
    const { pack } = s;
    this.goal();
    fillPurses(pack.gold, pack.gems);
    if (!$('palette').hidden) {
      for (const b of $('pieces').children as unknown as HTMLElement[]) {
        const kind = b.dataset.piece as PieceKind | 'remove';
        const key = `${lang}${pack.n}`;
        if (b.dataset.key === key) continue;
        b.dataset.key = key;
        const name = el('b', '', t(lang, kind === 'remove' ? 'remove' : kind));
        b.replaceChildren(...(kind === 'remove' ? [name, el('span', 'price', t(lang, 'refund'))] : [this.face(kind), name, this.price(COSTS[kind])]));
      }
    }
    if (!this.isOpen) return;
    const stations = s.stations;
    if (this.tab === 'trade' && !stations.includes('merchant')) this.tab = 'bag';
    const key = [lang, this.tab, pack.n, Math.round(pack.fed), Math.ceil(pack.boost / 10), this.pinned, stations, this.work, s.busy, Math.ceil(pack.power / 30)].join();
    if (key === this.drawn) return;
    this.drawn = key;
    for (const b of document.querySelectorAll<HTMLElement>('#bag [role=tab]')) {
      b.setAttribute('aria-selected', String(b.dataset.tab === this.tab));
      if (b.dataset.tab === 'trade') b.hidden = !stations.includes('merchant');
    }
    ($('fed').firstElementChild as HTMLElement).style.transform = `scaleX(${pack.fed / 100})`;
    $('fed-text').textContent = `${Math.round(pack.fed)}%`;
    $('fed-row').classList.toggle('low', pack.fed < 15);
    $('go-home').hidden = !s.hearth || s.inside;
    const power = $('power');
    power.hidden = pack.power <= 0;
    power.textContent = `${Math.ceil(pack.power / 60)}m`;
    if (!power.hidden) setIcon(power, 'power');
    const list = $('bag-list');
    const top = list.scrollTop;
    list.className = this.tab === 'bag' ? 'grid' : '';
    list.replaceChildren(...(this.tab === 'bag' ? this.contents() : this.recipes(stations)));
    list.scrollTop = top;
  }

  /** What can be made here comes first. */
  private recipes(stations: readonly Station[]): HTMLElement[] {
    const { s, work, tab } = this;
    const list = s.recipes.filter((r) => (tab === 'trade' ? r.at === 'merchant' : r.at !== 'merchant' && (!work || work.includes(r.at))));
    const rank = (r: Recipe): number => (canMake(s.pack, r, stations) ? 0 : stations.includes(r.at) ? 1 : 2);
    return (tab === 'trade' ? list : [...list].sort((a, b) => rank(a) - rank(b))).map((r) => this.recipe(r, stations));
  }

  private contents(): HTMLElement[] {
    const { pack } = this.s;
    const cells: HTMLElement[] = GEAR.filter((id) => pack.gear[id]).map((id) => this.forged(id));
    for (const id of TOOLS) if (pack.tools.includes(id)) {
      const c = el('div', 'cell tool');
      c.append(this.face(id), el('b', '', t(this.lang, named(id))));
      cells.push(c);
    }
    for (const id of ITEMS) {
      const n = count(pack, id);
      if (!n) continue;
      const edible = this.s.edible(id);
      const c = el(edible ? 'button' : 'div', 'cell');
      c.append(this.face(id), el('i', '', n === STACK ? `${n} ${t(this.lang, 'max')}` : String(n)), el('b', '', t(this.lang, named(id))));
      if (edible) {
        c.addEventListener('click', () => { if (!this.s.eat(id)) this.tip('notHungry'); });
        const box = el('div', 'slot');
        const on = this.pinned.includes(id);
        const pin = el('button', on ? 'pin on' : 'pin');
        pin.type = 'button';
        pin.setAttribute('aria-pressed', String(on));
        pin.setAttribute('aria-label', t(this.lang, on ? 'pinned' : 'pin'));
        pin.innerHTML = icon('star');
        pin.addEventListener('click', () => this.onPin(id));
        box.append(c, pin);
        cells.push(box);
        continue;
      }
      cells.push(c);
    }
    return cells.length ? cells : [el('p', 'empty', t(this.lang, 'emptyBag'))];
  }

  /** A forged thing: how worn it is, and the buttons to use, mend and enchant it. */
  private forged(id: GearId): HTMLElement {
    const { s, lang } = this;
    const g = s.pack.gear[id]!;
    const { slot, lasts } = FORGED[id];
    const on = s.pack[slot] === id;
    const row = el('div', `forged${on ? ' on' : ''}${g.wear <= 0 ? ' broken' : ''}`);
    const name = el('b', '', t(lang, id));
    if (g.level) name.append(' ', el('em', '', `+${g.level}`));
    const wear = el('span', 'wear');
    wear.append(el('i'));
    (wear.firstElementChild as HTMLElement).style.transform = `scaleX(${g.wear / lasts})`;
    wear.title = `${g.wear}/${lasts}`;
    const text = el('div');
    text.append(name, wear);
    const button = (key: StringKey, sign: IconName, orbs: number, can: boolean, act: () => void) => {
      const b = el('button', 'press');
      b.type = 'button';
      b.setAttribute('aria-label', orbs ? `${t(lang, key)}, ${orbs} Orb` : t(lang, key));
      b.title = b.getAttribute('aria-label')!;
      b.innerHTML = icon(sign);
      if (orbs) b.append(el('span', '', String(orbs)));
      b.classList.toggle('short', !can);
      b.addEventListener('click', act);
      return b;
    };
    const wield = button('equip', slot === 'weapon' ? 'sword' : 'peace', 0, true, () => s.equip(id));
    wield.setAttribute('aria-pressed', String(on));
    const mend = button('repair', 'bench', 1, canRepair(s.pack, id), () => s.repair(id));
    mend.disabled = g.wear >= lasts;
    const charm = button('enchant', 'skill', g.level < MAX_ENCHANT ? orbsFor(g.level) : 0, canEnchant(s.pack, id), () => s.enchant(id));
    charm.disabled = g.level >= MAX_ENCHANT;
    row.append(this.face(id), text, wield, mend, charm);
    return row;
  }

  private recipe(r: Recipe, stations: readonly Station[]): HTMLElement {
    const { pack } = this.s;
    const row = el('div', 'recipe');
    const text = el('div');
    const owned = isTool(r.make) ? pack.tools.includes(r.make) : isGear(r.make) && pack.gear[r.make] !== undefined;
    text.append(el('b', '', `${t(this.lang, named(r.make))}${r.count > 1 ? ` ×${r.count}` : ''}`), owned ? el('span', 'price', t(this.lang, 'owned')) : this.price(r.needs));
    const go = el('button', 'main', t(this.lang, r.at === 'merchant' ? 'swap' : 'make'));
    go.type = 'button';
    go.disabled = this.s.busy || !canMake(pack, r, stations);
    const place = FACE[r.at];
    if (place && !owned && !this.work) {
      // A picture of the workplace says where; red while it is out of reach.
      const at = el('span', stations.includes(r.at) ? 'price' : 'price short', t(this.lang, r.at === 'stove' ? 'range' : place));
      at.prepend(this.face(place));
      text.append(at);
    }
    go.addEventListener('click', () => {
      this.s.make(r);
      this.refresh();
    });
    row.append(this.face(r.make), text, go);
    return row;
  }

  private goal(): void {
    const { s, lang } = this;
    const g = s.goal;
    const box = $('goal');
    box.hidden = !s.alone || (!g && s.pack.fed >= 15);
    if (box.hidden) return;
    const hungry = s.pack.fed < 15;
    const needs = !hungry && g?.needs ? ITEMS.filter((i) => g.needs![i]).map((i) => `${i} ${Math.min(count(s.pack, i), g.needs![i]!)}/${g.needs![i]}`).join(',') : '';
    const text = hungry ? t(lang, 'hungry') : t(lang, `g_${g!.id}` as StringKey);
    if (box.dataset.now === text + needs) return;
    box.dataset.now = text + needs;
    box.replaceChildren(el('b', '', text), ...(needs ? [this.price(g!.needs!)] : []));
  }
}
