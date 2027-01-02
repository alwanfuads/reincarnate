import { PLACES, WORLD, geo, inWorld, type BiomeName } from '@reincarnate/shared';
import { t, type Lang } from './i18n';
import { COLORS, drawArrow, type Mark } from './minimap';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
/** client/public/map.webp, painted by tools/world-map.ts, covers all of WORLD. */
const [WIDE, TALL] = [WORLD.east - WORLD.west, WORLD.south - WORLD.north];
const MID = [(WORLD.east + WORLD.west) / 2, (WORLD.south + WORLD.north) / 2] as const;
/** CSS pixels per metre when closest. */
const NEAR = 1.8;
/** Fingers wander a little even when they only tap. */
const TAP = 9;
/** Where a name stands, if not at the place where travellers arrive. */
const NAMES: Partial<Record<BiomeName, readonly [number, number]>> = { valley: [-150, 200], river: [940, -820], sakura: [620, -470], lake: [0, 720], mountain: [-240, -850], bamboo: [820, 20] };
type Word = Parameters<typeof t>[1];
const place = (word: Word, lon: number, lat: number) => ({ word, at: geo(lon, lat) });
/** Parts of the continent, seen from afar, and the region their name leads to; the names of the regions appear closer up. */
const LANDS: readonly { word: Word; at: readonly [number, number]; to: BiomeName }[] = [
  { ...place('centralAsia', 80, 46), to: 'valley' }, { ...place('siberia', 124, 63), to: 'tundra' }, { ...place('china', 112, 35), to: 'bamboo' }, { ...place('arabia', 46, 23), to: 'desert' },
  { ...place('india', 78, 22), to: 'savanna' }, { ...place('islands', 114, -3), to: 'jungle' }, { ...place('kamchatka', 162, 60), to: 'demon' }, { ...place('taimyr', 101, 74.5), to: 'snow' },
];
const OCEANS = [place('pacific', 160, 25), place('indian', 80, -4), place('arctic', 150, 78)];
const SEAS = [
  place('southChina', 113.5, 13), place('java', 111.5, -5), place('banda', 127, -6), place('philippine', 133, 18), place('eastChina', 125, 29), place('japan', 135, 40.5), place('okhotsk', 148, 54), place('bering', 176, 59),
  place('bengal', 89, 14), place('arabian', 64, 15), place('caspian', 50.5, 41), place('redSea', 37, 21.5), place('blackSea', 34, 43.3), place('mediterranean', 30, 34), place('kara', 76, 76),
];
const CLOSER = 0.26;

/** The whole world on one sheet: drag to move, pinch or turn the wheel to come closer, tap to set a mark. */
export class WorldMap {
  onClose: () => void = () => {};
  lang: Lang = 'id';
  /** A mark of the player's own; the mini map points the way to it. */
  pin: { x: number; z: number } | null = null;
  private readonly canvas = $('world-canvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private image: HTMLImageElement | null = null;
  private x = 0;
  private z = 0;
  private scale = 0;
  private me = { x: 0, z: 0, yaw: 0 };
  private marks: readonly Mark[] = [];
  private asked = 0;
  /** Asks to be taken to a region whose name was tapped. */
  onTravel: (name: BiomeName) => void = () => {};
  private chosen: BiomeName | null = null;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;

  constructor() {
    const { canvas } = this;
    $('world-close').addEventListener('click', () => this.close());
    $('world-in').addEventListener('click', () => this.zoom(1.6));
    $('world-out').addEventListener('click', () => this.zoom(1 / 1.6));
    $('world-me').addEventListener('click', () => {
      this.scale = Math.max(this.scale, 0.9);
      this.look(this.me.x, this.me.z);
    });
    $('world').addEventListener('keydown', (e) => {
      // Nobody walks while reading the map, and the key that closes it must not open it again.
      e.stopPropagation();
      if (!e.repeat && (e.key === 'Escape' || e.code === 'KeyM')) this.close();
    });
    $('world-go').addEventListener('click', () => {
      const to = this.chosen;
      this.close();
      if (to) this.onTravel(to);
    });
    new ResizeObserver(() => { if (this.isOpen) this.fit(); }).observe(canvas);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-e.deltaY * 0.0016), e.offsetX, e.offsetY);
    }, { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      if (!this.fingers.size) this.moved = 0;
      // Two fingers are never a tap.
      else this.moved = Infinity;
      this.fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    });
    canvas.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (!f) return;
      const [dx, dy] = [e.offsetX - f.x, e.offsetY - f.y];
      const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(f.x - other.x, f.y - other.y);
        const now = Math.hypot(e.offsetX - other.x, e.offsetY - other.y);
        if (before > 1 && now > 1) this.zoom(now / before, other.x, other.y);
      } else {
        this.moved += Math.hypot(dx, dy);
        if (this.moved > TAP) this.look(this.x - dx / this.scale, this.z - dy / this.scale);
      }
      [f.x, f.y] = [e.offsetX, e.offsetY];
    });
    const lift = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId) || e.type !== 'pointerup' || this.moved > TAP) return;
      const [x, z] = this.place(e.offsetX, e.offsetY);
      const name = this.nameAt(e.offsetX, e.offsetY);
      this.choose(name === this.chosen ? null : name);
      if (name) return;
      const again = this.pin && Math.hypot(this.pin.x - x, this.pin.z - z) * this.scale < 26;
      this.pin = again || !inWorld(x, z) ? null : { x, z };
      this.draw();
    };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
  }

  get isOpen(): boolean { return !$('world').hidden; }

  open(): void {
    if (this.isOpen) return;
    $('world').hidden = false;
    this.scale = 0;
    [this.x, this.z] = MID;
    if (!this.image) {
      this.image = new Image();
      this.image.onload = () => this.draw();
      this.image.src = 'map.webp';
    }
    this.choose(null);
    this.fit();
    $('world-close').focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    $('world').hidden = true;
    this.fingers.clear();
    this.onClose();
  }

  /** Where everybody is now; called a few times a second while the map is open. */
  show(x: number, z: number, yaw: number, marks: readonly Mark[]): void {
    this.me = { x, z, yaw };
    this.marks = marks;
    this.draw();
  }

  private choose(name: BiomeName | null): void {
    this.chosen = name;
    const go = $('world-go');
    go.hidden = !name;
    if (name) {
      go.querySelector('span')!.textContent = t(this.lang, name);
      go.setAttribute('aria-label', `${t(this.lang, 'teleport')} ${t(this.lang, name)}`);
    }
    this.draw();
  }

  /** The region whose name stands under a finger. From afar, the one where a continent is entered. */
  private nameAt(px: number, py: number): BiomeName | null {
    const [x, z] = this.place(px, py);
    let [best, near]: [BiomeName | null, number] = [null, 1];
    const look = (name: BiomeName, nx: number, nz: number, w: number, h: number) => {
      const d = Math.max(Math.abs(nx - x) * this.scale / w, Math.abs(nz - z) * this.scale / h);
      if (d < near) [best, near] = [name, d];
    };
    if (this.scale < CLOSER) for (const l of LANDS) look(l.to, l.at[0], l.at[1], 56, 20);
    else for (const name of Object.keys(PLACES) as BiomeName[]) look(name, ...(NAMES[name] ?? PLACES[name]), 46, 24);
    return best;
  }

  /** The scale at which the whole world is in sight. */
  private get far(): number { return Math.min(this.canvas.clientWidth / WIDE, this.canvas.clientHeight / TALL); }

  private fit(): void {
    const { canvas } = this;
    const k = Math.min(2, devicePixelRatio);
    [canvas.width, canvas.height] = [Math.round(canvas.clientWidth * k), Math.round(canvas.clientHeight * k)];
    this.zoom(1);
  }

  private place(px: number, py: number): [number, number] {
    return [this.x + (px - this.canvas.clientWidth / 2) / this.scale, this.z + (py - this.canvas.clientHeight / 2) / this.scale];
  }

  /** Comes closer while the point under the finger stays where it is. */
  private zoom(by: number, px = this.canvas.clientWidth / 2, py = this.canvas.clientHeight / 2): void {
    const [x, z] = this.scale ? this.place(px, py) : MID;
    this.scale = Math.max(this.far, Math.min(NEAR, this.scale * by));
    const [nx, nz] = this.place(px, py);
    this.look(this.x + x - nx, this.z + z - nz);
  }

  private look(x: number, z: number): void {
    const keep = (v: number, mid: number, world: number, size: number) => {
      const room = Math.max(0, (world - size / this.scale) / 2);
      return Math.max(mid - room, Math.min(mid + room, v));
    };
    this.x = keep(x, MID[0], WIDE, this.canvas.clientWidth);
    this.z = keep(z, MID[1], TALL, this.canvas.clientHeight);
    this.draw();
  }

  private draw(): void {
    this.asked ||= requestAnimationFrame(() => {
      this.asked = 0;
      if (this.isOpen) this.paint();
    });
  }

  private paint(): void {
    const { ctx, canvas, scale } = this;
    const k = canvas.width / canvas.clientWidth;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const at = (x: number, z: number): [number, number] => [(x - this.x) * scale + w / 2, (z - this.z) * scale + h / 2];
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (this.image?.complete && this.image.naturalWidth) {
      const [left, top] = at(WORLD.west, WORLD.north);
      const [wide, tall] = [WIDE * scale, TALL * scale];
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.image, left, top, wide, tall);
      // Beyond the edge there is only more of the sea, so the picture ends softly.
      const fade = Math.min(26, wide * 0.03);
      for (const [x0, y0, x1, y1] of [[left, 0, left + fade, 0], [left + wide, 0, left + wide - fade, 0], [0, top, 0, top + fade], [0, top + tall, 0, top + tall - fade]] as const) {
        const edge = ctx.createLinearGradient(x0, y0, x1, y1);
        edge.addColorStop(0, '#245468');
        edge.addColorStop(1, 'rgb(36 84 104 / 0)');
        ctx.fillStyle = edge;
        ctx.fillRect(x0 === x1 ? left : Math.min(x0, x1), y0 === y1 ? top : Math.min(y0, y1), x0 === x1 ? wide : fade, y0 === y1 ? tall : fade);
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgb(11 21 20 / 0.75)';
    const write = (lines: readonly string[], x: number, y: number, size: number, style: string) => {
      ctx.fillStyle = style;
      ctx.lineWidth = 4;
      lines.forEach((line, i) => {
        const at = y + (i - (lines.length - 1) / 2) * size * 1.08;
        ctx.strokeText(line, x, at);
        ctx.fillText(line, x, at);
      });
    };
    const serif = (size: number, italic = false) => { ctx.font = `${italic ? 'italic ' : ''}${size}px Marcellus, Georgia, serif`; };
    const near = scale >= CLOSER;
    const words = (word: Word) => t(this.lang, word).split(' ');
    // Waters in slanted blue letters, as in an atlas; the smaller seas only when one comes closer.
    serif(near ? 19 : 13, true);
    for (const o of OCEANS) write(words(o.word), ...at(...o.at), near ? 19 : 13, '#b9e0ea');
    if (scale > 0.13) {
      serif(near ? 15 : 11, true);
      for (const o of SEAS) write(words(o.word), ...at(...o.at), near ? 15 : 11, '#b9e0ea');
    }
    if (!near) {
      serif(17);
      for (const l of LANDS) write(words(l.word), ...at(...l.at), 17, l.to === this.chosen ? '#f4cf7c' : '#fff8e6');
    } else {
      const size = Math.round(Math.max(14, Math.min(24, 12 + scale * 20)));
      serif(size);
      for (const name of Object.keys(PLACES) as BiomeName[]) write(words(name), ...at(...(NAMES[name] ?? PLACES[name])), size, name === this.chosen ? '#f4cf7c' : '#fff8e6');
    }
    for (const m of this.marks) {
      if (m.kind === 'pin') continue;
      ctx.beginPath();
      ctx.arc(...at(m.x, m.z), 6.5, 0, 7);
      ctx.fillStyle = COLORS[m.kind];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#10201f';
      ctx.stroke();
    }
    if (this.pin) {
      // A drop standing on its tip.
      const [x, y] = at(this.pin.x, this.pin.z);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x - 4, y - 9, x - 10, y - 13, x - 10, y - 20);
      ctx.arc(x, y - 20, 10, Math.PI, 0);
      ctx.bezierCurveTo(x + 10, y - 13, x + 4, y - 9, x, y);
      ctx.fillStyle = COLORS.pin;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#10201f';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y - 20, 3.6, 0, 7);
      ctx.fillStyle = '#10201f';
      ctx.fill();
    }
    ctx.save();
    ctx.translate(...at(this.me.x, this.me.z));
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, 7);
    ctx.fillStyle = 'rgb(255 248 230 / 0.28)';
    ctx.fill();
    ctx.rotate(Math.PI - this.me.yaw);
    drawArrow(ctx, 200);
    ctx.restore();
  }
}
