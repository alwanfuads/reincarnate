import { CHUNK, GATE, ISLES, PAGODA, WATER_Y, heightAt } from '@reincarnate/shared';
import {
  BufferAttribute, DoubleSide, Fog, Mesh, MeshLambertMaterial, PlaneGeometry, Scene, ShaderMaterial, Vector3,
  type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import type { QualityPreset } from '../core/quality';
import { Generator } from './generator';
import { Grass } from './grass';
import { Scatter } from './scatter';
import { buildGate, buildPagoda } from './shapes';
import { Sky } from './sky';
import { MIN_TILE, Terrain } from './terrain';
import { createFoliageAtlas, createNoiseTexture } from './textures';
import { FOG_GLSL, G, patchMaterial } from './uniforms';

/** Everything visible except characters. */
export class Environment {
  readonly scene = new Scene();
  readonly sky = new Sky();
  private readonly gen = new Generator();
  private readonly terrain = new Terrain(this.gen);
  private readonly scatter: Scatter;
  private readonly grass = new Grass(this.terrain);

  constructor(renderer: WebGLRenderer) {
    G.uNoise.value = createNoiseTexture();
    // Switches fog on in built-in materials; the real maths lives in FOG_GLSL.
    this.scene.fog = new Fog(0xffffff);
    this.scatter = new Scatter(this.gen, renderer, createFoliageAtlas());
    this.scene.add(this.terrain.group, this.scatter.group, this.grass.group, this.sky.group);

    const mat = patchMaterial(new MeshLambertMaterial({ vertexColors: true }));
    for (const [geo, at] of [[buildGate(), GATE], [buildPagoda(), PAGODA]] as const) {
      const m = new Mesh(geo, mat);
      m.position.set(at.x, heightAt(at.x, at.z), at.z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
    this.scene.add(createWaterfall());
  }

  applyQuality(q: QualityPreset): void {
    this.terrain.setDetail(q.terrainSplit);
    this.scatter.applyQuality(q);
    this.grass.applyQuality(q);
    this.sky.applyQuality(q);
  }

  /** True once the ground and plants right around a point exist. */
  readyAt(x: number, z: number): boolean {
    return this.terrain.tileAt(Math.floor(x / MIN_TILE), Math.floor(z / MIN_TILE)) !== undefined
      && this.scatter.hasChunk(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
  }

  update(dt: number, player: Vector3, cam: PerspectiveCamera): void {
    cam.updateMatrixWorld();
    this.gen.update();
    this.sky.update(dt, player, cam.position);
    this.terrain.update(cam.position);
    this.scatter.update(cam);
    this.grass.update(cam.position);
  }
}

/** Water pouring from the island above the spirit lake. */
function createWaterfall(): Mesh {
  const isle = ISLES[0]!;
  const h = isle.y - WATER_Y;
  const geo = new PlaneGeometry(1, 1, 6, 16);
  const p = geo.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2;
    const t = 0.5 - p.getY(i);
    // Leaves the ledge sideways, then bends into a fall that widens as it drops.
    p.setXYZ(i, u * (3 + t * 3.5), -t * h + 0.3, -Math.sqrt(t) * 7 + u * u * 1.2);
  }
  geo.computeBoundingSphere();
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      varying vec2 vQ;
      varying vec3 vWorld;
      void main() {
        vQ = uv;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float drop = 1.0 - vQ.y;
        float n = texture2D(uNoise, vec2(vQ.x * 0.7, vQ.y * 0.9 + uTime * 0.16)).r;
        float m = texture2D(uNoise, vec2(vQ.x * 1.9, vQ.y * 0.5 + uTime * 0.11)).g;
        float side = smoothstep(0.0, 0.22, vQ.x) * smoothstep(1.0, 0.78, vQ.x);
        float a = side * smoothstep(0.22 + drop * 0.2, 0.75, n * 0.6 + m * 0.5) * 0.95;
        vec3 c = mix(vec3(0.5, 0.68, 0.72), vec3(0.95), n) * (0.06 + uDay);
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(c, air.rgb, air.a), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.position.set(isle.x, isle.y, isle.z - isle.radius * 0.88);
  m.renderOrder = 3;
  return m;
}
