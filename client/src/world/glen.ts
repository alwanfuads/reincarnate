import { BLUFF, CHUNK, CREEK, FALLS, FOOTBRIDGE, PATH, POND, SAKURA, TEA_PATH, WATER_Y, createRng, heightAt, lerp, smoothstep } from '@reincarnate/shared';
import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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

/** The creek from the spring to the pond, and the braids it splits into at the lip of the falls. */
const LIP = BLUFF.x + BLUFF.rx * 0.42;
const POOL = POND.x - POND.rx + 2.6;
const STREAMS: readonly { at: readonly (readonly [number, number])[]; width: number; seed: number }[] = [
  { at: [...CREEK.map(([x, z]) => [x, z] as const), [POOL, -20.5]], width: 2.5, seed: 1 },
  { at: [[LIP - 2, -21.5], [LIP + 2, -23.2], [POOL, -24]], width: 1.7, seed: 5 },
  { at: [[LIP - 2, -20], [LIP + 2, -17.6], [POOL + 1, -16.6]], width: 1.5, seed: 9 },
  { at: [[LIP - 3, -22], [LIP, -27], [POOL, -28.5]], width: 1.1, seed: 13 },
];

/** One ribbon of water draped over the ground along a curve. */
interface Ribbon { at: readonly (readonly [number, number])[]; width: number; seed: number }

export function buildStreams(): Mesh {
  const list: Ribbon[] = [...STREAMS];
  FALLS.forEach((f, i) => list.push({
    at: [[SAKURA.x - f.x0, SAKURA.z - f.z0], [SAKURA.x - f.x1, SAKURA.z - f.z1]], width: f.width, seed: i * 7 + 3,
  }));
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const fall: number[] = [];
  const fade: number[] = [];
  const side: number[] = [];
  const across = 6;
  for (const s of list) {
    const base = pos.length / 3;
    const curve = new CatmullRomCurve3(s.at.map(([x, z]) => new Vector3(x, 0, z)));
    const len = curve.getLength();
    const rows = Math.max(64, Math.round(len * 2));
    const dx = len / rows;
    let prev = 0;
    let run = 0;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const c = curve.getPointAt(t);
      const dir = curve.getTangentAt(t);
      const wander = Math.sin(t * 5 + s.seed) * 0.35;
      const w = s.width * (0.75 + 0.3 * Math.sin(t * 9 + s.seed * 2) ** 2 + smoothstep(10, 0, len * (1 - t)) * 0.6) / 2;
      const at = (off: number): [number, number] => [c.x - dir.z * off, c.z + dir.x * off];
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
        side.push(u * w + s.seed * 3.1);
        fade.push(smoothstep(0, 2.5, len * (1 - t)));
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
  geo.setAttribute('aSide', new BufferAttribute(new Float32Array(side), 1));
  geo.setAttribute('aFade', new BufferAttribute(new Float32Array(fade), 1));
  geo.setIndex(idx);
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute float aFall, aFade, aSide;
      varying float vFade, vSide;
      varying vec2 vQ;
      varying float vFall;
      varying vec3 vWorld;
      void main() {
        vQ = uv;
        vFall = aFall;
        vFade = aFade;
        vSide = aSide;
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform vec3 uSunColor, uZenith;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying float vFall, vFade, vSide;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float speed = mix(0.9, 2.6, vFall);
        // Long-exposure silk: noise stretched along the flow at two rates.
        float a = texture2D(uNoise, vec2(vSide * 0.17, vQ.y * 0.022 - uTime * speed * 0.03)).r;
        float b = texture2D(uNoise, vec2(vSide * 0.52 + 0.3, vQ.y * 0.06 - uTime * speed * 0.075)).g;
        float strand = smoothstep(0.34, 0.72, a * 0.62 + b * 0.46);
        float side = smoothstep(0.0, 0.26, vQ.x) * smoothstep(1.0, 0.74, vQ.x);
        // Clear over the gravel where the creek runs level, white only where it drops.
        float foam = strand * mix(0.2, 1.0, vFall);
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

/** Storm-felled pines: bleached trunks lying where the water dropped them. */
export function buildDriftwood(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const [x, z, len, r, turn, lean] of [[10.6, -13.4, 3.2, 0.17, 0.6, 0.16], [-3.4, -12.3, 2.6, 0.14, 2.5, 0.05], [5.5, -44, 4.6, 0.2, 0.2, 0.08], [13.4, -33, 2.2, 0.2, 1.2, 1.15], [-7, -37.5, 4.2, 0.19, 1.9, 0.14]] as const) {
    const g = new CylinderGeometry(r * 0.45, r, len, 7, 6);
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      const k = p.getY(i) / len + 0.5;
      p.setXYZ(i, p.getX(i) + Math.sin(k * 4 + x) * 0.12, p.getY(i), p.getZ(i) + Math.cos(k * 5 + z) * 0.1);
      c.set('#7d7364').multiplyScalar(0.7 + 0.4 * Math.sin(i * 7.3) ** 2).toArray(col, i * 3);
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    g.translate(0, len / 2 - 0.2, 0).rotateZ(-(Math.PI / 2 - lean)).rotateY(turn).translate(x, Math.max(meshHeight(x, z), WATER_Y - 0.1) + r * 0.7, z);
    g.computeVertexNormals();
    parts.push(g.toNonIndexed());
  }
  return mergeGeometries(parts);
}

/** Natural flagstones along the footpath: no two alike, sunk into the soil, laid closer together where it climbs. */
export function buildSteps(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rng = createRng(41);
  const c = new Color();
  const flag = (x: number, z: number, dx: number, dz: number, across: number, along: number, climb: number) => {
    const n = 9 + Math.floor(rng() * 3);
    const turn = rng() * 6.283;
    const [p1, p2] = [rng() * 6.283, rng() * 6.283];
    const mid = meshHeight(x, z);
    // Lies with the slope on gentle ground, level where it serves as a step.
    const lay = 1 - climb * 0.65;
    const [gx, gz] = [(meshHeight(x + 0.5, z) - meshHeight(x - 0.5, z)) * lay, (meshHeight(x, z + 0.5) - meshHeight(x, z - 0.5)) * lay];
    const top = 0.045 + rng() * 0.03 + climb * 0.05;
    c.set(rng() < 0.3 ? '#7d7a70' : '#8b8474').multiplyScalar(0.72 + rng() * 0.42);
    const base = pos.length / 3;
    const put = (a: number, k: number, up: number, shade: number) => {
      const wob = 1 + 0.15 * Math.sin(a * 2 + p1) + 0.1 * Math.sin(a * 3 + p2);
      const [u, v] = [Math.cos(a) * across * k * wob, Math.sin(a) * along * k * wob];
      const [ox, oz] = [-dz * u + dx * v, dx * u + dz * v];
      pos.push(x + ox, mid + gx * ox + gz * oz + up, z + oz);
      col.push(c.r * shade, c.g * shade, c.b * shade);
    };
    put(0, 0, top + 0.012, 1);
    for (const [k, up, shade] of [[0.82, top, 1], [0.97, top - 0.025, 0.85], [1.03, -0.3, 0.5]] as const) for (let i = 0; i < n; i++) put(turn + (i / n) * 6.283, k, up, shade);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(base, base + 1 + i, base + 1 + j);
      for (const r of [1, 1 + n]) idx.push(base + r + i, base + r + n + i, base + r + j, base + r + j, base + r + n + i, base + r + n + j);
    }
  };
  for (const line of [PATH.slice(1, 9), TEA_PATH]) {
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i]!;
      const [bx, bz] = line[i + 1]!;
      // The bridge has its own deck.
      if (ax === FOOTBRIDGE.a[0] && az === FOOTBRIDGE.a[1]) continue;
      const len = Math.hypot(bx - ax, bz - az);
      const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
      for (let d = 0.3; d < len;) {
        const sway = Math.sin(d * 0.7 + i * 2) * 0.22;
        const at = (off: number, on: number): [number, number] => [ax + dx * (d + on) - dz * (off + sway), az + dz * (d + on) + dx * (off + sway)];
        const [x, z] = at(0, 0);
        const climb = smoothstep(0.16, 0.34, Math.abs(meshHeight(x + dx, z + dz) - meshHeight(x - dx, z - dz)) / 2);
        if (climb > 0.3) {
          const split = (rng() - 0.5) * 0.3;
          flag(...at(-0.42 + split / 2, rng() * 0.08), dx, dz, 0.46 + split / 2, 0.3, climb);
          flag(...at(0.46 + split / 2, rng() * 0.08), dx, dz, 0.42 - split / 2, 0.3, climb);
          d += 0.5;
        } else {
          // Single big flags alternate with pairs of small ones; soil shows between them.
          if (rng() < 0.45) {
            flag(...at((rng() - 0.5) * 0.4, 0), dx, dz, 0.42 + rng() * 0.16, 0.34 + rng() * 0.1, climb);
            d += 0.86 + rng() * 0.16;
          } else {
            flag(...at(-0.36 - rng() * 0.12, rng() * 0.2), dx, dz, 0.27 + rng() * 0.1, 0.25 + rng() * 0.08, climb);
            if (rng() < 0.85) flag(...at(0.34 + rng() * 0.14, rng() * 0.3 - 0.1), dx, dz, 0.24 + rng() * 0.11, 0.23 + rng() * 0.08, climb);
            d += 0.68 + rng() * 0.14;
          }
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Soft banks of cloud drifting in front of the cliffs, plus spray at the falls. */
export function buildMist(): Mesh {
  // x, y, z, width, height, strength
  const banks = [
    // Cold air drains into the valley at night and lies as a bank against the foot of the cliffs.
    [-62, 38, -200, 180, 34, 1.6], [-15, 30, -188, 130, 24, 1.3], [-135, 50, -210, 170, 50, 1.2], [45, 28, -195, 120, 20, 0.8],
    [-160, 34, -160, 150, 42, 0.6], [-10, 7, -140, 190, 11, 0.45], [-210, 90, -330, 220, 70, 0.7], [-230, 30, 30, 200, 44, 0.45], [150, 20, -210, 150, 20, 0.4],
    // Around the sanctuary's cliffs.
    [600, 34, -455, 260, 34, 0.7], [690, 26, -470, 170, 30, 0.55], [500, 30, -490, 190, 34, 0.6], [455, 24, -570, 150, 34, 0.5], [740, 26, -560, 160, 34, 0.5],
    // Spray in front of the falls.
    [-8, -1.3, -20.5, 9, 4.5, 0.4], [-8, -1.6, -25, 7, 3.5, 0.28], [1, -2, -36, 24, 2.4, 0.16],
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
        float body = smoothstep(1.0, 0.1, length(vQ * vec2(1.0, 1.0 + 0.35 * vQ.y))) * smoothstep(-1.0, -0.2, vQ.y);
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
