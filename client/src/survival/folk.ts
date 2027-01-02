import { INFERNO, PLACES, SAKURA, damp, heightAt, lerpAngle, type BiomeName } from '@reincarnate/shared';
import { AnimationMixer, Box3, Group, LoopOnce, LoopRepeat, Mesh, MeshStandardMaterial, Quaternion, Sphere, Vector3, Frustum, Matrix4, type AnimationAction, type Object3D, type PerspectiveCamera } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { FIGURE, patchMaterial, reflectsSky } from '../world/uniforms';
import { walkLift } from '../world/walk';
import type { Lang } from '../ui/i18n';

interface Role {
  id: string;
  x: number; z: number; yaw: number;
  /** Radius of the stroll; 0 stays put. */
  roam?: number; pace?: number;
  /** Clip while standing, and gestures when spoken to. */
  stand?: string; greet?: string;
  scale?: number; lift?: number;
  /** Circles in the air: radius, height above the ground below, metres a second. */
  flight?: readonly [number, number, number];
  trades?: boolean;
  /** Follows visitors with the eyes, and turns only to those at the back. */
  person?: true;
  name: Record<Lang, string>;
  says?: Record<Lang, readonly string[]>;
  /** Brightens a picture that was painted too dark for this light. */
  tint?: number;
  /** Drawn from this far away, when more than the usual. */
  seen?: number;
}

/** A spot some steps from where travellers arrive in a region. */
const by = (place: BiomeName, dx: number, dz: number) => ({ x: PLACES[place][0] + dx, z: PLACES[place][1] + dz });

const ROLES: readonly Role[] = [
  { id: 'tortoise', x: 20, z: -46, yaw: -0.5, trades: true, tint: 1.3, name: { id: 'Kura-kura tua', en: 'Old tortoise' }, says: {
    id: ['Kayu untuk bambu, batu untuk jamur. Aku tidak terburu-buru.', 'Kapak batu cukup untuk menebang. Buat dari ranting, batu, dan jerami.', 'Lingzhi tumbuh di kaki pohon tua, di sisi yang teduh.', 'Cari tanah datar yang jauh dari jalan. Di sanalah rumah paling enak dibangun.'],
    en: ['Wood for bamboo, stones for mushrooms. I am in no hurry.', 'A stone axe will fell a tree. Make one from branches, stones and straw.', 'Lingzhi grows at the foot of old trees, on the shady side.', 'Look for level ground away from the paths. A house stands best there.'] } },
  { id: 'miko', x: 46, z: -88, yaw: -2.6, person: true, greet: 'greet', name: { id: 'Xue Mei', en: 'Xue Mei' }, says: {
    id: ['Selamat datang. Petir di tanganku jinak, asal hatimu tenang.', 'Golem di sana sudah menjaga gerbang ini jauh sebelum aku lahir.', 'Minumlah teh di paviliun. Kolamnya paling indah saat senja.'],
    en: ['Welcome. The lightning in my hand is tame, as long as your heart is calm.', 'That golem guarded this gate long before I was born.', 'Have tea in the pavilion. The pond is loveliest at dusk.'] } },
  { id: 'shinobi', x: SAKURA.x + 3.5, z: SAKURA.z - 373.5, yaw: 2, person: true, greet: 'greet', name: { id: 'Zi Ying', en: 'Zi Ying' }, says: {
    id: ['Langkahmu terdengar dari ujung desa. Coba lagi, lebih pelan.', 'Serang tiga kali beruntun. Tangan kedua selalu lebih cepat dari yang pertama.', 'Dari atap mana pun, payungmu akan menyelamatkanmu.'],
    en: ['I heard your steps from the far end of the village. Again, softer.', 'Strike three times in a row. The second hand is always faster than the first.', 'From any roof, your umbrella will save you.'] } },
  { id: 'mercenary', x: SAKURA.x + 52, z: SAKURA.z - 433, yaw: 0, person: true, greet: 'greet', trades: true, name: { id: 'Sha Yan', en: 'Sha Yan' }, says: {
    id: ['Aku menjaga gerbang ini, dan menukar barang. Dua-duanya dengan jujur.', 'Pedang ini berat. Karena itu aku jarang perlu mengangkatnya.', 'Di gurun, air lebih mahal dari emas. Di sini kalian mandi dengannya.'],
    en: ['I guard this gate and I trade goods. Both honestly.', 'This sword is heavy. That is why I rarely need to lift it.', 'In the desert water costs more than gold. Here you bathe in it.'] } },
  { id: 'sun', x: SAKURA.x - 4.5, z: SAKURA.z - 92, yaw: 3.1, person: true, greet: 'greet', name: { id: 'Jin Yao', en: 'Jin Yao' }, says: {
    id: ['Matahari menyinari Suaka ini lebih dulu dari tempat lain.', 'Berjalanlah pelan di bawah sakura. Kelopaknya jatuh hanya sekali.', 'Simpan satu cahaya kecil untuk malam yang panjang.'],
    en: ['The sun reaches this Sanctuary before anywhere else.', 'Walk slowly under the sakura. Each petal falls only once.', 'Keep one small light for the long night.'] } },
  { id: 'sorceress', ...by('desert', -16, 4), yaw: 1.5, person: true, greet: 'greet', name: { id: 'Mo Li', en: 'Mo Li' }, says: {
    id: ['Bola ini memperlihatkan jalan. Jalanmu panjang, dan tidak lurus.', 'Di bawah pasir ini ada kota. Angin membukanya sedikit demi sedikit.', 'Bawalah makanan sebelum masuk lebih jauh. Gurun tidak memberi dua kali.'],
    en: ['This orb shows the way. Yours is long, and not straight.', 'There is a city under this sand. The wind uncovers it little by little.', 'Bring food before you go deeper. The desert never gives twice.'] } },
  { id: 'horse', x: -22, z: 40, yaw: 1.9, roam: 12, pace: 1.1, name: { id: 'Kuda', en: 'Horse' } },
  { id: 'stag', x: -40, z: 50, yaw: 1, roam: 13, pace: 1, tint: 1.3, name: { id: 'Rusa suci', en: 'Sacred stag' } },
  { id: 'horse', ...by('savanna', 22, 24), yaw: 0.6, roam: 16, pace: 1.1, name: { id: 'Kuda padang', en: 'Plains horse' } },
  { id: 'lion', ...by('savanna', -14, 24), yaw: 2.4, roam: 14, pace: 0.8, tint: 1.2, name: { id: 'Singa langit', en: 'Sky lion' } },
  { id: 'stag', ...by('taiga', 15, -14), yaw: 1, roam: 15, pace: 1, tint: 1.3, name: { id: 'Rusa taiga', en: 'Taiga stag' } },
  { id: 'golem', ...by('mountain', 16, 4), yaw: 0.8, tint: 1.3, name: { id: 'Golem gunung', en: 'Mountain golem' } },
  { id: 'root', ...by('demon', 3, -15), yaw: 2, roam: 8, pace: 0.8, tint: 1.3, name: { id: 'Iblis arang', en: 'Charcoal fiend' } },
  { id: 'golem', ...by('demon', -9, 15), yaw: 0.8, tint: 1.3, name: { id: 'Golem obsidian', en: 'Obsidian golem' } },
  { id: 'wolf', ...by('ice', -12, 4), yaw: 0, roam: 10, pace: 1, tint: 1.3, name: { id: 'Raja serigala es', en: 'Frost wolf king' } },
  { id: 'monitor', ...by('jungle', 11, 9), yaw: 2.4, roam: 7, pace: 0.6, tint: 1.3, name: { id: 'Biawak pulau', en: 'Island monitor' } },
  { id: 'crane', ...by('jungle', 0, 0), yaw: 0, flight: [44, 26, 9], name: { id: 'Bangau', en: 'Crane' } },
  { id: 'golem', x: 54, z: -99, yaw: 0.25, tint: 1.3, name: { id: 'Golem gerbang', en: 'Gate golem' } },
  { id: 'root', ...by('bamboo', 6, -8), yaw: 2, roam: 9, pace: 0.8, tint: 1.3, name: { id: 'Siluman akar', en: 'Root fiend' } },
  { id: 'ape', ...by('mountain', -14, 12), yaw: 0, roam: 10, pace: 0.9, tint: 1.3, name: { id: 'Kera gunung', en: 'Mountain ape' } },
  { id: 'wolf', ...by('taiga', -16, -18), yaw: 0, roam: 10, pace: 1, tint: 1.3, name: { id: 'Serigala taiga', en: 'Taiga wolf' } },
  { id: 'lion', x: SAKURA.x + 14, z: SAKURA.z - 88, yaw: -1.5, tint: 1.2, name: { id: 'Singa langit', en: 'Sky lion' } },
  { id: 'monitor', ...by('lake', 12, 0), yaw: 2.4, roam: 6, pace: 0.6, tint: 1.3, name: { id: 'Biawak danau', en: 'Lake monitor' } },
  { id: 'dragon', x: 0, z: -60, yaw: 0, flight: [80, 40, 9], scale: 3, seen: 330, tint: 1.4, name: { id: 'Naga badai', en: 'Storm dragon' } },
  { id: 'dragon', x: INFERNO.x, z: INFERNO.z, yaw: 0, flight: [66, 46, 11], scale: 5, seen: 420, tint: 0.3, name: { id: 'Naga hitam', en: 'Black dragon' } },
  { id: 'crane', x: 2, z: -24, yaw: 0, flight: [26, 15, 6.5], name: { id: 'Bangau', en: 'Crane' } },
  { id: 'crane', x: SAKURA.x, z: SAKURA.z - 60, yaw: 2, flight: [38, 24, 7], name: { id: 'Bangau', en: 'Crane' } },
];

/** Loaded when this close, drawn when this close. */
const FETCH = 130;
const DRAWN = 75;
const TALK = 2.6;
/** Moves without skipping frames when this close. */
const NEAR = 24;

const UP = new Vector3(0, 1, 0);
const SPIN = new Quaternion();
/** An angle brought back between half a turn left and half a turn right. */
const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Somebody who lives here. */
export class Dweller {
  readonly at = new Vector3();
  body: Group | null = null;
  private state: 'away' | 'coming' | 'here' = 'away';
  private mixer: AnimationMixer | null = null;
  private readonly clips = new Map<string, AnimationAction>();
  private now: AnimationAction | null = null;
  private heading: number;
  private goal: [number, number] | null = null;
  private wait = 2 + Math.random() * 5;
  private gesture = 0;
  private line = -1;
  private phase = Math.random() * 6.28;
  private owed = 0;
  private height = 1.8;
  private face: Object3D | null = null;
  private gaze = 0;
  private readonly ball = new Sphere(new Vector3(), 2);

  constructor(readonly role: Role) {
    this.at.set(role.x, 0, role.z);
    this.heading = role.yaw;
    this.at.y = this.floor(role.x, role.z);
  }

  private floor(x: number, z: number): number {
    const y = heightAt(x, z);
    return y + walkLift(x, y, z);
  }

  get talks(): boolean { return this.body !== null && this.role.says !== undefined; }
  /** How much room it takes. */
  girth = 0.85;
  get tall(): number { return this.height; }

  private async fetch(group: Group): Promise<void> {
    this.state = 'coming';
    const { role } = this;
    try {
      const { scene, animations } = await loader.loadAsync(`${import.meta.env.BASE_URL}folk/${this.role.id}.glb`);
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const m = o.material as MeshStandardMaterial;
        patchMaterial(m, { key: 'figure', ...FIGURE });
        reflectsSky(m, 0.6);
        m.color.multiplyScalar(this.role.tint ?? 1);
        // Loose shells would only throw specks of shade on each other.
        o.receiveShadow = this.role.tint === undefined;
        o.frustumCulled = false;
      });
      const scale = this.role.scale ?? 1;
      scene.scale.setScalar(scale);
      scene.updateMatrixWorld(true);
      const box = new Box3().setFromObject(scene);
      this.height = box.max.y;
      this.girth = Math.min(1.5, 0.3 * Math.max(box.max.x - box.min.x, box.max.z - box.min.z) + 0.2);
      this.ball.radius = box.getSize(new Vector3()).length() * 0.6;
      this.mixer = new AnimationMixer(scene);
      for (const c of animations) this.clips.set(c.name, this.mixer.clipAction(c));
      this.face = role.person ? scene.getObjectByName('head') ?? null : null;
      this.body = scene;
      group.add(scene);
      this.play(this.role.flight ? 'fly' : this.role.stand ?? 'idle', 0);
      this.state = 'here';
    } catch (e) {
      console.warn('Somebody did not turn up', e);
      // Tried again on the next visit.
      setTimeout(() => (this.state = 'away'), 20_000);
    }
  }

  private play(name: string, fade = 0.35, once = false): void {
    const next = this.clips.get(name) ?? this.clips.get('idle');
    if (!next || next === this.now) return;
    next.reset().setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.fadeIn(fade).play();
    this.now?.fadeOut(fade);
    this.now = next;
  }

  /** The next thing they have to say, with a gesture. */
  speak(lang: Lang, to: Vector3): string {
    const { role } = this;
    const lines = role.says![lang];
    this.line = (this.line + 1) % lines.length;
    this.goal = null;
    this.wait = 9;
    if (!role.stand && !role.person) this.heading = Math.atan2(to.x - this.at.x, to.z - this.at.z);
    const g = role.greet && this.clips.get(role.greet);
    if (g) {
      this.play(role.greet!, 0.3, true);
      this.gesture = g.getClip().duration;
    }
    return lines[this.line]!;
  }

  update(dt: number, player: Vector3, cam: PerspectiveCamera, view: Frustum, group: Group, shadows: boolean): void {
    const { role, at } = this;
    const far = Math.hypot(cam.position.x - at.x, cam.position.z - at.z);
    if (this.state === 'away' && far < (role.seen ?? FETCH)) void this.fetch(group);
    const { body, mixer } = this;
    if (!body || !mixer) return;
    const reach = role.seen ?? (role.flight ? DRAWN * 2.2 : DRAWN);
    this.ball.center.set(at.x, at.y + this.height / 2, at.z);
    body.visible = far < reach && view.intersectsSphere(this.ball);
    if (far > reach) return;
    if (role.flight) this.fly(role.flight, dt);
    else this.live(dt, player);
    body.position.copy(at);
    body.position.y += role.lift ?? 0;
    body.rotation.y = lerpAngle(body.rotation.y, this.heading, damp(role.person ? 2 : role.pace && role.pace < 0.5 ? 0.6 : 4, dt));
    // Those in the distance move in larger steps, which nobody can see.
    this.owed += dt;
    if (!body.visible || this.owed < (far < NEAR ? 0 : far < 45 ? 1 / 20 : 1 / 10)) return;
    mixer.update(this.owed);
    if (this.face) {
      const off = Math.hypot(player.x - at.x, player.z - at.z) < 7 ? turn(Math.atan2(player.x - at.x, player.z - at.z) - body.rotation.y) : 0;
      this.gaze += (Math.max(-0.75, Math.min(0.75, off * 0.8)) * (this.gesture > 0 ? 0.5 : 1) - this.gaze) * damp(3, this.owed);
      this.face.quaternion.premultiply(SPIN.setFromAxisAngle(UP, this.gaze));
    }
    this.owed = 0;
    body.traverse((o) => { if (o instanceof Mesh) o.castShadow = shadows && far < 20; });
  }

  private fly([r, h, v]: readonly [number, number, number], dt: number): void {
    this.phase += (v / r) * dt;
    const [s, c] = [Math.sin(this.phase), Math.cos(this.phase)];
    this.at.set(this.role.x + c * r, heightAt(this.role.x, this.role.z) + h + Math.sin(this.phase * 2.3) * 1.5, this.role.z + s * r);
    this.heading = Math.atan2(-s, c);
    if (this.body) this.body.rotation.y = this.heading;
  }

  private live(dt: number, player: Vector3): void {
    const { role, at } = this;
    if (this.gesture > 0) {
      this.gesture -= dt;
      if (this.gesture <= 0) this.play(role.stand ?? 'idle');
      return;
    }
    // Somebody built a house right here: step outside.
    if (role.roam && this.housed(at.x, at.z)) {
      const a = Math.random() * 6.283;
      const [x, z] = [role.x + Math.cos(a) * 12, role.z + Math.sin(a) * 12];
      if (!this.blocked(x, z)) at.set(x, this.floor(x, z), z);
      return;
    }
    if (role.person) {
      const to = Math.atan2(player.x - at.x, player.z - at.z);
      const close = Math.hypot(player.x - at.x, player.z - at.z) < 4;
      if (!close) this.heading = role.yaw;
      else if (Math.abs(turn(to - this.heading)) > 1.1) this.heading = to;
      return;
    }
    if (!role.roam) {
      // Turns to whoever comes close, and back again.
      const near = Math.hypot(player.x - at.x, player.z - at.z) < 4 && !role.stand && role.says;
      this.heading = near ? Math.atan2(player.x - at.x, player.z - at.z) : role.yaw;
      return;
    }
    if (!this.goal) {
      this.wait -= dt;
      if (this.wait > 0) return;
      this.wait = 3 + Math.random() * 7;
      const [a, d] = [Math.random() * 6.283, Math.sqrt(Math.random()) * role.roam];
      const [x, z] = [role.x + Math.cos(a) * d, role.z + Math.sin(a) * d];
      if (!this.clear(x, z)) return;
      this.goal = [x, z];
      this.play('walk');
      if (this.now) this.now.timeScale = (role.pace ?? 1.2) / (1.25 * (role.scale ?? 1));
    }
    const [dx, dz] = [this.goal[0] - at.x, this.goal[1] - at.z];
    const d = Math.hypot(dx, dz);
    const step = (role.pace ?? 1.2) * dt;
    if (d < step + 0.1 || Math.hypot(player.x - at.x, player.z - at.z) < 1.5) {
      this.goal = null;
      this.play('idle');
      return;
    }
    this.heading = Math.atan2(dx, dz);
    at.x += (dx / d) * step;
    at.z += (dz / d) * step;
    at.y = this.floor(at.x, at.z);
  }

  /** Whether the whole way there is free and gentle. */
  private clear(x: number, z: number): boolean {
    const { at } = this;
    const d = Math.hypot(x - at.x, z - at.z);
    if (d < 1.5) return false;
    for (let t = 0.5; t <= d; t += 0.5) {
      const [px, pz] = [at.x + ((x - at.x) * t) / d, at.z + ((z - at.z) * t) / d];
      if (this.blocked(px, pz) || Math.abs(heightAt(px, pz) - heightAt(px + 0.5, pz)) > 0.3 || Math.abs(heightAt(px, pz) - heightAt(px, pz + 0.5)) > 0.3) return false;
    }
    return true;
  }
  blocked: (x: number, z: number) => boolean = () => false;
  housed: (x: number, z: number) => boolean = () => false;
}

/** People, animals, spirit beasts and monsters of the world. None of them fights yet. */
export class Folk {
  readonly group = new Group();
  readonly all = ROLES.map((r) => new Dweller(r));
  shadows = true;
  private readonly view = new Frustum();
  private readonly matrix = new Matrix4();

  constructor(blocked: Dweller['blocked'], housed: Dweller['housed']) {
    for (const d of this.all) Object.assign(d, { blocked, housed });
  }

  /** Whoever is close enough to talk to. */
  near(x: number, z: number): Dweller | null {
    let [best, reach]: [Dweller | null, number] = [null, TALK];
    for (const d of this.all) {
      const far = Math.hypot(d.at.x - x, d.at.z - z);
      if (d.talks && far < reach) [best, reach] = [d, far];
    }
    return best;
  }

  /** Keeps somebody from walking through the others. Returns how far to step aside. */
  aside(x: number, y: number, z: number): [number, number] {
    for (const d of this.all) {
      if (!d.body || d.role.flight || Math.abs(d.at.y - y) > 2) continue;
      const r = d.girth;
      const [dx, dz] = [x - d.at.x, z - d.at.z];
      const far = Math.hypot(dx, dz);
      if (far < r && far > 0.01) return [(dx / far) * (r - far), (dz / far) * (r - far)];
    }
    return [0, 0];
  }

  update(dt: number, player: Vector3, cam: PerspectiveCamera): void {
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const d of this.all) d.update(dt, player, cam, this.view, this.group, this.shadows);
  }
}
