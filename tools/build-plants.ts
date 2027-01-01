/**
 * Banana and monstera from "Tropical Plants Pack M02P" for the village gardens: one small texture, a near and
 * a far version of each: client/public/models/plants.glb and assets/tex/plants.webp
 *   node tools/build-plants.ts <tropical_plants_pack_m02p.glb> && node tools/compress-assets.ts plants
 */
import { fileURLToPath } from 'node:url';
import { Document, NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const at = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const pack = await io.read(process.argv[2]!);
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

/** Left edge and width of a leaf's cell in the shared texture, in shares of the whole. */
const LEAVES = { banana: { to: [0, 0.48] }, monstera: { to: [0.48, 0.42] } } as const;
/** Stems take their colour from a strip at the right, dark to light. */
const STRIP = [0.9, 0.1] as const;
const [W, H] = [1024, 512];
const PLANTS = [['banana', 'Banana_B091', 520], ['monstera', 'Monstera_B074', 600]] as const;
const prims = (name: string): Primitive[] => pack.getRoot().listMeshes().filter((m) => m.getName().includes(name)).flatMap((m) => m.listPrimitives());
const isLeaf = (p: Primitive) => p.getMaterial()!.getAlphaMode() === 'MASK';

const layers = [];
for (const [id, name] of PLANTS) {
  const { to } = LEAVES[id];
  const image = sharp(prims(name).find(isLeaf)!.getMaterial()!.getBaseColorTexture()!.getImage()!);
  const cut = await image
    .resize(Math.round(to[1] * W), H, { fit: 'fill' }).modulate({ saturation: 0.72, brightness: 0.92 }).toBuffer();
  layers.push({ input: cut, left: Math.round(to[0] * W), top: 0 });
}
const strip = Buffer.alloc(H * 4);
for (let y = 0; y < H; y++) strip.set([54 + (y / H) * 70, 62 + (y / H) * 78, 34 + (y / H) * 40, 255], y * 4);
layers.push({ input: await sharp(strip, { raw: { width: 1, height: H, channels: 4 } }).resize(Math.round(STRIP[1] * W), H, { fit: 'fill' }).png().toBuffer(), left: Math.round(STRIP[0] * W), top: 0 });
// Clear texels keep a leaf's green, so that no dark rim shows at the edges.
await sharp({ create: { width: W, height: H, channels: 4, background: { r: 62, g: 92, b: 38, alpha: 0.004 } } }).composite(layers).webp({ quality: 88, alphaQuality: 90 }).toFile(at('assets/tex/plants.webp'));

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene();
for (const [id, name, far] of PLANTS) {
  const { to } = LEAVES[id];
  const [P, N, T, I]: number[][] = [[], [], [], []];
  for (const prim of prims(name)) {
    const leaf = isLeaf(prim);
    const [p, n, t] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((a) => prim.getAttribute(a)!) as [NonNullable<ReturnType<Primitive['getAttribute']>>, NonNullable<ReturnType<Primitive['getAttribute']>>, NonNullable<ReturnType<Primitive['getAttribute']>>];
    let index = Uint32Array.from(prim.getIndices()!.getArray()!);
    if (!leaf && index.length > 1200) index = Uint32Array.from(MeshoptSimplifier.simplify(index, Float32Array.from(p.getArray()!), 3, 900, 0.03)[0]);
    const base = P!.length / 3;
    for (let i = 0; i < p.getCount(); i++) {
      const q = p.getElement(i, [0, 0, 0]);
      P!.push(...q.map((v) => v * 0.01));
      N!.push(...n.getElement(i, [0, 0, 0]));
      const [u, v] = t.getElement(i, [0, 0]) as [number, number];
      if (leaf) T!.push(to[0] + u * to[1], v < -1e-4 || id === 'monstera' ? v + 1 : v);
      else T!.push(STRIP[0] + STRIP[1] / 2, 0.15 + 0.7 * Math.min(1, q[1]! / 200));
    }
    I!.push(...Array.from(index, (i) => i + base));
  }
  const positions = Float32Array.from(P!);
  const lite = MeshoptSimplifier.simplify(Uint32Array.from(I!), positions, 3, far * 3, 0.08)[0];
  const attribute = (type: 'VEC3' | 'VEC2', a: number[]) => doc.createAccessor().setType(type).setArray(Float32Array.from(a)).setBuffer(buffer);
  const [position, normal, uv] = [attribute('VEC3', P!), attribute('VEC3', N!), attribute('VEC2', T!)];
  for (const [n, ix] of [[id, I!], [`${id}_far`, lite]] as const) {
    const prim = doc.createPrimitive().setAttribute('POSITION', position).setAttribute('NORMAL', normal).setAttribute('TEXCOORD_0', uv)
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(ix)).setBuffer(buffer));
    scene.addChild(doc.createNode(n).setMesh(doc.createMesh(n).addPrimitive(prim)));
    console.log(n, ix.length / 3);
  }
}
await doc.transform(reorder({ encoder: MeshoptEncoder }));
await io.write(at('client/public/models/plants.glb'), doc);
