/** Integer hash to [0, 1). Integer maths keeps every client and the server identical. */
export function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [-1, 1]. */
export function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

export function fbm(x: number, z: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, z, seed + i) * amp;
    // Rotate between octaves to hide the lattice.
    const t = x * 1.62 - z * 1.18;
    z = x * 1.18 + z * 1.62;
    x = t;
    amp *= 0.5;
  }
  return sum;
}

/** Sharp-crested noise in [0, 1), for mountain ridges. */
export function ridged(x: number, z: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    const v = noise(x, z, seed + i);
    // Rounded absolute value: a true crease would alias on the terrain grid.
    const n = 1 - Math.sqrt(v * v + 0.006);
    const r = n * n;
    sum += r * amp * prev;
    prev = r;
    const t = x * 1.62 - z * 1.18;
    z = x * 1.18 + z * 1.62;
    x = t;
    amp *= 0.5;
  }
  return sum;
}
