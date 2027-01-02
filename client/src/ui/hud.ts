import { ITEMS, WORLD, count, isNight, maxHp, maxMp, rankOf, type ItemId } from '@reincarnate/shared';
import type { Game } from '../game';
import { named, type Bag } from './bag';
import { t, type Lang, type StringKey } from './i18n';
import { setIcon, type IconName } from './icons';
import { Minimap, type Mark } from './minimap';
import { WorldMap } from './world-map';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const SLOTS = 3;
const KEYS = ['Z', 'X', 'C'];
/** Fills slots nobody has chosen for. */
const HANDY: readonly ItemId[] = ['healing', 'qi', 'soup', 'peach', 'tonic', 'mushroom'];
const width = (id: string, k: number): void => { $(id).style.transform = `scaleX(${Math.max(0, Math.min(1, k)).toFixed(3)})`; };

/** Everything small that stands around the picture while playing. */
export class Hud {
  lang: Lang = 'id';
  readonly world = new WorldMap();
  private readonly map: Minimap;
  private readonly slots: HTMLButtonElement[] = [];
  private pins: ItemId[];
  private due = 0;
  private coords = '';
  private hour = '';
  private belt = '';
  private duel: boolean | null = null;

  constructor(private readonly game: Game, private readonly bag: Bag, pins: string | null, private readonly keep: (pins: string) => void) {
    this.pins = (pins ?? '').split(',').filter((v): v is ItemId => (ITEMS as readonly string[]).includes(v)).slice(0, SLOTS);
    this.map = new Minimap($('map') as HTMLCanvasElement, game.env.gen);
    for (let i = 0; i < SLOTS; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'press';
      b.addEventListener('click', () => this.useSlot(i));
      this.slots.push(b);
      $('quick').append(b);
    }
    bag.pinned = this.pins;
    bag.onPin = (id) => {
      this.pins = this.pins.includes(id) ? this.pins.filter((p) => p !== id) : [...this.pins, id].slice(-SLOTS);
      bag.pinned = this.pins;
      this.keep(this.pins.join());
      bag.refresh();
    };
    // Every press answers at once: the button gives way, and a ring runs outwards.
    document.addEventListener('pointerdown', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.press') : null;
      if (!b) return;
      b.classList.remove('hit');
      void b.offsetWidth;
      b.classList.add('hit');
    }, { capture: true, passive: true });
    game.onFrame = () => this.update();
  }

  private get chosen(): (ItemId | undefined)[] {
    const { pack } = this.game.survival;
    const rest = HANDY.filter((id) => !this.pins.includes(id) && count(pack, id) > 0);
    return Array.from({ length: SLOTS }, (_, i) => this.pins[i] ?? rest[i - this.pins.length]);
  }

  useSlot(i: number): void {
    const id = this.chosen[i];
    if (!id) this.bag.open('bag');
    else if (!this.game.survival.eat(id)) this.bag.tip(count(this.game.survival.pack, id) ? 'notHungry' : 'costs');
  }

  /** Called with every picture; the work is done a few times a second. */
  private update(): void {
    const now = performance.now();
    if (now < this.due || $('hud').hidden) return;
    this.due = now + 90;
    const { game } = this;
    const { player: p, survival } = game;
    const { pack } = survival;
    const rank = rankOf(pack.exp);
    width('hp', game.shared ? game.shared.hp / 100 : pack.hp / maxHp(rank.level));
    width('mp', pack.mp / maxMp(rank.level));
    width('xp', rank.into / rank.need);
    $('vitals').classList.toggle('low', (game.shared ? game.shared.hp / 100 : pack.hp / maxHp(rank.level)) < 0.3);
    if ($('level').textContent !== String(rank.level)) $('level').textContent = String(rank.level);

    const marks: Mark[] = [];
    const home = survival.alone ? survival.hearth : null;
    if (home) marks.push({ x: home.x, z: home.z, kind: 'home' });
    for (const d of survival.folk.all) if (d.role.trades) marks.push({ x: d.at.x, z: d.at.z, kind: 'trader' });
    for (const o of game.others.spots()) marks.push({ x: o.x, z: o.z, kind: o.duel ? 'foe' : 'player' });
    if (this.world.pin) marks.push({ ...this.world.pin, kind: 'pin' });
    if (this.world.isOpen) this.world.show(p.x, p.z, p.yaw, marks);
    this.map.draw(p.x, p.z, p.yaw, game.look, marks);
    // Counted from the corner of the world, so that no number is ever negative.
    const coords = `${Math.round(p.x - WORLD.west)}.${Math.round(p.z - WORLD.north)}`;
    const { sky } = this.game.env;
    const minute = Math.floor(sky.time * 144) * 10;
    const hour = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const heaven = $('heaven');
    if (hour !== this.hour) heaven.querySelector('time')!.textContent = this.hour = hour;
    setIcon(heaven, sky.weather === 'rain' ? 'rain' : sky.weather === 'cloudy' ? 'cloudy' : isNight(sky.time) ? 'moon' : 'sun');
    if (coords !== this.coords) $('coords').textContent = this.coords = coords;

    if (game.duel !== this.duel) {
      this.duel = game.duel;
      const b = $('duel');
      b.setAttribute('aria-pressed', String(game.duel));
      b.lastElementChild!.textContent = game.duel ? 'PVP' : 'Peace';
      setIcon(b, game.duel ? 'duel' : 'peace');
    }

    const chosen = this.chosen;
    const belt = this.lang + chosen.map((id) => (id ? `${id}${count(pack, id)}` : '')).join();
    if (belt === this.belt) return;
    this.belt = belt;
    this.slots.forEach((b, i) => {
      const id = chosen[i];
      b.classList.toggle('spent', !id || !count(pack, id));
      b.setAttribute('aria-label', id ? t(this.lang, named(id)) : t(this.lang, 'bag'));
      const n = document.createElement('i');
      n.textContent = id ? String(count(pack, id)) : '';
      const key = document.createElement('kbd');
      key.textContent = KEYS[i]!;
      b.replaceChildren(...(id ? [this.bag.face(id)] : []), n, key);
    });
  }

  refresh(lang: Lang): void {
    this.lang = this.world.lang = lang;
    this.belt = '';
  }
}

export const label = (el: HTMLElement, lang: Lang, key: StringKey, sign: IconName): void => {
  el.dataset.tLabel = key;
  el.setAttribute('aria-label', t(lang, key));
  setIcon(el, sign);
};
