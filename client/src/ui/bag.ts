import { COSTS, ITEMS, PIECES, STACK, TOOLS, canMake, count, isTool, type ItemId, type PieceKind, type Problem, type Recipe, type Stock, type ToolId } from '@reincarnate/shared';
import type { WebGLRenderer } from 'three';
import { itemModel, pieceModel, toolModel } from '../survival/models';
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
/** The sign on the small button for what is within reach. */
export function useIcon(x: Target): IconName {
  if (x.kind === 'find') return 'hand';
  if (x.kind === 'dweller') return x.who.role.trades ? 'trade' : 'talk';
  if (x.kind === 'source') return x.source.work === 'pluck' ? 'hand' : x.source.work === 'mine' ? 'pick' : 'axe';
  return x.kind === 'bed' ? 'bed' : 'fire';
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
export const named = (id: ItemId | ToolId): StringKey => (id === 'bamboo' ? 'cane' : id);
/** What the use button says. */
export function useLabel(lang: Lang, x: Target): string {
  if (x.kind === 'find') return `${t(lang, 'take')} ${t(lang, named(x.find.item)).toLowerCase()}`;
  if (x.kind === 'dweller') return `${t(lang, 'talk')} ${x.who.role.name[lang]}`;
  if (x.kind === 'source') {
    if (x.lacks) return t(lang, x.source.tool === 'pick' ? 'needPick' : 'needAxe');
    return t(lang, x.source.work === 'pluck' ? 'pluck' : x.source.work === 'mine' ? 'mine' : TREES[x.source.kind]!);
  }
  return t(lang, x.kind === 'bed' ? 'sleep' : 'cook');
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

  open(tab: Tab): void {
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

  face(id: ItemId | ToolId | PieceKind): HTMLImageElement {
    const img = new Image(64, 64);
    img.alt = '';
    img.src = picture(this.renderer, id, () => (isTool(id) ? toolModel(id) : (ITEMS as readonly string[]).includes(id) ? itemModel(id as ItemId) : pieceModel(id as PieceKind)));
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
    const key = [lang, this.tab, pack.n, Math.round(pack.fed), Math.ceil(pack.boost / 10), this.pinned, stations].join();
    if (key === this.drawn) return;
    this.drawn = key;
    for (const b of document.querySelectorAll<HTMLElement>('#bag [role=tab]')) {
      b.setAttribute('aria-selected', String(b.dataset.tab === this.tab));
      if (b.dataset.tab === 'trade') b.hidden = !stations.includes('merchant');
    }
    ($('fed').firstElementChild as HTMLElement).style.transform = `scaleX(${pack.fed / 100})`;
    $('fed-text').textContent = `${Math.round(pack.fed)}%`;
    $('fed-row').classList.toggle('low', pack.fed < 15);
    $('go-home').hidden = !s.hearth;
    const list = $('bag-list');
    const top = list.scrollTop;
    list.className = this.tab === 'bag' ? 'grid' : '';
    list.replaceChildren(...(this.tab === 'bag' ? this.contents() : s.recipes.filter((r) => (this.tab === 'trade') === (r.at === 'merchant')).map((r) => this.recipe(r, stations))));
    list.scrollTop = top;
  }

  private contents(): HTMLElement[] {
    const { pack } = this.s;
    const cells: HTMLElement[] = [];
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

  private recipe(r: Recipe, stations: ReturnType<() => Survival['stations']>): HTMLElement {
    const { pack } = this.s;
    const row = el('div', 'recipe');
    const text = el('div');
    const owned = isTool(r.make) && pack.tools.includes(r.make);
    text.append(el('b', '', `${t(this.lang, named(r.make))}${r.count > 1 ? ` ×${r.count}` : ''}`), owned ? el('span', 'price', t(this.lang, 'owned')) : this.price(r.needs));
    const go = el('button', 'main', t(this.lang, r.at === 'merchant' ? 'swap' : 'make'));
    go.type = 'button';
    go.disabled = !canMake(pack, r, stations);
    if (r.at === 'stove' && !stations.includes('stove')) text.append(el('span', 'price short', t(this.lang, 'atStove')));
    go.addEventListener('click', () => { if (this.s.make(r)) this.tip(named(r.make), ` ${t(this.lang, 'done')}`); });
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
