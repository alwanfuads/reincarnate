import { clamp, lerp, smoothstep } from './math';
import { hash2, noise } from './noise';
import { WATER_Y } from './constants';
import { SAKURA, STEP, stepWobble } from './sanctuary';
import { BLUFF, bluffWobble, heightAt } from './terrain';

/**
 * The rock steps that creeks leap over. The terrain grid is too coarse for a sheer face, so each
 * face is a mesh of its own: a low step, a shelf, then the tall wall. Drawn and solid alike.
 */
const SPAN = 1.2;
/** Lower wall, shelf, upper wall, top. */
const ROWS = [7, 4, 13, 5] as const;
/** Where the shelf and the top lie between foot and crest. */
const SHELF = 0.3;
const BACK = 0.6;

interface Slice { lower: number; upper: number; foot: number; shelf: number; crest: number }
export interface CragMesh { position: Float32Array; index: Uint32Array }
/** An elliptical step in world coordinates. `face` is 1 when it looks towards +x, -1 towards -x. */
interface Rock { x: number; z: number; rx: number; rz: number; face: 1 | -1; cols: number; wobble: (x: number, z: number) => number }

function rock({ x: X, z: Z, rx, rz, face, cols: COLS, wobble }: Rock) {
  /** Ground position at an angle around the bluff (0 = towards the pond) and a distance from its centre (1 = its edge). */
  function at(angle: number, d: number): [number, number] {
    let r = d;
    let p: [number, number] = [0, 0];
    for (let i = 0; i < 4; i++) {
      p = [X + face * Math.cos(angle) * rx * r, Z + face * Math.sin(angle) * rz * r];
      r = d / wobble(...p);
    }
    return p;
  }

  /** Joints split the rock into pillars, each standing a little forward or back. */
  const pillar = (angle: number, row: number): number => {
    const u = (angle * 24) / 1.7 + noise(angle * 9, row, 77) * 0.5;
    const k = Math.floor(u);
    return lerp(hash2(k, row, 501), hash2(k + 1, row, 501), smoothstep(0.78, 1, u - k));
  };

  const slices = new Map<number, Slice>();
  function slice(around: number): Slice {
    const column = Math.round((around * COLS) / (SPAN * 2));
    const known = slices.get(column);
    if (known) return known;
    const angle = (column * SPAN * 2) / COLS;
    const end = smoothstep(0.8, SPAN, Math.abs(angle));
    const crest = heightAt(...at(angle, BACK)) + 0.12 - end * 1.2;
    const foot = Math.min(heightAt(...at(angle, 1.1)), crest - 1) - 0.5;
    const made: Slice = {
      lower: 1.045 - end * 0.1 + pillar(angle, 0) * 0.035 + noise(angle * 3, 2, 78) * 0.03,
      upper: 0.865 - end * 0.1 + pillar(angle, 9) * 0.035 + noise(angle * 2.3, 5, 79) * 0.035,
      foot, crest, shelf: lerp(Math.max(foot + 0.5, WATER_Y), crest, SHELF + noise(angle * 2.6, 9, 80) * 0.09),
    };
    slices.set(column, made);
    return made;
  }

  let meshCache: CragMesh | undefined;

  function mesh(): CragMesh {
    if (meshCache) return meshCache;
    const rows = ROWS[0] + ROWS[1] + ROWS[2] + ROWS[3] + 1;
    const position = new Float32Array((COLS + 1) * rows * 3);
    const index: number[] = [];
    for (let c = 0; c <= COLS; c++) {
      const angle = lerp(-SPAN, SPAN, c / COLS);
      const s = slice(angle);
      let v = c * rows;
      const put = (d: number, y: number, rough: number) => {
        // Beds of harder rock stand out from the softer ones between them.
        const bed = Math.floor(y / 0.62 + noise(angle * 4, 3, 81) * 0.8);
        const out = (hash2(bed, Math.floor(angle * 9 + bed * 0.37), 502) - 0.5) * 0.026 + noise(angle * 22, y * 1.3, 82) * 0.014;
        const [x, z] = at(angle, d + out * rough);
        position.set([x, y + (1 - rough) * noise(x / 1.3, z / 1.3, 83) * 0.14, z], v++ * 3);
      };
      for (let i = 0; i < ROWS[0]; i++) put(s.lower + 0.012 * (1 - i / ROWS[0]), lerp(s.foot, s.shelf, i / ROWS[0]), 1);
      for (let i = 0; i < ROWS[1]; i++) put(lerp(s.lower - 0.006, s.upper + 0.012, i / ROWS[1]), s.shelf + (i / ROWS[1]) * 0.12, i ? 0.2 : 0.5);
      for (let i = 0; i < ROWS[2]; i++) put(s.upper + 0.012 * (1 - i / ROWS[2]), lerp(s.shelf + 0.12, s.crest, i / ROWS[2]), 1);
      for (let i = 0; i <= ROWS[3]; i++) put(lerp(s.upper - 0.008, BACK, i / ROWS[3]), s.crest - (i === ROWS[3] ? 0.5 : 0), i ? 0.2 : 0.5);
    }
    for (let c = 0; c < COLS; c++) for (let r = 0; r < rows - 1; r++) {
      const a = c * rows + r;
      index.push(a, a + 1, a + rows, a + 1, a + rows + 1, a + rows);
    }
    return (meshCache = { position, index: new Uint32Array(index) });
  }

  function top(x: number, z: number): number {
    const east = (face * (x - X)) / rx;
    const side = (face * (z - Z)) / rz;
    const d = Math.hypot(east, side) * wobble(x, z);
    if (d > 1.12 || d < BACK || east < 0) return -Infinity;
    const angle = Math.atan2(side, east);
    if (Math.abs(angle) > SPAN) return -Infinity;
    const s = slice(angle);
    if (d > s.lower) return -Infinity;
    return d > s.upper ? s.shelf + 0.12 * clamp((s.lower - d) / (s.lower - s.upper), 0, 1) : s.crest;
  }

  return { x: X, z: Z, reach: Math.max(rx, rz) * 1.35, face, mesh, top };
}

/** The bluff above the valley pond, and the step beside the cherry gardens' pond. */
export const CRAGS = [
  rock({ ...BLUFF, face: 1, cols: 132, wobble: bluffWobble }),
  rock({ x: SAKURA.x - STEP.x, z: SAKURA.z - STEP.z, rx: STEP.rx, rz: STEP.rz, face: -1, cols: 84, wobble: stepWobble }),
] as const;

/** Height of the rock above a point, or -Infinity beside it. */
export function cragTop(x: number, z: number): number {
  for (const c of CRAGS) if (Math.abs(x - c.x) < c.reach && Math.abs(z - c.z) < c.reach) return c.top(x, z);
  return -Infinity;
}
