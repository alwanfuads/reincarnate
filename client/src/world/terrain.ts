import { WATER_Y, WORLD_SIZE } from '@reincarnate/shared';
import {
  BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, ShaderMaterial, Sphere, Vector3,
} from 'three';
import type { Generator } from './generator';
import { SEG, tileIndex, type TileData } from './tile';
import { FOG_GLSL, G, patchMaterial } from './uniforms';

export const MIN_TILE = 64;
const CACHE_LIMIT = 260;

/** Blends each vertex to its parent's surface before the parent takes over: no popping. */
const MORPH_GLSL = /* glsl */ `
  attribute vec2 aMorph;
  uniform float uSplit;
  float morphedY(vec3 p) {
    float reach = aMorph.y * 2.0 * uSplit;
    return mix(p.y, aMorph.x, smoothstep(0.7, 0.98, distance(p.xz, cameraPosition.xz) / reach));
  }`;

interface Tile {
  data: TileData;
  ground: Mesh;
  water: Mesh | null;
  used: number;
}

/** Quadtree terrain: every tile has the same triangle count, whatever area it covers. */
export class Terrain {
  readonly group = new Group();
  private readonly tiles = new Map<string, Tile>();
  private readonly requested = new Set<string>();
  private readonly wanted: { size: number; ix: number; iz: number; dist: number }[] = [];
  private readonly index = new BufferAttribute(tileIndex(), 1);
  private readonly split = { value: 1.2 };
  private readonly ground: MeshLambertMaterial;
  private readonly water: ShaderMaterial;
  private frame = 0;

  constructor(private readonly gen: Generator) {
    this.ground = patchMaterial(new MeshLambertMaterial({ vertexColors: true }), {
      key: 'terrain',
      uniforms: { uSplit: this.split },
      vertexPars: MORPH_GLSL,
      position: 'transformed.y = morphedY(position);',
      fragmentPars: 'uniform sampler2D uNoise; uniform float uWet;',
      color: /* glsl */ `
        float fine = texture2D(uNoise, vWorld.xz * 0.23).r;
        float mid = texture2D(uNoise, vWorld.xz * 0.031).g;
        float wide = texture2D(uNoise, vWorld.xz * 0.0043).r;
        diffuseColor.rgb *= (0.5 + fine * 0.62 + mid * 0.42) * (0.82 + wide * 0.4);
        diffuseColor.rgb *= 1.0 - 0.38 * max(uWet, 1.0 - smoothstep(${(WATER_Y + 0.05).toFixed(2)}, ${(WATER_Y + 0.6).toFixed(2)}, vWorld.y));
        diffuseColor.a = 1.0;`,
    });
    this.water = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...G, uSplit: this.split },
      vertexShader: /* glsl */ `
        ${MORPH_GLSL}
        varying vec3 vWorld;
        varying float vDepth;
        void main() {
          float level = ${WATER_Y.toFixed(1)};
          vDepth = level - morphedY(position);
          vWorld = vec3(position.x, level, position.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform vec3 uZenith, uSunColor;
        uniform float uTime, uDay, uWet;
        varying vec3 vWorld;
        varying float vDepth;
        ${FOG_GLSL}
        void main() {
          if (vDepth < 0.0) discard;
          vec2 p = vWorld.xz;
          vec2 a = texture2D(uNoise, p * 0.043 + uTime * vec2(0.011, 0.018)).ba - 0.502;
          vec2 b = texture2D(uNoise, p * 0.017 - uTime * vec2(0.009, 0.004)).ba - 0.502;
          vec3 V = vWorld - cameraPosition;
          float dist = length(V);
          V /= dist;
          float calm = 1.0 / (1.0 + dist * 0.02);
          vec3 n = normalize(vec3((a + b) * (0.2 + uWet * 0.3) * calm, 1.0).xzy);
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(-V, n), 0.0), 5.0);
          vec3 R = reflect(V, n);
          vec3 sky = mix(uFogColor * 0.85, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.45));
          sky += uGlow * pow(max(dot(R, uSunDir), 0.0), 8.0);
          vec3 body = mix(vec3(0.07, 0.24, 0.2), vec3(0.008, 0.06, 0.075), 1.0 - exp(-vDepth * 0.4)) * (0.06 + uDay);
          vec3 color = mix(body, sky, fres);
          color += uSunColor * pow(max(dot(R, uSunDir), 0.0), 260.0) * 2.2;
          // Lapping foam where the water thins out.
          float lap = texture2D(uNoise, p * 0.11 + a * 0.6).r;
          float edge = vDepth + sin(uTime * 0.9 + p.x * 0.12 + p.y * 0.1) * 0.05;
          float foam = smoothstep(0.42, 0.0, edge) * smoothstep(0.36, 0.62, lap + 0.16);
          color = mix(color, vec3(0.75, 0.8, 0.8) * (0.08 + uDay), foam * 0.75);
          float alpha = max(1.0 - exp(-vDepth * 1.15), max(fres, foam * 0.8)) * smoothstep(0.0, 0.07, vDepth);
          vec4 air = atmosphere(vWorld);
          gl_FragColor = vec4(mix(color, air.rgb, air.a), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  setDetail(split: number): void {
    this.split.value = split;
  }

  /** Finest-level tile data under a point, if it has been generated. */
  tileAt(ix: number, iz: number): TileData | undefined {
    return this.tiles.get(`${MIN_TILE},${ix},${iz}`)?.data;
  }

  update(cam: Vector3): void {
    this.frame++;
    for (const t of this.tiles.values()) {
      t.ground.visible = false;
      if (t.water) t.water.visible = false;
    }
    this.wanted.length = 0;
    for (let i = 0; i < 4; i++) this.visit(WORLD_SIZE / 2, (i & 1) - 1, (i >> 1) - 1, cam);

    // Coarse tiles first (they cover holes), then nearest.
    this.wanted.sort((a, b) => b.size - a.size || a.dist - b.dist);
    for (const w of this.wanted) {
      if (this.gen.busy) break;
      this.request(w.size, w.ix, w.iz);
    }
    if (this.tiles.size > CACHE_LIMIT) this.evict();
  }

  private visit(size: number, ix: number, iz: number, cam: Vector3): void {
    const tile = this.tiles.get(`${size},${ix},${iz}`);
    const dx = Math.max(ix * size - cam.x, 0, cam.x - (ix + 1) * size);
    const dz = Math.max(iz * size - cam.z, 0, cam.z - (iz + 1) * size);
    const dist = Math.hypot(dx, dz);
    if (!tile) {
      this.wanted.push({ size, ix, iz, dist });
      return;
    }
    tile.used = this.frame;
    if (size > MIN_TILE && dist < size * this.split.value) {
      const half = size / 2;
      let ready = true;
      for (let i = 0; i < 4; i++) {
        const cx = ix * 2 + (i & 1);
        const cz = iz * 2 + (i >> 1);
        const child = this.tiles.get(`${half},${cx},${cz}`);
        if (child) child.used = this.frame;
        else {
          ready = false;
          this.wanted.push({ size: half, ix: cx, iz: cz, dist });
        }
      }
      if (ready) {
        for (let i = 0; i < 4; i++) this.visit(half, ix * 2 + (i & 1), iz * 2 + (i >> 1), cam);
        return;
      }
    }
    tile.ground.visible = true;
    if (tile.water) tile.water.visible = true;
  }

  private request(size: number, ix: number, iz: number): void {
    const key = `${size},${ix},${iz}`;
    if (this.requested.has(key)) return;
    this.requested.add(key);
    this.gen.tile(size, ix, iz, (data) => {
      this.requested.delete(key);
      this.tiles.set(key, this.createTile(data, size, ix, iz));
    });
  }

  private createTile(data: TileData, size: number, ix: number, iz: number): Tile {
    const geo = new BufferGeometry();
    geo.setIndex(this.index);
    geo.setAttribute('position', new BufferAttribute(data.position, 3));
    geo.setAttribute('normal', new BufferAttribute(data.normal, 4, true));
    geo.setAttribute('color', new BufferAttribute(data.color, 4, true));
    geo.setAttribute('aMorph', new BufferAttribute(data.morph, 2));
    const drop = (size / SEG) * 1.5;
    const y = (data.minY - drop + data.maxY) / 2;
    geo.boundingSphere = new Sphere(
      new Vector3((ix + 0.5) * size, y, (iz + 0.5) * size),
      Math.hypot(size * 0.7072, Math.max(data.maxY, WATER_Y) - y, 0) + 1,
    );
    const ground = new Mesh(geo, this.ground);
    ground.receiveShadow = true;
    ground.visible = false;
    ground.matrixAutoUpdate = false;
    this.group.add(ground);
    let water: Mesh | null = null;
    if (data.minY < WATER_Y) {
      // Same buffers: height becomes depth, so the shoreline matches the ground exactly.
      water = new Mesh(geo, this.water);
      water.visible = false;
      water.matrixAutoUpdate = false;
      water.renderOrder = 2;
      this.group.add(water);
    }
    return { data, ground, water, used: this.frame };
  }

  private evict(): void {
    const old = [...this.tiles].filter(([, t]) => t.used < this.frame - 120).sort((a, b) => a[1].used - b[1].used);
    for (const [key, t] of old.slice(0, this.tiles.size - CACHE_LIMIT)) {
      this.group.remove(t.ground);
      if (t.water) this.group.remove(t.water);
      t.ground.geometry.dispose();
      this.tiles.delete(key);
    }
  }
}
