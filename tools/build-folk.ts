/**
 * Makes the beasts of the world light enough for phones, into client/public/folk/<id>.glb.
 *   node tools/build-folk.ts <folder with cast/ and heroes/ from ancientlightelf/AF> [id]
 * Who made them is listed in README.md and site/lisensi.html.
 */
import { mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, dequantize, prune, quantize, reorder, resample, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Triangle, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const [folder, only] = process.argv.slice(2) as [string, string?];
/** Source, triangles to keep, clips to keep, texture size, and whether it needs a new picture. */
const CAST: Record<string, [file: string, triangles: number, clips: string[], texture?: number, dense?: true]> = {
  horse: ['cast/spirit-horse', 7000, ['idle', 'walk'], 512],
  crane: ['cast/crane', 2306, ['idle', 'fly']],
  stag: ['cast/sacred-stag', 9000, ['idle', 'walk'], 1024, true],
  tortoise: ['cast/stele-tortoise', 9000, ['idle', 'walk'], 1024, true],
  lion: ['cast/auspicious-sky-beast', 11000, ['idle', 'walk'], 1024, true],
  wolf: ['cast/frost-wolf-king', 11000, ['idle', 'walk'], 1024, true],
  monitor: ['cast/jade-monitor', 9000, ['idle', 'walk'], 1024, true],
  dragon: ['cast/storm-dragon', 11000, ['idle', 'fly'], 1024, true],
  ape: ['cast/mountain-ape', 11000, ['idle', 'walk', 'perch'], 1024, true],
  root: ['cast/root-fiend', 11000, ['idle', 'walk'], 1024, true],
  golem: ['cast/talisman-golem', 9000, ['idle', 'salute'], 1024, true],
};

type Mesh = { at: Float32Array; uv: Float32Array; index: Uint32Array };

/**
 * For meshes made of thousands of loose shells, which cannot lose triangles while each corner keeps its place on the
 * picture. The shape is thinned on its own, spread out on a new picture, and that is painted from the original.
 */
async function repaint(p: Primitive, triangles: number, size: number): Promise<void> {
  const read = (name: string, n: number): Float32Array => {
    const a = p.getAttribute(name)!;
    const all = new Float32Array(a.getCount() * n);
    for (let i = 0, v = new Array<number>(n).fill(0); i < a.getCount(); i++) all.set(a.getElement(i, v), i * n);
    return all;
  };
  const old: Mesh = { at: read('POSITION', 3), uv: read('TEXCOORD_0', 2), index: new Uint32Array(p.getIndices()!.getArray()!) };
  const [index] = MeshoptSimplifier.simplify(old.index, old.at, 3, triangles * 3, 0.03, ['Permissive', 'Prune'] as never);
  p.getIndices()!.setArray(index);
  compactPrimitive(p);

  const { Api } = await import('xatlasjs/dist/node/api.mjs' as string);
  const { default: create } = await import('xatlasjs/dist/node/xatlas.js' as string);
  const Xatlas = Api(create);
  const x = await new Promise<any>((done) => {
    const a = new Xatlas(() => queueMicrotask(() => done(a)));
  });
  x.createAtlas();
  x.addMesh(new Uint16Array(p.getIndices()!.getArray()!), read('POSITION', 3), read('NORMAL', 3), null, 'folk', true, false, 1);
  const { meshes: [r], atlasCount } = x.generateAtlas({ maxCost: 6, normalSeamWeight: 0.5, maxIterations: 2 }, { resolution: size, padding: 2, bilinear: true }, true);
  if (atlasCount !== 1) throw new Error('The picture is too small');
  const from: Uint32Array = Uint32Array.from(r.oldIndexes);
  for (const name of p.listSemantics()) {
    const a = p.getAttribute(name)!;
    const src = a.getArray()!;
    const n = a.getElementSize();
    const to = new (src.constructor as Float32ArrayConstructor)(from.length * n);
    from.forEach((o, i) => to.set(src.subarray(o * n, o * n + n) as never, i * n));
    a.setArray(to);
  }
  const next: Mesh = { at: read('POSITION', 3), uv: Float32Array.from(r.vertex.coords1), index: Uint32Array.from(r.index) };
  p.getAttribute('TEXCOORD_0')!.setNormalized(false).setArray(next.uv);
  p.getIndices()!.setArray(Uint16Array.from(next.index));

  const picture = p.getMaterial()!.getBaseColorTexture()!;
  const { data, info } = await sharp(picture.getImage()!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bvh = new MeshBVH(new BufferGeometry().setAttribute('position', new BufferAttribute(old.at, 3)).setIndex(new BufferAttribute(old.index, 1)), { indirect: true } as object);
  const corners = (m: Mesh, f: number) => [0, 1, 2].map((k) => new Vector3().fromArray(m.at, m.index[f * 3 + k]! * 3)) as [Vector3, Vector3, Vector3];
  const out = Buffer.alloc(size * size * 3);
  const done = new Uint8Array(size * size);
  const face = new Triangle();
  const [q, n, m, w] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const hit = { point: new Vector3(), distance: 0, faceIndex: 0 };
  const ray = new Ray();
  for (let f = 0; f < next.index.length / 3; f++) {
    const flat = [0, 1, 2].map((k) => { const i = next.index[f * 3 + k]! * 2; return new Vector3(next.uv[i]! * size, next.uv[i + 1]! * size, 0); }) as [Vector3, Vector3, Vector3];
    const [A, B, C] = corners(next, f);
    face.set(A, B, C).getNormal(n);
    for (let y = Math.max(0, Math.floor(Math.min(...flat.map((v) => v.y)) - 0.5)); y <= Math.min(size - 1, Math.max(...flat.map((v) => v.y))); y++) {
      for (let c = Math.max(0, Math.floor(Math.min(...flat.map((v) => v.x)) - 0.5)); c <= Math.min(size - 1, Math.max(...flat.map((v) => v.x))); c++) {
        const o = y * size + c;
        if (done[o] || !Triangle.getBarycoord(q.set(c + 0.5, y + 0.5, 0), ...flat, w) || Math.min(w.x, w.y, w.z) < -0.03) continue;
        done[o] = 1;
        q.copy(A).multiplyScalar(w.x).addScaledVector(B, w.y).addScaledVector(C, w.z);
        bvh.closestPointToPoint(q, hit);
        let [at, which] = [hit.point, hit.faceIndex];
        if (face.set(...corners(old, which)).getNormal(m).dot(n) < 0.1) {
          // Two sides lie close together; take the one that faces the same way.
          ray.origin.copy(q).addScaledVector(n, 0.02);
          ray.direction.copy(n).negate();
          const good = bvh.raycast(ray, DoubleSide, 0, 0.05).find((h) => face.set(...corners(old, h.faceIndex!)).getNormal(m).dot(n) > 0.1);
          if (good) [at, which] = [good.point, good.faceIndex!];
        }
        if (!Triangle.getBarycoord(at, ...corners(old, which), w)) continue;
        let [u, v] = [0, 0];
        w.toArray().forEach((k, i) => {
          const id = old.index[which * 3 + i]! * 2;
          u += old.uv[id]! * k;
          v += old.uv[id + 1]! * k;
        });
        const [px, py] = [(u - Math.floor(u)) * info.width - 0.5, (v - Math.floor(v)) * info.height - 0.5];
        const [x0, y0] = [Math.floor(px), Math.floor(py)];
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
            const i = (((y0 + dy + info.height) % info.height) * info.width + ((x0 + dx + info.width) % info.width)) * info.channels + k;
            sum += data[i]! * (dx ? px - x0 : 1 - px + x0) * (dy ? py - y0 : 1 - py + y0);
          }
          out[o * 3 + k] = Math.round(sum);
        }
      }
    }
  }
  // Grow the patches outwards, so smaller versions of the picture do not mix in black.
  let edge = Array.from(done.keys()).filter((i) => done[i]);
  while (edge.length) {
    const more: number[] = [];
    for (const i of edge) for (const d of [-1, 1, -size, size]) {
      const j = i + d;
      if (j < 0 || j >= done.length || done[j]) continue;
      done[j] = 1;
      out.copy(out, j * 3, i * 3, i * 3 + 3);
      more.push(j);
    }
    edge = more;
  }
  picture.setImage(await sharp(out, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer()).setMimeType('image/png');
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const out = fileURLToPath(new URL('../client/public/folk/', import.meta.url));
mkdirSync(out, { recursive: true });
for (const [id, [file, triangles, clips, texture, dense]] of Object.entries(CAST)) {
  if (only && only !== id) continue;
  const doc = await io.read(`${folder}/${file}.glb`);
  const root = doc.getRoot();
  for (const a of root.listAnimations()) if (!clips.includes(a.getName())) a.dispose();
  for (const m of root.listMaterials()) {
    // Without its map a surface would count as solid metal and turn black.
    if (m.getMetallicRoughnessTexture()) m.setMetallicFactor(0).setRoughnessFactor(0.8);
    m.setMetallicRoughnessTexture(null).setNormalTexture(null).setOcclusionTexture(null);
  }
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
  const count = () => root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
  await doc.transform(dequantize(), weld());
  const before = count();
  for (const p of root.listMeshes().flatMap((m) => m.listPrimitives())) {
    if (texture && dense) await repaint(p, triangles, texture);
  }
  await doc.transform(
    simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, triangles / count()), error: dense ? 0 : 0.012 }),
    ...(texture ? [textureCompress({ encoder: sharp, targetFormat: 'webp' as const, resize: [texture, texture], quality: 82 })] : []),
    resample(), dedup(), prune(), quantize({ quantizePosition: 13 }), reorder({ encoder: MeshoptEncoder }),
  );
  if (root.listTextures().length) doc.createExtension(EXTTextureWebP).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`${out}${id}.glb`, doc);
  console.log(id, `${Math.round(before)} -> ${Math.round(count())} triangles,`, `${(statSync(`${out}${id}.glb`).size / 1024).toFixed(0)} KB,`, root.listMeshes().flatMap((m) => m.listPrimitives()).length, 'parts,', root.listAnimations().map((a) => a.getName()).join(' '));
}
