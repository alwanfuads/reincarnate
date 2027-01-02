import {
  CHUNK, GATE, Kind, LANTERNS, PAGODA, PAVILION, PROP_STRIDE, SAKURA, TEAHOUSE, chunkProps, cragTop, heightAt, sakuraBoxes, towers, propKey,
} from '@reincarnate/shared';

/** Values per square metre: ground height, then the underside, top and density of what stands on it. */
export const COVER_STRIDE = 4;

/** Density of the rock face by the falls: it hides the sky but not the morning sun, which would leave the whole shore dark. */
const ROCK_FACE = 2;

/** Crown radius, underside, top and density of each plant at size 1, indexed by kind. */
const CROWN: readonly (readonly [number, number, number, number])[] = [
  [3.9, 2.2, 6, 0.75], [4.2, 2, 8, 0.85], [3, 1.6, 11, 0.8], [1.9, 3, 10, 0.55], [5.4, 3.2, 8, 0.7], [4.4, 2.4, 6.6, 0.7], [4.4, 1.2, 7, 0.7], [3.2, 4.6, 7.2, 0.45], [4.6, 3.7, 5.6, 0.6], [2, 2, 6, 0.12],
];

/** What players changed: felled trees, and roofs as x, z, height of the eaves. */
export interface Changes { gone: readonly string[]; roofs: readonly (readonly [number, number, number])[] }
let gone: ReadonlySet<string> = new Set();
let roofs: Changes['roofs'] = [];
export function changeCover(c: Changes): void {
  gone = new Set(c.gone);
  roofs = c.roofs;
}

const cache = new Map<string, Float32Array>();
function propsOf(cx: number, cz: number): Float32Array {
  const key = `${cx},${cz}`;
  let p = cache.get(key);
  if (!p) {
    if (cache.size > 120) cache.clear();
    cache.set(key, (p = chunkProps(cx, cz)));
  }
  return p;
}

/** What shades one chunk, as seen from above. Runs in the worker. */
export function buildCover(cx: number, cz: number): Float32Array {
  const out = new Float32Array(CHUNK * CHUNK * COVER_STRIDE);
  const [x0, z0] = [cx * CHUNK, cz * CHUNK];
  for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
    const [x, z] = [x0 + i + 0.5, z0 + j + 0.5];
    const o = (j * CHUNK + i) * COVER_STRIDE;
    const y = (out[o] = heightAt(x, z));
    const top = cragTop(x, z);
    if (top > y) out.set([y, y, top, ROCK_FACE], o);
  }
  /** Lays a cover over a rectangle; `thick` gives its density, 0 outside its outline. The tallest dense one counts. */
  const lay = (x: number, z: number, rx: number, rz: number, low: number, high: number, thick: (u: number, v: number) => number) => {
    const [u0, u1] = [Math.max(0, Math.round(x - rx - x0)), Math.min(CHUNK, Math.round(x + rx - x0))];
    const [v0, v1] = [Math.max(0, Math.round(z - rz - z0)), Math.min(CHUNK, Math.round(z + rz - z0))];
    for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++) {
      const o = (v * CHUNK + u) * COVER_STRIDE;
      const d = thick((u + 0.5 + x0 - x) / rx, (v + 0.5 + z0 - z) / rz);
      if (d <= 0 || d < out[o + 3]! * 0.7) continue;
      const old = out[o + 3]! > 0;
      out[o + 1] = old ? Math.min(out[o + 1]!, low) : low;
      out[o + 2] = old ? Math.max(out[o + 2]!, high) : high;
      out[o + 3] = Math.max(out[o + 3]!, d);
    }
  };
  const full = () => 1;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const p = propsOf(cx + i, cz + j);
    for (let k = 0; k < p.length; k += PROP_STRIDE) {
      const [x, y, z, s] = [p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!];
      const kind = p[k + 6]!;
      if (gone.size && gone.has(propKey(x, z))) continue;
      if (kind === Kind.rock || kind === Kind.shard || kind === Kind.block) {
        if (s > 0.7) lay(x, z, s * 0.85, s * 0.85, y - 1, y + p[k + 7]! * (kind === Kind.rock ? 0.8 : 0.5), full);
      } else if (kind < Kind.rock && s > 0.3) {
        const [r, low, high, dense] = CROWN[kind]!;
        lay(x, z, r * s, r * s, y + low * s, y + high * s, (u, v) => dense * Math.min(1, Math.max(0, (1 - Math.hypot(u, v)) * 2.5)));
      }
    }
  }
  for (const [x, z, y] of roofs) if (Math.abs(x - x0 - CHUNK / 2) < CHUNK && Math.abs(z - z0 - CHUNK / 2) < CHUNK) lay(x, z, 1.5, 1.5, y, y + 1, full);
  const all = towers();
  for (let i = 0; i < all.length; i += PROP_STRIDE) {
    const r = all[i + 3]!;
    lay(all[i]!, all[i + 2]!, r * 0.9, r * 0.9, all[i + 1]!, all[i + 1]! + all[i + 7]! * 0.9, (u, v) => (Math.hypot(u, v) < 1 ? 1 : 0));
  }
  if (Math.hypot(SAKURA.x - x0, SAKURA.z - z0) < 760) {
    for (const [x, y, z, hx, hy, hz] of sakuraBoxes()) if (Math.min(hx, hz) > 0.4) lay(SAKURA.x - x, SAKURA.z - z, hx, hz, y - hy, y + hy, full);
  }
  lay(TEAHOUSE.x, TEAHOUSE.z, 6.6, 5.2, TEAHOUSE.y + 3.2, TEAHOUSE.y + 5.5, full);
  lay(TEAHOUSE.x + 0.6, TEAHOUSE.z, 3.4, 2.4, TEAHOUSE.y, TEAHOUSE.y + 6, full);
  lay(PAVILION.x, PAVILION.z, 3.3, 3.3, PAVILION.floor + 2.7, PAVILION.floor + 4.4, full);
  const pagoda = heightAt(PAGODA.x, PAGODA.z);
  lay(PAGODA.x, PAGODA.z, 6, 6, pagoda + 3.4, pagoda + 20, full);
  lay(PAGODA.x, PAGODA.z, 4.4, 4.4, pagoda, pagoda + 24, full);
  lay(GATE.x, GATE.z, 7, 1.3, heightAt(GATE.x, GATE.z) + 6, heightAt(GATE.x, GATE.z) + 8, full);
  for (const [x, z, s] of LANTERNS) lay(x, z, 0.5, 0.5, heightAt(x, z), heightAt(x, z) + 1.7 * s, () => 0.6);
  return out;
}
