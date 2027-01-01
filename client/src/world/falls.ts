import { CRAGS, CREEK, FALLS, FALL_LANES, GARDEN_CREEKS, SAKURA, SOURCES, STEP_LANES, WATER_Y, clamp, cragTop, createRng, lerp, smoothstep } from '@reincarnate/shared';
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, Mesh, Points, ShaderMaterial, Vector3 } from 'three';
import { meshHeight } from './glen';
import { FOG_GLSL, G, SURFACE_GLSL, surface } from './uniforms';

/** Speed at which water leaves an edge, and gravity over its square: how fast the sheet steepens. */
const LEAP = 1.25;
const BEND = 9.8 / LEAP ** 2;

interface Ribbon { at: readonly (readonly [number, number])[]; width: number; seed: number; rock: boolean; /** Height kept above coarse, distant ground. */ lift?: number }

const world = (x: number, z: number) => [SAKURA.x - x, SAKURA.z - z] as const;
/** Falls over each rock step: z and half width, in world coordinates. */
const LANES = [FALL_LANES, STEP_LANES.map(([z, w]) => [SAKURA.z - z, w] as const)] as const;

/** Sheer bedded rock behind the falls: wet and dark there, mossy on every shelf. */
export const createCrags = (): Mesh[] => CRAGS.map((_, i) => createCrag(i));

function createCrag(which: number): Mesh {
  const { position, index } = CRAGS[which]!.mesh();
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeVertexNormals();
  const lanes = LANES[which]!.map(([z, w]) => `smoothstep(${(w + 2.2).toFixed(2)}, ${(w * 0.6).toFixed(2)}, abs(vWorld.z - (${z.toFixed(2)})))`);
  const m = new Mesh(g, surface({}, {
    key: `crag${which}`,
    fragmentPars: `uniform sampler2D uNoise; uniform float uWet; ${SURFACE_GLSL}`,
    bumpy: true,
    color: /* glsl */ `
      vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
      float big = triTex(uCliff, vWorld * vec3(0.09, 0.07, 0.09), wn, 1.0, 1.1);
      float small = triTex(uCliff, vWorld.zyx * vec3(0.37, 0.3, 0.37), wn, 1.0, 0.5);
      float mid = texture2D(uNoise, vWorld.xz * 0.09 + vWorld.y * 0.05).g;
      // Beds of slightly different stone, with a dark seam between them.
      float bed = vWorld.y / 0.62 + (mid - 0.5) * 2.2;
      float seam = smoothstep(0.0, 0.1, fract(bed)) * smoothstep(1.0, 0.93, fract(bed));
      vec3 rock = mix(vec3(0.25, 0.22, 0.175), vec3(0.44, 0.37, 0.275), fract(floor(bed) * 0.618 + 0.3 * mid));
      rock *= big * mix(1.0, small, 0.6) * mix(0.55, 1.0, seam);
      float wet = clamp(${lanes.join(' + ')}, 0.0, 1.0);
      wet = max(wet, uWet * 0.8);
      // Moss sits on shelves and hangs down the wall in curtains where water seeps.
      float drip = texture2D(uNoise, vec2((vWorld.z - vWorld.x) * 0.085, vWorld.y * 0.02)).r;
      float hold = max(smoothstep(0.3, 0.62, wn.y + (mid - 0.5) * 0.5), smoothstep(0.5, 0.66, drip + wet * 0.05 + (small - 1.0) * 0.06) * 0.92);
      float soft = triTex(uMoss, vWorld * 0.42, wn, hold, 0.9);
      vec3 moss = mix(vec3(0.07, 0.1, 0.018), vec3(0.16, 0.19, 0.036), mid) * (0.25 + soft * 0.9);
      diffuseColor.rgb = mix(rock * mix(1.0, 0.5, wet), moss, hold);
      // Contact shade at the foot of each wall.
      diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(-3.1, -2.0, vWorld.y));
      // The low sun grazes the shelves from behind the wall, which really keeps them in shade.
      float flatness = smoothstep(0.45, 0.85, wn.y);
      gBump *= 1.0 - 0.9 * flatness;
      diffuseColor.rgb *= 1.0 - 0.35 * flatness;
      gRough = mix(mix(0.9, 0.25, wet), 0.95, max(hold, flatness));`,
  }, 0.16));
  // Casts none: the morning sun stands behind it and would leave the whole shore in the dark.
  m.receiveShadow = true;
  return m;
}

/** The creek, its falls and the cascades of the sanctuary, with the spray where they land. */
export function createFalls(): (Mesh | Points)[] {
  return [runningWater([
    { at: CREEK.map(([x, z]) => [x, z] as const), width: 2.5, seed: 1, rock: false },
    // Each lane fans out from the creek, runs to the edge and drops.
    ...FALL_LANES.map(([z, w], i) => ({ at: [[-18.5, -20.8], [-14.5, lerp(-20.6, z, 0.75)], [-11, z], [-7, z], [-3.4, z]] as const, width: w * 2, seed: 5 + i * 4, rock: true })),
  ]), runningWater([
    ...GARDEN_CREEKS.map((c, i) => ({ at: c.map(([x, z]) => world(x, z)), width: 3, seed: 31 + i * 3, rock: false })),
    ...STEP_LANES.map(([z, w], i) => ({ at: [world(-70, 27.3), world(-66, lerp(27.4, z, 0.7)), world(-62.5, z), world(-59, z), world(-54.4, z)], width: w * 2, seed: 41 + i * 4, rock: true })),
    ...FALLS.map((f, i) => ({ at: [world(f.x0, f.z0), world(f.x1, f.z1)], width: f.width, seed: i * 7 + 3, rock: false })),
  ]), ...SOURCES.map((f, i) => runningWater([{ at: [world(f.x0, f.z0), world(f.x1, f.z1)], width: f.width, seed: i * 7 + 53, rock: false, lift: 3 - i }]))].flat();
}

/** One mesh for all the streams of a region, so that it is skipped as a whole when out of sight. */
function runningWater(list: readonly Ribbon[]): (Mesh | Points)[] {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const look: number[] = [];
  const landings: [number, number, number, number, number, number][] = [];
  const sheet = (s: Ribbon, grow: number, ahead: number) => {
    const base = pos.length / 3;
    const across = s.rock ? 8 : 4;
    const curve = new CatmullRomCurve3(s.at.map(([x, z]) => new Vector3(x, 0, z)));
    const len = curve.getLength();
    let rings = 0;
    let since = 0;
    const rows = Math.max(64, Math.round(len * (s.rock ? 11 : s.lift ? 3 : 1.5)));
    const dx = len / rows;
    let prev = 0;
    let clock = 0;
    let tilt = 0;
    let fallen = 0;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const c = curve.getPointAt(t);
      const dir = curve.getTangentAt(t);
      const wander = Math.sin(t * 5 + s.seed) * (s.rock ? 0.12 : 0.2);
      // A falling sheet draws together, then frays.
      const w = s.width * grow * (0.8 + 0.25 * Math.sin(t * 9 + s.seed * 2) ** 2 + (s.rock ? fallen * 0.05 : smoothstep(10, 0, len * (1 - t)) * 0.6)) / 2;
      const at = (off: number): [number, number] => [c.x - dir.z * off, c.z + dir.x * off];
      const ground = (x: number, z: number) => Math.max(meshHeight(x, z), s.rock ? cragTop(x, z) : -Infinity);
      let top = -Infinity;
      for (let i = 0; i <= across; i += across / 4) top = Math.max(top, ground(...at(wander + ((i / across) * 2 - 1) * w)));
      const floor = Math.max(top + 0.07 + (s.lift ?? 0) * smoothstep(0, 0.15, t) * smoothstep(1, 0.85, t), WATER_Y + 0.03);
      let y = floor;
      if (j && prev - floor > dx * (s.rock ? 1.2 : 2.6)) {
        // Off the edge: from here on only gravity bends it.
        tilt = s.rock ? tilt + BEND * dx : s.lift ? Math.max(1.2, tilt) + 0.36 * dx : 2.6;
        y = Math.max(floor, prev - dx * tilt);
        fallen += prev - y;
        if (y === floor && fallen > 1) landings.push([c.x, y, c.z, w, fallen, Math.sign(dir.x) || 1]);
      }
      if (y === floor) tilt = fallen = 0;
      const drop = j ? Math.max(0, prev - y) : 0;
      // Time, not distance: faster water stretches its streaks by itself.
      clock += Math.hypot(dx, drop) / Math.sqrt(LEAP ** 2 + 19.6 * fallen);
      prev = y;
      const air = s.rock ? clamp(fallen / 5, 0, 1) : 0;
      const steep = smoothstep(0.25, 1.6, drop / dx);
      // Level water needs few rows; every one counts where it bends and falls.
      if (j && j < rows && steep < 0.05 && fallen === 0 && ++since < (s.rock ? 6 : 2)) continue;
      since = 0;
      for (let i = 0; i <= across; i++) {
        const u = (i / across) * 2 - 1;
        const [x, z] = at(wander + u * w);
        const rope = s.rock && steep ? Math.sin(u * 5 + s.seed + clock * 2) * 0.09 + ahead : 0;
        const bed = fallen > 0.3 ? -Infinity : ground(x, z) + 0.05;
        pos.push(x + dir.x * rope, Math.max(y - Math.abs(u) ** 3 * 0.08, bed, WATER_Y + 0.03), z + dir.z * rope);
        uv.push(i / across, clock);
        look.push(steep, smoothstep(0, s.rock ? 1.4 : 2.5, len * (1 - t)) * smoothstep(0, 1.2, len * t), u * w * Math.min(1, 6 / s.width) + s.seed * 3.1, air);
      }
      if (!rings++) continue;
      for (let i = 0; i < across; i++) {
        const a = base + (rings - 2) * (across + 1) + i;
        idx.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
      }
    }
  };
  for (const s of list) {
    sheet(s, 1, 0);
    // A thinner veil in front gives the falls depth.
    if (s.rock && s.width > 1.5) {
      const n = landings.length;
      sheet({ ...s, seed: s.seed + 2 }, 0.7, 0.22);
      landings.length = n;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('aLook', new BufferAttribute(new Float32Array(look), 4));
  geo.setIndex(idx);
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute vec4 aLook;
      varying vec2 vQ;
      varying vec4 vLook;
      varying vec3 vWorld;
      void main() {
        vQ = uv;
        vLook = aLook;
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform vec3 uSunColor, uZenith;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying vec4 vLook;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float fall = vLook.x, side = vLook.z, air = vLook.w;
        float flow = vQ.y - uTime;
        // Pulses of water, the strands they draw out into, and drops torn loose on the way down.
        float pulse = texture2D(uNoise, vec2(side * 0.13 + flow * 0.02, flow * 0.3)).r;
        float strand = texture2D(uNoise, vec2(side * 0.62 + pulse * 0.05, flow * 0.11)).g;
        float fine = texture2D(uNoise, vec2(side * 1.9 + 0.37, flow * 0.42)).r;
        float body = pulse * 0.3 + strand * 0.45 + fine * 0.25;
        // Ropes of water hang in fixed places, where the lip is notched; rock shows between them.
        float rope = texture2D(uNoise, vec2(side * 0.31, 0.37)).r * 0.6 + texture2D(uNoise, vec2(side * 0.83, 0.71 + flow * 0.01)).g * 0.4;
        float edge = smoothstep(0.0, 0.42, vQ.x) * smoothstep(1.0, 0.58, vQ.x);
        float cover = smoothstep(0.42, 0.72, body + (rope - 0.5) * 1.1 + edge * 0.34 - 0.2 - air * 0.05);
        // Glassy where it bends over the lip, white once it tears.
        float white = smoothstep(0.38, 0.62, body + air * 0.1) * mix(0.2, mix(0.45, 0.95, smoothstep(0.0, 0.25, air)), fall);
        vec3 deep = mix(vec3(0.05, 0.11, 0.1), uZenith * 0.5, 0.3) * (0.1 + uDay);
        vec3 light = vec3(0.78, 0.84, 0.87) * (0.05 + uDay * 0.66) * (0.18 + 0.85 * smoothstep(0.25, 0.75, strand * 0.6 + fine * 0.4) + 0.25 * rope) + uSunColor * 0.06;
        float alpha = mix(edge * (0.66 + white * 0.5), cover * mix(0.5, 0.9, white), fall) * vLook.y;
        vec4 haze = atmosphere(vWorld);
        gl_FragColor = vec4(mix(mix(deep, light, white), haze.rgb, haze.a), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 3;
  return [m, spray(landings)];
}

/** Drops thrown up where the water lands. One draw; the paths are worked out on the GPU. */
function spray(landings: readonly (readonly [number, number, number, number, number, number])[]): Points {
  const rng = createRng(61);
  const at: number[] = [];
  const go: number[] = [];
  for (const [x, y, z, w, fallen, ahead] of landings) {
    for (let i = 0; i < 26 + w * 50; i++) {
      at.push(x + (rng() - 0.3) * 0.5 * ahead, y, z + (rng() * 2 - 1) * w);
      const a = (rng() - 0.5) * 2.6;
      const out = (0.3 + rng() * 1.3) * Math.min(1.3, 0.4 + fallen * 0.16);
      go.push(Math.cos(a) * out * ahead, (1 + rng() * 2) * Math.min(1.25, 0.4 + fallen * 0.16), Math.sin(a) * out, rng());
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('aGo', new BufferAttribute(new Float32Array(go), 4));
  const p = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute vec4 aGo;
      uniform float uTime;
      uniform vec2 uScreen;
      varying float vA;
      varying vec3 vWorld;
      void main() {
        float life = aGo.y * 0.204 + 0.12;
        float t = fract(uTime / life * 0.5 + aGo.w) * life;
        vWorld = position + aGo.xyz * t - vec3(0.0, 4.9 * t * t, 0.0);
        vec4 mv = viewMatrix * vec4(vWorld, 1.0);
        gl_Position = projectionMatrix * mv;
        // Some are drops, some are puffs of mist.
        float puff = step(0.72, fract(aGo.w * 7.0));
        gl_PointSize = clamp(mix(0.045, 0.5, puff) * projectionMatrix[1][1] * uScreen.y * 0.5 / max(0.1, -mv.z), 1.0, 90.0);
        vA = mix(0.55, 0.13, puff) * smoothstep(1.0, 0.5, t / life) * smoothstep(60.0, 30.0, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDay;
      varying float vA;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float a = vA * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
        vec4 haze = atmosphere(vWorld);
        gl_FragColor = vec4(mix(vec3(0.82, 0.87, 0.9) * (0.05 + uDay * 0.75), haze.rgb, haze.a), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  p.renderOrder = 3.2;
  return p;
}
