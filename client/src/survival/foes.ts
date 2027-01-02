import {
  builtUp, FOE, FOES, WATER_Y, biomeAt, blowOf, crowd, foeHp, foeHurt, heightAt, hits, lavaAt, newBiome, sakuraWeight, spoils, type FoeId, type HeroId, type MoveId, type PlayerState,
} from '@reincarnate/shared';
import { Color, DoubleSide, Group, MeshLambertMaterial, Vector3 } from 'three';
import type { Battle } from '../combat/battle';
import type { Palette } from '../combat/spectacle';
import { patchMaterial } from '../world/uniforms';
import { puppet, type Puppet } from './foe-models';

const palette = (main: string, pale: string, petal: string): Palette => ({ main: new Color(main), pale: new Color(pale), petal: new Color(petal) });
const ASH = palette('#4b4642', '#8a8278', '#2e2a28');
const CHIP = palette('#b9ad8c', '#e6dcc0', '#7d725a');
const EMBER = palette('#8a3a24', '#ff9a4a', '#3b1b1c');
const ORB = palette('#5fc9b4', '#d9fff2', '#8fe6cf');
const LIFE = new Color('#d8503c');
const EYES: Record<FoeId, { y: number; z: number; x: number; c: Color }> = { imp: { y: 0.967, z: 0.16, x: 0.046, c: new Color('#ff8a2a') }, skeleton: { y: 1.628, z: 0.1, x: 0.036, c: new Color('#ffc05a') } };

const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** How far somebody notices the living. */
const SCENT = 46;
const LOST = 62;
const LIMIT = 6;

interface Foe {
  id: FoeId; body: Puppet; x: number; y: number; z: number; yaw: number; hp: number; max: number; hurt: number;
  /** Seconds into the blow; below 0 it waits for the next. */
  swing: number; struck: boolean; /** Seconds it still reels. */ reel: number; kx: number; kz: number;
  /** Seconds since it fell; -1 while it stands. */
  dead: number; /** Seconds since it rose. */ born: number; phase: number; go: number; veer: number; shown: number;
}
interface Drop { x: number; y: number; z: number; age: number }
export interface Prize { orb: number; bone: number; gold: number; exp: number }

/** The dead and the small demons that walk at night, for somebody who travels alone. */
export class Foes {
  readonly group = new Group();
  /** The player's weapon met something. */
  onLand: () => void = () => {};
  /** A foe's blow landed on the player. */
  onHit: (hurt: number) => void = () => {};
  /** One fell: what it leaves at once. The orb lies where it fell. */
  onFall: (prize: Prize) => void = () => {};
  /** The player walked over an orb. False when the bag is full. */
  onOrb: () => boolean = () => true;
  private list: Foe[] = [];
  private drops: Drop[] = [];
  private blows: { at: number; hero: HeroId; move: MoveId }[] = [];
  private next = 5;
  private falls = Math.floor(Math.random() * 1e6);
  private readonly material = patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { key: 'foe' });
  private readonly v = new Vector3();
  private readonly w = new Vector3();
  private readonly biome = newBiome();

  constructor(private readonly battle: Battle, private readonly blocked: (x: number, z: number) => boolean) {}

  set shadows(on: boolean) { this.cast = on; for (const f of this.list) f.body.mesh.castShadow = on; }
  private cast = true;
  get count(): number { return this.list.filter((f) => f.dead < 0).length; }

  clear(): void {
    for (const f of this.list) this.remove(f);
    this.list = [];
    this.blows = [];
  }
  private remove(f: Foe): void {
    f.body.mesh.removeFromParent();
    f.body.mesh.skeleton.dispose();
  }

  /** The hero begins a move. Whoever stands close is faced first. */
  answer(hero: HeroId, move: MoveId, p: PlayerState): void {
    const blow = blowOf(hero, move);
    if (!blow) return;
    let best: Foe | null = null;
    let score = blow.reach + 1.2;
    for (const f of this.list) {
      if (f.dead >= 0 || Math.abs(f.y - p.y) > 2.2) continue;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      const off = Math.abs(turn(Math.atan2(f.x - p.x, f.z - p.z) - p.yaw));
      if (d > 4 && off > 1) continue;
      const s = d + off * 1.2;
      if (s < score) [best, score] = [f, s];
    }
    if (best) p.yaw = Math.atan2(best.x - p.x, best.z - p.z);
    this.blows.push({ at: blow.at, hero, move });
  }

  /** `power`: how hard the player hits. `safe`: nothing may come near, or reach them. */
  update(dt: number, p: PlayerState, night: boolean, level: number, power: number, safe: boolean, playing: boolean): void {
    if (!playing) return;
    for (const b of this.blows) if ((b.at -= dt) <= 0) this.land(b.hero, b.move, p, power);
    this.blows = this.blows.filter((b) => b.at > 0);
    if (night && !safe) this.rise(dt, p, level);
    for (const f of this.list) this.move(f, dt, p, night, safe);
    this.list = this.list.filter((f) => {
      if (f.dead < 1.5 && Math.hypot(f.x - p.x, f.z - p.z) < LOST) return true;
      this.remove(f);
      return false;
    });
    this.drops = this.drops.filter((d) => {
      d.age += dt;
      if (d.age > 180) return false;
      if (d.age < 0.7 || Math.hypot(d.x - p.x, d.z - p.z) > 1.5 || Math.abs(d.y - p.y) > 2 || !this.onOrb()) return true;
      this.battle.show.burst(this.v.set(d.x, d.y + 0.7, d.z), ORB, 16, 1.3);
      return false;
    });
  }

  private rise(dt: number, p: PlayerState, level: number): void {
    this.next -= dt;
    if (this.next > 0 || p.mode === 'swim') return;
    const wild = biomeAt(p.x, p.z, this.biome);
    const many = crowd(level, wild.demon + wild.ice > 0.5);
    this.next = 1.2;
    if (this.count >= Math.min(LIMIT, many)) return;
    const a = Math.random() * Math.PI * 2;
    const r = 24 + Math.random() * 14;
    const [x, z] = [p.x + Math.sin(a) * r, p.z + Math.cos(a) * r];
    if (!this.firm(x, z, heightAt(x, z)) || this.blocked(x, z) || sakuraWeight(x, z) > 0) return;
    this.next = 9 + Math.random() * 12;
    this.raise(Math.random() < 0.55 ? 'imp' : 'skeleton', x, z, level);
  }

  /** Puts one into the world. */
  raise(id: FoeId, x: number, z: number, level: number): void {
    const body = puppet(id, this.material);
    body.mesh.castShadow = this.cast;
    body.mesh.receiveShadow = true;
    this.group.add(body.mesh);
    const max = foeHp(id, level);
    this.list.push({ id, body, x, y: heightAt(x, z), z, yaw: Math.random() * 6.28, hp: max, max, hurt: foeHurt(id, level), swing: -0.5, struck: false, reel: 0, kx: 0, kz: 0, dead: -1, born: 0, phase: Math.random() * 6, go: 0, veer: 0, shown: 0 });
    this.battle.show.burst(this.v.set(x, heightAt(x, z) + 0.3, z), ASH, 18, 1.2);
  }

  private firm(x: number, z: number, from: number): boolean {
    const y = heightAt(x, z);
    return y > WATER_Y + 0.1 && Math.abs(y - from) < 1.1 && lavaAt(x, z) < 0.3 && !builtUp(x, z);
  }

  private land(hero: HeroId, move: MoveId, p: PlayerState, power: number): void {
    const blow = blowOf(hero, move);
    if (!blow) return;
    let any = false;
    for (const f of this.list) {
      if (f.dead >= 0 || !hits(blow, p, f)) continue;
      any = true;
      f.hp -= blow.hurt * power * (0.9 + Math.random() * 0.2);
      f.shown = 5;
      f.reel = blow.hurt > 12 ? 0.55 : 0.28;
      if (f.swing > 0) f.swing = -0.5;
      const a = Math.atan2(f.x - p.x, f.z - p.z);
      const push = blow.hurt > 12 ? 5 : 2.4;
      [f.kx, f.kz] = [Math.sin(a) * push, Math.cos(a) * push];
      this.battle.show.burst(this.v.set(f.x, f.y + FOE[f.id].tall * 0.6, f.z), f.id === 'skeleton' ? CHIP : EMBER, 12, 2, this.w.set(f.kx, 1, f.kz).normalize());
      if (f.hp <= 0) this.fell(f);
    }
    if (any) this.onLand();
    if (any) this.battle.sound.effect('hit', 0.45, 0.9 + Math.random() * 0.2);
  }

  private fell(f: Foe): void {
    f.dead = 0;
    const got = spoils(f.id, this.falls++);
    if (f.id === 'skeleton') this.battle.sound.step('chop', 0.5, 1.5);
    if (got.orb) this.drops.push({ x: f.x, y: f.y, z: f.z, age: 0 });
    this.onFall({ ...got, exp: FOE[f.id].exp });
  }

  private move(f: Foe, dt: number, p: PlayerState, night: boolean, safe: boolean): void {
    const kind = FOE[f.id];
    f.born += dt;
    f.shown = Math.max(0, f.shown - dt);
    if (f.dead >= 0) {
      const before = f.dead;
      f.dead += dt;
      if (before < 1 && f.dead >= 1) this.battle.show.burst(this.v.set(f.x, f.y + 0.25, f.z), ASH, 26, 1.1);
      this.pose(f, dt, 0);
      return;
    }
    // Daylight turns them to ash.
    if (!night && f.born > 1) {
      f.dead = 0.9;
      return;
    }
    f.reel = Math.max(0, f.reel - dt);
    const [dx, dz] = [p.x - f.x, p.z - f.z];
    const d = Math.hypot(dx, dz);
    let speed = 0;
    let to = Math.atan2(dx, dz);
    if (f.swing > 0) {
      f.swing += dt;
      if (!f.struck && f.swing >= kind.windup) {
        f.struck = true;
        // Whoever stepped aside in time is not hit.
        if (!safe && d < kind.reach + 0.35 && Math.abs(turn(to - f.yaw)) < 0.8 && Math.abs(p.y - f.y) < 1.5) this.onHit(f.hurt * (0.85 + Math.random() * 0.3));
      }
      if (f.swing > kind.windup + 0.45) f.swing = -kind.rest * (0.8 + Math.random() * 0.5);
    } else {
      f.swing = Math.min(0, f.swing + dt);
      const hunts = d < SCENT && !safe && p.mode !== 'swim';
      if (hunts && d < kind.reach * 0.85) {
        if (f.swing === 0 && f.reel <= 0 && Math.abs(turn(to - f.yaw)) < 0.5) {
          f.swing = 0.001;
          f.struck = false;
        }
      } else if (hunts) speed = kind.speed * (d > 14 ? 0.55 : f.swing < -0.4 && d < 5 ? 0.35 : 1);
      else {
        // Nobody to follow: it wanders.
        to = f.phase + Math.sin(f.born * 0.23 + f.phase) * 2;
        speed = kind.speed * 0.25;
      }
    }
    if (f.reel > 0) speed = 0;
    for (const o of this.list) {
      const r = Math.hypot(f.x - o.x, f.z - o.z);
      if (o !== f && o.dead < 0 && r < 1.1 && r > 0.01) {
        f.kx += ((f.x - o.x) / r) * dt * 9;
        f.kz += ((f.z - o.z) / r) * dt * 9;
      }
    }
    f.yaw += turn(to + f.veer - f.yaw) * Math.min(1, dt * (f.swing > 0 ? 2.5 : 7));
    f.veer *= Math.exp(-dt * 0.8);
    const fade = Math.exp(-dt * 7);
    const [mx, mz] = [(Math.sin(f.yaw) * speed + f.kx) * dt, (Math.cos(f.yaw) * speed + f.kz) * dt];
    f.kx *= fade;
    f.kz *= fade;
    if (Math.abs(mx) + Math.abs(mz) > 1e-5) {
      const [x, z] = [f.x + mx, f.z + mz];
      const step = Math.hypot(mx, mz);
      if (this.slope(x, z, f.y, step) && !this.blocked(x, z)) [f.x, f.z] = [x, z];
      else if (Math.abs(f.veer) < 0.3) f.veer = Math.random() < 0.5 ? 1.5 : -1.5;
      else if (this.blocked(f.x, f.z)) [f.x, f.z] = [x, z];
    }
    f.y += (heightAt(f.x, f.z) - f.y) * Math.min(1, dt * 14);
    f.go += (speed - f.go) * Math.min(1, dt * 8);
    this.pose(f, dt, f.go);
  }
  private slope(x: number, z: number, y: number, step: number): boolean {
    const h = heightAt(x, z);
    return h > WATER_Y + 0.1 && Math.abs(h - y) < step * 1.2 + 0.35 && lavaAt(x, z) < 0.3;
  }

  /** Sets the joints for what it is doing. Turning about x by a negative angle brings a hanging limb forward. */
  private pose(f: Foe, dt: number, go: number): void {
    const { mesh, bones: b, home } = f.body;
    const kind = FOE[f.id];
    const small = f.id === 'imp';
    f.phase += dt * (1.6 + go * (small ? 2.3 : 2.35));
    const k = Math.min(1, go / kind.speed);
    const s = Math.sin(f.phase);
    const idle = Math.sin(f.born * 1.7 + kind.tall);
    const hop = small ? Math.abs(Math.sin(f.phase)) * 0.16 * k : Math.abs(s) * 0.03 * k;
    const swing = f.swing > 0 ? f.swing / kind.windup : 0;
    // Arm up slowly, down fast, and back.
    const up = swing > 0 ? (swing < 0.75 ? Math.sin((swing / 0.75) * (Math.PI / 2)) : Math.max(0, 1 - (swing - 0.75) / 0.2)) : 0;
    const down = swing > 0.75 ? Math.max(0, Math.min(1, (swing - 0.75) / 0.25) - Math.max(0, (swing - 1.25) / 0.8)) : 0;
    const reel = Math.min(1, f.reel * 4);
    for (const j of ['hips', 'chest', 'head', 'jaw', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR', 'wingL', 'wingR', 'tail'] as const) b[j].rotation.set(0, 0, 0);
    b.hips.position.copy(home.hips);
    b.hips.position.y += hop - (small ? 0.03 : 0.015) + idle * 0.006;
    b.chest.rotation.set((small ? 0.42 : 0.14) + k * 0.16 - reel * 0.5 - up * 0.22 + down * 0.5, s * 0.1 * k + up * 0.35 - down * 0.45, idle * 0.02);
    b.head.rotation.set((small ? -0.34 : -0.05) + reel * 0.35 - k * 0.1 - down * 0.25, -s * 0.08 * k, idle * 0.05 + (small ? 0 : 0.09));
    b.jaw.rotation.x = 0.08 + up * 0.45 + Math.max(0, idle) * 0.06;
    const stride = (small ? 0.75 : 0.5) * k;
    b.legL.rotation.x = -s * stride - (small ? 0.12 : 0.04);
    b.legR.rotation.x = s * stride - (small ? 0.12 : 0.04);
    b.shinL.rotation.x = 0.08 + Math.max(0, Math.cos(f.phase)) * 0.95 * k;
    b.shinR.rotation.x = 0.08 + Math.max(0, -Math.cos(f.phase)) * 0.95 * k;
    if (small) {
      // Both claws strike together.
      for (const [arm, fore, side] of [[b.armL, b.foreL, 1], [b.armR, b.foreR, -1]] as const) {
        arm.rotation.set(-0.55 - up * 1.7 - down * 1.1 + side * s * 0.45 * k, 0, side * (0.16 + up * 0.5));
        fore.rotation.x = -0.9 + down * 0.5 - up * 0.3;
      }
      const flap = Math.sin(f.born * (k > 0.3 || up > 0 ? 19 : 2.2)) * (k > 0.3 || up > 0 ? 0.4 : 0.07);
      b.wingL.rotation.set(0, 0.25 + flap * 0.5, flap);
      b.wingR.rotation.set(0, -0.25 - flap * 0.5, -flap);
      b.tail.rotation.set(0.1 + k * 0.35, Math.sin(f.born * 2.3) * 0.35, 0);
    } else {
      b.armL.rotation.set(-0.15 + s * 0.45 * k - up * 0.4, 0, 0.1);
      b.foreL.rotation.x = -0.35 - k * 0.2;
      b.armR.rotation.set(-0.22 - s * 0.2 * k - up * 2.35 - down * 1.15, 0, -0.1 - up * 0.2 + down * 0.35);
      // The wrist keeps the blade off the ground.
      b.foreR.rotation.x = -0.35 - up * 0.55 + down * 0.2;
    }
    let sink = 0;
    if (f.dead >= 0) {
      const t = Math.min(1, f.dead / 0.55);
      const q = t * t;
      b.hips.rotation.x = -q * 1.45;
      b.hips.position.y = home.hips.y + (0.13 - home.hips.y) * q;
      b.legL.rotation.x = -q * 0.3;
      b.legR.rotation.x = q * 0.15;
      b.shinL.rotation.x = q * 0.5;
      b.armL.rotation.z = q * 1.1;
      b.armR.rotation.z = -q * 1.3;
      b.head.rotation.z = q * 0.6;
      sink = Math.max(0, f.dead - 0.9) * 0.7;
    }
    const rise = Math.min(1, f.born / 1.1);
    mesh.position.set(f.x, f.y - sink - (1 - rise) ** 2 * kind.tall, f.z);
    mesh.rotation.y = f.yaw;
  }

  /** Eyes in the dark, orbs on the ground, and how much is left of whoever was hit. Call while the spectacle is being drawn. */
  glow(right: Vector3, time: number): void {
    const { show } = this.battle;
    for (const f of this.list) {
      const rise = Math.min(1, f.born / 1.1);
      if (f.dead >= 0 || rise < 1) continue;
      const e = EYES[f.id];
      // Seen only from the front.
      for (const s of [-1, 1]) {
        f.body.bones.head.localToWorld(this.v.set(s * e.x, e.y - (f.id === 'imp' ? 0.84 : 1.47), e.z - (f.id === 'imp' ? 0.05 : 0) + 0.02));
        show.orb(this.v, 0.075, e.c, 0.55);
      }
      if (f.shown <= 0) continue;
      const y = f.y + FOE[f.id].tall + 0.28;
      const half = 0.42;
      const left = Math.max(0, f.hp / f.max);
      const a = Math.min(1, f.shown);
      show.beam(this.v.set(f.x, y, f.z).addScaledVector(right, -half), this.w.set(f.x, y, f.z).addScaledVector(right, half * (left * 2 - 1)), 0.05, LIFE, a);
    }
    for (const d of this.drops) {
      const y = d.y + 0.55 + Math.sin(time * 2.1 + d.x) * 0.08;
      show.orb(this.v.set(d.x, y, d.z), 0.62, ORB.main, 0.5);
      show.orb(this.v, 0.24, ORB.pale, 1);
    }
  }
}
export { FOES };
