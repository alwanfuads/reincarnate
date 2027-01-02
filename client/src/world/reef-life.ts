import { WATER_Y, clamp, createRng, hash2, heightAt, noise, reefAt, smoothstep } from '@reincarnate/shared';
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, SphereGeometry, type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../core/quality';
import { patchMaterial } from './uniforms';

const CELL = 16;
/** Values per coral: x, y, z, size, turn, sway, red, green, blue. */
const STRIDE = 9;
const KINDS = ['staghorn', 'brain', 'table', 'tubes', 'fan', 'weed'] as const;
type Kind = (typeof KINDS)[number];
const CAPACITY = 900;
/** Fish in a school, and schools at one time. */
const [SCHOOL, SCHOOLS] = [22, 9];

/** Muted like living coral under water, never neon. */
const PALETTE: Record<Kind, readonly string[]> = {
  staghorn: ['#b98a5c', '#c7a27e', '#8f7aa8', '#c98272'],
  brain: ['#8d9a5b', '#a98f63', '#7f8f78'],
  table: ['#a88a6a', '#7f9a86', '#b07f74'],
  tubes: ['#c9a24e', '#9a6f9c', '#b8694f'],
  fan: ['#a85672', '#8a5f9e', '#c07b4c'],
  weed: ['#4f7a3a', '#6b8a3f', '#3f6b48'],
};
/** Back, and the colour of its bands. */
const FISH: readonly (readonly [string, string])[] = [['#e0a23c', '#f0e4c8'], ['#4b86b8', '#b8d4de'], ['#8fa3ab', '#dfe6e4'], ['#d8793f', '#f4ede0'], ['#5f9c8e', '#e6d77a']];

/** Life under water: corals and weed on the bed, schools of fish and a manta ray. Only near the diver, and only where it is warm. */
export class ReefLife {
  readonly group = new Group();
  private readonly cells = new Map<string, Record<Kind, number[]>>();
  private readonly meshes: Record<Kind, Mesh<InstancedBufferGeometry>>;
  private readonly fish: Mesh<InstancedBufferGeometry>;
  private readonly manta: Mesh<InstancedBufferGeometry>;
  private readonly motes: Mesh<InstancedBufferGeometry>;
  private readonly reach = { value: 46 };
  private density = 46;
  private at = '';

  constructor() {
    const mat = patchMaterial(new MeshLambertMaterial({ side: DoubleSide }), {
      key: 'coral',
      uniforms: { uReach: this.reach },
      vertexPars: 'attribute vec4 aPlace; attribute vec2 aLook; attribute vec3 aTint; attribute float aTip; uniform float uReach, uTime; varying float vTip; varying vec3 vTint;',
      normal: 'float s_ = sin(aLook.x), c_ = cos(aLook.x); vec3 objectNormal = vec3(c_ * normal.x + s_ * normal.z, normal.y, c_ * normal.z - s_ * normal.x);',
      position: /* glsl */ `
        transformed = vec3(c_ * position.x + s_ * position.z, position.y, c_ * position.z - s_ * position.x);
        float away = distance(aPlace.xz, cameraPosition.xz);
        transformed *= aPlace.w * smoothstep(1.0, 0.8, away / uReach);
        transformed += aPlace.xyz;
        // The swell rocks whatever is soft, all of it together.
        float swell = sin(uTime * 0.9 + aPlace.x * 0.12 + aPlace.z * 0.08) + 0.4 * sin(uTime * 2.1 + aPlace.x * 0.9 + position.y * 2.0);
        transformed.xz += vec2(0.8, 0.5) * swell * aLook.y * aTip * aTip * aPlace.w;
        vTip = aTip;
        vTint = aTint;`,
      fragmentPars: 'uniform sampler2D uNoise; uniform float uTime, uDay; varying float vTip; varying vec3 vTint;',
      color: /* glsl */ `
        // Young tips are pale; algae darken the foot.
        float grain = texture2D(uNoise, vWorld.xz * 0.7 + vWorld.y * 0.5).r;
        diffuseColor.rgb = vTint * mix(0.42, 1.15, smoothstep(0.0, 0.9, vTip)) * (0.72 + grain * 0.56);
        vec2 q = vWorld.xz * 0.075;
        float net = abs(texture2D(uNoise, q + uTime * vec2(0.011, 0.007)).b + texture2D(uNoise, q * 1.35 - uTime * vec2(0.008, 0.012)).a - 1.0);
        diffuseColor.rgb *= 1.0 + uDay * smoothstep(0.09, 0.0, net) * 0.7;`,
    });
    const make = (g: BufferGeometry): Mesh<InstancedBufferGeometry> => {
      const m = this.mesh(g, mat, CAPACITY, { aPlace: 4, aLook: 2, aTint: 3 });
      m.receiveShadow = true;
      return m;
    };
    this.meshes = { staghorn: make(staghorn()), brain: make(brain()), table: make(table()), tubes: make(tubes()), fan: make(fan()), weed: make(weed()) };

    const swim = /* glsl */ `
      // Every fish keeps its place in the school, which follows a wide and wavering loop.
      float a_ = aSchool.w + uTime * aPace.x;
      vec2 loop = vec2(cos(a_), sin(a_)) * aPace.y * (1.0 + 0.25 * sin(a_ * 2.0 + aSchool.w));
      vec2 way = normalize(vec2(-sin(a_), cos(a_)) * sign(aPace.x));
      vec3 keep = aKeep.xyz + 0.16 * sin(uTime * vec3(0.9, 0.7, 1.1) + aKeep.zxy * 9.0);
      vec3 centre = aSchool.xyz + vec3(loop.x, 0.5 * sin(a_ * 1.7), loop.y) + keep;`;
    this.fish = this.mesh(fish(), patchMaterial(new MeshLambertMaterial({ side: DoubleSide }), {
      key: 'reef-fish',
      vertexPars: 'attribute vec4 aSchool, aKeep; attribute vec2 aPace; attribute vec3 aBack, aBand; uniform float uTime; varying vec3 vSelf, vBack, vBand;',
      normal: 'vec3 objectNormal = normal;',
      position: /* glsl */ `
        ${swim}
        vec3 p_ = position;
        p_.x += sin(uTime * 7.0 * (1.0 + abs(aPace.x)) + aKeep.x * 20.0 - p_.z * 4.0) * 0.16 * smoothstep(0.35, -0.7, p_.z);
        p_ *= aKeep.w;
        transformed = centre + vec3(way.y * p_.x + way.x * p_.z, p_.y, -way.x * p_.x + way.y * p_.z);
        vSelf = position;
        vBack = aBack;
        vBand = aBand;`,
      fragmentPars: 'varying vec3 vSelf, vBack, vBand;',
      color: /* glsl */ `
        float belly = smoothstep(0.06, -0.2, vSelf.y);
        float band = smoothstep(0.1, 0.25, sin(vSelf.z * 9.0 + 1.2));
        diffuseColor.rgb = mix(vBack, vBand, max(belly * 0.7, band * 0.75));
        // A dark eye.
        diffuseColor.rgb *= smoothstep(0.035, 0.05, distance(vSelf.yz, vec2(0.05, 0.36)));`,
    }), SCHOOL * SCHOOLS, { aSchool: 4, aKeep: 4, aPace: 2, aBack: 3, aBand: 3 });
    this.manta = this.mesh(manta(), patchMaterial(new MeshLambertMaterial({ side: DoubleSide }), {
      key: 'manta',
      vertexPars: 'attribute vec4 aSchool, aKeep; attribute vec2 aPace; uniform float uTime; varying vec3 vSelf;',
      normal: 'vec3 objectNormal = normal;',
      position: /* glsl */ `
        ${swim}
        vec3 p_ = position;
        float wing = abs(p_.x);
        p_.y += sin(uTime * 1.3 - wing * 0.9) * wing * wing * 0.2;
        transformed = centre + vec3(way.y * p_.x + way.x * p_.z, p_.y, -way.x * p_.x + way.y * p_.z);
        vSelf = position;`,
      fragmentPars: 'varying vec3 vSelf;',
      color: 'diffuseColor.rgb = mix(vec3(0.05, 0.07, 0.09), vec3(0.62, 0.66, 0.66), gl_FrontFacing ? 0.0 : smoothstep(1.7, 1.1, abs(vSelf.x)));',
    }), 2, { aSchool: 4, aKeep: 4, aPace: 2 });
    this.motes = this.mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
      .setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)).setIndex([0, 1, 2, 0, 2, 3]),
    patchMaterial(new MeshLambertMaterial({ transparent: true, depthWrite: false }), {
      key: 'motes',
      vertexPars: 'attribute vec4 aSeed; uniform float uTime; varying vec2 vAt; varying float vDim;',
      position: /* glsl */ `
        // Specks of plankton fill a box around the eye and wrap at its walls; a few are bubbles that rise.
        float bubble = step(0.93, aSeed.w);
        vec3 drift = aSeed.xyz * 14.0 + uTime * mix(vec3(0.08, -0.03, 0.05), vec3(0.0, 0.9, 0.0), bubble);
        vec3 spot = cameraPosition + mod(drift - cameraPosition, 14.0) - 7.0;
        vec3 side = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up_ = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        transformed = spot + (side * position.x + up_ * position.y) * mix(0.008 + aSeed.w * 0.008, 0.03, bubble);
        transformed.y = min(transformed.y, ${(WATER_Y - 0.05).toFixed(2)});
        vAt = position.xy;
        vDim = smoothstep(7.0, 4.0, distance(spot, cameraPosition)) * smoothstep(0.4, 1.2, distance(spot, cameraPosition)) * mix(0.4, 0.75, bubble);`,
      fragmentPars: 'varying vec2 vAt; varying float vDim;',
      color: 'diffuseColor = vec4(0.72, 0.9, 0.9, vDim * smoothstep(1.0, 0.3, length(vAt)));',
    }), 260, { aSeed: 4 });
    const seed = this.motes.geometry.getAttribute('aSeed') as InstancedBufferAttribute;
    for (let i = 0; i < seed.array.length; i++) seed.array[i] = Math.random();
    this.motes.geometry.instanceCount = 260;
  }

  private mesh(shape: BufferGeometry, mat: MeshLambertMaterial, count: number, slots: Record<string, number>): Mesh<InstancedBufferGeometry> {
    const g = new InstancedBufferGeometry();
    g.setIndex(shape.getIndex());
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
    for (const [name, n] of Object.entries(slots)) g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * n), n).setUsage(DynamicDrawUsage));
    g.instanceCount = 0;
    const m = new Mesh(g, mat);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.visible = false;
    this.group.add(m);
    return m;
  }

  applyQuality(q: QualityPreset): void {
    this.reach.value = clamp(q.grassRadius * 1.25, 32, 62);
    this.density = Math.round(clamp(20 + q.grassDensity * 5, 24, 60));
    this.cells.clear();
    this.at = '';
  }

  update(cam: Vector3): void {
    const near = cam.y < WATER_Y + 9 && warm(cam.z) && cam.x * cam.x + cam.z * cam.z > 160000;
    this.motes.visible = cam.y < WATER_Y - 0.3;
    if (!near) {
      for (const k of KINDS) this.meshes[k].visible = false;
      this.fish.visible = this.manta.visible = false;
      this.at = '';
      return;
    }
    const cx = Math.floor(cam.x / CELL);
    const cz = Math.floor(cam.z / CELL);
    const r = Math.ceil(this.reach.value / CELL);
    // One new square a frame keeps swimming smooth.
    let fresh = false;
    for (let d = 0; d <= r && !fresh; d++) {
      for (let j = -d; j <= d && !fresh; j++) for (let i = -d; i <= d && !fresh; i++) if (Math.max(Math.abs(i), Math.abs(j)) === d) fresh = this.fill(cx + i, cz + j);
    }
    const at = `${cx},${cz}`;
    if (!fresh && at === this.at) return;
    if (at !== this.at) this.gather(cam);
    this.at = at;
    const n: Record<Kind, number> = { staghorn: 0, brain: 0, table: 0, tubes: 0, fan: 0, weed: 0 };
    for (const [key, cell] of this.cells) {
      const [ix, iz] = key.split(',').map(Number) as [number, number];
      const off = Math.max(Math.abs(ix - cx), Math.abs(iz - cz));
      if (off > r) {
        if (off > r + 2) this.cells.delete(key);
        continue;
      }
      for (const k of KINDS) {
        const g = this.meshes[k].geometry;
        const [place, look, tint] = ['aPlace', 'aLook', 'aTint'].map((a) => g.getAttribute(a).array as Float32Array) as [Float32Array, Float32Array, Float32Array];
        const list = cell[k];
        for (let i = 0; i < list.length && n[k] < CAPACITY; i += STRIDE, n[k]++) {
          for (let c = 0; c < 4; c++) place[n[k] * 4 + c] = list[i + c]!;
          for (let c = 0; c < 2; c++) look[n[k] * 2 + c] = list[i + 4 + c]!;
          for (let c = 0; c < 3; c++) tint[n[k] * 3 + c] = list[i + 6 + c]!;
        }
      }
    }
    for (const k of KINDS) {
      const m = this.meshes[k];
      m.geometry.instanceCount = n[k];
      m.visible = n[k] > 0;
      for (const a of ['aPlace', 'aLook', 'aTint']) m.geometry.getAttribute(a).needsUpdate = true;
    }
  }

  /** Plants one square of the bed. Returns true when it did. */
  private fill(ix: number, iz: number): boolean {
    const key = `${ix},${iz}`;
    if (this.cells.has(key)) return false;
    const cell: Record<Kind, number[]> = { staghorn: [], brain: [], table: [], tubes: [], fan: [], weed: [] };
    this.cells.set(key, cell);
    const rng = createRng(Math.floor(hash2(ix, iz, 7741) * 2 ** 32));
    for (let i = 0; i < this.density; i++) {
      const [x, z, pick, size, turn, tone] = [(ix + rng()) * CELL, (iz + rng()) * CELL, rng(), rng(), rng() * 6.283, rng()];
      const y = heightAt(x, z);
      const depth = WATER_Y - y;
      if (depth < 1.6 || depth > 27) continue;
      const garden = reefAt(x, z);
      // Corals need light and hold on to rises; sand fills the hollows, where only weed takes root.
      const rise = y - (heightAt(x + 7, z) + heightAt(x - 7, z) + heightAt(x, z + 7) + heightAt(x, z - 7)) / 4;
      const patch = noise(x / 17, z / 17, 7742) * 0.6 + clamp(rise * 0.35, -0.5, 0.6) + garden * 0.5 - smoothstep(13, 26, depth) * 0.5;
      let kind: Kind;
      if (patch > 0.34 + pick * 0.1) kind = pick < 0.36 ? 'staghorn' : pick < 0.54 ? 'brain' : pick < 0.7 ? 'table' : pick < 0.84 ? 'tubes' : 'fan';
      else if (noise(x / 23, z / 23, 7743) > 0.12 && depth < 15 && pick < 0.75) kind = 'weed';
      else continue;
      const scale = { staghorn: 0.55 + size * 0.85, brain: 0.3 + size * size * 1.1, table: 0.6 + size * 1.1, tubes: 0.4 + size * 0.6, fan: 0.6 + size * 0.9, weed: 0.5 + size * 0.9 }[kind];
      const list = PALETTE[kind];
      tint.set(list[Math.floor(tone * list.length)]!).multiplyScalar(0.8 + size * 0.35);
      cell[kind].push(x, y - 0.06 * scale, z, scale, turn, kind === 'weed' ? 0.34 : kind === 'fan' ? 0.07 : 0, tint.r, tint.g, tint.b);
    }
    return true;
  }

  /** Brings the schools of the surroundings together. They belong to their square, so they are there when one returns. */
  private gather(cam: Vector3): void {
    const SIDE = 44;
    const found: { d: number; x: number; z: number; rng: () => number }[] = [];
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const [ix, iz] = [Math.floor(cam.x / SIDE) + i, Math.floor(cam.z / SIDE) + j];
      const rng = createRng(Math.floor(hash2(ix, iz, 7751) * 2 ** 32));
      const [x, z] = [(ix + 0.2 + rng() * 0.6) * SIDE, (iz + 0.2 + rng() * 0.6) * SIDE];
      if (rng() < 0.35 + reefAt(x, z) * 0.6) found.push({ d: Math.hypot(x - cam.x, z - cam.z), x, z, rng });
    }
    found.sort((a, b) => a.d - b.d);
    const g = this.fish.geometry;
    const slot = (name: string) => g.getAttribute(name).array as Float32Array;
    const [school, keep, pace, back, band] = [slot('aSchool'), slot('aKeep'), slot('aPace'), slot('aBack'), slot('aBand')];
    let n = 0;
    let rays = 0;
    const ray = this.manta.geometry;
    for (const { x, z, rng } of found) {
      const loop = 5 + rng() * 6;
      const reach = loop * 1.25 + 2;
      let bed = -Infinity;
      for (let a = 0; a < 6.28; a += 0.52) for (const k of [0.6, 1]) bed = Math.max(bed, heightAt(x + Math.cos(a) * reach * k, z + Math.sin(a) * reach * k));
      const room = WATER_Y - 1 - bed;
      if (room < 2.6) continue;
      const y = bed + 1.5 + rng() * Math.min(room - 2.4, 5);
      const turn = (rng() < 0.5 ? -1 : 1) * (0.9 + rng() * 0.8) / loop;
      if (room > 7 && rays < 2 && rng() < 0.4) {
        (ray.getAttribute('aSchool').array as Float32Array).set([x, WATER_Y - 3.5 - rng() * 2, z, rng() * 6.283], rays * 4);
        (ray.getAttribute('aPace').array as Float32Array).set([turn * 0.6, loop + 5], rays * 2);
        rays++;
      }
      if (n >= SCHOOL * SCHOOLS) continue;
      const [b, s] = FISH[Math.floor(rng() * FISH.length)]!;
      const [start, size, spread] = [rng() * 6.283, 0.16 + rng() * 0.2, 0.7 + rng() * 0.8];
      for (let i = 0; i < SCHOOL; i++, n++) {
        school.set([x, y, z, start], n * 4);
        keep.set([(rng() + rng() - 1) * spread * 1.7, (rng() + rng() - 1) * spread * 0.8, (rng() + rng() - 1) * spread * 1.7, size * (0.8 + rng() * 0.4)], n * 4);
        pace.set([turn, loop], n * 2);
        tint.set(b).toArray(back, n * 3);
        tint.set(s).toArray(band, n * 3);
      }
    }
    for (const [m, count] of [[this.fish, n], [this.manta, rays]] as const) {
      m.geometry.instanceCount = count;
      m.visible = count > 0;
      for (const a of Object.values(m.geometry.attributes)) if (a instanceof InstancedBufferAttribute) a.needsUpdate = true;
    }
  }
}

const tint = new Color();
/** Corals live between the tropics, about from Okinawa to Timor. */
const warm = (z: number): boolean => z > 420;

/** Gives each vertex its height within the plant, 0..1, and drops what the shader does not read. */
function tipped(parts: BufferGeometry[], height: number): BufferGeometry {
  const g = mergeGeometries(parts.map((p) => {
    const q = p.index ? p.toNonIndexed() : p;
    q.deleteAttribute('uv');
    return q;
  }));
  const p = g.getAttribute('position');
  g.setAttribute('aTip', new BufferAttribute(Float32Array.from({ length: p.count }, (_, i) => clamp(p.getY(i) / height, 0, 1)), 1));
  return g;
}

/** A tapering limb from one point towards a direction. */
function limb(x: number, y: number, z: number, lean: number, turn: number, length: number, r0: number, r1: number, sides = 5): { g: BufferGeometry; end: [number, number, number] } {
  const g = new CylinderGeometry(r1, r0, length, sides, 1, true).translate(0, length / 2, 0).rotateX(lean).rotateY(turn).translate(x, y, z);
  return { g, end: [x + Math.sin(lean) * Math.sin(turn) * length, y + Math.cos(lean) * length, z + Math.sin(lean) * Math.cos(turn) * length] };
}

function staghorn(): BufferGeometry {
  const rng = createRng(61);
  const parts: BufferGeometry[] = [];
  const grow = (x: number, y: number, z: number, lean: number, turn: number, length: number, r: number, level: number) => {
    const { g, end } = limb(x, y, z, lean, turn, length, r, level === 2 ? 0.004 : r * 0.62, level ? 3 : 4);
    parts.push(g);
    if (level === 2) return;
    const forks = level === 0 ? 3 : 2;
    for (let i = 0; i < forks; i++) grow(...end, clamp(lean * 0.6 + 0.35 + rng() * 0.35, 0, 1.15), turn + (i / forks) * 6.283 + rng() * 0.8, length * (0.62 + rng() * 0.2), r * 0.62, level + 1);
  };
  for (let i = 0; i < 4; i++) grow(0, 0, 0, 0.3 + rng() * 0.45, i * 1.57 + rng() * 0.6, 0.42 + rng() * 0.16, 0.06, 0);
  return tipped(parts, 1);
}

/** A dome of brain coral, drawn from the crown down to the foot. */
function brain(): BufferGeometry {
  const g = new SphereGeometry(0.62, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + noise(x * 2.4 + 5, z * 2.4 + y * 2, 91) * 0.24;
    p.setXYZ(i, x * k, y * k * 0.78, z * k);
  }
  g.computeVertexNormals();
  return tipped([g], 0.5);
}

/** Plates of coral on a short foot, one above the other. */
function table(): BufferGeometry {
  const at: number[] = [];
  const SIDES = 12;
  for (const [x, z, y, r, turn] of [[0, 0, 0.34, 0.8, 0.3], [0.2, -0.12, 0.52, 0.48, 2.6]] as const) {
    const rim = (i: number): [number, number, number] => {
      const a = ((i % SIDES) / SIDES) * 6.283;
      const k = r * (1 + 0.13 * Math.sin(a * 3 + turn) + 0.08 * Math.sin(a * 5 + turn * 3));
      return [x + Math.cos(a) * k, y + 0.05 * Math.sin(a * 2 + turn), z + Math.sin(a) * k];
    };
    for (let i = 0; i < SIDES; i++) at.push(x, y - 0.05, z, ...rim(i + 1), ...rim(i), x * 0.3, y - 0.34, z * 0.3, ...rim(i), ...rim(i + 1));
  }
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  return tipped([g], 0.6);
}

function tubes(): BufferGeometry {
  const rng = createRng(67);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const [h, r, a] = [0.45 + rng() * 0.6, 0.07 + rng() * 0.045, i * 1.05 + rng() * 0.5];
    const d = i ? 0.14 + rng() * 0.08 : 0;
    parts.push(new CylinderGeometry(r * 1.15, r * 0.8, h, 6, 1, true).translate(0, h / 2, 0).rotateX(0.12 + rng() * 0.2).rotateY(a).translate(Math.sin(a) * d, 0, Math.cos(a) * d));
  }
  return tipped(parts, 1);
}

/** A sea fan: ribs in one plane that fork towards the rim. */
function fan(): BufferGeometry {
  const rng = createRng(69);
  const at: number[] = [];
  const strip = (x: number, y: number, a: number, length: number, w: number, level: number) => {
    const [ex, ey] = [x + Math.sin(a) * length, y + Math.cos(a) * length];
    const [nx, ny] = [Math.cos(a) * w, -Math.sin(a) * w];
    const bend = (px: number) => Math.sin(px * 1.8) * 0.1;
    const [A, B, C, D] = [[x - nx, y - ny], [x + nx, y + ny], [ex + nx * 0.7, ey + ny * 0.7], [ex - nx * 0.7, ey - ny * 0.7]] as [number, number][] as [[number, number], [number, number], [number, number], [number, number]];
    for (const [px, py] of [A, B, C, A, C, D]) at.push(px, py, bend(px));
    if (level === 3) return;
    for (const side of [-1, 1]) strip(ex, ey, clamp(a + side * (0.24 + rng() * 0.16), -1.25, 1.25), length * (0.74 + rng() * 0.12), w * 0.72, level + 1);
  };
  for (const a of [-0.5, 0.05, 0.55]) strip(0, 0, a, 0.3, 0.035, 0);
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  return tipped([g], 1.05);
}

function weed(): BufferGeometry {
  const rng = createRng(71);
  const at: number[] = [];
  for (let b = 0; b < 7; b++) {
    const [a, d, h, lean] = [rng() * 6.283, rng() * 0.16, 0.55 + rng() * 0.6, 0.1 + rng() * 0.25];
    const [bx, bz] = [Math.cos(a) * d, Math.sin(a) * d];
    const edge = (t: number, s: number): [number, number, number] => {
      const w = 0.035 * (1 - t * t) * s;
      return [bx + Math.cos(a) * lean * t * t * h - Math.sin(a) * w, t * h, bz + Math.sin(a) * lean * t * t * h + Math.cos(a) * w];
    };
    for (let k = 0; k < 2; k++) {
      const [t0, t1] = [k / 2, (k + 1) / 2];
      const [A, B, C, D] = [edge(t0, -1), edge(t0, 1), edge(t1, 1), edge(t1, -1)];
      for (const v of [A, B, C, A, C, D]) at.push(...v);
    }
  }
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  return tipped([g], 1);
}

/** About one metre long, looking along +Z. */
function fish(): BufferGeometry {
  const body = new SphereGeometry(0.5, 7, 6);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const k = z < 0 ? 1 + z * 1.3 : 1;
    p.setXYZ(i, p.getX(i) * 0.3 * k, p.getY(i) * 0.62 * k, z * 1.04);
  }
  body.computeVertexNormals();
  const fins = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([
    0, 0, -0.42, 0, 0.27, -0.8, 0, 0, -0.66, 0, 0, -0.42, 0, 0, -0.66, 0, -0.27, -0.8,
    0, 0.27, 0.16, 0, 0.44, -0.16, 0, 0.17, -0.3, 0, -0.27, 0.04, 0, -0.4, -0.2, 0, -0.15, -0.3,
  ]), 3));
  fins.setAttribute('normal', new BufferAttribute(new Float32Array(36).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const flat = body.toNonIndexed();
  flat.deleteAttribute('uv');
  return mergeGeometries([flat, fins]);
}

/** A manta ray four metres across, looking along +Z. */
function manta(): BufferGeometry {
  const at: number[] = [];
  const edge = [[0, 0.75], [0.35, 0.8], [0.6, 0.55], [1.2, 0.2], [2, -0.35], [1.25, -0.4], [0.5, -0.75], [0, -0.85]] as const;
  for (const s of [-1, 1]) for (let i = 0; i < edge.length - 1; i++) {
    const [a, b] = [edge[i]!, edge[i + 1]!];
    const mid = [0, 0.14, 0];
    const tri = [mid, [a[0] * s, 0, a[1]], [b[0] * s, 0, b[1]]];
    for (const v of s > 0 ? tri : [tri[0]!, tri[2]!, tri[1]!]) at.push(...(v as [number, number, number]));
  }
  for (const s of [-1, 1]) at.push(0.2 * s, 0, 0.75, 0.38 * s, 0, 0.76, 0.24 * s, -0.08, 1.1);
  at.push(-0.03, 0.02, -0.8, 0.03, 0.02, -0.8, 0, 0.02, -2.3);
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  return g;
}
