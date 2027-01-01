import { createRng } from '@reincarnate/shared';
import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping,
  TextureLoader, type Texture,
} from 'three';

/** Tileable noise. R, G: two cloud-like fields. B, A: ripple normal (x, z). */
export function createNoiseTexture(size = 256): DataTexture {
  const field = (seed: number, first: number, octaves: number) => {
    const rng = createRng(seed);
    const out = new Float32Array(size * size);
    let amp = 0.5;
    for (let o = 0, n = first; o < octaves; o++, n *= 2, amp *= 0.5) {
      const grid = Float32Array.from({ length: n * n }, () => rng());
      for (let y = 0; y < size; y++) {
        const gy = (y / size) * n;
        const iy = Math.floor(gy);
        const ty = gy - iy;
        const v = ty * ty * (3 - 2 * ty);
        const r0 = iy * n;
        const r1 = ((iy + 1) % n) * n;
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * n;
          const ix = Math.floor(gx);
          const tx = gx - ix;
          const u = tx * tx * (3 - 2 * tx);
          const jx = (ix + 1) % n;
          const a = grid[r0 + ix]! * (1 - u) + grid[r0 + jx]! * u;
          const b = grid[r1 + ix]! * (1 - u) + grid[r1 + jx]! * u;
          out[y * size + x]! += (a * (1 - v) + b * v) * amp;
        }
      }
    }
    return out;
  };
  const a = field(11, 4, 6);
  const b = field(23, 5, 5);
  const w = field(37, 8, 4);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = w[y * size + ((x + 1) % size)]! - w[y * size + ((x + size - 1) % size)]!;
      const dz = w[((y + 1) % size) * size + x]! - w[((y + size - 1) % size) * size + x]!;
      data[i * 4] = a[i]! * 255;
      data[i * 4 + 1] = b[i]! * 255;
      data[i * 4 + 2] = Math.min(255, Math.max(0, 128 - dx * 1100));
      data[i * 4 + 3] = Math.min(255, Math.max(0, 128 - dz * 1100));
    }
  }
  return finish(new DataTexture(data, size, size, RGBAFormat), true);
}

export type Rect = readonly [u: number, v: number, w: number, h: number];
/** Atlas cells, inset to keep mipmaps from bleeding into each other. */
export const ATLAS: Record<'leaves' | 'blossom' | 'needles' | 'bamboo', Rect> = {
  leaves: [0.01, 0.01, 0.48, 0.48],
  blossom: [0.51, 0.01, 0.48, 0.48],
  needles: [0.01, 0.51, 0.48, 0.48],
  bamboo: [0.51, 0.51, 0.4, 0.48],
};
/** Fully opaque corner, for bark sharing the same material. */
export const SOLID_UV: readonly [number, number] = [0.975, 0.975];
export const ATLAS_SIZE = 1024;

/** Grey-scale foliage atlas; colour comes from vertices so species can share it. */
export function createFoliageAtlas(): DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  const rng = createRng(5);
  const half = ATLAS_SIZE / 2;
  const shade = (min: number, max: number) => {
    const v = Math.round(min + rng() * (max - min));
    return `rgb(${v},${v},${v})`;
  };
  const leaf = (x: number, y: number, angle: number, len: number, wid: number, fill: string) => {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(len * 0.45, -wid, len, 0);
    c.quadraticCurveTo(len * 0.45, wid, 0, 0);
    c.fill();
    c.restore();
  };
  // Canvas y runs down and DataTexture v runs up from row 0: no flip, so row 0 is v = 0.
  const disc = (cx: number, cy: number, n: number, draw: (x: number, y: number, depth: number) => void) => {
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(rng()) * half * 0.4;
      const a = rng() * 6.283;
      draw(cx + Math.cos(a) * r, cy + Math.sin(a) * r, i / n);
    }
  };
  disc(half / 2, half / 2, 230, (x, y, d) =>
    leaf(x, y, rng() * 6.283, 34 + rng() * 22, 9 + rng() * 6, shade(110 + d * 70, 170 + d * 85)));
  // Blossom clusters: bunches of small five-petalled flowers with darker hearts.
  const bunches = Array.from({ length: 24 }, () => {
    const r = Math.sqrt(rng()) * half * 0.36;
    const a = rng() * 6.283;
    return [half * 1.5 + Math.cos(a) * r, half / 2 + Math.sin(a) * r] as const;
  });
  for (let i = 0; i < 620; i++) {
    const [bx, by] = bunches[i % bunches.length]!;
    const a = rng() * 6.283;
    const r = Math.sqrt(rng()) * 46;
    const size = 5.5 + rng() * 4.5;
    const spin = rng() * 6.283;
    const d = i / 620;
    const fill = shade(120 + d * 80, 165 + d * 90);
    const [x, y] = [bx + Math.cos(a) * r, by + Math.sin(a) * r];
    for (let p = 0; p < 5; p++) leaf(x, y, spin + p * 1.2566, size * 1.65, size * 0.85, fill);
    c.fillStyle = 'rgb(125,125,125)';
    c.beginPath();
    c.arc(x, y, size * 0.26, 0, 6.283);
    c.fill();
  }
  // Pine spray: a forked twig along +u, every fork ending in a burst of fine needles.
  const tufts: [number, number, number][] = [];
  for (let i = 0; i < 30; i++) {
    const t = 0.12 + (i / 30) * 0.8;
    const side = i % 2 ? 1 : -1;
    const reach = Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.82) * half * 0.33 * (0.35 + rng() * 0.7);
    tufts.push([24 + t * (half - 78), half * 1.5 + side * reach, side * (0.9 - t * 0.7)]);
  }
  c.strokeStyle = 'rgb(70,62,55)';
  c.lineWidth = 4;
  for (const [x, y] of tufts) {
    c.beginPath();
    c.moveTo(Math.max(8, x - 46), half * 1.5);
    c.lineTo(x, y);
    c.stroke();
  }
  for (let layer = 0; layer < 2; layer++) {
    for (const [x, y, dir] of tufts) {
      for (let k = 0; k < 34; k++) {
        const a = dir + (rng() - 0.5) * 3.4;
        leaf(x + (rng() - 0.5) * 12, y + (rng() - 0.5) * 12, a, 26 + rng() * 26, 2, shade(80 + layer * 55, 150 + layer * 100));
      }
    }
  }
  // Bamboo spray: long leaves fanning out from the left edge.
  for (let i = 0; i < 46; i++) {
    const t = rng();
    const x = half + 20 + t * half * 0.42;
    const y = half * 1.5 + (rng() - 0.5) * half * 0.42 * (0.35 + t);
    leaf(x, y, (rng() - 0.5) * 1.7, 100 + rng() * 70, 11 + rng() * 6, shade(130, 255));
  }
  c.fillStyle = '#fff';
  c.fillRect(ATLAS_SIZE * 0.95, ATLAS_SIZE * 0.95, ATLAS_SIZE * 0.05, ATLAS_SIZE * 0.05);

  const img = c.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  // Transparent texels are black; filtering would drag dark halos onto every leaf.
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3]! < 128) img[i] = img[i + 1] = img[i + 2] = 175;
  }
  return finish(new DataTexture(new Uint8Array(img.buffer), ATLAS_SIZE, ATLAS_SIZE, RGBAFormat), false);
}

function finish(tex: DataTexture, repeat: boolean): DataTexture {
  tex.colorSpace = NoColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Tileable surface detail made by tools/build-textures.ts. */
export function loadSurface(name: string): Texture {
  const tex = new TextureLoader().load(`${import.meta.env.BASE_URL}tex/${name}.webp`);
  tex.colorSpace = NoColorSpace;
  tex.flipY = false;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}
