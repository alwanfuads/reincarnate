import { COSTS, ITEMS, PIECES, STACK, TOOLS, canMake, count, isTool, type ItemId, type PieceKind, type Problem, type Recipe, type Stock, type ToolId } from '@reincarnate/shared';
import type { WebGLRenderer } from 'three';
import { itemModel, pieceModel, toolModel } from '../survival/models';
import { picture } from '../survival/pictures';
import type { Survival, Target } from '../survival/survival';
import { t, type Lang, type StringKey } from './i18n';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
type Tab = 'bag' | 'craft' | 'trade';

const TREES: readonly StringKey[] = ['chopPeach', 'chop', 'chopPine', 'chopBamboo', 'chop', 'chopSakura', 'chop'];
/** The bamboo one carries has a name of its own; that word alone means the forest. */
const named = (id: ItemId | ToolId): StringKey => (id === 'bamboo' ? 'cane' : id);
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
  private tab: Tab = 'bag';
  private drawn = '';
  private tipTimer = 0;
  private plan = '';

  constructor(private readonly s: Survival, private readonly renderer: WebGLRenderer, private lang: Lang) {
    $('bag-open').addEventListener('click', () => this.toggle());
    $('bag-close').addEventListener('click', () => this.close());
    $('build-open').addEventListener('click', () => this.build());
    $('build-close').addEventListener('click', () => this.build(null));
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
    for (const [id, key] of [['attack', kind ? 'place' : 'attack'], ['skill', kind ? 'turn' : 'skill']] as const) {
      $(id).dataset.t = key;
      $(id).textContent = t(this.lang, key);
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
  problem(why: Problem | 'full' | 'costs' | 'hungry'): void { this.tip(why); }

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

  private face(id: ItemId | ToolId | PieceKind): HTMLImageElement {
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
      const one = el('span', have < n ? 'short' : '', `${t(this.lang, named(id))} ${Math.min(have, n)}/${n}`);
      row.append(one);
    }
    return row;
  }

  /** Draws what changed. Cheap when nothing did. */
  refresh(): void {
    const { s, lang } = this;
    const { pack } = s;
    this.goal();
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
    const key = [lang, this.tab, pack.n, Math.round(pack.fed), Math.ceil(pack.boost / 10), stations].join();
    if (key === this.drawn) return;
    this.drawn = key;
    for (const b of document.querySelectorAll<HTMLElement>('#bag [role=tab]')) {
      b.setAttribute('aria-selected', String(b.dataset.tab === this.tab));
      if (b.dataset.tab === 'trade') b.hidden = !stations.includes('merchant');
    }
    ($('fed').firstElementChild as HTMLElement).style.transform = `scaleX(${pack.fed / 100})`;
    $('fed-text').textContent = `${t(lang, pack.fed < 15 ? 'starving' : 'fed')} ${Math.round(pack.fed)}%${pack.boost > 0 ? ` · ${t(lang, 'boosted')}` : ''}`;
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
        c.append(el('span', 'eat', t(this.lang, id === 'soup' || id === 'tonic' ? 'sip' : 'eat')));
        c.addEventListener('click', () => { if (!this.s.eat(id)) this.tip('notHungry'); });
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
    const needs = !hungry && g?.needs ? ITEMS.filter((i) => g.needs![i]).map((i) => `${t(lang, named(i))} ${Math.min(count(s.pack, i), g.needs![i]!)}/${g.needs![i]}`).join(' · ') : '';
    const text = hungry ? t(lang, 'hungry') : t(lang, `g_${g!.id}` as StringKey);
    if (box.dataset.now === text + needs) return;
    box.dataset.now = text + needs;
    box.replaceChildren(el('b', '', text), ...(needs ? [el('span', '', needs)] : []));
  }
}
