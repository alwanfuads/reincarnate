/**
 * Step 1 of 2: turns a million-triangle model into a light mesh with fresh UVs, and bakes
 * the original's colour and surface detail into textures.
 * node tools/bake-hero.ts <hero or person id> <folder with source GLBs> <cache folder>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { HEROES } from './heroes.ts';
import { PEOPLE } from './people.ts';
import { readHero, reduce, type HeroMesh, type LowMesh } from './hero-mesh.ts';

const [id, sourceDir, cacheDir] = process.argv.slice(2) as [string, string, string];
const hero = [...HEROES, ...PEOPLE].find((h) => h.id === id);
if (!hero || !sourceDir || !cacheDir) throw new Error('Usage: bake-hero.ts <hero id> <source folder> <cache folder>');
const SIZE = 2048;

async function unwrap(m: LowMesh): Promise<LowMesh> {
  const { Api } = await import('xatlasjs/dist/node/api.mjs' as string);
  const { default: create } = await import('xatlasjs/dist/node/xatlas.js' as string);
  const Xatlas = Api(create);
  const x = await new Promise<any>((done) => {
    const a = new Xatlas(() => queueMicrotask(() => done(a)));
  });
  x.createAtlas();
  x.addMesh(new Uint16Array(m.indices), m.positions, m.normals, null, 'hero', true, false, 1);
  const a = x.generateAtlas({ maxCost: 4, normalSeamWeight: 1, maxIterations: 2 }, { resolution: SIZE, padding: 4, bilinear: true }, true);
  if (a.atlasCount !== 1) console.warn(`  ${a.atlasCount} atlas pages`);
  const r = a.meshes[0];
  console.log(`  atlas ${a.width}x${a.height}, ${r.vertexCount} vertices`);
  return { positions: r.vertex.vertices, normals: r.vertex.normals, uvs: r.vertex.coords1, indices: Uint32Array.from(r.index) };
}

interface Image { data: Buffer; w: number; h: number; c: number }
const pixels = async (t: { getImage(): Uint8Array | null } | null): Promise<Image | null> => {
  if (!t) return null;
  const { data, info } = await sharp(t.getImage()!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height, c: info.channels };
};
function sample(im: Image, u: number, v: number, out: number[]): void {
  const x = (u - Math.floor(u)) * im.w - 0.5;
  const y = (v - Math.floor(v)) * im.h - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  for (let k = 0; k < 3; k++) out[k] = 0;
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
    const i = (((y0 + dy + im.h) % im.h) * im.w + ((x0 + dx + im.w) % im.w)) * im.c;
    for (let k = 0; k < 3; k++) out[k]! += im.data[i + k]! * w;
  }
}

async function bake(low: LowMesh, high: HeroMesh) {
  const [color, bump, rough] = await Promise.all([pixels(high.textures.color), pixels(high.textures.normal), pixels(high.textures.roughness)]);
  const geo = new BufferGeometry().setAttribute('position', new BufferAttribute(high.positions, 3));
  geo.setIndex(new BufferAttribute(high.indices, 1));
  const bvh = new MeshBVH(geo, { maxLeafSize: 6 } as object);
  const index = geo.index!.array;
  const outC = Buffer.alloc(SIZE * SIZE * 3);
  const outN = Buffer.alloc(SIZE * SIZE * 3);
  const outR = Buffer.alloc(SIZE * SIZE);
  const filled = new Uint8Array(SIZE * SIZE);
  const V = () => new Vector3();
  const [p, n, a, b, c, e1, e2, t, bt, hn, ht, hb, tmp] = Array.from({ length: 13 }, V) as Vector3[];
  const hit = { point: V(), distance: 0, faceIndex: 0 };
  const ray = new Ray();
  const rgb = [0, 0, 0];
  const bary = [0, 0, 0];

  const locate = (face: number, q: Vector3): number[] => {
    const ids = [index[face * 3]!, index[face * 3 + 1]!, index[face * 3 + 2]!];
    a!.fromArray(high.positions, ids[0]! * 3);
    b!.fromArray(high.positions, ids[1]! * 3);
    c!.fromArray(high.positions, ids[2]! * 3);
    e1!.subVectors(b!, a!);
    e2!.subVectors(c!, a!);
    tmp!.subVectors(q, a!);
    const d00 = e1!.dot(e1!); const d01 = e1!.dot(e2!); const d11 = e2!.dot(e2!);
    const d20 = tmp!.dot(e1!); const d21 = tmp!.dot(e2!);
    const den = d00 * d11 - d01 * d01 || 1e-20;
    bary[1] = (d11 * d20 - d01 * d21) / den;
    bary[2] = (d00 * d21 - d01 * d20) / den;
    bary[0] = 1 - bary[1]! - bary[2]!;
    hn!.set(0, 0, 0);
    ids.forEach((i, k) => hn!.addScaledVector(tmp!.fromArray(high.normals, i * 3), bary[k]!));
    hn!.normalize();
    return ids;
  };

  for (let f = 0; f < low.indices.length; f += 3) {
    const id3 = [low.indices[f]!, low.indices[f + 1]!, low.indices[f + 2]!];
    const uv = id3.map((i) => [low.uvs[i * 2]! * SIZE, low.uvs[i * 2 + 1]! * SIZE] as const);
    const P = id3.map((i) => new Vector3().fromArray(low.positions, i * 3));
    const N = id3.map((i) => new Vector3().fromArray(low.normals, i * 3));
    const [du1, dv1] = [uv[1]![0] - uv[0]![0], uv[1]![1] - uv[0]![1]];
    const [du2, dv2] = [uv[2]![0] - uv[0]![0], uv[2]![1] - uv[0]![1]];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-9) continue;
    const d1 = new Vector3().subVectors(P[1]!, P[0]!);
    const d2 = new Vector3().subVectors(P[2]!, P[0]!);
    const T = d1.clone().multiplyScalar(dv2 / det).addScaledVector(d2, -dv1 / det);
    const B = d2.clone().multiplyScalar(du1 / det).addScaledVector(d1, -du2 / det).negate(); // glTF: green points up.
    const [x0, x1] = [Math.min(...uv.map((q) => q[0])), Math.max(...uv.map((q) => q[0]))];
    const [y0, y1] = [Math.min(...uv.map((q) => q[1])), Math.max(...uv.map((q) => q[1]))];
    for (let y = Math.max(0, Math.floor(y0 - 0.5)); y <= Math.min(SIZE - 1, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0 - 0.5)); x <= Math.min(SIZE - 1, Math.ceil(x1)); x++) {
        const px = x + 0.5 - uv[0]![0];
        const py = y + 0.5 - uv[0]![1];
        const w1 = (px * dv2 - py * du2) / det;
        const w2 = (py * du1 - px * dv1) / det;
        const w0 = 1 - w1 - w2;
        const m = -0.02;
        if (w0 < m || w1 < m || w2 < m) continue;
        const o = y * SIZE + x;
        if (filled[o]) continue;
        filled[o] = 1;
        p!.copy(P[0]!).multiplyScalar(w0).addScaledVector(P[1]!, w1).addScaledVector(P[2]!, w2);
        n!.copy(N[0]!).multiplyScalar(w0).addScaledVector(N[1]!, w1).addScaledVector(N[2]!, w2).normalize();
        bvh.closestPointToPoint(p!, hit);
        let ids = locate(hit.faceIndex, hit.point);
        if (hn!.dot(n!) < 0.2) {
          // Thin parts have two sides close together; look for the one facing the same way.
          ray.origin.copy(p!).addScaledVector(n!, 0.012);
          ray.direction.copy(n!).negate();
          for (const h of bvh.raycast(ray, DoubleSide, 0, 0.03)) {
            const alt = locate(h.faceIndex!, h.point);
            if (hn!.dot(n!) > 0.2) {
              ids = alt;
              break;
            }
          }
        }
        let u = 0;
        let vv = 0;
        ids.forEach((i, k) => {
          u += high.uvs[i * 2]! * bary[k]!;
          vv += high.uvs[i * 2 + 1]! * bary[k]!;
        });
        sample(color!, u, vv, rgb);
        for (let k = 0; k < 3; k++) outC[o * 3 + k] = Math.round(rgb[k]!);
        if (hn!.dot(n!) < 0) hn!.copy(n!);
        if (bump) {
          const [i0, i1, i2] = ids as [number, number, number];
          const s1 = high.uvs[i1 * 2]! - high.uvs[i0 * 2]!; const t1 = high.uvs[i1 * 2 + 1]! - high.uvs[i0 * 2 + 1]!;
          const s2 = high.uvs[i2 * 2]! - high.uvs[i0 * 2]!; const t2 = high.uvs[i2 * 2 + 1]! - high.uvs[i0 * 2 + 1]!;
          const r = s1 * t2 - s2 * t1;
          if (Math.abs(r) > 1e-14) {
            ht!.copy(e1!).multiplyScalar(t2 / r).addScaledVector(e2!, -t1 / r);
            ht!.addScaledVector(hn!, -ht!.dot(hn!)).normalize();
            hb!.copy(e2!).multiplyScalar(s1 / r).addScaledVector(e1!, -s2 / r).negate();
            hb!.addScaledVector(hn!, -hb!.dot(hn!)).normalize();
            sample(bump, u, vv, rgb);
            const [bx, by, bz] = rgb.map((q) => q / 127.5 - 1) as [number, number, number];
            hn!.multiplyScalar(bz).addScaledVector(ht!, bx).addScaledVector(hb!, by).normalize();
          }
        }
        if (rough) sample(rough, u, vv, rgb);
        outR[o] = rough ? Math.round(rgb[1]!) : 200;
        t!.copy(T).addScaledVector(n!, -T.dot(n!)).normalize();
        bt!.copy(B).addScaledVector(n!, -B.dot(n!)).normalize();
        outN[o * 3] = Math.round((hn!.dot(t!) * 0.5 + 0.5) * 255);
        outN[o * 3 + 1] = Math.round((hn!.dot(bt!) * 0.5 + 0.5) * 255);
        outN[o * 3 + 2] = Math.round((Math.max(0.05, hn!.dot(n!)) * 0.5 + 0.5) * 255);
      }
    }
  }
  // Grow the charts outwards so mip levels do not pull in background colour.
  let edge: number[] = [];
  for (let i = 0; i < filled.length; i++) if (filled[i]) edge.push(i);
  for (let pass = 0; pass < 10; pass++) {
    const next: number[] = [];
    for (const i of edge) {
      for (const d of [-1, 1, -SIZE, SIZE]) {
        const j = i + d;
        if (j < 0 || j >= filled.length || filled[j]) continue;
        filled[j] = 1;
        for (let k = 0; k < 3; k++) {
          outC[j * 3 + k] = outC[i * 3 + k]!;
          outN[j * 3 + k] = outN[i * 3 + k]!;
        }
        outR[j] = outR[i]!;
        next.push(j);
      }
    }
    edge = next;
  }
  for (let i = 0; i < filled.length; i++) if (!filled[i]) outN[i * 3] = outN[i * 3 + 1] = 128, outN[i * 3 + 2] = 255;
  return { outC, outN, outR };
}

console.log(hero.id);
const high = await readHero(join(sourceDir, hero.file), hero.place);
const low = await unwrap(await reduce(high, hero.triangles));
const started = performance.now();
const { outC, outN, outR } = await bake(low, high);
console.log(`  baked in ${((performance.now() - started) / 1000).toFixed(0)} s`);
mkdirSync(cacheDir, { recursive: true });
const raw = (data: Buffer, channels: 1 | 3) => sharp(data, { raw: { width: SIZE, height: SIZE, channels } }).png();
await Promise.all([
  raw(outC, 3).toFile(join(cacheDir, `${id}-color.png`)),
  raw(outN, 3).toFile(join(cacheDir, `${id}-normal.png`)),
  raw(outR, 1).toFile(join(cacheDir, `${id}-rough.png`)),
]);
writeFileSync(join(cacheDir, `${id}.json`), JSON.stringify({ p: [...low.positions], n: [...low.normals], t: [...low.uvs], i: [...low.indices] }));
