import {
  BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3,
  type BufferGeometry, type PerspectiveCamera,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from '../world/uniforms';
import { Glow } from './glow';

export interface Palette { main: Color; pale: Color; petal: Color }
/** Length of the blade from the guard to the tip, metres. */
export const BLADE = 0.86;
const BLADES = 14;

interface Effect { age: number; life: number; draw(k: number, dt: number): void }
interface Spark { p: Vector3; v: Vector3; c: Color; size: number; age: number; life: number; fall: number }

const UP = new Vector3(0, 1, 0);
const spread = (k: number) => (Math.random() - 0.5) * 2 * k;

/** A straight double-edged jian: slim blade, gilded guard, wrapped grip, tassel. The grip is at the origin, the blade runs along +y. */
function jian(): BufferGeometry {
  const paint = (g: BufferGeometry, c: string) => {
    const flat = g.index ? g.toNonIndexed() : g;
    const color = new Color(c);
    const a = new Float32Array(flat.getAttribute('position').count * 3);
    for (let i = 0; i < a.length; i += 3) color.toArray(a, i);
    flat.setAttribute('color', new BufferAttribute(a, 3));
    flat.deleteAttribute('uv');
    return flat;
  };
  const blade = new CylinderGeometry(0.014, 0.021, BLADE, 4, 1).scale(1, 1, 0.3).translate(0, 0.1 + BLADE / 2, 0);
  const tip = new ConeGeometry(0.014, 0.07, 4).scale(1, 1, 0.3).translate(0, 0.135 + BLADE, 0);
  return mergeGeometries([
    paint(blade, '#dfe8ff'), paint(tip, '#ffffff'),
    paint(new BoxGeometry(0.13, 0.026, 0.034).translate(0, 0.088, 0), '#d8a94a'), paint(new SphereGeometry(0.02, 8, 6).translate(0, 0.088, 0.016), '#8a63ff'),
    paint(new CylinderGeometry(0.0125, 0.0125, 0.16, 8).translate(0, 0, 0), '#2b2352'), paint(new SphereGeometry(0.02, 8, 6).translate(0, -0.088, 0), '#d8a94a'),
    paint(new ConeGeometry(0.017, 0.16, 6).translate(0, -0.185, 0), '#7d5be0'),
  ])!;
}

/** Everything bright that fights leave in the air. One instance serves every fighter of a scene. */
export class Spectacle {
  readonly group = new Group();
  /** Less of everything on weak devices: 0..1. */
  plenty = 1;
  /** Height of the ground, where there is any. */
  ground: ((x: number, z: number) => number) | null = null;
  private readonly glow = new Glow();
  private readonly effects: Effect[] = [];
  private readonly sparks: Spark[] = [];
  private readonly steel = patchMaterial(new MeshLambertMaterial({ vertexColors: true, emissive: '#5b6fc4', emissiveIntensity: 0.55 }), { key: 'character' });
  private readonly sword = jian();
  private blades: InstancedMesh | null = null;
  private readonly eye = new Vector3();

  constructor() {
    this.group.add(this.glow.mesh);
  }

  /** A sword for somebody's hand. */
  forge(): Mesh {
    const m = new Mesh(this.sword, this.steel);
    m.castShadow = true;
    m.frustumCulled = false;
    return m;
  }

  get busy(): boolean { return this.effects.length + this.sparks.length > 0; }

  private add(life: number, draw: Effect['draw']): void {
    if (this.effects.length < 60) this.effects.push({ age: 0, life, draw });
  }

  /** Draws a trail of points each frame until it is let go and has faded; the newest sample is last. */
  ribbon(samples: readonly { a: Vector3; b: Vector3; age: number; power: number }[], c: Palette, keep: number): void {
    for (let i = 1; i < samples.length; i++) {
      const [s, t] = [samples[i - 1]!, samples[i]!];
      const fade = (x: typeof s) => Math.max(0, 1 - x.age / keep) ** 1.5 * x.power;
      if (fade(t) <= 0.004) continue;
      // The tip of the blade cuts brightest; the light thins out towards the hilt.
      this.glow.strip(s.b, s.a, t.b, t.a, 0.12, 1, c.main, fade(s), fade(t));
    }
  }

  beam(a: Vector3, b: Vector3, width: number, c: Color, fadeA = 1, fadeB = fadeA): void {
    this.glow.beam(a, b, width, c, fadeA, fadeB, this.eye);
  }
  orb(p: Vector3, size: number, c: Color, alpha = 1): void { this.glow.spark(p, size, c, alpha); }

  burst(at: Vector3, c: Palette, count: number, speed: number, dir?: Vector3): void {
    const n = Math.round(count * this.plenty);
    for (let i = 0; i < n && this.sparks.length < 420; i++) {
      const v = new Vector3(spread(1), spread(1) + 0.35, spread(1)).normalize().multiplyScalar(speed * (0.25 + Math.random()));
      if (dir) v.addScaledVector(dir, speed * (0.4 + Math.random()));
      const petal = i % 3 === 0;
      this.sparks.push({ p: at.clone(), v, c: petal ? c.petal : i % 2 ? c.main : c.pale, size: petal ? 0.035 : 0.016 + Math.random() * 0.03, age: 0, life: petal ? 0.9 + Math.random() : 0.25 + Math.random() * 0.45, fall: petal ? 0.9 : 3 });
    }
  }

  /** Which way the ground faces within `r` of a spot, and a height that clears it. */
  private slope(at: Vector3, r: number): { up: Vector3; y: number } {
    const g = this.ground;
    if (!g) return { up: UP.clone(), y: at.y };
    const k = r * 0.8;
    const [e, w, s, n] = [g(at.x + k, at.z), g(at.x - k, at.z), g(at.x, at.z + k), g(at.x, at.z - k)];
    // On steps and cliffs the light stays nearly level.
    const lean = (d: number) => Math.max(-0.5, Math.min(0.5, d / (2 * k)));
    return { up: new Vector3(-lean(e - w), 1, -lean(s - n)).normalize(), y: Math.max(at.y, Math.min(at.y + 0.3, (e + w + s + n) / 4)) };
  }

  /** A wave of light spreading over the ground. */
  ring(at: Vector3, c: Palette, size: number, life = 0.55): void {
    const { up, y } = this.slope(at, size);
    const centre = new Vector3(at.x, y + 0.06, at.z);
    const turn = new Quaternion().setFromUnitVectors(UP, up);
    const put = (out: Vector3, d: number, t: number) => out.set(Math.cos(t) * d, 0, Math.sin(t) * d).applyQuaternion(turn).add(centre);
    const [a0, a1, b0, b1] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    this.add(life, (k) => {
      const out = 1 - (1 - k) ** 3;
      const r = size * out;
      const wide = size * 0.42 * (1 - k) + 0.05;
      const N = 36;
      for (let i = 0; i < N; i++) {
        const [t, u] = [(i / N) * Math.PI * 2, ((i + 1) / N) * Math.PI * 2];
        const inner = Math.max(0, r - wide);
        this.glow.strip(put(a0, r, t), put(a1, inner, t), put(b0, r, u), put(b1, inner, u), 0.15, 1, c.main, (1 - k) ** 1.5, (1 - k) ** 1.5);
      }
    });
  }

  /** Sword qi: a crescent that leaves the blade and flies on. `roll` tilts it, 0 is level, in radians. */
  arc(at: Vector3, yaw: number, roll: number, c: Palette, size = 1.25, reach = 6): void {
    const turn = new Quaternion().setFromAxisAngle(UP, yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll));
    const ahead = new Vector3(0, 0, 1).applyAxisAngle(UP, yaw);
    const [a0, a1, b0, b1, mid] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const edge = (out: Vector3, t: number, r: number) => out.set(Math.sin(t) * r, 0, Math.cos(t) * r - size * 0.55).applyQuaternion(turn).add(mid);
    this.add(0.5, (k) => {
      mid.copy(at).addScaledVector(ahead, 0.25 + reach * (1 - (1 - k) ** 2));
      const grow = size * (0.75 + k * 0.7);
      const N = 20;
      const wide = (t: number) => grow * 0.42 * Math.cos((t / 1.35) * (Math.PI / 2)) ** 0.8;
      for (let i = 0; i < N; i++) {
        const [t, u] = [-1.35 + (2.7 * i) / N, -1.35 + (2.7 * (i + 1)) / N];
        edge(a0, t, grow);
        edge(a1, t, grow - wide(t));
        edge(b0, u, grow);
        edge(b1, u, grow - wide(u));
        const fade = Math.min(1, (1 - k) * 1.8) * Math.min(1, k * 12);
        this.glow.strip(a0, a1, b0, b1, 0.08, 1, c.main, fade, fade);
      }
      if (Math.random() < 0.5 * this.plenty) this.burst(edge(a0, spread(1.2), grow), c, 1, 0.8);
    });
  }

  /** A spirit arrow. `bend` lets it swing out to the side before it turns towards the target. */
  arrow(from: Vector3, dir: Vector3, c: Palette, big = 1, bend?: Vector3, wait = 0, onHit?: (at: Vector3) => void): void {
    const reach = 11;
    const end = from.clone().addScaledVector(dir, reach);
    const mid = from.clone().addScaledVector(dir, reach * 0.35);
    if (bend) mid.add(bend);
    const at = (t: number, out: Vector3) => out.copy(from).multiplyScalar((1 - t) ** 2).addScaledVector(mid, 2 * t * (1 - t)).addScaledVector(end, t * t);
    const [p, q] = [new Vector3(), new Vector3()];
    const fly = 0.42;
    let hit = false;
    this.add(wait + fly + 0.35, (k) => {
      const now = (k * (wait + fly + 0.35) - wait) / fly;
      if (now < 0) {
        this.glow.spark(from, 0.07 * big, c.pale, 0.9);
        return;
      }
      const fade = now > 1 ? Math.max(0, 1 - (now - 1) * 1.2) : 1;
      const N = 12;
      for (let i = 0; i < N; i++) {
        const t0 = now - ((i + 1) / N) * 0.55;
        const t1 = now - (i / N) * 0.55;
        if (t1 <= 0 || t0 >= 1) continue;
        at(Math.max(0, t0), p);
        at(Math.min(1, t1), q);
        const f = (1 - i / N) ** 2 * fade;
        this.beam(p, q, 0.055 * big, c.main, f * (1 - 1 / N), f);
      }
      if (now < 1) {
        at(now, p);
        this.glow.spark(p, 0.16 * big, c.pale, 1);
        if (Math.random() < 0.6 * this.plenty) this.burst(p, c, 1, 0.7);
      } else if (!hit) {
        hit = true;
        this.burst(end, c, 14 * big, 2.6);
        onHit?.(end);
      }
    });
  }

  /** A seal lying on the ground. */
  floorSeal(at: Vector3, c: Palette, size: number, life: number): void {
    const { up, y } = this.slope(at, size);
    const p = new Vector3(at.x, y + 0.07, at.z);
    this.seal(() => p, up, c, size, life);
  }

  /** A seal of light: rings, a turning star and the eight trigrams. `facing` is its axis. */
  seal(at: () => Vector3, facing: Vector3, c: Palette, size: number, life: number): void {
    const turn = new Quaternion().setFromUnitVectors(UP, facing.clone().normalize());
    const [a0, a1, b0, b1, mid] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const put = (out: Vector3, r: number, t: number) => out.set(Math.cos(t) * r, 0, Math.sin(t) * r).applyQuaternion(turn).add(mid);
    const line = (r0: number, t0: number, r1: number, t1: number, w: number, c2: Color, f: number) => this.beam(put(a0, r0, t0), put(b0, r1, t1), w, c2, f);
    this.add(life, (k) => {
      mid.copy(at());
      const open = Math.min(1, k * 5);
      const f = Math.min(1, (1 - k) * 5) * open;
      const s = size * (1 - (1 - open) ** 3);
      const spin = k * life * 0.9;
      for (const [r, w] of [[1, 0.07], [0.8, 0.035], [0.42, 0.035]] as const) {
        for (let i = 0; i < 40; i++) {
          const [t, u] = [(i / 40) * Math.PI * 2, ((i + 1) / 40) * Math.PI * 2];
          // Lit from the middle of the line outwards on both sides.
          for (const side of [1, -1]) this.glow.strip(put(a0, r * s, t), put(a1, (r + w * side) * s, t), put(b0, r * s, u), put(b1, (r + w * side) * s, u), 0.1, 1, c.main, f, f);
        }
      }
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2 + spin;
        line(0.8 * s, -t, 0.8 * s, -t - (Math.PI * 3) / 4, 0.012 * size, c.pale, f * 0.7);
        // Three bars each; broken or whole spells the trigram.
        for (let bar = 0; bar < 3; bar++) {
          const r = (0.85 + bar * 0.045) * s;
          const half = 0.1;
          if ((i >> bar) & 1) line(r, t - half, r, t + half, 0.014 * size, c.pale, f);
          else {
            line(r, t - half, r, t - 0.025, 0.014 * size, c.pale, f);
            line(r, t + 0.025, r, t + half, 0.014 * size, c.pale, f);
          }
        }
      }
    });
  }

  /** Flowers of light springing up, the nearest first; each opens, glows and lets its petals go. */
  bloom(at: Vector3, c: Palette, size: number, life: number): void {
    const count = Math.round((5 + size * 5) * (0.4 + 0.6 * this.plenty));
    const flowers = Array.from({ length: count }, (_, i) => {
      // The golden angle spreads them evenly.
      const r = size * Math.sqrt((i + 0.6) / count);
      const t = i * 2.39996;
      const [x, z] = [at.x + Math.cos(t) * r, at.z + Math.sin(t) * r];
      const y = this.ground ? Math.max(at.y - 0.8, Math.min(at.y + 0.8, this.ground(x, z))) : at.y;
      return { foot: new Vector3(x, y, z), tall: 0.16 + Math.random() * 0.24, wide: 0.07 + Math.random() * 0.06, turn: Math.random() * 6.3, start: (r / size) * 0.3, color: i % 3 === 0 ? c.petal : i % 3 === 1 ? c.pale : c.main, gone: false };
    });
    const [head, tip] = [new Vector3(), new Vector3()];
    this.add(life, (k) => {
      for (const f of flowers) {
        const own = (k - f.start) / (1 - 0.3);
        if (own <= 0) continue;
        const open = 1 - (1 - Math.min(1, own * 3.2)) ** 3;
        const fade = Math.min(1, (1 - own) * 2.6);
        if (fade <= 0) continue;
        head.copy(f.foot);
        head.y += f.tall * open;
        this.beam(f.foot, head, 0.014, c.main, 0.15 * fade, 0.6 * fade);
        for (let p = 0; p < 5; p++) {
          const t = f.turn + (p / 5) * Math.PI * 2 + own * 0.6;
          tip.set(Math.cos(t) * f.wide * open, f.wide * (1.3 - open * 0.7), Math.sin(t) * f.wide * open).add(head);
          this.beam(head, tip, f.wide * 0.34, f.color, 0.25 * fade, 0.8 * fade);
        }
        this.glow.spark(head, f.wide * 0.45, c.pale, fade * 0.6);
        if (!f.gone && own > 0.55) {
          f.gone = true;
          this.burst(head, c, 3, 0.9);
        }
      }
    });
  }

  /** Ten thousand swords, or as many as a phone can take: they gather behind the fighter, then fly. */
  swarm(at: () => Vector3, yaw: number, c: Palette, gather: number, onLaunch: (i: number) => void): void {
    const count = Math.max(7, Math.round(BLADES * this.plenty));
    if (!this.blades) {
      this.blades = new InstancedMesh(this.sword, this.steel, BLADES);
      this.blades.frustumCulled = false;
      this.group.add(this.blades);
    }
    const mesh = this.blades;
    mesh.count = count;
    const ahead = new Vector3(0, 0, 1).applyAxisAngle(UP, yaw);
    const side = new Vector3(1, 0, 0).applyAxisAngle(UP, yaw);
    const m = new Matrix4();
    const q = new Quaternion();
    const toward = new Quaternion().setFromUnitVectors(UP, ahead.clone().addScaledVector(UP, -0.1).normalize());
    const [p, size, tail] = [new Vector3(), new Vector3(), new Vector3()];
    const life = gather + count * 0.055 + 0.6;
    const gone = new Array<boolean>(count).fill(false);
    const from: Vector3[] = [];
    this.add(life, (k) => {
      const t = k * life;
      for (let i = 0; i < count; i++) {
        const fan = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
        const born = Math.min(1, Math.max(0, (t - i * 0.03) / 0.35));
        const go = (t - gather - Math.abs(i - (count - 1) / 2) * 0.055 - (i % 2) * 0.03) / 0.42;
        const rest = 1 - (1 - born) ** 3;
        if (go < 0) {
          p.copy(at()).addScaledVector(side, Math.sin(fan * 1.5) * 1.5 * rest).addScaledVector(UP, 0.75 + Math.cos(fan * 1.5) * 1.15 + Math.sin(t * 3 + i) * 0.04).addScaledVector(ahead, -0.55);
          q.setFromAxisAngle(ahead, -fan * 1.35).slerp(toward, Math.min(1, Math.max(0, (t - gather + 0.35) / 0.3)));
          from[i] = p.clone();
          this.glow.spark(p, 0.2 * (1 - born) + 0.05, c.pale, 0.5 + (1 - born) * 0.5);
        } else {
          if (!gone[i]) {
            gone[i] = true;
            onLaunch(i);
          }
          const g = go * go * (0.6 + 0.4 * go);
          const a = from[i] ?? p;
          p.copy(a).addScaledVector(ahead, g * 11).addScaledVector(side, -fan * 1.1 * Math.min(1, go)).addScaledVector(UP, -(a.y - at().y - 0.5) * Math.min(1, go) * 0.85);
          q.copy(toward);
          tail.copy(p).addScaledVector(ahead, -1.7 * Math.min(1, go * 2));
          if (go < 1.35) this.beam(tail, p, 0.09, c.main, 0, Math.min(1, 1.35 - go));
          if (go >= 1 && go - 1 < 0.12 && Math.random() < 0.8) this.burst(p, c, 5, 2.4);
        }
        const visible = go < 1 ? rest : 0;
        mesh.setMatrixAt(i, m.compose(p, q, size.setScalar(Math.max(visible, 1e-4))));
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = k < 1;
    });
  }

  /** Call `before` first, then let fighters draw, then `after`. */
  before(dt: number, cam: PerspectiveCamera): void {
    cam.getWorldPosition(this.eye);
    this.glow.begin(cam);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]!;
      e.age += dt;
      e.draw(Math.min(1, e.age / e.life), dt);
      if (e.age >= e.life) this.effects.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks[i] = this.sparks.at(-1)!;
        this.sparks.pop();
        continue;
      }
      s.v.multiplyScalar(Math.exp(-dt * 2.6)).y -= s.fall * dt;
      s.p.addScaledVector(s.v, dt);
      this.glow.spark(s.p, s.size, s.c, Math.min(1, (1 - s.age / s.life) * 2));
    }
  }
  after(): void { this.glow.end(); }

  dispose(): void {
    this.glow.dispose();
    this.blades?.dispose();
    this.sword.dispose();
    this.steel.dispose();
    this.group.removeFromParent();
  }
}
