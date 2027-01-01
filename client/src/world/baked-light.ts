import { CHUNK } from '@reincarnate/shared';
import {
  DataTexture, FloatType, HalfFloatType, LinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry, RGBAFormat, RepeatWrapping, Scene, ShaderMaterial, Vector2,
  Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { COVER_STRIDE } from './cover';
import type { Generator } from './generator';
import { G } from './uniforms';

/** Chunks along each side of the map, and its size in metres; one texel per metre, wrapping around as the player moves. */
const SIDE = 4;
const SIZE = SIDE * CHUNK;
/** Marks ground that is not known yet; nothing there casts or takes shade. */
const UNKNOWN = -900;

const MARCH = /* glsl */ `
  uniform highp sampler2D map, before;
  uniform vec2 centre;
  const float SIZE = ${SIZE.toFixed(1)};
  vec4 cell(vec2 p) { return texelFetch(map, ivec2(mod(floor(p), SIZE)), 0); }
  /** Share of light that reaches a point from one direction. */
  float reach(vec3 from, vec3 dir, float first, float grow, int steps, float solid) {
    float t = first, last = 0.0, left = 1.0;
    for (int i = 0; i < 32; i++) {
      if (i >= steps || left < 0.03) break;
      vec3 p = from + dir * t;
      if (max(abs(p.x - centre.x), abs(p.z - centre.y)) > SIZE * 0.5 - 1.0) break;
      vec4 c = cell(p.xz);
      // Ground hides light for good; leaves only thin it out.
      left *= 1.0 - smoothstep(0.0, 0.25 + t * 0.05, c.r - p.y);
      float stretch = (t - last) * (1.0 + abs(dir.y));
      float in_ = clamp(min(p.y - c.g, c.b - p.y) / max(stretch * 0.5, 0.3) + 0.5, 0.0, 1.0) * step(0.001, c.a) * step(c.a, solid);
      left *= 1.0 - in_ * min(1.0, c.a * (c.a > 0.95 ? 1.0 : 0.35 + stretch * 0.16));
      last = t;
      t += first + t * grow;
    }
    return left;
  }`;

/**
 * Light worked out once per place instead of every frame: how open each square metre is to the sky,
 * and whether the sun reaches it. The sky part only depends on what stands around, so it holds at any
 * hour; the sun part is renewed in the background as the sun moves.
 */
export class BakedLight {
  private readonly data = new Float32Array(SIZE * SIZE * COVER_STRIDE);
  private readonly cover: DataTexture;
  private readonly targets: WebGLRenderTarget[];
  private readonly slots: string[] = new Array<string>(SIDE * SIDE).fill('');
  private readonly wanted = new Set<string>();
  /** On their way, but already out of date. */
  private readonly stale = new Set<string>();
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly stage = new Scene();
  private readonly lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly pass: ShaderMaterial;
  private readonly sun = new Vector3(0, 9, 0);
  private current = 0;
  private fresh = false;
  private since = 0;

  constructor(private readonly gen: Generator) {
    for (let i = 0; i < this.data.length; i += COVER_STRIDE) this.data[i] = UNKNOWN;
    this.cover = new DataTexture(this.data, SIZE, SIZE, RGBAFormat, FloatType);
    this.cover.minFilter = this.cover.magFilter = NearestFilter;
    this.targets = [0, 1].map(() => new WebGLRenderTarget(SIZE, SIZE, {
      type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, generateMipmaps: false,
    }));
    this.pass = new ShaderMaterial({
      depthTest: false, depthWrite: false, blending: NoBlending,
      uniforms: { map: { value: this.cover }, before: { value: null }, centre: { value: new Vector2() }, sun: { value: new Vector3() }, sky: { value: 1 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        ${MARCH}
        uniform vec3 sun;
        uniform float sky;
        void main() {
          ivec2 at = ivec2(gl_FragCoord.xy);
          vec4 here = texelFetch(map, at, 0);
          if (here.r < ${(UNKNOWN + 1).toFixed(1)}) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
          // Unwrap: the copy of this texel that lies inside the window around the player.
          vec2 p = gl_FragCoord.xy + floor((centre - gl_FragCoord.xy) / SIZE + 0.5) * SIZE;
          vec3 from = vec3(p.x, here.r + 0.25, p.y);
          float open = texelFetch(before, at, 0).r;
          if (sky > 0.5) {
            float sum = 0.0, all = 0.0;
            for (int i = 0; i < 24; i++) {
              // Evenly spread over the half sphere, weighted towards straight up like real skylight.
              float up = sqrt((float(i) + 0.5) / 24.0);
              float turn = float(i) * 2.39996;
              vec3 dir = vec3(vec2(cos(turn), sin(turn)) * sqrt(1.0 - up * up), up);
              sum += reach(from, dir, 0.9, 0.55, 9, 2.5);
              all += 1.0;
            }
            open = sum / all;
          }
          // Near sunrise everything lies in some hill's shade; part of the glow gets through, or whole valleys would go dark.
          float glow = 0.62 * smoothstep(0.55, 0.22, sun.y);
          gl_FragColor = vec4(open, mix(glow, 1.0, reach(from, sun, 0.8, 0.09, 30, 1.5)), here.r, 1.0);
        }`,
    });
    this.quad.material = this.pass;
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  update(renderer: WebGLRenderer, dt: number, x: number, z: number): void {
    const [bx, bz] = [Math.round(x / CHUNK), Math.round(z / CHUNK)];
    this.since += dt;
    for (let j = -SIDE / 2; j < SIDE / 2; j++) for (let i = -SIDE / 2; i < SIDE / 2; i++) this.want(bx + i, bz + j);
    const centre = this.pass.uniforms.centre!.value as Vector2;
    const moved = centre.x !== bx * CHUNK || centre.y !== bz * CHUNK;
    const turned = this.sun.distanceToSquared(G.uLightDir.value) > 0.0002;
    // New surroundings are gathered for a moment, so several chunks share one pass.
    const due = this.fresh ? this.since > 0.25 && this.wanted.size === 0 : this.since > 0.5 && (moved || turned);
    if (!due) return;
    this.since = 0;
    centre.set(bx * CHUNK, bz * CHUNK);
    this.sun.copy(G.uLightDir.value);
    const u = this.pass.uniforms;
    u.before!.value = this.targets[this.current]!.texture;
    u.sun!.value.copy(this.sun);
    u.sky!.value = this.fresh || moved ? 1 : 0;
    this.fresh = false;
    this.current ^= 1;
    const [target, auto] = [renderer.getRenderTarget(), renderer.shadowMap.autoUpdate];
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.targets[this.current]!);
    renderer.render(this.stage, this.lens);
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = auto;
    G.uBaked.value = this.targets[this.current]!.texture;
    G.uBakedAt.value.x = centre.x;
    G.uBakedAt.value.y = centre.y;
  }

  /** Something around here was felled or built. */
  renew(x: number, z: number): void {
    for (const key of [...this.slots, ...this.wanted]) {
      const [cx, cz] = key.split(',').map(Number) as [number, number];
      if (!key || Math.max(Math.abs((cx + 0.5) * CHUNK - x), Math.abs((cz + 0.5) * CHUNK - z)) > CHUNK / 2 + 8) continue;
      if (this.wanted.has(key)) this.stale.add(key);
      const i = this.slots.indexOf(key);
      if (i >= 0) this.slots[i] = '';
    }
  }

  private want(cx: number, cz: number): void {
    const wrap = (v: number) => ((v % SIDE) + SIDE) % SIDE;
    const slot = wrap(cz) * SIDE + wrap(cx);
    const key = `${cx},${cz}`;
    if (this.slots[slot] === key || this.wanted.has(key) || this.gen.busy) return;
    this.wanted.add(key);
    this.gen.cover(cx, cz, (d) => {
      this.wanted.delete(key);
      this.slots[slot] = this.stale.delete(key) ? '' : key;
      const row = CHUNK * COVER_STRIDE;
      for (let j = 0; j < CHUNK; j++) this.data.set(d.subarray(j * row, (j + 1) * row), ((wrap(cz) * CHUNK + j) * SIZE + wrap(cx) * CHUNK) * COVER_STRIDE);
      this.cover.needsUpdate = true;
      this.fresh = true;
      this.since = 0;
    });
  }
}
