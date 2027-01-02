import { PLAYER, clamp, damp, lerp, seatNear, type MoveMode, type PlayerState, type Seat } from '@reincarnate/shared';
import {
  AnimationMixer, BufferAttribute, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, LoopOnce, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial,
  Vector3, type AnimationAction, type AnimationClip, type BufferGeometry, type Object3D, type SkinnedMesh,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ktx2 } from '../core/ktx2';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { Labour, type Task } from './labour';
import { Seated } from './seated';
import { SpringBones } from './spring-bones';
import { FIGURE, patchMaterial, reflectsSky } from './uniforms';

/** Clip names a model should contain. Missing ones fall back to `idle`. */
const CLIPS = ['idle', 'walk', 'jog', 'sprint', 'jump', 'fall', 'land', 'swim_idle', 'swim', 'climb', 'glide'] as const;
type ClipName = (typeof CLIPS)[number];

/** Ground speed (m/s) at which each gait plays at its authored tempo. */
const GAITS: readonly (readonly [ClipName, number])[] = [['idle', 0], ['walk', 1.5], ['jog', 3.8], ['sprint', 7.4]];
const ONE_SHOT: readonly ClipName[] = ['jump', 'land'];
/** How fast a mode's clips take over; lower is softer. */
const BLEND: Record<MoveMode, number> = { ground: 11, air: 13, swim: 6, climb: 10, glide: 9, sit: 7 };

/** The part of a player's state that its looks depend on. */
export type Motion = Pick<PlayerState, 'vx' | 'vy' | 'vz' | 'mode' | 'ny'>;
export type Detail = 'full' | 'lite' | 'far';

interface Asset { scene: Group; clips: Group['animations']; detail: Record<Detail, BufferGeometry> | undefined }
const assets = new Map<string, Promise<Asset>>();

/** Loads a model once; every character of that kind shares its geometry and textures. */
function loadAsset(url: string): Promise<Asset> {
  const have = assets.get(url);
  if (have) return have;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const asset = loader.loadAsync(url).then(({ scene, animations }): Asset => {
    const pick = (name: string) => scene.getObjectByName(name) as Mesh | undefined;
    const [body, lite, far] = [pick('body'), pick('lite'), pick('far')];
    lite?.removeFromParent();
    far?.removeFromParent();
    scene.traverse((o) => {
      if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
      if (o.material.map) o.material.map.anisotropy = 4;
      patchMaterial(o.material, { key: 'figure', ...FIGURE });
      reflectsSky(o.material, 0.7);
    });
    const detail = body && lite ? { full: body.geometry, lite: lite.geometry, far: (far ?? lite).geometry } : undefined;
    return { scene, clips: animations, detail };
  });
  assets.set(url, asset);
  // A failed download may be tried again.
  asset.catch(() => assets.delete(url));
  return asset;
}

/** Animated player model loaded from a GLB. */
export class Character {
  readonly root: Group;
  private readonly mixer: AnimationMixer;
  private readonly actions = {} as Record<ClipName, AnimationAction>;
  private readonly weights = Object.fromEntries(CLIPS.map((c) => [c, c === 'idle' ? 1 : 0])) as Record<ClipName, number>;
  private readonly target = { ...this.weights };
  private readonly springs: SpringBones;
  private readonly seated: Seated;
  readonly labour: Labour;
  /** What the hands are busy with: the task, how far along the blow is, and the height to reach for. */
  work: { task: Task; k: number; low: number } | null = null;
  private readonly umbrella: Group;
  private readonly hand: Object3D | undefined;
  private readonly grip = new Vector3();
  private readonly body: Mesh | undefined;
  private phase = 0;
  private speed = 0;
  private mode: MoveMode = 'ground';
  private fallSpeed = 0;
  private landing = 0;
  private yaw = 0;
  /** Moves being performed, the newest last; older ones are fading out. */
  private readonly acts: { action: AnimationAction; weight: number; fade: number; done: boolean }[] = [];
  /** Share of the pose that belongs to moves rather than to walking, standing and so on. */
  private acting = 0;

  /** Fetches a model without showing it, so choosing it later takes no time. */
  static async preload(url: string): Promise<void> {
    await loadAsset(url);
  }

  static async load(url: string, umbrella: string): Promise<Character> {
    const asset = await loadAsset(url);
    return new Character(clone(asset.scene) as Group, asset.clips, asset.detail, umbrella);
  }

  private constructor(root: Group, clips: Group['animations'], private readonly detail: Asset['detail'], umbrella: string) {
    this.root = root;
    root.rotation.order = 'YXZ';
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.receiveShadow = true;
      o.castShadow = true;
      // Bounds follow the bind pose, not the animation; the player is always in view anyway.
      o.frustumCulled = false;
    });
    this.body = root.getObjectByName('body') as Mesh | undefined;
    this.hand = root.getObjectByName('handR');
    this.umbrella = buildUmbrella(umbrella);
    root.add(this.umbrella);
    this.seated = new Seated(root);
    this.labour = new Labour(root);
    this.mixer = new AnimationMixer(root);
    const idle = clips.find((c) => c.name === 'idle') ?? clips[0];
    if (!idle) throw new Error('The character model has no animations');
    for (const name of CLIPS) {
      const clip = (clips.find((c) => c.name === name) ?? idle).clone();
      const action = this.mixer.clipAction(clip);
      if (ONE_SHOT.includes(name)) {
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      action.play();
      action.setEffectiveWeight(this.weights[name]);
      this.actions[name] = action;
    }
    this.springs = new SpringBones(root, (this.body as SkinnedMesh | undefined)?.skeleton);
  }

  /** Picks the mesh: everything, the reduced one for phones, or the small one for distant players. */
  setDetail(level: Detail): void {
    if (this.body && this.detail) this.body.geometry = this.detail[level];
  }

  setShadow(on: boolean): void {
    if (this.body) this.body.castShadow = on;
  }

  /** Frees what belongs to this character alone; it cannot be used afterwards. */
  dispose(): void {
    this.root.removeFromParent();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    (this.body as SkinnedMesh | undefined)?.skeleton.dispose();
    this.seated.dispose();
    this.umbrella.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as MeshLambertMaterial).dispose();
    });
  }

  /** Plays a clip over everything else, blending from whatever the body is doing now. */
  perform(clip: AnimationClip, fade = 0.12, from = 0): void {
    const have = this.acts.find((a) => a.action.getClip() === clip);
    // The same move again starts from a second copy, so that it blends with itself.
    const action = have ? this.mixer.clipAction(clip.clone()) : this.mixer.clipAction(clip);
    action.reset().setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.time = from;
    action.setEffectiveWeight(0).play();
    this.acts.push({ action, weight: 0, fade, done: false });
  }

  /** Lets go of the current move; the body returns to what it would be doing. */
  rest(fade = 0.25): void {
    for (const a of this.acts) {
      a.done = true;
      a.fade = fade;
    }
  }

  /** Blends moves among each other; what they leave over belongs to the basic clips. */
  private blendActs(dt: number): void {
    let left = 1;
    for (let i = this.acts.length - 1; i >= 0; i--) {
      const a = this.acts[i]!;
      const newest = i === this.acts.length - 1;
      a.weight = clamp(a.weight + (a.done ? -dt : newest ? dt : 0) / a.fade, 0, 1);
      const smooth = a.weight * a.weight * (3 - 2 * a.weight);
      a.action.setEffectiveWeight(left * smooth);
      left *= 1 - smooth;
      // Nothing of it is visible any more, either because it ended or because a newer move covers it.
      if ((a.done && a.weight === 0) || left * smooth === 0 && !newest && left === 0) {
        a.action.stop();
        this.acts.splice(i, 1);
      }
    }
    this.acting = 1 - left;
  }

  /** Where the character lies asleep, and the way the head points. */
  lying: { x: number; y: number; z: number; head: number } | null = null;
  private lay = false;
  /** Chairs that the player built, besides those of the world. */
  seats: readonly Seat[] = [];
  private tea = true;

  /** `loose` lets hair and cloth swing; too small to notice on distant players. */
  update(p: Motion, x: number, y: number, z: number, yaw: number, dt: number, playing: boolean, loose = true): void {
    const flat = playing ? Math.hypot(p.vx, p.vz) : 0;
    this.speed = lerp(this.speed, flat, damp(12, dt));
    if (p.mode === 'sit' && this.mode !== 'sit') this.tea = seatNear(x, y, z, this.seats)?.tea ?? true;
    if (p.mode !== this.mode) this.enter(p.mode, p.vy, flat);
    if (p.mode === 'air') this.fallSpeed = -p.vy;
    this.landing = Math.max(0, this.landing - dt);

    this.labour.undo();
    this.seated.undo();
    this.pickClips(p);
    this.advance(p, flat, dt);

    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) / Math.max(dt, 1e-3);
    this.yaw = yaw;
    // Lean into a start and back against a stop.
    const push = clamp((flat - this.speed) * 0.045, -0.16, 0.12);
    // Lean with the cliff while climbing, and into turns while running or gliding.
    const pitch = p.mode === 'climb' ? Math.asin(clamp(p.ny, -0.6, 0.8)) : p.mode === 'ground' ? push : 0;
    const bank = p.mode === 'glide' ? 0.13 : p.mode === 'ground' ? 0.035 * Math.min(1, this.speed / PLAYER.sprintSpeed) : 0;
    const r = this.root;
    r.position.set(x, y, z);
    r.rotation.set(
      lerp(r.rotation.x, pitch, damp(9, dt)), yaw, lerp(r.rotation.z, clamp(-turn * bank, -0.35, 0.35), damp(6, dt)));
    const { lying } = this;
    if (lying) {
      // On the back, the head on the pillow.
      const d = this.grip.set(Math.sin(lying.head), 0, Math.cos(lying.head));
      r.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(-d.z, 0, d.x), d, new Vector3(0, 1, 0)));
      r.position.set(lying.x - d.x * 0.82, lying.y + 0.08, lying.z - d.z * 0.82);
    } else if (this.lay) r.rotation.set(0, yaw, 0);
    this.lay = lying !== null;
    r.updateMatrixWorld(true);
    this.seated.update(p.mode === 'sit', this.tea, p.ny, dt);
    this.labour.update(this.work?.task ?? null, this.work?.k ?? 0, this.work?.low ?? 0, dt);
    const open = clamp(this.weights.glide * 1.25, 0, 1);
    this.umbrella.visible = open > 0.15;
    if (this.umbrella.visible && this.hand) {
      // Held in the raised hand, but always upright.
      this.umbrella.position.copy(r.worldToLocal(this.hand.getWorldPosition(this.grip)));
      this.umbrella.rotation.set(-r.rotation.x + 0.06, 0, -r.rotation.z);
      this.umbrella.scale.set(open, 0.6 + open * 0.4, open);
      this.umbrella.updateMatrixWorld(true);
    }
    if (loose && !lying) this.springs.update(dt);
  }

  private enter(mode: MoveMode, vy: number, flat: number): void {
    if (mode === 'air' && vy > 2) this.actions.jump.reset().play();
    if (mode === 'ground' && this.mode === 'air' && this.fallSpeed > 5) {
      this.actions.land.reset().play();
      // Running landings only dip briefly, so momentum is not visually lost.
      this.landing = flat > 1.5 ? 0.12 : 0.36;
    }
    this.mode = mode;
  }

  private pickClips(p: Motion): void {
    const t = this.target;
    for (const c of CLIPS) t[c] = 0;
    if (p.mode === 'air') t[p.vy > -1.5 && this.actions.jump.time < this.actions.jump.getClip().duration ? 'jump' : 'fall'] = 1;
    else if (p.mode === 'glide') t.glide = 1;
    else if (p.mode === 'climb') t.climb = 1;
    else if (p.mode === 'sit') t.idle = 1;
    else if (p.mode === 'swim') {
      t.swim = clamp((this.speed - 0.4) / 1.2, 0, 1);
      t.swim_idle = 1 - t.swim;
    } else {
      let i = 0;
      while (i < GAITS.length - 2 && this.speed > GAITS[i + 1]![1]) i++;
      const [a, sa] = GAITS[i]!;
      const [b, sb] = GAITS[i + 1]!;
      const k = clamp((this.speed - sa) / (sb - sa), 0, 1);
      t[a] = 1 - k;
      t[b] = k;
      if (this.landing > 0) {
        for (const c of CLIPS) t[c] *= 0.25;
        t.land = 0.75;
      }
    }
  }

  private advance(p: Motion, flat: number, dt: number): void {
    const k = damp(BLEND[p.mode], dt);
    let sum = 0;
    for (const c of CLIPS) sum += this.weights[c] = lerp(this.weights[c], this.target[c], k);
    this.blendActs(dt);
    for (const c of CLIPS) this.actions[c].setEffectiveWeight((this.weights[c] / sum) * (1 - this.acting));

    // Gaits share one phase, so feet stay in step while blending between them.
    let tempo = 0;
    let share = 0;
    for (const [name, natural] of GAITS) {
      if (natural === 0) continue;
      tempo += (this.weights[name] * this.speed) / natural / this.actions[name].getClip().duration;
      share += this.weights[name];
    }
    if (share > 0.01) this.phase = (this.phase + clamp(tempo / share, 0.5, 2.4) * dt) % 1;
    for (const [name, natural] of GAITS) {
      if (natural === 0) continue;
      this.actions[name].timeScale = 0;
      this.actions[name].time = this.phase * this.actions[name].getClip().duration;
    }
    const climbing = Math.hypot(flat, p.vy) / PLAYER.climbSpeed;
    this.actions.climb.timeScale = climbing < 0.08 ? 0 : climbing * (p.vy < -0.3 ? -1.2 : 1.2);
    this.mixer.update(dt);
  }
}

/** Oiled-paper umbrella; the origin is where the hand holds the shaft. */
function buildUmbrella(color: string): Group {
  const g = new Group();
  const ribs = 24;
  const cone = new ConeGeometry(1.12, 0.42, ribs, 3, true).translate(0, 0.62, 0).toNonIndexed();
  cone.computeVertexNormals();
  const p = cone.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  const c = new Color();
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    // Paper sags between the ribs and carries two pale rings.
    p.setY(i, p.getY(i) - r * r * 0.07);
    c.set(color).lerp(new Color('#ead9b0'), r > 0.7 && r < 0.8 ? 0.8 : r > 1.05 ? 0.35 : 0).multiplyScalar(0.8 + 0.2 * (Math.floor(i / 3) % 2));
    c.toArray(colors, i * 3);
  }
  cone.setAttribute('color', new BufferAttribute(colors, 3));
  const paper = new Mesh(cone, patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { key: 'character' }));
  const shaft = new Mesh(new CylinderGeometry(0.013, 0.013, 0.95, 6).translate(0, 0.36, 0),
    patchMaterial(new MeshLambertMaterial({ color: '#5a3b26' }), { key: 'character' }));
  paper.castShadow = true;
  g.add(paper, shaft);
  g.visible = false;
  return g;
}
