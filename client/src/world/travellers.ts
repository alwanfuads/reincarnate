import { walkLift } from './walk';
import { MODES, actOf, isHeroId, type HeroId } from '@reincarnate/shared';
import type { WorldState } from '@reincarnate/shared/state';
import {
  CanvasTexture, Frustum, Group, Matrix4, Sphere, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, type PerspectiveCamera,
} from 'three';
import type { QualityPreset } from '../core/quality';
import { heroInfo } from '../heroes';
import { ServerClock, Track, type Sample } from '../net/track';
import { loudness, type Battle } from '../combat/battle';
import { Fighter } from '../combat/fighter';
import { Character, type Motion } from './character';

/** Others are shown this far in the past, which hides uneven arrival times. */
const DELAY_MS = 120;
const NAME_REACH = 55;
const SHADOW_REACH = 22;
const CLOSE = 16;

interface Other {
  name: string;
  duel: boolean;
  track: Track;
  motion: Motion;
  hero: Character | null;
  label: Sprite;
  distance: number;
  /** Time since the last pose, for players that are updated less often. */
  owed: number;
  gone: boolean;
  kind: HeroId;
  act: number;
  /** Learns to fight on their first move. */
  fighter: Fighter | null;
}

/** Everybody else in the shared world. */
export class Travellers {
  readonly group = new Group();
  onJoin: (name: string) => void = () => {};
  onLeave: (name: string) => void = () => {};
  private readonly others = new Map<string, Other>();
  private readonly clock = new ServerClock();
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly sphere = new Sphere(new Vector3(), 1.6);
  private order: Other[] = [];
  private limit = 10;
  private frame = 0;
  private fresh = true;

  constructor(private readonly battle: Battle) {}

  get count(): number { return this.others.size; }

  applyQuality(q: QualityPreset): void {
    this.limit = q.crowd;
  }

  receive(state: WorldState, self: string): void {
    this.clock.note(state.now, performance.now());
    for (const [id, p] of state.players) {
      if (id === self) continue;
      const s: Sample = { t: state.now, x: p.x, y: p.y, z: p.z, yaw: p.yaw, mode: MODES[p.mode] ?? 'ground', lean: p.lean };
      const have = this.others.get(id);
      if (have) {
        have.track.push(s);
        if (p.duel !== have.duel) {
          have.duel = p.duel;
          dropLabel(have.label);
          this.group.add(have.label = nameplate(p.name, p.duel));
        }
        have.label.material.opacity = p.here ? 1 : 0.4;
        if (p.act !== have.act) this.perform(have, have.act = p.act);
      } else {
        this.add(id, p.name, p.hero, s, p.act, p.duel);
        // Those who were already here are not news.
        if (!this.fresh) this.onJoin(p.name);
      }
    }
    for (const [id, o] of this.others) {
      if (state.players.has(id)) continue;
      this.remove(id, o);
      this.onLeave(o.name);
    }
    this.fresh = false;
  }

  clear(): void {
    for (const [id, o] of this.others) this.remove(id, o);
    this.clock.reset();
    this.fresh = true;
  }

  private add(id: string, name: string, hero: string, first: Sample, act: number, duel: boolean): void {
    const info = heroInfo(isHeroId(hero) ? hero : 'swordswoman');
    const o: Other = { name, duel, track: new Track(first), motion: { vx: 0, vy: 0, vz: 0, mode: 'ground', ny: 0 }, hero: null, label: nameplate(name, duel), distance: 0, owed: 0, gone: false, kind: info.id, act, fighter: null };
    this.others.set(id, o);
    this.order = [...this.others.values()];
    this.group.add(o.label);
    Character.load(`${import.meta.env.BASE_URL}models/${info.id}.glb`, info.umbrella).then((c) => {
      if (o.gone) {
        c.dispose();
        return;
      }
      o.hero = c;
      this.group.add(c.root);
    }, (e: unknown) => console.warn('Could not show a player', e));
  }

  private perform(o: Other, act: number): void {
    const move = actOf(act);
    // Far away or out of sight, a fight is not worth its cost.
    if (!move || !o.hero || o.distance > 60) return;
    if (o.fighter) {
      o.fighter.play(move);
      return;
    }
    Fighter.load(import.meta.env.BASE_URL, o.kind, o.hero, this.battle.show, this.battle.sound).then((f) => {
      if (o.gone || o.fighter) return;
      f.modest = true;
      o.fighter = f;
      if (o.act === act) f.play(move);
    }, (e: unknown) => console.warn('Could not load the moves of a player', e));
  }

  private remove(id: string, o: Other): void {
    o.gone = true;
    o.hero?.dispose();
    dropLabel(o.label);
    this.others.delete(id);
    this.order = [...this.others.values()];
  }

  /** Where everybody is, for the small map. */
  *spots(): Iterable<{ x: number; z: number; duel: boolean }> {
    for (const { track: { now }, duel } of this.order) yield { x: now.x, z: now.z, duel };
  }

  update(cam: PerspectiveCamera, dt: number): void {
    if (this.others.size === 0) return;
    const t = this.clock.at(performance.now()) - DELAY_MS;
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const o of this.order) {
      o.track.read(t);
      o.distance = Math.hypot(o.track.now.x - cam.position.x, o.track.now.y - cam.position.y, o.track.now.z - cam.position.z);
    }
    // The nearest ones matter most when there are more than the device can show.
    this.order.sort((a, b) => a.distance - b.distance);
    this.frame++;
    this.order.forEach((o, i) => {
      const { now } = o.track;
      this.sphere.center.set(now.x, now.y + 0.9, now.z);
      const shown = i < this.limit && o.distance < cam.far * 0.25 && this.frustum.intersectsSphere(this.sphere);
      o.label.visible = shown && o.distance < NAME_REACH;
      if (o.label.visible) {
        hang(o.label, now.x, now.y, now.z, o.distance);
      }
      if (!o.hero) return;
      o.hero.root.visible = shown;
      o.owed += dt;
      if (!shown) return;
      const every = o.distance < 25 ? 1 : o.distance < 60 ? 2 : 4;
      if ((this.frame + i) % every !== 0) {
        // The pose can wait a frame, the position cannot.
        o.hero.root.position.set(now.x, now.y, now.z);
        return;
      }
      const near = o.distance < CLOSE;
      o.hero.setDetail(near ? 'lite' : 'far');
      o.hero.setShadow(o.distance < SHADOW_REACH);
      const m = o.motion;
      m.vx = now.vx;
      m.vy = now.vy;
      m.vz = now.vz;
      m.mode = now.mode;
      m.ny = now.lean;
      o.hero.update(m, now.x, now.y + (near && now.mode === 'ground' ? walkLift(now.x, now.y, now.z) : 0), now.z, now.yaw, Math.min(o.owed, 0.1), true, near);
      const f = o.fighter;
      if (f) {
        // Whoever walks on has finished.
        if (f.move && (now.mode !== 'ground' ? now.mode !== 'air' : !f.busy && Math.hypot(now.vx, now.vz) > 0.8)) f.stop();
        f.gain = f.move ? loudness(o.hero.root.position, cam) : 0;
        f.update(Math.min(o.owed, 0.1));
      }
      o.owed = 0;
    });
  }
}

/** Puts a name above a head. It grows with distance, so it stays readable without becoming huge nearby. */
export function hang(s: Sprite, x: number, y: number, z: number, distance: number): void {
  s.position.set(x, y + 2.05, z);
  const h = 0.2 + distance * 0.011;
  s.scale.set(h * s.userData.aspect, h, 1);
}
export function dropLabel(s: Sprite): void {
  s.removeFromParent();
  s.material.map?.dispose();
  s.material.dispose();
}
/** Red for whoever may be fought. */
export function nameplate(name: string, duel: boolean): Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = '600 40px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.font = font;
  c.width = Math.ceil(ctx.measureText(name).width) + 36;
  c.height = 64;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(11, 21, 20, 0.75)';
  ctx.strokeText(name, c.width / 2, 34);
  ctx.fillStyle = duel ? '#ff4b3e' : '#fff3d0';
  ctx.fillText(name, c.width / 2, 34);
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const s = new Sprite(new SpriteMaterial({ map, depthWrite: false, toneMapped: false }));
  s.userData.aspect = c.width / c.height;
  s.renderOrder = 10;
  return s;
}
