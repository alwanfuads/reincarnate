import {
  BANNERS, FOXES, GARDEN_BRIDGES, HALLS, LAMPS, LOTS, PONDS, SAKURA, SURFACE, TOROS, UV_RANGE, WATER_Y, createRng, sakuraHeight, sakuraWeight, shoreDistance,
  type Hall, heightAt, lerp, noise,
} from '@reincarnate/shared';
import {
  AdditiveBlending, Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Sphere, Texture, Vector3,
  type PerspectiveCamera,
} from 'three';
import { loadTexture } from '../core/ktx2';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { QualityPreset } from '../core/quality';
import { createFauna, createReeds, type Resting } from './pond-life';
import { FOG_GLSL, G, PETAL_GLSL, SURFACE_GLSL, WIND_GLSL, patchMaterial } from './uniforms';

const UP = new Vector3(0, 1, 0);
/** Farther than this nothing of the sanctuary is drawn. */
const REACH = 900;
/** Points above every tall part: if the hills hide all of them, nothing can be seen. */
const TALL: readonly (readonly [number, number, number])[] = [
  ...Object.values(HALLS).flatMap((h) => [-16, 0, 16].map((o) => [SAKURA.x - h.x + o, h.y + 62, SAKURA.z - h.z] as const)),
  ...[-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [SAKURA.x + i * 110, 42, SAKURA.z + j * 110] as const)),
];

/** A building at three levels: outline plus trimmings up close, a light copy from afar. */
interface Piece { big: Mesh; fine: Mesh | null; lite: Mesh | null; at: Vector3; radius: number; group: string }

const BALL = new Sphere();
/** Many copies of one small model; the nearest few get full detail. */
export class Crowd {
  private readonly at: Vector3[];
  private state = -1;

  constructor(private readonly big: InstancedMesh, private readonly lite: InstancedMesh, private readonly poses: readonly Matrix4[], world: Matrix4, private readonly share: number) {
    this.at = poses.map((m) => new Vector3().setFromMatrixPosition(m).applyMatrix4(world));
    for (const m of [big, lite]) {
      poses.forEach((a, i) => m.setMatrixAt(i, a));
      m.computeBoundingSphere();
    }
  }

  /** Copies out of view are skipped, unless near enough for their shadow or reflection to show. */
  update(eye: Vector3, reach: number, view?: Frustum): void {
    let near = 0;
    let far = 0;
    let state = 0;
    this.at.forEach((p, i) => {
      const d = p.distanceTo(eye);
      const close = d < reach * this.share;
      // A lamp is a few pixels tall from here on.
      const gone = d > reach * 6 || (d > 30 && view !== undefined && !view.intersectsSphere(BALL.set(p, 5)));
      state = (state * 31 + (close ? i + 1 : gone ? i + 1001 : 0)) % 1000003;
      if (gone) return;
      if (close) this.big.setMatrixAt(near++, this.poses[i]!);
      else this.lite.setMatrixAt(far++, this.poses[i]!);
    });
    if (state !== this.state) this.big.instanceMatrix.needsUpdate = this.lite.instanceMatrix.needsUpdate = true;
    this.state = state;
    this.big.count = near;
    this.lite.count = far;
    this.big.visible = near > 0;
    this.lite.visible = far > 0;
  }
}
/** Cuts a model into square plots that can be culled one by one; all share its vertices. */
function squares(g: BufferGeometry, size: number): BufferGeometry[] {
  const [idx, pos] = [g.index!, g.getAttribute('position')];
  const plots = new Map<string, number[]>();
  for (let t = 0; t < idx.count; t += 3) {
    const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    const at = (o: number) => Math.floor(v.reduce((s, i) => s + pos.getComponent(i, o), 0) / 3 / size);
    const key = `${at(0)},${at(2)}`;
    const list = plots.get(key) ?? [];
    list.push(...v);
    plots.set(key, list);
  }
  const [box, p] = [new Box3(), new Vector3()];
  return [...plots.values()].map((list) => {
    const part = new BufferGeometry().setIndex(list);
    for (const [n, a] of Object.entries(g.attributes)) part.setAttribute(n, a);
    box.makeEmpty();
    for (const i of list) box.expandByPoint(p.fromBufferAttribute(pos, i));
    part.boundingSphere = box.getBoundingSphere(new Sphere());
    return part;
  });
}
/** Draws `big`, but lets its light copy cast the shadow: both share one buffer and differ in the drawn range. */
function withLightShadow(big: BufferGeometry, lite: BufferGeometry): { geometry: BufferGeometry; bind: (m: Mesh) => void } {
  const geometry = mergeGeometries([big, lite]);
  const n = big.index!.count;
  geometry.setDrawRange(0, n);
  return {
    geometry,
    bind: (m) => {
      m.onBeforeShadow = () => geometry.setDrawRange(n, lite.index!.count);
      m.onAfterShadow = () => geometry.setDrawRange(0, n);
    },
  };
}
/** Models that merge into one far-away silhouette together. */
const GROUPS: Record<string, string> = {
  keep: 'castle', gate: 'castle', wing: 'castle', turret: 'castle', gallery: 'castle', walls: 'castle',
  pagoda: 'village', watch: 'village', manor: 'village', cottage: 'village', hut: 'village', boathouse: 'village', fences: 'village', arches: 'village',
};
interface Guardian { full: Mesh; lite: Mesh; far: Mesh; at: Vector3; size: number }

/** The Imperial Sakura Sanctuary: architecture, guardians, koi, lotus, silk and petals. */
export class Sanctuary {
  readonly group = new Group();
  /** Left out of water reflections. */
  get unreflected(): { visible: boolean }[] { return [...this.skip, ...this.details]; }
  private readonly skip: { visible: boolean }[] = [];
  private readonly pieces: Piece[] = [];
  private readonly crowds: Crowd[] = [];
  /** A whole castle or village in one draw call, for when every part of it is far away. */
  private readonly skylines = new Map<string, { near: Mesh; far: Mesh; at: Vector3; radius: number }>();
  private readonly details: Mesh[] = [];
  private paving: Mesh | null = null;
  private readonly guardians: Guardian[] = [];
  private readonly petals: Mesh<InstancedBufferGeometry>;
  private readonly petalAmount = { value: 0 };
  private petalCount = 400;
  private fineReach = 60;
  private readonly view = new Frustum();
  private readonly matrix = new Matrix4();
  private loading: Promise<void> | null = null;
  private readonly near = new Group();

  constructor() {
    this.group.position.set(SAKURA.x, 0, SAKURA.z);
    this.group.rotation.y = Math.PI;
    const koi = createKoi([[...PONDS[0], 24, 0.2, 0.78], [-4, 60, 14, 5.5, 8, 0.3, 0.9], [...PONDS[2], 5, 0.3, 0.6], [...PONDS[3], 6, 0.3, 0.65]], 0.55, 0.38);
    this.group.updateMatrixWorld(true);
    const lotus = createLotus(this.group.matrixWorld);
    this.crowds.push(lotus.crowd);
    const halos = createHalos();
    const life = createShoreLife();
    this.near.add(koi, ...life, ...lotus.meshes, createBanners(), halos);
    this.petals = createPetals(this.petalAmount);
    this.group.add(this.near);
    this.skip.push(koi, life[1]!, ...lotus.meshes, halos, this.petals);
    this.group.updateMatrixWorld(true);
  }

  /** Lives outside the turned group, because it follows the camera. */
  get drift(): Mesh { return this.petals; }

  applyQuality(q: QualityPreset): void {
    this.fineReach = 62 * q.lodScale + 14;
    this.petalCount = Math.round(q.rainDrops * 0.42);
  }

  /** Fetches the models once. Safe to call again. */
  load(): Promise<void> {
    this.loading ??= this.build().catch((e: unknown) => {
      this.loading = null;
      console.warn('Sanctuary models failed to load', e);
    });
    return this.loading;
  }

  update(player: Vector3, cam: PerspectiveCamera): void {
    const p = cam.position;
    const d = Math.hypot(p.x - SAKURA.x, p.z - SAKURA.z);
    this.group.visible = d < REACH && (d < 330 || this.inSight(p));
    this.near.visible = d < 330;
    const amount = sakuraWeight(player.x, player.z);
    this.petalAmount.value = amount;
    this.petals.visible = amount > 0.02;
    this.petals.geometry.instanceCount = Math.round(this.petalCount * amount);
    if (!this.group.visible) return;
    const close = new Set<string>();
    for (const f of this.pieces) {
      const gap = f.at.distanceTo(p) - f.radius;
      if (f.fine) f.fine.visible = gap < this.fineReach * 0.5;
      const full = !f.lite || gap < this.fineReach;
      // Paving seen edge-on from the next valley is a thread thinner than a pixel.
      f.big.visible = full && (f.big !== this.paving || d < 420);
      if (f.lite) f.lite.visible = !full;
      if (full) close.add(f.group);
    }
    for (const [name, s] of this.skylines) {
      const whole = !close.has(name);
      const far = s.at.distanceTo(p) > s.radius + this.fineReach * 2.5;
      s.near.visible = whole && !far;
      s.far.visible = whole && far;
    }
    for (const f of this.pieces) if (f.lite && f.group && !close.has(f.group)) f.lite.visible = false;
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const c of this.crowds) c.update(p, this.fineReach, this.view);
    for (const g of this.guardians) {
      const d = g.at.distanceTo(p) / g.size;
      const [full, lite] = [this.fineReach * 0.6 - 10, this.fineReach * 1.9];
      g.full.visible = d < full;
      g.lite.visible = d >= full && d < lite;
      g.far.visible = d >= lite && d < 480;
    }
  }

  private seen = true;
  private readonly seenFrom = new Vector3(Infinity);

  /** Whether any tall part shows over the hills between; looked up again after a few steps. */
  private inSight(eye: Vector3): boolean {
    if (eye.distanceToSquared(this.seenFrom) < 9) return this.seen;
    this.seenFrom.copy(eye);
    this.seen = TALL.some(([x, y, z]) => {
      for (let t = 0.02; t < 0.9; t += 0.02) if (heightAt(lerp(eye.x, x, t), lerp(eye.z, z, t)) > lerp(eye.y, y, t)) return false;
      return true;
    });
    return this.seen;
  }

  private async build(): Promise<void> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const base = `${import.meta.env.BASE_URL}models/`;
    const [halls, fox, coat, relief] = await Promise.all([
      loader.loadAsync(`${base}sanctuary.glb`), loader.loadAsync(`${base}fox.glb`), loadTexture('fox-color', { color: true }), loadTexture('fox-normal'),
    ]);
    const stone = architecture();
    const model = (name: string): BufferGeometry | null => {
      const m = halls.scene.getObjectByName(name);
      if (!(m instanceof Mesh)) return null;
      const g = m.geometry as BufferGeometry;
      // Own names keep three.js from applying its usual meaning to packed data.
      for (const [from, to] of [['color', 'aTone'], ['uv', 'aUv'], ['_kind', 'aKind']] as const) {
        if (!g.hasAttribute(from)) continue;
        g.setAttribute(to, g.getAttribute(from));
        g.deleteAttribute(from);
      }
      return g;
    };
    const merged: Record<string, [near: BufferGeometry[], far: BufferGeometry[]]> = { castle: [[], []], village: [[], []] };
    const light: Record<string, ReturnType<typeof withLightShadow>> = {};
    const place = (name: string, x: number, y: number, z: number) => {
      const make = (part: string): Mesh | null => {
        const g = model(part);
        if (!g) return null;
        const m = new Mesh(g, stone);
        m.position.set(x, y, z);
        m.receiveShadow = true;
        this.group.add(m);
        return m;
      };
      const big = make(name)!;
      big.castShadow = name !== 'paving';
      if (name === 'paving') {
        // In squares, so the half behind the viewer costs nothing.
        for (const g of squares(big.geometry, 60)) {
          const part = new Mesh(g, stone);
          part.receiveShadow = true;
          big.add(part);
        }
        big.geometry = big.geometry.clone();
        big.geometry.setDrawRange(0, 0);
        this.paving = big;
      }
      const fine = make(`${name}_fine`);
      const lite = make(`${name}_lite`);
      if (fine) this.details.push(fine);
      if (lite) {
        const shared = (light[name] ??= withLightShadow(big.geometry, lite.geometry));
        big.geometry = shared.geometry;
        shared.bind(big);
      }
      const group = GROUPS[name] ?? '';
      if (group && lite) {
        merged[group]![0].push(model(`${name}_mid`)!.clone().translate(x, y, z));
        merged[group]![1].push(model(`${name}_far`)!.clone().translate(x, y, z));
      }
      big.geometry.computeBoundingSphere();
      const s = big.geometry.boundingSphere!;
      this.pieces.push({ big, fine, lite, at: big.localToWorld(s.center.clone()), radius: s.radius * 0.8, group });
    };
    for (const n of ['walls', 'paving', 'rails', 'bridge'] as const) place(n, 0, 0, 0);
    for (const [n, h] of Object.entries(HALLS) as [Hall, (typeof HALLS)[Hall]][]) place(n.replace('2', ''), h.x, h.y, h.z);
    for (const l of LOTS) place(l.model, l.x, l.y, l.z);
    place('arches', 0, 0, 0);
    place('fences', 0, 0, 0);
    for (const [name, parts] of Object.entries(merged)) {
      const [near, far] = parts.map((p) => {
        const m = new Mesh(mergeGeometries(p), stone);
        m.visible = false;
        this.group.add(m);
        return m;
      }) as unknown as [Mesh, Mesh];
      near.geometry.computeBoundingSphere();
      const { center, radius } = near.geometry.boundingSphere!;
      this.skylines.set(name, { near, far, at: near.localToWorld(center.clone()), radius });
    }

    const flock = (g: BufferGeometry, n: number, shadow: boolean): InstancedMesh => {
      const m = new InstancedMesh(g, stone, n);
      m.receiveShadow = true;
      m.castShadow = shadow;
      this.group.add(m);
      return m;
    };
    const spread = (name: string, at: readonly Matrix4[], shadow: boolean, share = 0.5) => {
      const lite = model(`${name}_lite`);
      const big = model(name)!;
      const fine = model(`${name}_fine`);
      if (lite) {
        this.crowds.push(new Crowd(flock(fine ? mergeGeometries([big, fine]) : big, at.length, shadow), flock(lite, at.length, false), at, this.group.matrixWorld, share));
        return;
      }
      const m = flock(big, at.length, shadow);
      at.forEach((a, i) => m.setMatrixAt(i, a));
      m.computeBoundingSphere();
    };
    spread('lamp', LAMPS.map(([x, z, s], i) => pose(x, onPaving(x, z), z, (i % 3) * 0.1, s)), true, 0.35);
    spread('toro', TOROS.map(([x, z, s], i) => pose(x, onPaving(x, z), z, i, s)), true);
    spread('mast', BANNERS.map(([x, z, h], i) => pose(x, onPaving(x, z), z, bannerTurn(i), h / 9)), false);
    spread('plinth', FOXES.map((f) => pose(f.x, f.y, f.z, 0, f.size)), true, 0.6);

    const skin = marble(coat, relief);
    const shape = (n: string) => (fox.scene.getObjectByName(n) as Mesh).geometry;
    const guardian = withLightShadow(shape('fox_full'), shape('fox_lite'));
    for (const f of FOXES) {
      const make = (g: BufferGeometry): Mesh => {
        const m = new Mesh(g, skin);
        m.position.set(f.x, f.y + 3.98 * f.size, f.z + 0.3 * f.size);
        m.rotation.y = f.turn;
        m.scale.setScalar(f.size * 0.86);
        m.castShadow = m.receiveShadow = true;
        this.group.add(m);
        m.updateWorldMatrix(true, false);
        return m;
      };
      const full = make(guardian.geometry);
      guardian.bind(full);
      const far = make(shape('fox_far'));
      if (f.size < 0.8) this.skip.push(far);
      this.guardians.push({ full, lite: make(shape('fox_lite')), far, at: full.getWorldPosition(new Vector3()), size: f.size });
    }
    this.group.updateMatrixWorld(true);
  }
}

const onPaving = (x: number, z: number): number => sakuraHeight(x, z) + 0.06;
const bannerTurn = (i: number): number => (i % 2 ? Math.PI : 0);
export const pose = (x: number, y: number, z: number, turn: number, s: number): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(s, s, s));

/** One material for every building: the surface kind picks tiles, masonry, lacquer, gold or lit paper. */
function architecture(): MeshLambertMaterial {
  const K = SURFACE;
  return patchMaterial(new MeshLambertMaterial({ side: DoubleSide }), {
    key: 'architecture',
    vertexPars: /* glsl */ `
      attribute vec4 aTone;
      attribute vec2 aUv;
      attribute float aKind;
      varying vec4 vTone;
      varying vec2 vM;
      varying float vSort;`,
    position: `vTone = vec4(aTone.rgb * aTone.rgb, aTone.a); vM = aUv * ${UV_RANGE.toFixed(1)}; vSort = aKind;`,
    fragmentPars: /* glsl */ `
      varying vec4 vTone;
      varying vec2 vM;
      varying float vSort;
      uniform sampler2D uNoise;
      uniform vec3 uSunColor, uZenith;
      uniform float uDay, uWet;
      ${SURFACE_GLSL}
      ${PETAL_GLSL}
      float gGloss = 0.0, gMetal = 0.0;
      vec3 gLit = vec3(0.0);
      float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }`,
    bumpy: true,
    color: /* glsl */ `
      int sort = int(vSort + 0.5);
      vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
      if (!gl_FrontFacing) wn = -wn;
      float far = distance(vWorld, cameraPosition);
      vec3 base = vTone.rgb;
      float open = vTone.a;
      float mid = texture2D(uNoise, vWorld.xz * 0.05 + vWorld.y * 0.031).g;
      // Directions of the surface coordinates in the world, for pattern relief.
      vec3 dpx = dFdx(vWorld), dpy = dFdy(vWorld);
      vec2 dux = dFdx(vM), duy = dFdy(vM);
      float det = dux.x * duy.y - duy.x * dux.y;
      vec3 T = normalize((dpx * duy.y - dpy * dux.y) * sign(det) + vec3(1e-7));
      vec3 B = normalize((dpy * dux.x - dpx * duy.x) * sign(det) + vec3(1e-7));
      float texel = max(length(dux), length(duy));
      if (sort == ${K.tile}) {
        // Rows of half-round tiles over flat ones.
        float fade = smoothstep(0.2, 0.05, texel);
        float x = vM.x / 0.36;
        float fx = fract(x) - 0.5;
        float roll = smoothstep(0.3, 0.16, abs(fx));
        float y = vM.y / 0.42;
        float fy = fract(y);
        float id = h21(floor(vec2(x + 0.5, y)));
        gBump += T * clamp(fx * 3.4, -1.0, 1.0) * roll * 1.1 * fade;
        gBump -= B * smoothstep(0.16, 0.0, fy) * 0.9 * fade;
        base *= mix(0.84, mix(0.5, 1.06, roll) * mix(0.6, 1.0, smoothstep(0.0, 0.14, fy)) * (0.86 + id * 0.3), fade);
        base *= 0.78 + mid * 0.5;
        // Lichen in the valleys.
        base = mix(base, vec3(0.05, 0.065, 0.035), smoothstep(0.62, 0.8, mid + (1.0 - roll) * 0.08) * 0.4);
        gGloss = 0.3;
      } else if (sort == ${K.ashlar}) {
        vec2 q = vM / vec2(1.35, 0.82);
        float row = floor(q.y);
        q.x += h21(vec2(row, 3.0)) * 7.0;
        q.x += (h21(vec2(floor(q.x), row)) - 0.5) * 0.3 * smoothstep(0.5, 0.0, abs(fract(q.x) - 0.5));
        vec2 f = fract(q) - 0.5;
        float id = h21(vec2(floor(q.x), row));
        vec2 e = smoothstep(vec2(0.5), vec2(0.42, 0.4), abs(f) + (mid - 0.5) * 0.05);
        float joint = e.x * e.y;
        float fade = smoothstep(0.5, 0.1, texel);
        gBump += (T * f.x * smoothstep(0.25, 0.5, abs(f.x)) + B * f.y * smoothstep(0.25, 0.5, abs(f.y))) * 1.6 * fade;
        float tone = triTex(uCliff, vWorld * 0.33 + id * 3.0, wn, 1.0, 0.9);
        base *= (0.66 + id * 0.5) * tone * mix(1.0, mix(0.3, 1.0, joint), fade);
        base = mix(base, vec3(0.05, 0.075, 0.02) * (0.5 + tone * 0.6), smoothstep(0.62, 0.84, mid + (1.0 - joint) * 0.22 + (1.0 - open) * 0.12) * 0.75);
      } else if (sort == ${K.flagstone}) {
        vec2 q = vM / vec2(1.15, 0.72);
        float row = floor(q.y);
        q.x += h21(vec2(row, 8.0)) * 5.0;
        vec2 f = fract(q) - 0.5;
        float id = h21(vec2(floor(q.x), row));
        vec2 e = smoothstep(vec2(0.5), vec2(0.465, 0.445), abs(f));
        float joint = e.x * e.y;
        float fade = smoothstep(0.35, 0.06, texel);
        float tone = flatTex(uMoss, vWorld.xz * 0.5 + id * 5.0, 1.0, 0.22 * fade);
        float worn = texture2D(uNoise, vWorld.xz * 0.11).r;
        base *= (0.62 + id * 0.3 + worn * 0.25) * mix(1.0, tone, 0.35) * mix(vec3(0.94, 0.97, 1.05), vec3(1.07, 1.0, 0.92), fract(id * 7.3));
        vec3 moss = vec3(0.055, 0.085, 0.022);
        base = mix(base, moss, mix(0.1, 1.0 - joint, fade) * 0.75);
        base = mix(base, moss, smoothstep(0.66, 0.86, mid) * 0.35);
        gGloss = 0.05 + uWet * 0.5;
      } else if (sort == ${K.carved}) {
        float tone = triTex(uCliff, vWorld * 0.5, wn, 1.0, 0.5);
        float grain = far < 30.0 ? triTex(uPebbles, vWorld * 1.1, wn, 0.3, 0.4) : 1.0;
        base *= mix(1.0, tone, 0.7) * mix(1.0, grain, 0.4) * (0.8 + mid * 0.4);
        base = mix(base, vec3(0.055, 0.08, 0.022), smoothstep(0.58, 0.85, mid + (1.0 - open) * 0.3) * 0.5);
      } else if (sort == ${K.timber}) {
        float grain = texture2D(uNoise, vec2(vM.x + vM.y, vM.y * 0.07 + vM.x * 0.05) * vec2(0.55, 1.0)).r;
        base *= 0.82 + grain * 0.38;
        gGloss = 0.16;
      } else if (sort == ${K.plaster}) {
        base *= 0.88 + mid * 0.2;
        // Rain streaks below the eaves.
        base *= 1.0 - 0.14 * smoothstep(0.5, 0.75, texture2D(uNoise, vec2(vM.x * 0.3, vM.y * 0.02)).r);
      } else if (sort == ${K.gold}) {
        gMetal = 1.0;
        base *= 0.55 + mid * 0.35;
      } else if (sort == ${K.rafters}) {
        float fade = smoothstep(0.2, 0.05, texel);
        base *= mix(0.62, mix(0.3, 1.0, step(0.45, fract(vM.x / 0.5))), fade);
      } else {
        // Paper windows behind a fine lattice, lit from within.
        vec2 q = vM / vec2(0.34, 0.42);
        vec2 f = abs(fract(q) - 0.5);
        float fade = smoothstep(0.24, 0.06, texel);
        float bar = max(smoothstep(0.4, 0.45, f.x), smoothstep(0.42, 0.46, f.y));
        float pane = h21(floor(vM / 2.4));
        vec3 paper = base * (0.75 + 0.35 * texture2D(uNoise, vM * 0.21).r + pane * 0.2);
        float dark = mix(0.25, bar, fade);
        gLit = paper * vec3(1.15, 0.72, 0.36) * (1.0 - dark * 0.9) * mix(1.5, 0.95, uDay);
        base = mix(paper * 0.35, vec3(0.09, 0.03, 0.02), dark);
      }
      float fallen = wn.y > 0.8 && (sort == ${K.flagstone} || sort == ${K.carved} || sort == ${K.tile}) ? petals(vWorld.xz, petalBed(vWorld.xz) * (0.4 + mid * 0.6), far) : 0.0;
      base = mix(base, PETAL * 0.85, min(1.0, fallen));
      base *= mix(0.2, 1.06, open) * (1.0 - uWet * 0.25);
      gBump *= smoothstep(160.0, 40.0, far);
      diffuseColor.rgb = base;`,
    glow: /* glsl */ `
      {
        vec3 N = inverseTransformDirection(normal, viewMatrix);
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 R = reflect(V, N);
        float s = max(dot(R, uSunDir), 0.0);
        vec3 sky = mix(uFogColor * 0.7, uZenith, clamp(R.y, 0.0, 1.0)) * (0.35 + 0.65 * smoothstep(-0.4, 0.3, R.y));
        float fres = pow(1.0 - max(dot(-V, N), 0.0), 5.0);
        float gloss = gGloss + uWet * 0.12;
        outgoingLight += (uSunColor * pow(s, 26.0) * 0.22 + sky * (0.05 + fres * 0.5)) * gloss * vTone.a;
        vec3 tint = vec3(1.0, 0.62, 0.2);
        outgoingLight += gMetal * tint * (sky * 0.5 + uSunColor * (pow(s, 9.0) * 0.45 + pow(s, 60.0) * 1.2)) * (0.25 + 0.75 * vTone.a);
        outgoingLight += gLit;
      }`,
  });
}

/** Guardian statue: baked colour and world-space fur relief, with gilding and glowing eyes. */
function marble(map: Texture, relief: Texture): MeshLambertMaterial {
  return patchMaterial(new MeshLambertMaterial({ map }), {
    key: 'guardian',
    uniforms: { uRelief: { value: relief } },
    vertexPars: 'varying vec2 vYaw;',
    position: 'vYaw = normalize(modelMatrix[0].xz);',
    fragmentPars: /* glsl */ `
      uniform sampler2D uRelief;
      uniform vec3 uSunColor;
      uniform float uTime, uDay;
      varying vec2 vYaw;
      vec3 gBump = vec3(0.0);
      float gGilt = 0.0, gEye = 0.0;`,
    bumpy: true,
    color: /* glsl */ `
      vec3 r = texture2D(uRelief, vMapUv).rgb * 2.0 - 1.0;
      r = normalize(vec3(vYaw.x * r.x - vYaw.y * r.z, r.y, vYaw.y * r.x + vYaw.x * r.z));
      gBump = (r - inverseTransformDirection(normalize(vNormal), viewMatrix)) * 0.95;
      vec3 c = diffuseColor.rgb;
      gEye = smoothstep(0.6, 0.85, c.r) * smoothstep(0.3, 0.1, c.b);
      gGilt = smoothstep(0.08, 0.2, c.g - c.b) * smoothstep(0.12, 0.25, c.r) * (1.0 - gEye);
      diffuseColor.rgb = mix(c * vec3(1.12, 1.1, 1.1), c * 0.6, gGilt);`,
    glow: /* glsl */ `
      {
        vec3 N = inverseTransformDirection(normal, viewMatrix);
        vec3 R = reflect(normalize(vWorld - cameraPosition), N);
        float s = max(dot(R, uSunDir), 0.0);
        outgoingLight += gGilt * vec3(1.0, 0.62, 0.2) * (uFogColor * 0.35 + uSunColor * (pow(s, 9.0) * 0.45 + pow(s, 50.0)));
        outgoingLight += gEye * vec3(1.0, 0.55, 0.12) * (1.5 + 0.6 * sin(uTime * 1.3)) * mix(1.6, 0.9, uDay);
      }`,
  });
}

const instanced = (base: BufferGeometry, n: number): InstancedBufferGeometry => {
  const g = new InstancedBufferGeometry();
  g.setIndex(base.index);
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  g.instanceCount = n;
  return g;
};

/** Koi that circle their ponds just below the surface; all motion happens in the vertex shader. */
/** A school per pond: centre, radii, how many, and the share of the radius they keep to. */
export function createKoi(ponds: readonly (readonly [x: number, z: number, rx: number, rz: number, n: number, lo: number, hi: number])[], size = 1, murk = 0.2): Mesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const rows = 9;
  const sides = 8;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const w = j === 0 ? 0.03 : 0.15 * Math.sin(Math.min(1, t * 1.05 + 0.17) * Math.PI) ** 0.7 * (1 - t * 0.35) + 0.012;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 6.283;
      pos.push(Math.cos(a) * w * 0.82, Math.sin(a) * w, 0.5 - t);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) {
    const [a, b] = [j * sides + i, j * sides + ((i + 1) % sides)];
    idx.push(a, b, a + sides, b, b + sides, a + sides);
  }
  for (let i = 1; i < sides - 1; i++) idx.push(0, i + 1, i);
  const fin = (...v: number[]) => { const k = pos.length / 3; pos.push(...v); for (let i = 1; i < v.length / 3 - 1; i++) idx.push(k, k + i, k + i + 1); };
  // Flowing tail, lying flatter than in life so it reads from above.
  fin(0, 0, -0.44, 0.03, 0.02, -0.6, 0.17, 0.03, -0.86, 0.02, 0.02, -0.72);
  fin(0, 0, -0.44, -0.03, -0.01, -0.6, -0.17, -0.02, -0.86, -0.02, 0.01, -0.72);
  for (const s of [-1, 1]) { fin(s * 0.09, -0.03, 0.22, s * 0.3, -0.05, 0.12, s * 0.27, -0.05, 0.02, s * 0.1, -0.03, 0.12); fin(s * 0.06, -0.04, -0.12, s * 0.17, -0.06, -0.2, s * 0.06, -0.04, -0.2); }
  const base = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)).setIndex(idx);
  const rng = createRng(61);
  const path: number[] = [];
  const look: number[] = [];
  for (const [x, z, rx, rz, n, lo, hi] of ponds) {
    for (let i = 0; i < n; i++) {
      const e = lo + (hi - lo) * Math.sqrt(rng());
      path.push(x, z, rx * e, rz * e);
      look.push(rng(), rng(), (1.05 + rng() * 0.75) * size, (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.5));
    }
  }
  const g = instanced(base, path.length / 4);
  g.setAttribute('aPath', new InstancedBufferAttribute(new Float32Array(path), 4));
  g.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(look), 4));
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, side: DoubleSide, uniforms: { ...G, uMurk: { value: murk } },
    vertexShader: /* glsl */ `
      attribute vec4 aPath, aLook;
      uniform float uTime;
      varying vec3 vWorld, vBody;
      varying vec2 vSeed;
      varying float vUp;
      vec2 swim(float a) {
        float k = 1.0 + 0.16 * sin(a * 3.0 + aLook.x * 20.0) + 0.09 * sin(a * 5.0 + aLook.y * 30.0);
        return aPath.xy + vec2(cos(a), sin(a)) * aPath.zw * k;
      }
      void main() {
        float pace = aLook.w * 1.1 / max(aPath.z, aPath.w);
        float a = aLook.x * 6.283 + uTime * pace + 0.25 * sin(uTime * 0.21 + aLook.y * 20.0);
        vec2 at = swim(a);
        vec2 to = normalize(swim(a + sign(pace) * 0.02) - at);
        // The body bends in a travelling wave that grows towards the tail.
        float s = position.z;
        float wave = sin(uTime * (4.0 + aLook.y * 2.0) + s * 5.0 + aLook.x * 40.0) * 0.075 * pow(0.62 - s, 1.5);
        vec3 p = vec3(position.x + wave, position.y, s) * aLook.z;
        vec2 xz = at + to * p.z + vec2(to.y, -to.x) * p.x;
        vBody = position;
        vUp = position.y;
        vSeed = aLook.xy;
        float depth = 0.2 + aLook.y * 0.28 + 0.06 * sin(uTime * 0.4 + aLook.x * 30.0);
        vWorld = (modelMatrix * vec4(xz.x, ${WATER_Y.toFixed(1)} - depth + p.y * 0.8, xz.y, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform vec3 uSunColor;
      uniform float uDay, uTime, uMurk;
      varying vec3 vWorld, vBody;
      varying vec2 vSeed;
      varying float vUp;
      ${FOG_GLSL}
      void main() {
        // Kohaku, showa and golden ogon.
        float n = texture2D(uNoise, vec2(vBody.x * 0.5, vBody.z * 0.42) + vSeed * 7.0).r;
        float k = texture2D(uNoise, vec2(vBody.x * 0.8, vBody.z * 0.7) + vSeed.yx * 5.0).g;
        vec3 white = vec3(0.92, 0.86, 0.8);
        vec3 red = mix(vec3(0.9, 0.16, 0.03), vec3(0.85, 0.06, 0.03), vSeed.y);
        vec3 c = mix(white, red, smoothstep(0.43, 0.46, n + (vSeed.x - 0.5) * 0.14));
        if (vSeed.y > 0.62) c = mix(c, vec3(0.03), smoothstep(0.6, 0.63, k));
        if (vSeed.x > 0.84) c = vec3(0.95, 0.55, 0.12) * (0.8 + n * 0.4);
        c *= 0.55 + 0.45 * smoothstep(-0.1, 0.12, vUp);
        vec3 V = normalize(vWorld - cameraPosition);
        float fres = 0.02 + 0.98 * pow(1.0 - max(-V.y, 0.0), 5.0);
        float caustic = texture2D(uNoise, vWorld.xz * 0.4 + uTime * 0.03).r;
        c *= (0.08 + uDay * 0.55) + uSunColor * 0.13 * (0.5 + caustic);
        c = mix(c, vec3(0.03, 0.16, 0.15) * (0.05 + uDay), uMurk);
        vec4 air = atmosphere(vWorld);
        float fin = smoothstep(-0.44, -0.6, vBody.z) * 0.35 + smoothstep(0.13, 0.28, abs(vBody.x)) * 0.5;
        gl_FragColor = vec4(mix(c, air.rgb, air.a), (1.0 - fres) * 0.95 * (1.0 - fin) * smoothstep(140.0, 90.0, distance(vWorld, cameraPosition)) * (1.0 - uMurk * 1.5 * smoothstep(8.0, 28.0, distance(vWorld, cameraPosition))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false;
  // After the water, which would otherwise bury them under its own depth tint.
  m.renderOrder = 2.2;
  return m;
}

const PETALS = [[9, 0.34, 1, '#f08fb0'], [8, 0.8, 0.92, '#f8b4c8'], [6, 1.2, 0.74, '#ffe0e6']] as const;
/** Lily pads with pink lotus blooms, rocking on the water. */
function lotusShape(detail: boolean): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const rng = createRng(67);
  const c = new Color();
  const put = (x: number, y: number, z: number, n: [number, number, number], s: number): number => {
    pos.push(x, y, z); nor.push(...n); col.push(c.r * s, c.g * s, c.b * s);
    return pos.length / 3 - 1;
  };
  const pad = (x: number, z: number, r: number, turn: number) => {
    c.set(rng() < 0.5 ? '#5f9a3e' : '#7aa843');
    const hub = put(x, 0.03, z, [0, 1, 0], 0.72);
    const n = detail ? 13 : 7;
    let prev = -1;
    for (let i = 0; i <= n; i++) {
      // A notch runs in from the rim; the edge curls up a little.
      const a = turn + 0.16 + (i / n) * (6.283 - 0.32);
      const k = put(x + Math.cos(a) * r, 0.05 + (i % 2) * 0.025 * r, z + Math.sin(a) * r, [Math.cos(a) * -0.25, 0.97, Math.sin(a) * -0.25], i % 2 ? 1.05 : 0.9);
      if (prev >= 0) idx.push(hub, k, prev);
      prev = k;
    }
  };
  const bloom = (x: number, z: number, s: number) => {
    for (const [n, tilt, len, hex] of (detail ? PETALS : PETALS.slice(1))) {
      c.set(hex);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + tilt * 3;
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        const w = 0.19 * s;
        const P = (t: number, side: number, up: number): [number, number, number] => {
          const out = Math.cos(tilt * (0.6 + t * 0.6)) * len * t * 0.55 * s;
          return [x + dx * out - dz * side * w, 0.1 + Math.sin(tilt * (0.6 + t * 0.6)) * len * t * 0.6 * s + up, z + dz * out + dx * side * w];
        };
        const nn: [number, number, number] = [-dx * 0.5, 0.85, -dz * 0.5];
        const q = [put(...P(0.05, 0, 0), nn, 0.75), put(...P(0.55, -1, 0.02 * s), nn, 0.98), put(...P(0.55, 1, 0.02 * s), nn, 0.98), put(...P(1, 0, 0), nn, 1.15), put(...P(0.5, 0, -0.03 * s), nn, 0.86)] as const;
        if (detail) idx.push(q[0], q[1], q[4], q[0], q[4], q[2], q[4], q[1], q[3], q[4], q[3], q[2]);
        else if (i % 2 === 0) idx.push(q[0], q[1], q[3], q[0], q[3], q[2]);
      }
    }
    if (!detail) return;
    c.set('#f2c14a');
    const top = put(x, 0.34 * s, z, [0, 1, 0], 1.1);
    for (let i = 0; i < 6; i++) put(x + Math.cos(i * 1.047) * 0.1 * s, 0.26 * s, z + Math.sin(i * 1.047) * 0.1 * s, [0, 1, 0], 0.9);
    for (let i = 0; i < 6; i++) idx.push(top, top + 1 + ((i + 1) % 6), top + 1 + i);
  };
  for (const [x, z, r] of [[0, 0, 0.72], [1.15, 0.5, 0.52], [-0.7, 1, 0.6], [0.3, -1.2, 0.48], [-1.2, -0.45, 0.42]] as const) pad(x, z, r, rng() * 6);
  bloom(0.45, 0.35, 1.15);
  bloom(-0.62, -0.35, 0.8);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  return g;
}

/** The same plants near and far; `world` is the placement of the sanctuary. */
function createLotus(world: Matrix4): { crowd: Crowd; meshes: InstancedMesh[] } {
  const rng = createRng(69);
  const at: Matrix4[] = [];
  for (let tries = 0; tries < 900 && at.length < 34; tries++) {
    const [px, pz, rx, rz] = PONDS[tries % 4]!;
    const a = rng() * 6.283;
    const x = px + Math.cos(a) * rx * (0.55 + rng() * 0.45);
    const z = pz + Math.sin(a) * rz * (0.55 + rng() * 0.45);
    const d = shoreDistance(x, z);
    // Keep the open water, the bridge and the cascades clear.
    if (d > -1.7 || d < -6.5 || (Math.abs(z - 13) < 4 && x < 36) || (x < -20 && z < 46) || (tries % 4 === 0 && Math.abs(x) < 9 && z < 60)) continue;
    // Lotus spreads from a few roots in sheltered mud, so the plants stand in colonies.
    if (noise(x / 6, z / 6, 913) < -0.05) continue;
    const s = 0.4 + rng() * 0.35;
    const p = new Vector3(x, WATER_Y, z);
    if (at.some((m) => new Vector3().setFromMatrixPosition(m).distanceTo(p) < 1.5)) continue;
    at.push(pose(x, WATER_Y, z, rng() * 6, s));
  }
  return lotusField(at, world, '#cbbcae');
}

/** Cattails in the soft bays, and the animals that wait there. */
function createShoreLife(): [Mesh, Mesh] {
  const rng = createRng(97);
  const reeds: Matrix4[] = [];
  for (let tries = 0; tries < 2600 && reeds.length < 48; tries++) {
    const [px, pz, rx, rz] = PONDS[tries % 4]!;
    const a = rng() * 6.283;
    const e = 0.85 + rng() * 0.35;
    const [x, z] = [px + Math.cos(a) * rx * e, pz + Math.sin(a) * rz * e];
    const y = sakuraHeight(x, z);
    // Not under the railing of the plaza, where the gardeners keep the view clear, nor in the current.
    if (y < WATER_Y - 0.5 || y > WATER_Y + 0.15 || noise(x / 7, z / 7, 917) < 0.08 || (z > 60 && Math.abs(x) < 22) || Math.abs(z - 13) < 3.5) continue;
    if (GARDEN_BRIDGES.some((b) => Math.hypot(x - b.x, z - b.z) < 5) || Math.hypot(x + 54, z - 29) < 7) continue;
    reeds.push(pose(x, y, z, rng() * 6, 0.6 + rng() * 0.45));
  }
  const wade = (kind: 'egret' | 'fishing', x: number, z: number, turn: number): Resting => [kind, x, Math.max(sakuraHeight(x, z), WATER_Y - 0.25) + 0.28, z, turn, 1];
  return [createReeds(reeds), createFauna([
    wade('fishing', -33.6, 50.5, 1.2), wade('egret', 29.5, 29.6, -2.2), wade('egret', 90.3, 17.5, -1.4),
  ])];
}

/** Lotus plants at the given poses, detailed up close. */
export function lotusField(at: readonly Matrix4[], world: Matrix4, tint = '#ffffff'): { crowd: Crowd; meshes: InstancedMesh[] } {
  const mat = patchMaterial(new MeshLambertMaterial({ color: tint, vertexColors: true, side: DoubleSide }), {
    key: 'lotus',
    vertexPars: 'uniform float uTime;',
    position: 'transformed.y += 0.02 * sin(uTime * 1.1 + instanceMatrix[3].x + position.x * 1.5); transformed.x += 0.05 * sin(uTime * 0.4 + instanceMatrix[3].z);',
    leafy: true,
  });
  const [near, far] = [true, false].map((detail) => {
    const m = new InstancedMesh(lotusShape(detail), mat, at.length);
    m.receiveShadow = true;
    m.renderOrder = 2.3;
    return m;
  });
  return { crowd: new Crowd(near!, far!, at, world, 0.6), meshes: [near!, far!] };
}

/** Crimson silk banners with a woven blossom. */
function createBanners(): Mesh {
  const g = new PlaneGeometry(1.35, 5, 4, 12).translate(0.78, 5.95, 0);
  const m = new InstancedMesh(g, patchMaterial(new MeshLambertMaterial({ side: DoubleSide }), {
    key: 'banner',
    vertexPars: `${WIND_GLSL} varying vec2 vCloth;`,
    normal: /* glsl */ `
      float hang = (8.45 - position.y) / 5.0;
      float ph = uTime * 2.1 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z;
      float wave = sin(ph - position.y * 1.5 + position.x * 1.3);
      vec3 objectNormal = normalize(vec3(cos(ph - position.y * 1.5 + position.x * 1.3) * -0.35 * hang, 0.0, 1.0));`,
    position: /* glsl */ `
      transformed.z += wave * 0.17 * hang * uWind;
      transformed.x += sin(ph * 0.5) * 0.12 * hang * hang;
      vCloth = vec2((position.x - 0.78) / 1.35, (position.y - 5.95) / 5.0);`,
    fragmentPars: 'varying vec2 vCloth;',
    color: /* glsl */ `
      vec2 q = vCloth * vec2(1.35, 5.0) - vec2(0.0, 0.7);
      float a = atan(q.x, q.y), r = length(q);
      float flower = smoothstep(0.02, 0.0, r - 0.27 - 0.15 * abs(cos(a * 2.5))) * smoothstep(0.06, 0.08, r);
      flower *= 1.0 - smoothstep(0.03, 0.0, abs(sin(a * 2.5)) * r) * step(r, 0.3);
      vec2 e = 0.5 - abs(vCloth);
      float hem = smoothstep(0.035, 0.03, min(e.x * 1.35, e.y * 5.0)) * step(0.018, min(e.x * 1.35, e.y * 5.0));
      diffuseColor.rgb = mix(vec3(0.46, 0.022, 0.045), vec3(0.95, 0.72, 0.74), flower);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.42, 0.1), hem);`,
    leafy: true,
  }), BANNERS.length);
  BANNERS.forEach(([x, z, h], i) => m.setMatrixAt(i, pose(x, onPaving(x, z), z, bannerTurn(i), h / 9)));
  m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}

/** Soft light around lanterns, and spirit motes circling the guardians. */
function createHalos(): Mesh {
  const at: number[] = [];
  const look: number[] = [];
  const add = (x: number, y: number, z: number, size: number, drift: number) => { at.push(x, y, z); look.push(size, drift); };
  for (const [x, z, s] of LAMPS) add(x, sakuraHeight(x, z) + 1.8 * s, z, 2.3 * s, 0);
  for (const [x, z, s] of TOROS) add(x, sakuraHeight(x, z) + 1.45 * s, z, 1.3 * s, 0);
  const p = HALLS.pavilion;
  for (const x of [-6, 0, 6]) for (const z of [-5.4, 5.4]) add(p.x + x, p.y + 4, p.z + z, 1.4, 0);
  const rng = createRng(71);
  for (const f of FOXES) {
    for (let i = 0; i < (f.size === 1 ? 26 : 9); i++) {
      const a = rng() * 6.283;
      const r = (3 + rng() * 5) * f.size;
      add(f.x + Math.cos(a) * r, f.y + (3 + rng() * 9) * f.size, f.z + Math.sin(a) * r, 0.13 + rng() * 0.13, 0.4 + rng());
    }
  }
  const g = instanced(new PlaneGeometry(2, 2), at.length / 3);
  g.setAttribute('aAt', new InstancedBufferAttribute(new Float32Array(at), 3));
  g.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(look), 2));
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: G.uTime, uDay: G.uDay },
    vertexShader: /* glsl */ `
      attribute vec3 aAt;
      attribute vec2 aLook;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying float vA;
      void main() {
        vec3 w = (modelMatrix * vec4(aAt, 1.0)).xyz;
        float k = step(0.01, aLook.y);
        float t = uTime * 0.35 * aLook.y + aAt.x * 7.0;
        w += k * vec3(sin(t), sin(t * 0.7) * 1.4, cos(t * 1.1)) * 0.9;
        vec4 v = viewMatrix * vec4(w, 1.0);
        vec3 pull = normalize(v.xyz);
        // Drawn slightly towards the viewer, so the lantern itself does not cut the glow in half.
        v.xyz -= pull * 0.6 * (1.0 - k);
        v.xy += position.xy * aLook.x;
        vQ = position.xy;
        vA = mix(mix(0.5, 0.13, uDay), (0.35 + 0.65 * max(0.0, sin(t * 2.3))) * mix(1.1, 0.8, uDay), k) * smoothstep(150.0, 60.0, -v.z);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQ;
      varying float vA;
      void main() { gl_FragColor = vec4(vec3(1.0, 0.6, 0.25) * pow(max(0.0, 1.0 - length(vQ)), 2.2) * vA, 1.0); }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 3.5;
  return m;
}

const MAX_PETALS = 1500;
/** Petals tumbling on the wind in a box that wraps around the camera. */
function createPetals(amount: { value: number }): Mesh<InstancedBufferGeometry> {
  const base = new BufferGeometry();
  base.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -1, 0.62, 0.16, 0.1, 0.25, 0.05, 0.95, 0, 0, 0.75, -0.25, 0.05, 0.95, -0.62, 0.16, 0.1]), 3));
  base.setIndex([0, 3, 1, 1, 3, 2, 0, 5, 3, 5, 4, 3]);
  const g = instanced(base, 0);
  const rng = createRng(73);
  g.setAttribute('aSeed', new InstancedBufferAttribute(Float32Array.from({ length: MAX_PETALS * 4 }, () => rng()), 4));
  const m = new Mesh(g, new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false,
    uniforms: { ...G, uAmount: amount },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uWind;
      varying float vL, vA, vT;
      varying vec3 vWorld;
      void main() {
        vec3 box = vec3(44.0, 17.0, 44.0);
        vec3 p = aSeed.xyz * box;
        float t = uTime * (0.7 + aSeed.w * 0.6);
        p.y -= uTime * (0.55 + aSeed.w * 0.5);
        p.x += uTime * 0.8 * uWind + sin(t * 1.3 + aSeed.y * 30.0) * 0.8;
        p.z += uTime * 0.35 + cos(t + aSeed.x * 30.0) * 0.8;
        p = mod(p - cameraPosition, box) - box * 0.5 + cameraPosition;
        float a = t * 2.6 + aSeed.x * 40.0, b = t * 1.9 + aSeed.z * 40.0;
        vec3 q = position * (0.036 + aSeed.w * 0.026);
        q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz;
        q.xz = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.xz;
        vec3 n = vec3(-sin(a) * sin(b), cos(a), sin(a) * cos(b));
        vL = abs(n.y) * 0.5 + 0.5;
        vT = aSeed.w;
        vWorld = p + q;
        vA = smoothstep(22.0, 15.0, distance(p.xz, cameraPosition.xz)) * smoothstep(0.5, 1.6, distance(p, cameraPosition));
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunColor, uSunDir;
      uniform float uDay;
      varying float vL, vA, vT;
      varying vec3 vWorld;
      void main() {
        vec3 c = mix(vec3(0.95, 0.66, 0.74), vec3(0.93, 0.44, 0.56), vT);
        float back = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0);
        gl_FragColor = vec4(c * (0.08 + uDay * 0.55 * vL + uSunColor * (0.1 * vL + back * 0.2)), vA);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false;
  m.visible = false;
  m.renderOrder = 4;
  return m;
}
