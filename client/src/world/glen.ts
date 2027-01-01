import { BLUFF, CHUNK, FALLS, PATH, POND, SAKURA, WATER_Y, createRng, heightAt, lerp, smoothstep } from '@reincarnate/shared';
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial,
} from 'three';
import { SEG } from './tile';
import { FOG_GLSL, G } from './uniforms';

const STEP = CHUNK / SEG;
/** Height of the finest drawn terrain mesh, so ribbons never dip below its facets. */
export function meshHeight(x: number, z: number): number {
  const gx = Math.floor(x / STEP);
  const gz = Math.floor(z / STEP);
  const u = x / STEP - gx;
  const v = z / STEP - gz;
  const h = (i: number, j: number) => heightAt((gx + i) * STEP, (gz + j) * STEP);
  return u + v <= 1
    ? h(0, 0) * (1 - u - v) + h(1, 0) * u + h(0, 1) * v
    : h(1, 1) * (u + v - 1) + h(1, 0) * (1 - v) + h(0, 1) * (1 - u);
}

/** Streams that slide off the bluff and tumble into the pond. */
const STREAMS: readonly { z: number; width: number; reach: number; bend: number }[] = [
  { z: -38, width: 2.4, reach: 0, bend: 2 }, { z: -43, width: 3.4, reach: 1.5, bend: -1.5 },
  { z: -48.5, width: 2.1, reach: 0.5, bend: 2.4 }, { z: -56, width: 2.8, reach: 1, bend: 5 }, { z: -31, width: 1.6, reach: -1, bend: -2 },
];

/** One ribbon of water draped from (x0, z0) to (x1, z1). */
interface Ribbon { x0: number; z0: number; x1: number; z1: number; width: number; bend: number; seed: number }

export function buildStreams(): Mesh {
  const list: Ribbon[] = STREAMS.map((s) => ({
    x0: BLUFF.x + 14 + s.reach, z0: s.z, x1: POND.x - POND.rx + 6, z1: s.z, width: s.width, bend: s.bend, seed: s.z,
  }));
  FALLS.forEach((f, i) => list.push({
    x0: SAKURA.x - f.x0, z0: SAKURA.z - f.z0, x1: SAKURA.x - f.x1, z1: SAKURA.z - f.z1, width: f.width, bend: 0.6, seed: i * 7 + 3,
  }));
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const fall: number[] = [];
  const fade: number[] = [];
  const across = 6;
  for (const s of list) {
    const base = pos.length / 3;
    const rows = 64;
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    // Unit directions along and across the flow.
    const [ax, az] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
    const dx = len / rows;
    let prev = 0;
    let run = 0;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const wander = Math.sin(t * 5 + s.seed) * 0.8 + s.bend * t;
      const w = s.width * (0.7 + 0.35 * Math.sin(t * 9 + s.seed * 2) ** 2 + t * 0.7) / 2;
      const at = (off: number): [number, number] => [s.x0 + ax * len * t - az * off, s.z0 + az * len * t + ax * off];
      let top = -Infinity;
      for (let i = 0; i <= across; i++) top = Math.max(top, meshHeight(...at(wander + ((i / across) * 2 - 1) * w)));
      // Water leaves a ledge in an arc instead of hugging the wall behind it.
      const y = Math.max(top + 0.1, j ? prev - dx * 2.6 : -Infinity, WATER_Y + 0.03);
      const drop = j ? prev - y : 0;
      run += Math.hypot(dx, drop);
      prev = y;
      for (let i = 0; i <= across; i++) {
        const u = (i / across) * 2 - 1;
        const [x, z] = at(wander + u * w);
        const ground = meshHeight(x, z);
        pos.push(x, Math.max(lerp(y, Math.min(y, ground + 0.12), Math.abs(u) ** 3), ground + 0.06, WATER_Y + 0.03), z);
        uv.push(i / across, run);
        fade.push(1 - smoothstep(0.86, 1, t));
        fall.push(smoothstep(0.25, 1.6, drop / dx));
      }
      if (j === rows) continue;
      for (let i = 0; i < across; i++) {
        const a = base + j * (across + 1) + i;
        idx.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('aFall', new BufferAttribute(new Float32Array(fall), 1));
  geo.setAttribute('aFade', new BufferAttribute(new Float32Array(fade), 1));
  geo.setIndex(idx);
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute float aFall, aFade;
      varying float vFade;
      varying vec2 vQ;
      varying float vFall;
      varying vec3 vWorld;
      void main() {
        vQ = uv;
        vFall = aFall;
        vFade = aFade;
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform vec3 uSunColor, uZenith;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying float vFall, vFade;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float speed = mix(0.9, 2.6, vFall);
        // Long-exposure silk: noise stretched along the flow at two rates.
        float a = texture2D(uNoise, vec2(vWorld.z * 0.17, vQ.y * 0.022 - uTime * speed * 0.03)).r;
        float b = texture2D(uNoise, vec2(vWorld.z * 0.52 + 0.3, vQ.y * 0.06 - uTime * speed * 0.075)).g;
        float strand = smoothstep(0.34, 0.72, a * 0.62 + b * 0.46);
        float side = smoothstep(0.0, 0.26, vQ.x) * smoothstep(1.0, 0.74, vQ.x);
        float foam = strand * mix(0.45, 1.0, vFall);
        vec3 deep = mix(vec3(0.05, 0.13, 0.13), uZenith * 0.5, 0.35) * (0.1 + uDay);
        vec3 light = vec3(0.8, 0.87, 0.9) * (0.06 + uDay * 0.62) + uSunColor * 0.05;
        float alpha = side * mix(0.35 + foam * 0.6, foam * 0.95, vFall) * smoothstep(0.0, 1.5, vQ.y) * vFade;
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(mix(deep, light, foam), air.rgb, air.a), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 3;
  return m;
}

/** Rough stone slabs along the climbing part of the footpath. */
export function buildSteps(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const rng = createRng(41);
  const c = new Color();
  const slab = (x: number, y: number, z: number, dx: number, dz: number, w: number, d: number, h: number) => {
    const sx = -dz;
    const sz = dx;
    const p = (a: number, up: number, b: number) => [x + sx * a * w + dx * b * d, y + up * h, z + sz * a * w + dz * b * d];
    c.set('#8d877a').multiplyScalar(0.75 + rng() * 0.4);
    const quad = (q: number[][], n: number[]) => {
      // Wind every quad towards its normal.
      const [a, b, c3] = q as [number[], number[], number[]];
      const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const [vx, vy, vz] = [c3[0]! - a[0]!, c3[1]! - a[1]!, c3[2]! - a[2]!];
      const out = (uy * vz - uz * vy) * n[0]! + (uz * vx - ux * vz) * n[1]! + (ux * vy - uy * vx) * n[2]! > 0;
      for (const k of out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
        pos.push(...q[k]!);
        nor.push(...n);
        col.push(c.r, c.g, c.b);
      }
    };
    quad([p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)], [0, 1, 0]);
    quad([p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), p(1, 0, -1)], [-dx, 0, -dz]);
    quad([p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1)], [dx, 0, dz]);
    quad([p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1)], [-sx, 0, -sz]);
    quad([p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), p(1, 0, 1)], [sx, 0, sz]);
  };
  for (let i = 1; i < 6; i++) {
    const [ax, az] = PATH[i]!;
    const [bx, bz] = PATH[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    for (let d = 0; d < len; d += 0.72) {
      const off = (rng() - 0.5) * 0.35;
      const x = ax + dx * d - dz * off;
      const z = az + dz * d + dx * off;
      if (rng() < 0.05) continue;
      slab(x, meshHeight(x, z) - 0.16, z, dx, dz, 0.95 + rng() * 0.45, 0.31, 0.24);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return g;
}

/** Soft banks of cloud drifting in front of the cliffs, plus spray at the falls. */
export function buildMist(): Mesh {
  // x, y, z, width, height, strength
  const banks = [
    [-70, 26, -196, 190, 34, 0.8], [60, 22, -225, 210, 30, 0.75], [-10, 40, -262, 260, 34, 0.6], [150, 36, -250, 200, 40, 0.6],
    [-160, 34, -140, 170, 42, 0.6], [-20, 9, -150, 200, 15, 0.5], [90, 10, -140, 150, 16, 0.4], [-120, 60, -240, 200, 40, 0.45],
    [210, 40, -110, 170, 44, 0.5], [-230, 30, 30, 200, 44, 0.45], [40, 62, -300, 260, 44, 0.5],
    // Around the sanctuary's cliffs.
    [600, 34, -455, 260, 34, 0.7], [690, 26, -470, 170, 30, 0.55], [500, 30, -490, 190, 34, 0.6], [455, 24, -570, 150, 34, 0.5], [740, 26, -560, 160, 34, 0.5],
    [-41, -0.6, -43, 15, 6, 0.32], [-39, -0.8, -52, 13, 5, 0.26], [-4, -1.6, -50, 60, 4, 0.2],
  ];
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aAt', new InstancedBufferAttribute(Float32Array.from(banks.flatMap((b) => b.slice(0, 3))), 3));
  g.setAttribute('aSize', new InstancedBufferAttribute(Float32Array.from(banks.flatMap((b) => b.slice(3))), 3));
  g.instanceCount = banks.length;
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute vec3 aAt, aSize;
      varying vec2 vQ;
      varying float vA;
      varying vec3 vWorld;
      void main() {
        vec3 to = aAt - cameraPosition;
        float d = length(to.xz);
        vec3 side = vec3(-to.z, 0.0, to.x) / max(d, 0.01);
        vWorld = aAt + side * position.x * aSize.x * 0.5 + vec3(0.0, position.y * aSize.y * 0.5, 0.0);
        vQ = position.xy;
        // Dissolves as the camera walks into it.
        vA = aSize.z * smoothstep(aSize.x * 0.1, aSize.x * 0.5, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay;
      uniform vec3 uSunColor;
      varying vec2 vQ;
      varying float vA;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        vec2 p = vec2(dot(vWorld.xz, vec2(0.0022, 0.0017)), vWorld.y * 0.006);
        float n = texture2D(uNoise, p + vec2(uTime * 0.0011, 0.0)).r * 0.6 + texture2D(uNoise, p * 2.3 - vec2(uTime * 0.0016, 0.0)).g * 0.4;
        float body = smoothstep(1.0, 0.25, length(vQ * vec2(1.0, 1.0 + 0.35 * vQ.y)));
        float a = body * smoothstep(0.34, 0.8, n + body * 0.2) * vA * 0.85;
        vec4 air = atmosphere(vWorld);
        vec3 c = mix(vec3(0.86, 0.9, 0.93) * (0.05 + uDay * 0.8) + uSunColor * 0.035, air.rgb, 0.45);
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 2.5;
  return m;
}
