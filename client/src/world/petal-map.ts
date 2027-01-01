import { CHUNK, Kind, PROP_STRIDE, SAKURA, chunkProps } from '@reincarnate/shared';

/** Texels along one side of the map, which spans the gardens from edge to edge. */
export const PETAL_MAP = 256;
/** The breeze mostly comes down the valley, so petals land a little to one side of their tree. */
const DRIFT = [1.6, 1.1] as const;

/** Where petals lie: falls off around every cherry. Runs in the worker. */
export function buildPetals(): Uint8Array {
  const sum = new Float32Array(PETAL_MAP * PETAL_MAP);
  const texel = (SAKURA.radius * 2) / PETAL_MAP;
  const [x0, z0] = [SAKURA.x - SAKURA.radius, SAKURA.z - SAKURA.radius];
  const n = Math.ceil((SAKURA.radius * 2) / CHUNK);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const p = chunkProps(Math.floor(x0 / CHUNK) + i, Math.floor(z0 / CHUNK) + j);
    for (let k = 0; k < p.length; k += PROP_STRIDE) {
      const [kind, scale] = [p[k + 6]!, p[k + 3]!];
      if (kind !== Kind.sakura && kind !== Kind.weeping) continue;
      const reach = (scale < 0.45 ? 9 : 8) * scale;
      const [u, v] = [(p[k]! + DRIFT[0] * scale - x0) / texel, (p[k + 2]! + DRIFT[1] * scale - z0) / texel];
      const r = reach / texel;
      for (let b = Math.max(0, Math.ceil(v - r)); b <= Math.min(PETAL_MAP - 1, v + r); b++) {
        for (let a = Math.max(0, Math.ceil(u - r)); a <= Math.min(PETAL_MAP - 1, u + r); a++) {
          const d = Math.hypot(a + 0.5 - u, b + 0.5 - v) / r;
          if (d < 1) sum[b * PETAL_MAP + a]! += (1 - d * d) ** 2 * (scale < 0.45 ? 0.4 : 1);
        }
      }
    }
  }
  const out = Uint8Array.from(sum, (s) => 255 * (1 - Math.exp(-s * 1.1)));
  for (let i = 0; i < PETAL_MAP; i++) out[i] = out[i * PETAL_MAP] = out[(i + 1) * PETAL_MAP - 1] = out[PETAL_MAP * (PETAL_MAP - 1) + i] = 0;
  return out;
}
