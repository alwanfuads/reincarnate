import { ITEMS, OFFERS, WORTH, canBuy, count, type Offer } from '@reincarnate/shared';
import type { Survival } from '../survival/survival';
import { fillPurses, named, type Bag } from './bag';
import { t, type Lang } from './i18n';
import { icon, type IconName } from './icons';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
type Shelf = 'gold' | 'gems' | 'sell';

/** The shop: pictures with a price. Diamonds come from playing; nothing here costs real money. */
export class Shop {
  onClose: () => void = () => {};
  lang: Lang = 'id';
  private shelf: Shelf = 'gold';

  constructor(private readonly s: Survival, private readonly bag: Bag) {
    $('shop-close').addEventListener('click', () => this.close());
    $('shop').addEventListener('click', (e) => { if (e.target === $('shop')) this.close(); });
    $('shop').addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
    for (const b of document.querySelectorAll<HTMLElement>('[data-shelf]')) b.addEventListener('click', () => {
      this.shelf = b.dataset.shelf as Shelf;
      this.draw();
    });
  }

  get isOpen(): boolean { return !$('shop').hidden; }
  open(): void {
    $('shop').hidden = false;
    this.draw();
    $('shop-close').focus({ preventScroll: true });
  }
  close(): void {
    if (!this.isOpen) return;
    $('shop').hidden = true;
    this.onClose();
  }

  draw(): void {
    if (!this.isOpen) return;
    const { pack } = this.s;
    fillPurses(pack.gold, pack.gems);
    for (const b of document.querySelectorAll<HTMLElement>('[data-shelf]')) b.setAttribute('aria-selected', String(b.dataset.shelf === this.shelf));
    const list = $('shelf');
    const top = list.scrollTop;
    const goods = this.shelf === 'sell'
      ? ITEMS.filter((id) => count(pack, id) > 0).map((id) => this.ware(this.bag.face(id), count(pack, id), t(this.lang, named(id)), 'gold', WORTH[id] * Math.min(10, count(pack, id)), true, () => this.s.sell(id, 10), Math.min(10, count(pack, id))))
      : OFFERS.filter((o) => (this.shelf === 'gold') === (o.gold !== undefined)).map((o) => this.offer(o));
    list.replaceChildren(...goods);
    list.scrollTop = top;
    $('shop-note').textContent = this.shelf === 'sell' && !goods.length ? t(this.lang, 'nothing') : this.shelf === 'gems' ? t(this.lang, 'gemsFrom') : '';
  }

  private offer(o: Offer): HTMLElement {
    let face: HTMLElement;
    if (o.item === 'gold') {
      face = document.createElement('span');
      face.className = 'coins';
      face.innerHTML = icon('gold');
    } else face = this.bag.face(o.item);
    return this.ware(face, o.count, t(this.lang, o.item === 'gold' ? 'gold' : named(o.item)), o.gold === undefined ? 'gem' : 'gold', o.gold ?? o.gems!, canBuy(this.s.pack, o), () => this.s.buy(o));
  }

  private ware(face: HTMLElement, n: number, name: string, coin: IconName, price: number, can: boolean, act: () => unknown, lot = 0): HTMLElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell ware press';
    b.classList.toggle('dear', !can);
    const [many, title, cost] = [document.createElement('i'), document.createElement('b'), document.createElement('span')];
    many.textContent = `×${n}`;
    title.textContent = name;
    cost.className = `cost ${coin}`;
    cost.innerHTML = `${icon(coin)}${lot ? '+' : ''}${price}`;
    if (lot) title.textContent += ` ×${lot}`;
    b.append(face, many, title, cost);
    b.addEventListener('click', () => {
      act();
      this.draw();
    });
    return b;
  }
}
