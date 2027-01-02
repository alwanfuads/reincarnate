import { PLACES, WORLD_RADIUS, type BiomeName } from '@reincarnate/shared';
import { t, type Lang } from './i18n';
import { COLORS, drawArrow, type Mark } from './minimap';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
/** Metres from the middle to the edge of client/public/map.webp, painted by tools/world-map.ts. */
const WORLD = 1728;
/** CSS pixels per metre when closest. */
const NEAR = 1.8;
/** Fingers wander a little even when they only tap. */
const TAP = 9;
/** Where a name stands, if not at the place where travellers arrive. */
const NAMES: Partial<Record<BiomeName, readonly [number, number]>> = { valley: [-150, 200], river: [940, -820], sakura: [620, -470], lake: [0, 720], snow: [-260, -1000] };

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
      const again = this.pin && Math.hypot(this.pin.x - x, this.pin.z - z) * this.scale < 26;
      this.pin = again || Math.hypot(x, z) > WORLD_RADIUS ? null : { x, z };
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
    [this.x, this.z] = [0, 0];
    if (!this.image) {
      this.image = new Image();
      this.image.onload = () => this.draw();
      this.image.src = 'map.webp';
    }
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

  /** The scale at which the whole world is in sight. */
  private get far(): number { return Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / (WORLD_RADIUS * 2.04); }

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
    const [x, z] = this.scale ? this.place(px, py) : [0, 0];
    this.scale = Math.max(this.far, Math.min(NEAR, this.scale * by));
    const [nx, nz] = this.place(px, py);
    this.look(this.x + x - nx, this.z + z - nz);
  }

  private look(x: number, z: number): void {
    const room = (size: number) => Math.max(0, WORLD_RADIUS * 1.02 - size / 2 / this.scale);
    const [w, h] = [room(this.canvas.clientWidth), room(this.canvas.clientHeight)];
    this.x = Math.max(-w, Math.min(w, x));
    this.z = Math.max(-h, Math.min(h, z));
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
    const [mx, my] = at(0, 0);
    const r = WORLD_RADIUS * scale;
    if (this.image?.complete && this.image.naturalWidth) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, 7);
      ctx.clip();
      ctx.imageSmoothingQuality = 'high';
      const side = WORLD * 2 * scale;
      ctx.drawImage(this.image, mx - side / 2, my - side / 2, side, side);
      // The land ends in mist.
      const mist = ctx.createRadialGradient(mx, my, r * 0.86, mx, my, r);
      mist.addColorStop(0, 'rgb(11 21 20 / 0)');
      mist.addColorStop(1, 'rgb(11 21 20 / 0.85)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, 7);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgb(236 217 166 / 0.85)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const size = Math.round(Math.max(13, Math.min(24, 10 + scale * 22)));
    ctx.font = `${size}px Marcellus, Georgia, serif`;
    for (const name of Object.keys(PLACES) as BiomeName[]) {
      const [x, y] = at(...(NAMES[name] ?? PLACES[name]));
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgb(11 21 20 / 0.75)';
      ctx.fillStyle = '#fff8e6';
      const words = t(this.lang, name).split(' ');
      words.forEach((word, i) => {
        const line = y + (i - (words.length - 1) / 2) * size * 1.08;
        ctx.strokeText(word, x, line);
        ctx.fillText(word, x, line);
      });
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
