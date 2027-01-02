import { BLOOD, BOREAL, INFERNO, ISLANDS, LOTUS, createRng, heightAt, intoSite, mereShore, outOfSite, type Mere, type Site } from '@reincarnate/shared';
import {
  AdditiveBlending, Box3, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Sphere, Vector2, Vector3,
  type Frustum, type Material, type Object3D,
} from 'three';
import type { QualityPreset } from '../core/quality';
import { buildBoreal, buildInferno } from './realm-shapes';
import { lotusField, type Crowd } from './sanctuary';
import { FOG_GLSL, G, crafted } from './uniforms';

const END = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

/** What gives light of its own: windows, lanterns, lines of power. */
const shining = (): ShaderMaterial => new ShaderMaterial({
  vertexColors: true, side: DoubleSide, uniforms: { ...G },
  vertexShader: /* glsl */ `
    varying vec3 vC, vWorld;
    void main() {
      vC = color;
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uDay;
    uniform sampler2D uNoise;
    varying vec3 vC, vWorld;
    ${FOG_GLSL}
    void main() {
      float flicker = texture2D(uNoise, vWorld.xz * 0.013 + vec2(uTime * 0.03, vWorld.y * 0.02 - uTime * 0.05)).r;
      vec3 c = vC * (0.75 + 0.9 * flicker) * mix(1.5, 1.15, uDay);
      vec4 air = atmosphere(vWorld);
      gl_FragColor = vec4(mix(c, air.rgb, air.a * 0.8), 1.0);
      ${END}
    }`,
});
/** Crystal and old ice: light gathers along the edges, and a little of it seems to come from inside. */
const crystalline = (inner: number): ShaderMaterial => new ShaderMaterial({
  vertexColors: true, side: DoubleSide, uniforms: { ...G, uInner: { value: inner } },
  vertexShader: /* glsl */ `
    varying vec3 vC, vWorld, vN;
    void main() {
      vC = color;
      vN = mat3(modelMatrix) * normal;
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uDay, uInner;
    uniform vec3 uSunColor, uLightDir, uZenith;
    uniform sampler2D uNoise;
    varying vec3 vC, vWorld, vN;
    ${FOG_GLSL}
    void main() {
      vec3 v = normalize(cameraPosition - vWorld);
      vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
      float rim = pow(1.0 - abs(dot(n, v)), 2.2);
      float crack = smoothstep(0.06, 0.0, abs(texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.7) * 0.05).r - 0.5));
      float glint = pow(max(dot(reflect(-v, n), uLightDir), 0.0), 40.0);
      vec3 light = mix(uFogColor, uZenith, 0.3) * (0.55 + 0.35 * n.y) + uSunColor * 0.2 * max(dot(n, uLightDir), 0.0) + 0.02;
      // Thick ice lets only the blue of any light back out.
      if (vC.b > vC.r) light = mix(light, dot(light, vec3(0.3, 0.55, 0.15)) * vec3(0.72, 1.0, 1.18), 0.5);
      vec3 c = vC * light * 1.15 + vC * uInner * (0.35 + rim * 0.9 + crack * 0.5) * (0.85 + 0.15 * sin(uTime * 1.3 + vWorld.x * 0.4)) + (rim * 0.4 + crack * 0.12) * light * mix(vec3(1.0), vC, 0.6) + uSunColor * glint * 0.4;
      vec4 air = atmosphere(vWorld);
      gl_FragColor = vec4(mix(c, air.rgb, air.a), 1.0);
      ${END}
    }`,
});

/** Banks of coloured vapour: x, y, z, width, height, strength, then its colour. They lean towards the eye and part before it. */
function createVapour(banks: readonly (readonly number[])[], own: number): Mesh {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, a, b] of [['aAt', 0, 3], ['aSize', 3, 6], ['aHue', 6, 9]] as const) g.setAttribute(name, new InstancedBufferAttribute(Float32Array.from(banks.flatMap((k) => k.slice(a, b))), 3));
  g.instanceCount = banks.length;
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G, uOwn: { value: own } },
    vertexShader: /* glsl */ `
      attribute vec3 aAt, aSize, aHue;
      varying vec2 vQ;
      varying float vA;
      varying vec3 vWorld, vHue;
      void main() {
        vec3 to = aAt - cameraPosition;
        float d = length(to.xz);
        vec3 side = vec3(-to.z, 0.0, to.x) / max(d, 0.01);
        vWorld = aAt + side * position.x * aSize.x * 0.5 + vec3(0.0, position.y * aSize.y * 0.5, 0.0);
        vQ = position.xy;
        vHue = aHue;
        vA = aSize.z * smoothstep(aSize.x * 0.12, aSize.x * 0.6, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay, uOwn;
      varying vec2 vQ;
      varying float vA;
      varying vec3 vWorld, vHue;
      ${FOG_GLSL}
      void main() {
        vec2 p = vec2(dot(vWorld.xz, vec2(0.011, 0.009)), vWorld.y * 0.03);
        float n = texture2D(uNoise, p + vec2(uTime * 0.004, -uTime * 0.002)).r * 0.6 + texture2D(uNoise, p * 2.3 - vec2(uTime * 0.005, uTime * 0.004)).g * 0.4;
        float body = smoothstep(1.0, 0.1, length(vQ * vec2(1.0, 1.0 + 0.35 * vQ.y))) * smoothstep(-1.0, -0.2, vQ.y);
        float a = body * smoothstep(0.3, 0.8, n + body * 0.2) * vA;
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(vHue * (uOwn + uDay * 0.75), air.rgb, 0.12 + air.a * 0.8), a);
        ${END}
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 2.5;
  return m;
}

/** Sheet of still water. `hue` is its depth; `skin` how much of it lies under ice. */
function createMere(m: Mere, hue: readonly [number, number, number], skin: number): Mesh {
  const [cols, rows, pos, idx]: [number, number, number[], number[]] = [44, 6, [], []];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const [a, k] = [(i / cols) * Math.PI * 2, (j / rows) * 1.35];
    const [u, v] = [m.u + Math.cos(a) * m.ru * k, m.v + Math.sin(a) * m.rv * k];
    pos.push(u, m.y - m.site.y - 0.12, v);
    if (i && j) {
      const [p, q] = [(j - 1) * (cols + 1) + i - 1, j * (cols + 1) + i - 1];
      idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)).setIndex(idx);
  const edge = new Float32Array(pos.length / 3);
  for (let i = 0; i < edge.length; i++) edge[i] = mereShore(m, ...outOfSite(m.site, pos[i * 3]!, pos[i * 3 + 2]!));
  g.setAttribute('aEdge', new BufferAttribute(edge, 1));
  const mesh = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G, uHue: { value: new Vector3(...hue) }, uSkin: { value: skin } },
    vertexShader: /* glsl */ `
      attribute float aEdge;
      varying float vEdge;
      varying vec3 vWorld;
      void main() {
        vEdge = aEdge;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay, uSkin;
      uniform vec3 uHue, uZenith, uSunColor, uLightDir;
      varying float vEdge;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        vec3 v = normalize(cameraPosition - vWorld);
        vec2 a = texture2D(uNoise, vWorld.xz * 0.05 + uTime * 0.006).rg - 0.5;
        vec2 b = texture2D(uNoise, vWorld.xz * 0.13 - uTime * 0.009).gr - 0.5;
        float plate = texture2D(uNoise, vWorld.xz * 0.021).r * 0.7 + texture2D(uNoise, vWorld.xz * 0.11).g * 0.3;
        float iced = uSkin * smoothstep(0.47, 0.5, plate + (vEdge - 0.6) * 0.35);
        vec3 n = normalize(vec3((a + b) * 0.16 * (1.0 - iced * 0.8), 1.0).xzy);
        float fresnel = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 r = reflect(-v, n);
        vec3 sky = mix(uFogColor, uZenith, pow(clamp(r.y, 0.0, 1.0), 0.55)) + uGlow * pow(max(dot(r, uSunDir), 0.0), 6.0);
        vec3 deep = uHue * (0.12 + uDay * 0.9);
        // Blood stains even what it mirrors.
        sky *= mix(vec3(1.0), vec3(0.5, 0.2, 0.2), step(uHue.b * 3.0, uHue.r));
        // Thick currents turn slowly, darker where they sink.
        float swirl = texture2D(uNoise, vWorld.xz * vec2(0.03, 0.055) + (a + b) * 0.35).r;
        deep *= mix(1.0, mix(0.3, 1.25, smoothstep(0.36, 0.62, swirl)), step(uHue.b * 3.0, uHue.r));
        vec3 c = mix(deep * mix(1.0, 1.9, smoothstep(0.5, 1.0, vEdge)), sky, fresnel * 0.8) + uSunColor * pow(max(dot(r, uLightDir), 0.0), 260.0) * 0.8;
        float crack = smoothstep(0.035, 0.0, abs(texture2D(uNoise, vWorld.xz * 0.06).g - 0.5));
        c = mix(c, (vec3(0.5, 0.68, 0.78) + crack * 0.25) * (uFogColor * 0.75 + vec3(0.1, 0.19, 0.24) * mix(0.55, 1.0, uDay)) + sky * fresnel * 0.5, iced * 0.85);
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(c, air.rgb, air.a), smoothstep(1.05, 0.93, vEdge) * 0.95);
        ${END}
      }`,
  }));
  mesh.renderOrder = 2;
  return mesh;
}

/** Spirit lights that rise and drift within a round place. Nothing of them is there by day in the ice; the demons' never go out. */
function createMotes(site: Site, v: number, radius: number, count: number, hue: readonly [number, number, number], own: number): Mesh {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const rng = createRng(count);
  const seat = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const [a, r] = [rng() * 6.283, Math.sqrt(rng()) * radius];
    const [x, z] = outOfSite(site, Math.cos(a) * r, v + Math.sin(a) * r);
    seat.set([x, Math.max(heightAt(x, z), site.y - 42), z, rng()], i * 4);
  }
  g.setAttribute('aSeat', new InstancedBufferAttribute(seat, 4));
  g.instanceCount = count;
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...G, uHue: { value: new Vector3(...hue) }, uOwn: { value: own } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeat;
      uniform float uTime;
      varying vec2 vQ;
      varying float vA;
      void main() {
        float t = fract(aSeat.w * 7.0 + uTime * (0.02 + aSeat.w * 0.02));
        vec3 p = aSeat.xyz + vec3(sin(uTime * 0.5 + aSeat.w * 50.0) * 1.3, 0.4 + t * 7.0, cos(uTime * 0.4 + aSeat.w * 70.0) * 1.3);
        float d = distance(p, cameraPosition);
        vQ = position.xy;
        vA = smoothstep(0.0, 0.15, t) * smoothstep(1.0, 0.6, t) * smoothstep(170.0, 90.0, d) * smoothstep(0.8, 3.0, d);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        mv.xy += position.xy * (0.1 + 0.12 * fract(aSeat.w * 13.0));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHue;
      uniform float uDay, uOwn;
      varying vec2 vQ;
      varying float vA;
      void main() {
        float r = length(vQ);
        gl_FragColor = vec4(uHue * (smoothstep(1.0, 0.0, r) * 0.5 + smoothstep(0.35, 0.0, r) * 1.5), vA * mix(1.0, uOwn, uDay) * smoothstep(1.0, 0.7, r));
        ${END}
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 4;
  return m;
}

/** A flock that wheels around a tower; wings beat in the vertex shader. */
function createFlock(at: Vector3, count: number, hex: number, radius: number): Mesh {
  const g = new InstancedBufferGeometry();
  // Body, then a wing of two parts on each side; x tells how far out a point lies.
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -0.55, 0.1, 0, 0, 0, 0, 0.75, -0.1, 0, 0, 0.75, 0, -0.08, 0.7, 0, 0.22, 1.5, 0, 0.28, -0.75, 0, -0.08, -0.7, 0, 0.22, -1.5, 0, 0.28]), 3));
  g.setIndex([0, 1, 3, 1, 2, 3, 0, 4, 1, 1, 4, 5, 4, 6, 5, 0, 3, 7, 3, 8, 7, 7, 8, 9]);
  const rng = createRng(count * 7);
  g.setAttribute('aSeed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => rng()), 4));
  g.instanceCount = count;
  const m = new Mesh(g, new ShaderMaterial({
    side: DoubleSide, uniforms: { ...G, uAt: { value: at }, uHue: { value: new Vector3((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255) }, uWide: { value: radius } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform vec3 uAt;
      uniform float uTime, uWide;
      varying vec3 vWorld;
      void main() {
        float a = aSeed.x * 6.283 + uTime * (0.1 + aSeed.y * 0.08) * (aSeed.z > 0.25 ? 1.0 : -1.0);
        float r = uWide * (0.35 + aSeed.y * 0.65);
        float turn = aSeed.z > 0.25 ? 1.0 : -1.0;
        vec3 mid = uAt + vec3(cos(a) * r, (aSeed.w - 0.5) * 22.0 + sin(uTime * 0.4 + aSeed.x * 20.0) * 2.0, sin(a) * r);
        vec3 ahead = vec3(-sin(a), 0.0, cos(a)) * turn;
        vec3 side = vec3(ahead.z, 0.0, -ahead.x);
        // Some strokes, then a glide.
        float beat = sin(uTime * (7.0 + aSeed.w * 3.0) + aSeed.x * 40.0) * smoothstep(-0.3, 0.3, sin(uTime * 0.6 + aSeed.y * 30.0));
        float out1 = abs(position.x);
        vec3 p = position * (0.55 + aSeed.w * 0.35);
        vWorld = mid + side * p.x + ahead * -p.z + vec3(0.0, (0.15 + beat * 0.5) * out1 * out1 * 0.5, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHue;
      uniform float uDay;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(uHue * (0.12 + uDay * 0.8), air.rgb, air.a), 1.0);
        ${END}
      }`,
  }));
  m.frustumCulled = false;
  return m;
}

/** Water that falls from an island and turns to mist before it reaches the ground. */
function createSpiritFall(length: number, width: number): Mesh {
  const geo = new PlaneGeometry(1, 1, 5, 14);
  const p = geo.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [u, t] = [p.getX(i) * 2, 0.5 - p.getY(i)];
    p.setXYZ(i, u * width * (0.5 + t * 0.9), -t * length, Math.sqrt(t) * 3.5 - u * u * 0.6);
  }
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G },
    vertexShader: 'varying vec2 vQ; varying vec3 vWorld; void main() { vQ = uv; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float drop = 1.0 - vQ.y;
        float n = texture2D(uNoise, vec2(vQ.x * 0.5, vQ.y * 0.8 + uTime * 0.11)).r * 0.55 + texture2D(uNoise, vec2(vQ.x * 1.7, vQ.y * 0.5 + uTime * 0.08)).g * 0.5;
        float a = smoothstep(0.0, 0.3, vQ.x) * smoothstep(1.0, 0.7, vQ.x) * smoothstep(0.25 + drop * 0.3, 0.8, n) * smoothstep(1.0, 0.45, drop);
        vec3 c = mix(vec3(0.3, 0.72, 0.9), vec3(0.95), n) * (0.22 + uDay * 0.8);
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(c, air.rgb, air.a), a * 0.9);
        ${END}
      }`,
  }));
  m.renderOrder = 3;
  return m;
}

interface Seat { site: Site; group: Group; parts: { mesh: Object3D; at: Vector3; reach: number }[]; crowd?: Crowd }
/** From this far away one starts to put a realm together. */
const FETCH = 1500;

/** Both palaces with all that belongs to them. Each is put together when somebody first comes near. */
export class Realms {
  readonly group = new Group();
  private readonly seats: Seat[] = [INFERNO, BOREAL].map((site) => ({ site, group: new Group(), parts: [] }));
  private rich = false;
  private view = 1100;

  constructor(private readonly onBuilt: (o: Object3D) => void) {
    for (const s of this.seats) {
      s.group.position.set(s.site.x, s.site.y, s.site.z);
      s.group.rotation.y = s.site.yaw;
      this.group.add(s.group);
    }
  }

  applyQuality(q: QualityPreset): void {
    this.view = q.viewDistance;
    this.rich = q.shadowSize > 0;
    this.group.traverse((o) => { if (o instanceof Mesh && o.userData.casts) o.castShadow = this.rich; });
  }

  private build(s: Seat): void {
    const evil = s.site === INFERNO;
    const b = evil ? buildInferno() : buildBoreal();
    const wood = crafted({}, new Vector2(Math.cos(s.site.yaw), Math.sin(s.site.yaw)));
    const glow = shining();
    const add = (mesh: Mesh, reach: number, casts = false, world = false): void => {
      if (world) this.group.add(mesh);
      else s.group.add(mesh);
      mesh.updateWorldMatrix(true, false);
      mesh.userData.casts = casts;
      mesh.castShadow = casts && this.rich;
      mesh.receiveShadow = casts;
      const ball = world ? null : new Box3().setFromObject(mesh).getBoundingSphere(new Sphere());
      s.parts.push({ mesh, at: ball?.center ?? new Vector3(s.site.x, s.site.y, s.site.z), reach });
    };
    const mesh = (g: BufferGeometry, m: Material) => new Mesh(g, m);
    add(mesh(b.near, wood), 1400, true);
    add(mesh(b.town, wood), 460, true);
    add(mesh(b.fine, wood), 150);
    add(mesh(b.sky, wood), 1600);
    add(mesh(b.glow, glow), 800);
    add(mesh(b.skyGlow, glow), 900);
    add(mesh(b.crystal, crystalline(evil ? 0.9 : 0.24)), 520);
    const place = (u: number, v: number, y: number): [number, number, number] => {
      const [x, z] = outOfSite(s.site, u, v);
      return [x, y, z];
    };
    if (evil) {
      add(createMere(BLOOD, [0.17, 0.006, 0.012], 0), 420);
      const banks: number[][] = [];
      // Violet vapour fills the moat; red haze hangs over the dead city and the lake.
      for (let k = 0; k < 15; k++) {
        const a = k * 0.419;
        banks.push([s.site.x + Math.cos(a) * 55.5, 20 + (k % 3) * 2.5, s.site.z + Math.sin(a) * 55.5, 40, 17, 0.62, ...(k % 3 ? [0.4, 0.13, 0.5] : [0.62, 0.16, 0.3])]);
      }
      for (const [u, v, w, h, a] of [[-40, 100, 70, 13, 0.5], [34, 104, 64, 12, 0.45], [-70, 106, 62, 9, 0.6], [0, -42, 110, 30, 0.5], [-60, 20, 90, 30, 0.4], [62, 30, 90, 26, 0.4], [20, 170, 80, 12, 0.35]] as const) banks.push([...place(u, v, heightAt(...outOfSite(s.site, u, v)) + h * 0.32), w, h, a, 0.55, 0.13, 0.12]);
      add(createVapour(banks, 0.16), 700, false, true);
      add(createMotes(s.site, 84, 78, 90, [1, 0.3, 0.1], 0.75), 330, false, true);
      add(createFlock(new Vector3(s.site.x, s.site.y + 48, s.site.z), 26, 0x0c0a10, 74), 430, false, true);
    } else {
      add(createMere(LOTUS, [0.03, 0.17, 0.25], 1), 380);
      const banks: number[][] = [];
      // A sea of cloud lies against the foot of the rock.
      for (let k = 0; k < 9; k++) {
        const [u, v] = [Math.sin(-1.9 + k * 0.48) * 98, Math.cos(-1.9 + k * 0.48) * 84];
        banks.push([...place(u, v, heightAt(...outOfSite(s.site, u, v)) + 6), 95, 22, 0.42, 0.62, 0.78, 0.92]);
      }
      // Higher up it hangs between the peaks.
      for (let k = 0; k < 8; k++) {
        const [u, v] = [Math.sin(2 + k * 0.36) * (150 + (k % 3) * 45), Math.cos(2 + k * 0.36) * (150 + (k % 3) * 45)];
        banks.push([...place(u, v, heightAt(...outOfSite(s.site, u, v)) + 24 + (k % 2) * 12), 190, 34, 0.5, 0.66, 0.8, 0.92]);
      }
      add(createVapour(banks, 0.14), 800, false, true);
      add(createMotes(s.site, 118, 60, 80, [0.25, 0.75, 1], 0.25), 300, false, true);
      add(createFlock(new Vector3(s.site.x, s.site.y + 44, s.site.z), 12, 0xe8eef4, 80), 430, false, true);
      for (const i of ISLANDS) {
        if (i.site !== s.site) continue;
        const fall = createSpiritFall(i.r * 2.3, i.r * 0.2);
        const [u, v] = intoSite(s.site, i.x, i.z);
        const turn = i.yaw - s.site.yaw + 0.62;
        fall.position.set(u + Math.sin(turn) * i.r * 0.86, i.y - s.site.y - i.r * 0.06, v + Math.cos(turn) * i.r * 0.86);
        fall.rotation.y = turn;
        add(fall, 700);
      }
      const rng = createRng(771);
      const poses: Matrix4[] = [];
      for (let k = 0; k < 60 && poses.length < 22; k++) {
        const [a, r] = [rng() * 6.283, Math.sqrt(rng()) * 0.84];
        const [u, v] = [LOTUS.u + Math.cos(a) * LOTUS.ru * r, LOTUS.v + Math.sin(a) * LOTUS.rv * r];
        if (mereShore(LOTUS, ...outOfSite(s.site, u, v)) < 0.86) poses.push(new Matrix4().makeRotationY(a * 3).scale(new Vector3().setScalar(0.75 + rng() * 0.4)).setPosition(u, LOTUS.y - s.site.y - 0.12, v));
      }
      const lotus = lotusField(poses, s.group.matrixWorld, '#a9e4ff');
      s.group.add(...lotus.meshes);
      s.crowd = lotus.crowd;
    }
    this.onBuilt(s.group);
  }

  update(cam: Vector3, fine: number, view?: Frustum): void {
    for (const s of this.seats) {
      const d = Math.hypot(cam.x - s.site.x, cam.z - s.site.z);
      if (!s.parts.length) {
        if (d > FETCH) continue;
        this.build(s);
      }
      for (const p of s.parts) p.mesh.visible = p.at.distanceTo(cam) < Math.min(p.reach, this.view * 1.15);
      s.crowd?.update(cam, fine, view);
    }
  }
}
