import { clamp, createRng, hash2, lerp, noise, smoothstep } from '@reincarnate/shared';
import {
  BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial,
  Sphere, type Vector3,
} from 'three';
import type { QualityPreset } from '../core/quality';
import { MIN_TILE, type Terrain } from './terrain';
import { SEG } from './tile';
import { WIND_GLSL, patchMaterial } from './uniforms';

const CELL = 16;
const NEAR = 14;
/** Share of tufts left at the outer edge; the survivors grow wider to compensate. */
const FAR_KEEP = 0.35;

interface Cell {
  mesh: Mesh<InstancedBufferGeometry>;
  near: InstancedBufferGeometry;
  far: InstancedBufferGeometry;
  place: InstancedBufferAttribute;
  look: InstancedBufferAttribute;
  count: number;
  ix: number;
  iz: number;
}

/** Grass around the player, in pooled 16 m cells that sit exactly on the terrain mesh. */
export class Grass {
  readonly group = new Group();
  private readonly cells = new Map<string, Cell>();
  private readonly pool: Cell[] = [];
  private readonly field = { value: 40 };
  private readonly material: MeshLambertMaterial;
  private readonly nearBase = tuft(7, 2);
  private readonly farBase = tuft(5, 1);
  private capacity = 0;
  /** Where nothing grows, because somebody built there. */
  bare: ((x: number, z: number) => boolean) | null = null;

  constructor(private readonly terrain: Terrain) {
    this.material = patchMaterial(new MeshLambertMaterial({ side: DoubleSide }), {
      key: 'grass',
      uniforms: { uField: this.field },
      vertexPars: /* glsl */ `
        attribute vec4 aPlace, aLook;
        attribute float aTip;
        uniform float uField;
        uniform vec3 uPlayer;
        varying vec3 vRoot;
        varying vec2 vTip;
        ${WIND_GLSL}`,
      normal: 'vec3 objectNormal = normalize(vec3(normal.x, 1.6, normal.z));',
      position: /* glsl */ `
        float dist = distance(aPlace.xz, cameraPosition.xz);
        float keep = mix(1.0, ${FAR_KEEP.toFixed(2)}, smoothstep(0.25, 1.0, dist / uField));
        float grow = aPlace.w * smoothstep(0.0, 0.1, keep - aLook.a) * smoothstep(1.0, 0.8, dist / uField);
        float turn = fract(aPlace.x * 7.31 + aPlace.z * 3.17) * 6.2832;
        float s = sin(turn), c = cos(turn);
        transformed = vec3(c * position.x + s * position.z, position.y, c * position.z - s * position.x);
        transformed.xz *= aPlace.w / sqrt(keep);
        transformed.y *= grow;
        vec2 lean = windAt(aPlace.xz) * 0.13 + 0.05;
        vec2 away = aPlace.xz - uPlayer.xz;
        float gap = length(away);
        // Tufts part around the player's feet.
        float press = smoothstep(1.0, 0.2, gap) * step(abs(aPlace.y - uPlayer.y), 1.0);
        lean += away / max(gap, 0.01) * press * 0.5;
        transformed.xz += lean * aTip * aTip * grow;
        transformed.y *= 1.0 - press * 0.45 * aTip;
        transformed += aPlace.xyz;
        vRoot = aLook.rgb;
        vTip = vec2(aTip, step(0.965, fract(aPlace.x * 13.7 + aPlace.z * 5.3)));`,
      fragmentPars: 'varying vec3 vRoot; varying vec2 vTip; uniform float uWet;',
      leafy: true,
      color: /* glsl */ `
        vec3 tip = vRoot * vec3(2.1, 1.8, 1.1) + vec3(0.016, 0.016, 0.0);
        diffuseColor.rgb = mix(vRoot * 0.42, tip, vTip.x) * (1.0 - uWet * 0.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.7, 0.72), vTip.y * smoothstep(0.72, 0.95, vTip.x));`,
    });
  }

  applyQuality(q: QualityPreset): void {
    this.field.value = q.grassRadius;
    const capacity = Math.round(CELL * CELL * q.grassDensity);
    if (capacity === this.capacity) return;
    this.capacity = capacity;
    for (const c of [...this.cells.values(), ...this.pool]) {
      this.group.remove(c.mesh);
      c.near.dispose();
      c.far.dispose();
    }
    this.cells.clear();
    this.pool.length = 0;
  }

  update(cam: Vector3): void {
    const radius = this.field.value;
    const cx = Math.floor(cam.x / CELL);
    const cz = Math.floor(cam.z / CELL);
    const r = Math.ceil(radius / CELL);
    for (const [key, c] of this.cells) {
      if (Math.max(Math.abs(c.ix - cx), Math.abs(c.iz - cz)) <= r) continue;
      c.mesh.visible = false;
      this.cells.delete(key);
      this.pool.push(c);
    }
    // Fill the closest missing cells, a few per frame, to keep frames short.
    let budget = 3;
    for (let ring = 0; ring <= r && budget > 0; ring++) {
      for (let j = -ring; j <= ring && budget > 0; j++) {
        for (let i = -ring; i <= ring && budget > 0; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) === ring && this.fill(cx + i, cz + j)) budget--;
        }
      }
    }
    for (const c of this.cells.values()) {
      const dx = Math.max(c.ix * CELL - cam.x, 0, cam.x - (c.ix + 1) * CELL);
      const dz = Math.max(c.iz * CELL - cam.z, 0, cam.z - (c.iz + 1) * CELL);
      const d = Math.hypot(dx, dz);
      const keep = lerp(1, FAR_KEEP, smoothstep(0.25, 1, d / radius));
      const n = Math.ceil(c.count * keep);
      c.mesh.visible = d < radius && n > 0;
      c.mesh.geometry = d < NEAR ? c.near : c.far;
      c.mesh.geometry.instanceCount = n;
    }
  }

  /** Sows the cells around a place again, at once, so that nothing flickers. */
  renew(x: number, z: number, reach: number): void {
    for (const [key, c] of [...this.cells]) {
      if (Math.max(Math.abs((c.ix + 0.5) * CELL - x), Math.abs((c.iz + 0.5) * CELL - z)) > CELL / 2 + reach) continue;
      this.cells.delete(key);
      this.pool.push(c);
      this.fill(c.ix, c.iz);
    }
  }

  /** Returns true when it did work. */
  private fill(ix: number, iz: number): boolean {
    const key = `${ix},${iz}`;
    if (this.cells.has(key)) return false;
    const per = MIN_TILE / CELL;
    const tx = Math.floor(ix / per);
    const tz = Math.floor(iz / per);
    const tile = this.terrain.tileAt(tx, tz);
    if (!tile) return false;
    const cell = this.pool.pop() ?? this.createCell();
    cell.ix = ix;
    cell.iz = iz;
    const place = cell.place.array as Float32Array;
    const look = cell.look.array as Uint8Array;
    const rng = createRng(Math.floor(hash2(ix, iz, 991) * 2 ** 32));
    const step = MIN_TILE / SEG;
    const row = SEG + 1;
    let n = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < this.capacity; k++) {
      const x = (ix + rng()) * CELL;
      const z = (iz + rng()) * CELL;
      const roll = rng();
      const size = rng();
      const gx = clamp((x - tx * MIN_TILE) / step, 0, SEG - 0.001);
      const gz = clamp((z - tz * MIN_TILE) / step, 0, SEG - 0.001);
      const a = Math.floor(gz) * row + Math.floor(gx);
      const u = gx % 1;
      const v = gz % 1;
      // Barycentric weights of the exact triangle drawn by the terrain mesh.
      const lower = u + v <= 1;
      const i0 = lower ? a : a + row + 1;
      const w0 = lower ? 1 - u - v : u + v - 1;
      const w1 = lower ? u : 1 - v;
      const w2 = lower ? v : 1 - u;
      const mix = (arr: ArrayLike<number>, stride: number, o: number) =>
        arr[i0 * stride + o]! * w0 + arr[(a + 1) * stride + o]! * w1 + arr[(a + row) * stride + o]! * w2;
      const grow = mix(tile.color, 4, 3) / 255;
      // Short turf with open moss between; taller clumps only here and there.
      const lush = smoothstep(-0.05, 0.6, noise(x / 9, z / 9, 992) + noise(x / 2.6, z / 2.6, 993) * 0.45);
      // Full sun and seeping water below the steps: here it grows tall and yellows at the tips.
      const sunny = smoothstep(6.5, 3, Math.hypot(x - 9.5, (z + 4.5) * 0.8)) + smoothstep(7, 3, Math.hypot(x - 21, (z + 14) * 0.7));
      // Nobody mows the open country: meadows stand knee-high in drifts.
      const wild = smoothstep(260, 380, Math.hypot(x, z));
      if (roll > sunny * grow && roll > grow * grow * (0.14 + lush * 0.6 + wild * (0.12 + lush * 0.25))) continue;
      if (this.bare?.(x, z)) continue;
      const y = mix(tile.position, 3, 1);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
      place.set([x, y - 0.03, z, (0.26 + size * 0.2 + lush * (0.1 + size * 0.28) * (1 + wild * 0.9) + wild * 0.08 + Math.min(1, sunny) * 0.22) * (0.5 + grow * 0.5)], n * 4);
      for (let c = 0; c < 3; c++) look[n * 4 + c] = mix(tile.color, 4, c);
      n++;
    }
    // Random order plus a rank lets distant cells draw only a prefix.
    for (let k = 0; k < n; k++) look[k * 4 + 3] = (k / n) * 255;
    cell.count = n;
    cell.place.needsUpdate = cell.look.needsUpdate = true;
    if (n === 0) lo = hi = 0;
    for (const g of [cell.near, cell.far]) {
      g.boundingSphere!.center.set((ix + 0.5) * CELL, (lo + hi) / 2, (iz + 0.5) * CELL);
      g.boundingSphere!.radius = Math.hypot(CELL * 0.71, (hi - lo) / 2) + 1.2;
    }
    this.cells.set(key, cell);
    return true;
  }

  private createCell(): Cell {
    const place = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    const look = new InstancedBufferAttribute(new Uint8Array(this.capacity * 4), 4, true);
    const make = (base: InstancedBufferGeometry) => {
      const g = new InstancedBufferGeometry();
      g.setIndex(base.index);
      for (const [name, attr] of Object.entries(base.attributes)) g.setAttribute(name, attr);
      g.setAttribute('aPlace', place);
      g.setAttribute('aLook', look);
      g.boundingSphere = new Sphere();
      return g;
    };
    const near = make(this.nearBase);
    const far = make(this.farBase);
    const mesh = new Mesh(near, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return { mesh, near, far, place, look, count: 0, ix: 0, iz: 0 };
  }
}

/** A handful of tapering blades. `segments` 2 bends smoothly, 1 is a single triangle. */
function tuft(blades: number, segments: number): InstancedBufferGeometry {
  const rng = createRng(3);
  const pos: number[] = [];
  const nor: number[] = [];
  const tip: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * 6.283 + rng();
    const r = 0.03 + rng() * 0.24;
    const face = rng() * 6.283;
    const h = 0.3 + rng() * 0.26;
    const w = (segments > 1 ? 0.011 : 0.017) + rng() * 0.009;
    const curve = 0.05 + rng() * 0.12;
    const base = pos.length / 3;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const cx = Math.cos(a) * (r + curve * t * t);
      const cz = Math.sin(a) * (r + curve * t * t);
      const half = w * (1 - t * 0.7);
      for (const side of s === segments ? [0] : [-1, 1]) {
        pos.push(cx + Math.cos(face) * half * side, h * t, cz + Math.sin(face) * half * side);
        nor.push(-Math.sin(face), 0, Math.cos(face));
        tip.push(t);
      }
    }
    for (let s = 0; s < segments; s++) {
      const k = base + s * 2;
      if (s === segments - 1) idx.push(k, k + 1, k + 2);
      else idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aTip', new BufferAttribute(new Float32Array(tip), 1));
  g.setIndex(idx);
  return g;
}
