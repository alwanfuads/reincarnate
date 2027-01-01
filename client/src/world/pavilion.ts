import { PAVILION, SEATS } from '@reincarnate/shared';
import {
  CatmullRomCurve3, DoubleSide, Group, LatheGeometry, Mesh, MeshLambertMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector2, Vector3, type BufferGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, paint, post, roof } from './shapes';
import { G, patchMaterial } from './uniforms';

const WOOD = '#6f4231';
const DARK = '#3d2a21';
const TILE = '#4d524b';
const GLAZE = '#8fa894';

const lathe = (points: readonly (readonly [number, number])[], x: number, y: number, z: number, hex: string, sides = 16): BufferGeometry =>
  paint(new LatheGeometry(points.map(([r, h]) => new Vector2(r, h)), sides).translate(x, y, z), hex);

/** Shallow tea bowl; the origin is its foot. */
export const teaCup = (x = 0, y = 0, z = 0): BufferGeometry[] => [
  lathe([[0, 0.004], [0.017, 0.004], [0.018, 0], [0.021, 0.008], [0.036, 0.03], [0.04, 0.046], [0.037, 0.046], [0.031, 0.028], [0, 0.014]], x, y, z, GLAZE, 14),
  lathe([[0.034, 0.036], [0, 0.036]], x, y, z, '#8a6a2c', 14),
];

/** Square pavilion with upswept eaves. Heights are relative to the deck. */
function buildFrame(): BufferGeometry {
  const { half } = PAVILION;
  const parts = [
    box(half * 2, 1.5, half * 2, 0, -0.83, 0, '#827e72'), box(half * 2 + 0.16, 0.1, half * 2 + 0.16, 0, -0.07, 0, '#98937f'), box(0.7, 1, 1.8, half + 0.3, -0.68, 0, '#8b8678'),
  ];
  for (let i = 0; i < 16; i++) parts.push(box(0.29, 0.04, half * 2 - 0.3, -2.25 + i * 0.3, 0, 0, i % 3 ? '#7a5b45' : '#6c4f3c'));
  for (const s of [-1, 1]) {
    for (const q of [-1, 1]) {
      const [x, z] = [s * 2.15, q * 2.15];
      parts.push(post(0.105, 2.8, x, z, 0, WOOD), lathe([[0.2, 0], [0.2, 0.06], [0.14, 0.14], [0.1, 0.15]], x, 0, z, '#8b8678', 12));
      // Curved brackets under the beams.
      for (const k of [0, 1]) parts.push(box(k ? 0.5 : 0.07, 0.1, k ? 0.07 : 0.5, x - (k ? s * 0.3 : 0), 2.42, z - (k ? 0 : q * 0.3), WOOD), box(k ? 0.26 : 0.07, 0.1, k ? 0.07 : 0.26, x - (k ? s * 0.2 : 0), 2.32, z - (k ? 0 : q * 0.2), WOOD));
    }
    for (const [y, h] of [[2.55, 0.16], [2.8, 0.12]] as const) parts.push(box(4.7, h, 0.13, 0, y, s * 2.15, y > 2.6 ? DARK : WOOD), box(0.13, h, 4.7, s * 2.15, y, 0, y > 2.6 ? DARK : WOOD));
  }
  // Low railings on three sides; the fourth is the way in.
  for (const [x, z, along] of [[0, -2.15, true], [0, 2.15, true], [-2.15, 0, false]] as const) {
    for (const [y, t] of [[0.5, 0.075], [0.36, 0.045], [0.1, 0.05]] as const) parts.push(along ? box(4.3, t, 0.07, x, y, z, WOOD) : box(0.07, t, 4.3, x, y, z, WOOD));
    for (let i = -6; i <= 6; i++) parts.push(along ? box(0.04, 0.3, 0.04, i * 0.32, 0.23, z, WOOD) : box(0.04, 0.3, 0.04, x, 0.23, i * 0.32, WOOD));
  }
  parts.push(paint(roof(3.35, 3.35, 1.55, 2.86, 0.62), TILE));
  // Ridges run down to the raised corners.
  for (const s of [-1, 1]) for (const q of [-1, 1]) {
    const line = Array.from({ length: 9 }, (_, i) => {
      const m = i / 8;
      const corner = m ** 8;
      return new Vector3(s * 3.35 * m * (1 + corner * 0.05), 2.9 + 1.55 * (1 - m) ** 1.5 + corner * 0.62, q * 3.35 * m * (1 + corner * 0.05));
    });
    parts.push(paint(new TubeGeometry(new CatmullRomCurve3(line), 12, 0.06, 5), '#3b403a'));
  }
  parts.push(lathe([[0.2, 0], [0.24, 0.1], [0.12, 0.2], [0.2, 0.34], [0.17, 0.5], [0.05, 0.62], [0, 0.78]], 0, 4.38, 0, '#8d7748', 12));
  return mergeGeometries(parts.map((g) => plainGeometry(g)));
}

/** Round table, drum stools, and the tea things on a tray. */
function buildFurniture(): BufferGeometry {
  const parts = [
    lathe([[0, 0], [0.26, 0], [0.24, 0.05], [0.09, 0.14], [0.08, 0.5], [0.2, 0.66], [0.5, 0.67], [0.53, 0.69], [0.53, 0.715], [0.5, 0.73], [0, 0.73]], 0, 0.02, 0, '#5c3b2a', 28),
    box(0.44, 0.018, 0.28, 0, 0.765, 0, '#33231a'), box(0.46, 0.03, 0.014, 0, 0.77, 0.14, '#33231a'), box(0.46, 0.03, 0.014, 0, 0.77, -0.14, '#33231a'),
  ];
  for (const s of SEATS) parts.push(lathe([[0, 0], [0.145, 0], [0.155, 0.03], [0.19, 0.14], [0.2, 0.22], [0.19, 0.3], [0.155, 0.41], [0.145, 0.43], [0.13, 0.44], [0, 0.445]], s.x - PAVILION.x, 0.02, s.z - PAVILION.z, '#7c9086', 18));
  const y = 0.775;
  parts.push(
    lathe([[0, 0], [0.05, 0], [0.052, 0.008], [0.085, 0.045], [0.088, 0.075], [0.066, 0.108], [0.04, 0.116], [0.04, 0.122], [0, 0.132]], -0.07, y, 0, '#7a4a33', 20),
    paint(new SphereGeometry(0.012, 8, 6).translate(-0.07, y + 0.14, 0), '#7a4a33'),
    paint(new TubeGeometry(new CatmullRomCurve3([new Vector3(0.005, y + 0.05, 0), new Vector3(0.045, y + 0.07, 0), new Vector3(0.062, y + 0.112, 0)]), 6, 0.011, 7), '#7a4a33'),
    paint(new TorusGeometry(0.04, 0.0075, 6, 12, Math.PI).rotateZ(Math.PI / 2).translate(-0.148, y + 0.062, 0), '#6b3f2b'),
    ...teaCup(0.13, y, 0.07), ...teaCup(0.16, y, -0.03), ...teaCup(0.07, y, -0.09),
  );
  return mergeGeometries(parts.map((g) => plainGeometry(g)));
}

/** Same attributes everywhere, so the parts can merge. */
function plainGeometry(g: BufferGeometry): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  return out;
}

function createSteam(): Mesh {
  const m = new Mesh(new PlaneGeometry(0.16, 0.42, 1, 6).translate(0, 0.21, 0), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uNoise: G.uNoise, uTime: G.uTime, uDay: G.uDay },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 c = modelViewMatrix * vec4(0.0, position.y, 0.0, 1.0);
        gl_Position = projectionMatrix * (c + vec4(position.x, 0.0, 0.0, 0.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay;
      varying vec2 vUv;
      void main() {
        float drift = texture2D(uNoise, vec2(vUv.y * 0.12 - uTime * 0.05, 0.3)).r - 0.5;
        float x = (vUv.x - 0.5 + drift * vUv.y * 0.9) / (0.12 + vUv.y * 0.3);
        float wisp = smoothstep(0.35, 0.75, texture2D(uNoise, vec2(vUv.x * 0.12 + drift * 0.1, vUv.y * 0.16 - uTime * 0.07)).g + 0.12);
        gl_FragColor = vec4(vec3(0.9) * (0.1 + uDay * 0.9), exp(-x * x * 3.0) * wisp * smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.35, vUv.y) * 0.28);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.position.set(-0.01, 0.89, 0);
  m.renderOrder = 4;
  return m;
}

export function createPavilion(mat: Material): Group {
  const g = new Group();
  g.position.set(PAVILION.x, PAVILION.floor, PAVILION.z);
  const frame = new Mesh(buildFrame(), mat);
  frame.castShadow = frame.receiveShadow = true;
  const things = new Mesh(buildFurniture(), patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
  things.castShadow = things.receiveShadow = true;
  const steam = createSteam();
  g.add(frame, things, steam);
  return g;
}
