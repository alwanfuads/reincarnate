import { hash2 } from './noise';

/** Indexed triangle mesh, used both for drawing and for collision. */
export interface Solid {
  positions: Float32Array;
  indices: Uint32Array;
}

/** Unit limestone tower: radius 1, height 1, with flutes, ledges and a rounded cap. */
export function towerSolid(sides: number, rows: number): Solid {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j < rows; j++) {
    const y = j / rows;
    const dome = Math.sqrt(Math.max(0, 1 - (y * 0.985) ** 5));
    for (let i = 0; i < sides; i++) {
      const ang = (i / sides) * Math.PI * 2;
      const flute = 0.09 * Math.sin(ang * 3 + 1) + 0.06 * Math.sin(ang * 5 + y * 4);
      const ledge = rows > 5 ? 0.05 * Math.sin(y * 21 + ang * 2) : 0;
      const r = dome * (0.97 - y * 0.16 + flute + ledge) + (hash2(i, j, 5) - 0.5) * 0.09;
      pos.push(Math.cos(ang) * r, j === 0 ? 0 : y + (hash2(i, j, 6) - 0.5) * 0.02, Math.sin(ang) * r);
    }
  }
  const top = pos.length / 3;
  pos.push(0, 0.985, 0);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < sides; i++) {
      const a = j * sides + i;
      const b = j * sides + ((i + 1) % sides);
      if (j === rows - 1) idx.push(a, top, b);
      else idx.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/** Lumpy unit icosphere. */
export function rockSolid(detail: number): Solid {
  const t = (1 + Math.sqrt(5)) / 2;
  const pos: number[] = [];
  const add = (x: number, y: number, z: number): number => {
    const l = Math.hypot(x, y, z);
    pos.push(x / l, y / l, z / l);
    return pos.length / 3 - 1;
  };
  for (const [x, y, z] of [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t],
    [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as const) add(x, y, z);
  let idx = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  for (let d = 0; d < detail; d++) {
    const mids = new Map<string, number>();
    const mid = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let m = mids.get(key);
      if (m === undefined) {
        m = add(pos[a * 3]! + pos[b * 3]!, pos[a * 3 + 1]! + pos[b * 3 + 1]!, pos[a * 3 + 2]! + pos[b * 3 + 2]!);
        mids.set(key, m);
      }
      return m;
    };
    const next: number[] = [];
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]!, idx[i + 1]!, idx[i + 2]!];
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    idx = next;
  }
  // Water-worn boulder: broad lumps, a few planed faces and a flatter base.
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i]!, pos[i + 1]!, pos[i + 2]!];
    let f = 1 + 0.13 * Math.sin(x * 2.3 + 1) * Math.cos(z * 2.9) + 0.08 * Math.sin(y * 4.1 + x * 3.3) + 0.04 * Math.sin(z * 7 + y * 5);
    for (const [nx, ny, nz, d] of [[0.62, 0.55, 0.56, 0.86], [-0.7, 0.35, 0.62, 0.88], [0.2, 0.93, -0.3, 0.84], [-0.3, 0.2, -0.93, 0.9]] as const) {
      const along = x * nx + y * ny + z * nz;
      if (along > 0) f = Math.min(f, d / along + 0.03);
    }
    for (let k = 0; k < 3; k++) pos[i + k]! *= f;
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/** Bakes one instance's rotation (about Y) and scale into plain vertices. */
export function placeSolid(s: Solid, rot: number, radius: number, height: number): Float32Array {
  const out = new Float32Array(s.positions.length);
  const sin = Math.sin(rot);
  const cos = Math.cos(rot);
  for (let i = 0; i < out.length; i += 3) {
    const x = s.positions[i]! * radius;
    const z = s.positions[i + 2]! * radius;
    out[i] = cos * x + sin * z;
    out[i + 1] = s.positions[i + 1]! * height;
    out[i + 2] = cos * z - sin * x;
  }
  return out;
}
