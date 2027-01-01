import type { HeroId, MoveId } from '@reincarnate/shared';
import { MathUtils, Matrix4, Quaternion, Vector3, type AnimationClip, type Bone, type Mesh, type Object3D, type SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Character } from '../world/character';
import { MOVES, type Happening, type Move } from './moves';
import type { Cue, Sound } from './sound';
import { tint } from './glow';
import { BLADE, type Palette, type Spectacle } from './spectacle';

export const PALETTE: Record<HeroId, Palette> = {
  swordswoman: { main: tint('#5f7dff'), pale: tint('#d9d4ff'), petal: tint('#b48cff') },
  swordsman: { main: tint('#e8283c'), pale: tint('#ffe2e0'), petal: tint('#ff6a7c') },
  archer: { main: tint('#ff5a2a'), pale: tint('#ffe0a0'), petal: tint('#ff8fa8') },
  wanderer: { main: tint('#2fb944'), pale: tint('#e6f78a'), petal: tint('#ffb02e') },
  priestess: { main: tint('#7c6bff'), pale: tint('#eaf0ff'), petal: tint('#bcd0ff') },
};

const library = new Map<string, Promise<Map<string, AnimationClip>>>();
/** The clips of a hero's moves, loaded once. `base` is the folder that holds `moves/`. */
function loadClips(base: string, hero: HeroId): Promise<Map<string, AnimationClip>> {
  const url = `${base}moves/${hero}.glb`;
  const have = library.get(url);
  if (have) return have;
  const clips = new GLTFLoader().loadAsync(url).then((g) => new Map(g.animations.map((c) => [c.name, c])));
  library.set(url, clips);
  clips.catch(() => library.delete(url));
  return clips;
}

/** Neutral direction of the right and left forearm, which the skeleton's hands are built around. */
const ALONG = { R: new Vector3(-Math.sin((40 * Math.PI) / 180), -Math.cos((40 * Math.PI) / 180), 0), L: new Vector3(Math.sin((40 * Math.PI) / 180), -Math.cos((40 * Math.PI) / 180), 0) };
/** How a sword lies in the fist: partly along the forearm, mostly towards the thumb. */
const HELD = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), ALONG.R.clone().multiplyScalar(0.5).add(new Vector3(0, 0, 0.85)).normalize());

/** The bow as it was modelled: middle of the grip, direction of the arrow, and both ends of the string. */
const BOW = { grip: new Vector3(0.4535, 1.09, 0.02), ahead: new Vector3(0.9733, -0.2287, 0), up: new Vector3(0.2287, 0.9733, 0), top: new Vector3(0.55, 1.756, 0.02), foot: new Vector3(0.142, 0.02, 0.02) };
/** How tools/build-heroes.ts slung it across the back. */
const SLUNG = new Matrix4().makeTranslation(0, 1.2, -0.185).multiply(new Matrix4().makeRotationZ(-0.75)).multiply(new Matrix4().makeRotationY(Math.PI)).multiply(new Matrix4().makeTranslation(-0.42, -0.88, -0.02));

/** Both ends of the staff that leave light behind, along its bone: from the hand up, and down. */
const ENDS = [[0.05, 0.42], [-0.85, -1.36]] as const;

interface Mark { a: Vector3; b: Vector3; age: number; power: number }
const TRAIL = 0.2;
/** The light behind one edge of a weapon. */
class Trail {
  readonly marks: Mark[] = [];
  readonly tip = new Vector3(Infinity, 0, 0);
}

/** Lets one character fight: plays moves and sets off their sounds and lights at the right moments. */
export class Fighter {
  /** Asked to jolt the camera; strength 0..1. */
  onShake: (power: number) => void = () => {};
  onSay: (cue: Cue) => void = () => {};
  move: MoveId | null = null;
  /** Seconds into the current move. */
  time = 0;
  /** Loudness, for people further away. */
  gain = 1;
  /** Fewer lights for anyone but the player. */
  modest = false;
  private info: Move | null = null;
  private length = 0;
  private next = 0;
  private events: readonly Happening[] = [];
  private slow = 1;
  private slowFor = 0;
  private armed = 0;
  private readonly sword: Mesh | null = null;
  private readonly bones = new Map<string, Object3D>();
  private readonly trails = [new Trail(), new Trail()] as const;
  /** A staff is always in the hand; it only shines during blows. */
  private readonly staff: Object3D | undefined;
  /** So is a real sword. */
  private readonly blade: Object3D | undefined;
  private readonly ends: readonly (readonly [number, number])[] = ENDS;
  private readonly hands = { L: new Vector3(Infinity, 0, 0), R: new Vector3(Infinity, 0, 0) };
  private quiet = 0;
  private readonly bow: Object3D | undefined;
  private readonly bowRest = { p: new Vector3(), q: new Quaternion() };
  /** From the bow as modelled to the bone that carries it. */
  private readonly bowFix = new Matrix4();
  private readonly bowAt = new Matrix4();

  private constructor(readonly hero: HeroId, private readonly body: Character, private readonly clips: Map<string, AnimationClip>, private readonly show: Spectacle, private readonly sound: Sound) {
    body.root.traverse((o) => { if (!(o as Mesh).isMesh && o.name) this.bones.set(o.name, o); });
    if (hero === 'swordswoman') {
      this.sword = show.forge();
      this.sword.quaternion.copy(HELD);
      this.sword.position.copy(ALONG.R).multiplyScalar(0.075);
      this.sword.visible = false;
      this.bones.get('handR')?.add(this.sword);
    }
    this.staff = this.bones.get('staff');
    this.blade = this.bones.get('sword');
    const reach = this.staff?.userData as { up?: number; down?: number } | undefined;
    if (reach?.up && reach.down) this.ends = [[0.05, reach.up], [-reach.down * 0.5, -reach.down]];
    if (this.blade) this.ends = [[0.35, 0.96]];
    const bow = this.bones.get('bow');
    const skeleton = (body.root.getObjectByName('body') as SkinnedMesh | undefined)?.skeleton;
    const index = skeleton?.bones.indexOf(bow as Bone) ?? -1;
    if (hero === 'archer' && bow && skeleton && index >= 0) {
      this.bow = bow;
      this.bowRest.p.copy(bow.position);
      this.bowRest.q.copy(bow.quaternion);
      this.bowFix.copy(SLUNG).invert().multiply(skeleton.boneInverses[index]!.clone().invert());
    }
  }

  static async load(base: string, hero: HeroId, body: Character, show: Spectacle, sound: Sound): Promise<Fighter> {
    return new Fighter(hero, body, await loadClips(base, hero), show, sound);
  }

  /** True while a move leaves no room for anything else. */
  get busy(): boolean { return this.info !== null && this.time < this.info.free; }
  /** True while the fighter steps into the blow. */
  get lunging(): boolean {
    const l = this.info?.lunge;
    return l !== undefined && this.time >= l[0] && this.time < l[1];
  }

  /** `silent` leaves out the words, for when something else is being said. */
  play(id: MoveId, silent = false): void {
    const clip = this.clips.get(id);
    if (!clip) return;
    const info = MOVES[this.hero][id];
    this.move = id;
    this.info = info;
    this.length = clip.duration;
    this.time = this.next = 0;
    this.events = [...info.events].filter((e) => !(silent && e.do === 'say')).sort((a, b) => a.at - b.at);
    this.slow = 1;
    this.slowFor = 0;
    this.body.perform(clip, info.kind === 'gesture' ? 0.2 : 0.09);
  }

  /** Ends the move early: the player walks on, falls or dives. */
  stop(): void {
    if (!this.info) return;
    this.body.rest(0.2);
    this.info = this.move = null;
  }

  /** Time for this body: blows briefly hold it still. */
  pace(dt: number): number {
    if (this.slowFor <= 0) return dt;
    this.slowFor -= dt;
    return dt * this.slow;
  }

  say(group: string): Cue | null {
    const cue = this.sound.say(this.hero, group, this, this.gain);
    if (cue) this.onSay(cue);
    return cue;
  }

  /** Call after the character has been posed. `dt` is what `pace` returned. */
  update(dt: number): void {
    if (this.info) {
      this.time += dt;
      while (this.info && this.next < this.events.length && this.events[this.next]!.at <= this.time) this.happen(this.events[this.next++]!);
      // The clip's last stretch blends into whatever the body does next.
      if (this.time > this.length - 0.28) {
        this.body.rest(0.28);
        this.info = this.move = null;
      }
    }
    const a = this.info?.armed;
    const want = a !== undefined && this.time >= a[0] && this.time <= a[1] ? 1 : 0;
    if (want !== Math.round(this.armed) && (this.armed === 0 || this.armed === 1)) this.draw(want === 1);
    this.armed = MathUtils.clamp(this.armed + (want ? dt / 0.12 : -dt / 0.3), 0, 1);
    if (this.sword) this.wield(this.sword, dt);
    const tool = this.staff ?? this.blade;
    if (tool) this.whirl(tool, dt);
    if (this.bow) this.string(this.bow);
    this.swish(dt);
  }

  /** The weapon appears or leaves in a shimmer. */
  private draw(out: boolean): void {
    if (this.staff ?? this.blade) return;
    const hand = this.at(this.hero === 'archer' ? 'handL' : 'handR');
    this.show.burst(hand, PALETTE[this.hero], this.modest ? 5 : 12, 1.3);
    if (out) this.sound.effect('shing', 0.22 * this.gain, 1.5);
  }

  private at(bone: string, out = new Vector3()): Vector3 {
    return (this.bones.get(bone) ?? this.body.root).getWorldPosition(out);
  }

  private wield(sword: Mesh, dt: number): void {
    sword.visible = this.armed > 0.02;
    const t = this.trails[0];
    if (sword.visible) {
      sword.scale.set(1, 0.2 + this.armed * 0.8, 1);
      sword.updateWorldMatrix(true, false);
      const a = new Vector3(0, 0.1 + BLADE * 0.25, 0).applyMatrix4(sword.matrixWorld);
      const b = new Vector3(0, 0.17 + BLADE, 0).applyMatrix4(sword.matrixWorld);
      this.trace(t, a, b, dt, 3.5);
      this.show.beam(a, b, 0.05, PALETTE[this.hero].main, 0.25 * this.armed, 0.5 * this.armed);
    } else this.trace(t, null, null, dt, 0);
  }

  private whirl(staff: Object3D, dt: number): void {
    staff.updateWorldMatrix(true, false);
    this.ends.forEach(([from, to], i) => {
      const t = this.trails[i]!;
      if (this.armed <= 0.02) {
        this.trace(t, null, null, dt, 0);
        return;
      }
      const a = new Vector3(0, from, 0).applyMatrix4(staff.matrixWorld);
      const b = new Vector3(0, to, 0).applyMatrix4(staff.matrixWorld);
      this.trace(t, a, b, dt, 2.5);
      if (this.blade) this.show.beam(a, b, 0.05, PALETTE[this.hero].main, 0.2 * this.armed, 0.35 * this.armed);
      else this.show.orb(b, 0.09 * this.armed, PALETTE[this.hero].pale, 0.7 * this.armed);
    });
  }

  /** Adds where an edge is now, from `a` to its tip `b`, and draws the light it left; `slow` is the speed without any. */
  private trace(t: Trail, a: Vector3 | null, b: Vector3 | null, dt: number, slow: number): void {
    for (const m of t.marks) m.age += dt;
    while (t.marks.length && t.marks[0]!.age > TRAIL) t.marks.shift();
    if (a && b) {
      const speed = Number.isFinite(t.tip.x) && dt > 0 ? b.distanceTo(t.tip) / dt : 0;
      t.tip.copy(b);
      const power = MathUtils.smoothstep(speed, slow, 13) * this.armed;
      const last = t.marks.at(-1);
      const before = t.marks.at(-2);
      if (last && dt > 0) {
        // Curves through the last points, so quick cuts stay round at a low frame rate.
        const N = Math.min(5, 1 + Math.floor(b.distanceTo(last.b) / 0.16));
        const [pa, pb] = [before?.a ?? last.a, before?.b ?? last.b];
        for (let i = 1; i < N; i++) {
          const k = i / N;
          const bulge = k * (1 - k) * 0.5;
          t.marks.push({
            a: last.a.clone().lerp(a, k).add(last.a.clone().multiplyScalar(2).sub(pa).sub(a).multiplyScalar(bulge)), b: last.b.clone().lerp(b, k).add(last.b.clone().multiplyScalar(2).sub(pb).sub(b).multiplyScalar(bulge)),
            age: dt * (1 - k), power: last.power + (power - last.power) * k,
          });
        }
      }
      t.marks.push({ a, b, age: 0, power });
    } else t.tip.x = Infinity;
    this.show.ribbon(t.marks, PALETTE[this.hero], TRAIL);
  }

  /** Brings the bow from the back into the hand, and bends a string of light. */
  private string(bow: Object3D): void {
    if (this.armed === 0) {
      bow.position.copy(this.bowRest.p);
      bow.quaternion.copy(this.bowRest.q);
      return;
    }
    const parent = bow.parent!;
    parent.updateWorldMatrix(true, false);
    const hand = this.at('handL');
    const ahead = hand.clone().sub(this.at('foreArmL')).normalize();
    const grip = hand.clone().addScaledVector(ahead, 0.07);
    // Upright, leaning a little like a real archer's.
    const side = new Vector3(0, 1, 0).applyAxisAngle(ahead, 0.18).cross(ahead).normalize();
    const up = ahead.clone().cross(side).normalize();
    const modelled = new Matrix4().makeBasis(BOW.ahead, BOW.up, BOW.ahead.clone().cross(BOW.up));
    const wanted = new Matrix4().makeBasis(ahead, up, ahead.clone().cross(up));
    this.bowAt.copy(wanted).multiply(modelled.invert());
    this.bowAt.setPosition(grip.clone().sub(BOW.grip.clone().applyMatrix4(this.bowAt)));
    const local = parent.matrixWorld.clone().invert().multiply(this.bowAt).multiply(this.bowFix);
    const [p, q, s] = [new Vector3(), new Quaternion(), new Vector3()];
    local.decompose(p, q, s);
    const k = this.armed * this.armed * (3 - 2 * this.armed);
    bow.position.copy(this.bowRest.p).lerp(p, k);
    bow.quaternion.copy(this.bowRest.q).slerp(q, k);
    bow.updateMatrixWorld(true);

    const d = this.info?.draw;
    if (!d || this.time < d[0] || this.time > d[1]) return;
    const c = PALETTE[this.hero];
    const nock = this.at('handR').addScaledVector(ahead, 0.05);
    const [top, foot] = [BOW.top.clone().applyMatrix4(this.bowAt), BOW.foot.clone().applyMatrix4(this.bowAt)];
    const on = Math.min(1, (this.time - d[0]) / 0.15);
    this.show.beam(top, nock, 0.012, c.pale, on * 0.8);
    this.show.beam(foot, nock, 0.012, c.pale, on * 0.8);
    const head = grip.clone().addScaledVector(ahead, 0.2);
    this.show.beam(nock, head, 0.03, c.main, on * 0.6, on);
    this.show.orb(head, 0.1 + 0.16 * ((this.time - d[0]) / (d[1] - d[0])) ** 2, c.pale, on);
  }

  /** Fast hands and blades are heard. */
  private swish(dt: number): void {
    this.quiet -= dt;
    const listening = this.info?.swish === true && dt > 0;
    for (const s of ['L', 'R'] as const) {
      const was = this.hands[s];
      const now = this.at(`hand${s}`);
      const speed = Number.isFinite(was.x) && dt > 0 ? now.distanceTo(was) / dt : 0;
      was.copy(now);
      if (!listening || speed < 1.6) continue;
      if (speed < 12 && !this.modest) this.show.orb(now, 0.05 + speed * 0.012, PALETTE[this.hero].main, 0.35);
      if (speed < 3.4 || this.quiet > 0) continue;
      this.quiet = 0.24;
      this.sound.effect(speed > 5 ? 'swing' : 'whoosh', this.gain * Math.min(1, speed / 7), 0.9 + speed * 0.04);
    }
  }

  private happen(e: Happening): void {
    const c = PALETTE[this.hero];
    const r = this.body.root;
    const yaw = r.rotation.y;
    const ahead = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    switch (e.do) {
      case 'sound': this.sound.effect(e.sound, (e.gain ?? 1) * this.gain, e.rate); break;
      case 'say': this.say(e.group); break;
      case 'ring': this.show.ring(r.position, c, e.size); break;
      case 'burst': this.show.burst(this.at(e.bone), c, this.modest ? e.count / 3 : e.count, e.speed ?? 3); break;
      case 'arc': this.show.arc(this.at('chest').addScaledVector(ahead, 0.3), yaw, MathUtils.degToRad(e.roll), c, e.size); break;
      case 'shake': this.onShake(e.power); break;
      case 'slow': if (!this.modest) [this.slow, this.slowFor] = [e.speed, e.for]; break;
      case 'seal': {
        if (e.where === 'ground') this.show.floorSeal(r.position, c, e.size, e.life);
        else this.show.seal(() => this.at('handL').addScaledVector(ahead, 0.45), ahead, c, e.size, e.life);
        break;
      }
      case 'bloom': this.show.bloom(r.position, c, e.size, e.life); break;
      case 'swarm': {
        this.show.swarm(() => r.position, yaw, c, e.gather, (i) => { if (i % 3 === 0) this.sound.effect('arrow', 0.5 * this.gain, 0.8 + i * 0.03); });
        break;
      }
      case 'loose': {
        const from = this.at('handL').addScaledVector(ahead, 0.2);
        const side = new Vector3(ahead.z, 0, -ahead.x);
        for (let i = 0; i < e.count; i++) {
          const k = e.count === 1 ? 0 : (i / (e.count - 1)) * 2 - 1;
          const middle = Math.abs(k) < 0.01;
          // Arrows fan out like a phoenix's wings and close in on the same mark.
          const bend = side.clone().multiplyScalar(k * 2.6).add(new Vector3(0, (1 - k * k) * 0.4 + (middle ? 0 : 1.3), 0));
          this.show.arrow(from, ahead, c, middle ? (e.big ?? 1.2) : 0.8, middle ? undefined : bend, Math.abs(k) * 0.16, middle ? (at) => this.show.ring(at.setY(r.position.y), c, 1.5 * (e.big ?? 1)) : undefined);
        }
        break;
      }
    }
  }
}
