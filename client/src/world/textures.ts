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
const cell = (i: number, j: number, w = 0.24): Rect => [i * 0.25 + 0.005, j * 0.5 + 0.01, w, 0.48];
/** Atlas cells, inset to keep mipmaps from bleeding into each other. */
export const ATLAS = {
  leaves: cell(0, 0), blossom: cell(1, 0), needles: cell(0, 1), bamboo: cell(1, 1),
  fern: cell(2, 0), azalea: cell(3, 0), iris: cell(2, 1), ivy: cell(3, 1, 0.2),
} satisfies Record<string, Rect>;
/** Fully opaque corner, for bark sharing the same material. */
export const SOLID_UV: readonly [number, number] = [0.985, 0.975];
const CELL = 512;
export const ATLAS_SIZE: readonly [number, number] = [CELL * 4, CELL * 2];

/** Foliage atlas. Species that share a cell are grey and take their colour from the vertices. */
export function createFoliageAtlas(): DataTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = ATLAS_SIZE;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  const rng = createRng(5);
  const shade = (min: number, max: number) => {
    const v = Math.round(min + rng() * (max - min));
    return `rgb(${v},${v},${v})`;
  };
  const tone = (r: number, g: number, b: number, k: number) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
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
  const flower = (x: number, y: number, size: number, fill: string, heart: string) => {
    const spin = rng() * 6.283;
    for (let p = 0; p < 5; p++) leaf(x, y, spin + p * 1.2566, size * 1.7, size * 0.95, fill);
    c.fillStyle = heart;
    c.beginPath();
    c.arc(x, y, size * 0.3, 0, 6.283);
    c.fill();
  };
  /** Keeps every cell's drawing inside its own borders. */
  const inCell = (i: number, j: number, draw: (x: number, y: number) => void) => {
    c.save();
    c.beginPath();
    c.rect(i * CELL + 4, j * CELL + 4, CELL - 8, CELL - 8);
    c.clip();
    draw(i * CELL, j * CELL);
    c.restore();
  };
  // Canvas y runs down and DataTexture v runs up from row 0: no flip, so row 0 is v = 0.

  // Broad leaves in sprigs: dark ones behind, sunlit ones in front, sky showing between the sprigs.
  inCell(0, 0, (x0, y0) => {
    const sprigs = Array.from({ length: 34 }, () => {
      const r = Math.sqrt(rng()) * 190;
      const a = rng() * 6.283;
      return [x0 + 256 + Math.cos(a) * r, y0 + 256 + Math.sin(a) * r, a] as const;
    });
    for (let i = 0; i < 520; i++) {
      const [x, y, a] = sprigs[i % sprigs.length]!;
      const d = i / 520;
      leaf(x + (rng() - 0.5) * 34, y + (rng() - 0.5) * 34, a + (rng() - 0.5) * 3.2, 24 + rng() * 17, 7 + rng() * 4, shade(60 + d * 110, 110 + d * 145));
    }
  });
  // Cherry blossom: bunches of five-petalled flowers along dark twigs.
  inCell(1, 0, (x0, y0) => {
    const bunches = Array.from({ length: 21 }, (_, i) => {
      const r = Math.sqrt((i + 0.5) / 21) * 186;
      const a = i * 2.4;
      return [x0 + 256 + Math.cos(a) * r, y0 + 256 + Math.sin(a) * r] as const;
    });
    c.strokeStyle = 'rgb(58,40,40)';
    c.lineWidth = 5;
    for (const [x, y] of bunches) {
      c.beginPath();
      c.moveTo(x0 + 256, y0 + 256);
      c.quadraticCurveTo(x0 + 256 + (y - y0 - 256) * 0.3, (y + y0 + 256) / 2, x, y);
      c.stroke();
    }
    for (let i = 0; i < 520; i++) {
      const [bx, by] = bunches[i % bunches.length]!;
      const a = rng() * 6.283;
      const r = Math.sqrt(rng()) * 44;
      const d = i / 520;
      const k = 0.5 + d * 0.5 * (0.7 + rng() * 0.3);
      flower(bx + Math.cos(a) * r, by + Math.sin(a) * r, 7.5 + rng() * 4, tone(255, 236 + rng() * 19, 244, k), tone(225, 110, 130, k));
    }
  });
  // Pine spray: a forked twig along +u, every fork ending in a burst of fine needles.
  inCell(0, 1, (x0, y0) => {
    const tufts: [number, number, number][] = [];
    for (let i = 0; i < 58; i++) {
      const t = 0.08 + (i / 58) * 0.84;
      const side = i % 2 ? 1 : -1;
      const reach = Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.82) * 176 * (0.15 + rng() * 0.9);
      tufts.push([x0 + 24 + t * (CELL - 78), y0 + 256 + side * reach, side * (0.9 - t * 0.7)]);
    }
    c.strokeStyle = 'rgb(62,52,44)';
    c.lineWidth = 4;
    for (const [x, y] of tufts) {
      c.beginPath();
      c.moveTo(Math.max(x0 + 8, x - 46), y0 + 256);
      c.lineTo(x, y);
      c.stroke();
    }
    for (let layer = 0; layer < 3; layer++) {
      for (const [x, y, dir] of tufts) {
        for (let k = 0; k < 24; k++) {
          leaf(x + (rng() - 0.5) * 12, y + (rng() - 0.5) * 12, dir + (rng() - 0.5) * 3.2, 22 + rng() * 20, 1.9, shade(50 + layer * 55, 105 + layer * 74));
        }
      }
    }
  });
  // Bamboo spray: long leaves fanning out from the left edge.
  inCell(1, 1, (x0, y0) => {
    for (let i = 0; i < 74; i++) {
      const t = rng();
      leaf(x0 + 14 + t * 250, y0 + 256 + (rng() - 0.5) * 260 * (0.35 + t), (rng() - 0.5) * 1.9, 90 + rng() * 80, 9 + rng() * 5, shade(70 + (i / 74) * 80, 130 + (i / 74) * 125));
    }
  });
  // Fern frond growing along +u, leaflets shrinking to the tip.
  inCell(2, 0, (x0, y0) => {
    for (let i = 0; i < 46; i++) {
      const t = i / 46;
      const x = x0 + 12 + t * 470;
      const len = Math.sin(Math.min(1, t * 1.9 + 0.16) * Math.PI * 0.5) * (1 - t) ** 0.7 * 205 + 10;
      for (const s of [-1, 1]) {
        const a = s * (1.2 - t * 0.45);
        for (let k = 0; k < 7; k++) {
          const q = (k + 0.5) / 7;
          const [px, py] = [x + Math.cos(a) * len * q, y0 + 256 + Math.sin(a) * len * q];
          for (const e of [-1, 1]) leaf(px, py, a + e * 0.85, (1 - q * 0.6) * 21 + 4, 4.5, shade(120 + q * 60, 170 + q * 85));
        }
        leaf(x, y0 + 256, a, len, 2.5, shade(150, 190));
      }
    }
    leaf(x0 + 4, y0 + 256, 0, 500, 5, 'rgb(150,140,95)');
  });
  // Flowering shrub: glossy leaves with magenta and white heads, in full colour.
  inCell(3, 0, (x0, y0) => {
    for (let i = 0; i < 460; i++) {
      const r = Math.sqrt(rng()) * 222;
      const a = rng() * 6.283;
      const k = 0.3 + (i / 460) * 0.7 * (0.7 + rng() * 0.3);
      leaf(x0 + 256 + Math.cos(a) * r, y0 + 256 + Math.sin(a) * r, rng() * 6.283, 26 + rng() * 16, 8, tone(62, 112, 36, k));
    }
    for (let i = 0; i < 26; i++) {
      const r = Math.sqrt(rng()) * 185;
      const a = rng() * 6.283;
      const white = rng() < 0.25;
      for (let k = 0; k < 7; k++) {
        flower(x0 + 256 + Math.cos(a) * r + (rng() - 0.5) * 42, y0 + 256 + Math.sin(a) * r + (rng() - 0.5) * 42, 9 + rng() * 4,
          white ? tone(240, 205, 225, 0.75 + rng() * 0.25) : tone(232, 96, 150, 0.7 + rng() * 0.3), 'rgb(240,190,90)');
      }
    }
  });
  // Iris and reeds: upright blades from the bottom edge with a few violet heads.
  inCell(2, 1, (x0, y0) => {
    for (let i = 0; i < 60; i++) {
      const lean = (rng() - 0.5) * 0.75;
      leaf(x0 + 256 + lean * 180 + (rng() - 0.5) * 90, y0 + 4, Math.PI / 2 - lean, 270 + rng() * 215, 9 + rng() * 6, tone(78, 118, 42, 0.45 + (i / 60) * 0.55));
    }
    for (let i = 0; i < 9; i++) {
      const [x, y] = [x0 + 90 + rng() * 330, y0 + 300 + rng() * 150];
      for (let k = 0; k < 4; k++) flower(x + (rng() - 0.5) * 20, y - k * 16, 12 - k, tone(150, 110, 220, 0.75 + rng() * 0.25), 'rgb(250,215,120)');
    }
  });
  // Ivy and moss fringe hanging from the top edge.
  inCell(3, 1, (x0, y0) => {
    for (let i = 0; i < 26; i++) {
      const x = x0 + 24 + rng() * 360;
      const drop = 130 + rng() * 340;
      for (let y = 0; y < drop; y += 9) leaf(x + Math.sin(y * 0.03 + i) * 14, y0 + 504 - y, rng() * 6.283, 20 * (1 - (y / drop) * 0.45), 8, shade(95 + (i / 26) * 60, 160 + (i / 26) * 95));
    }
  });
  c.fillStyle = '#fff';
  c.fillRect(ATLAS_SIZE[0] - 52, ATLAS_SIZE[1] - 52, 52, 52);

  const img = c.getImageData(0, 0, ...ATLAS_SIZE).data;
  // Transparent texels are black; filtering would drag dark halos onto every leaf.
  const fill = [[150, 150, 150], [205, 180, 188], [120, 120, 120], [70, 95, 35], [95, 95, 95], [150, 150, 150], [80, 100, 60], [140, 140, 140]];
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3]! >= 128) continue;
    const px = i / 4;
    const k = fill[Math.floor((px % ATLAS_SIZE[0]) / CELL) + (Math.floor(px / ATLAS_SIZE[0] / CELL) ? 4 : 0)]!;
    for (let j = 0; j < 3; j++) img[i + j] = k[j]!;
  }
  return finish(new DataTexture(new Uint8Array(img.buffer), ...ATLAS_SIZE, RGBAFormat), false);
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
