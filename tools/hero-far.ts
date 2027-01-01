/**
 * Adds `far`, a small copy for distant players, to each hero in assets/models.
 *   node --import ./tools/resolve.mjs tools/hero-far.ts [hero id]
 */
import { fileURLToPath } from 'node:url';
import { NodeIO, type TypedArray } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

const TRIANGLES = 2600;
await MeshoptSimplifier.ready;
const only = process.argv[2];
for (const hero of only ? [only] : ['swordswoman', 'swordsman', 'archer', 'wanderer', 'priestess']) {
  const file = fileURLToPath(new URL(`../assets/models/${hero}.glb`, import.meta.url));
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(file);
  const root = doc.getRoot();
  for (const n of root.listNodes()) if (n.getName() === 'far') { n.getMesh()?.dispose(); n.dispose(); }
  const lite = root.listNodes().find((n) => n.getName() === 'lite')!;
  const prim = lite.getMesh()!.listPrimitives()[0]!;
  const pos = prim.getAttribute('POSITION')!;
  const xyz = new Float32Array(pos.getCount() * 3);
  for (let i = 0; i < pos.getCount(); i++) xyz.set(pos.getElement(i, []), i * 3);
  const index = Uint32Array.from(prim.getIndices()!.getArray()!);
  // Collapsing across texture seams is fine at the distance this copy is seen from.
  const [out, error] = MeshoptSimplifier.simplify(index, xyz, 3, TRIANGLES * 3, 1, ['Permissive']);
  const map = new Map<number, number>();
  const idx = Uint16Array.from(out, (v) => { if (!map.has(v)) map.set(v, map.size); return map.get(v)!; });
  const buffer = root.listBuffers()[0]!;
  const far = doc.createPrimitive().setMaterial(prim.getMaterial()).setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer));
  for (const name of prim.listSemantics()) {
    const a = prim.getAttribute(name)!;
    const src = a.getArray()!;
    const k = a.getElementSize();
    const dst = new (src.constructor as new (n: number) => TypedArray)(map.size * k);
    for (const [from, to] of map) for (let c = 0; c < k; c++) dst[to * k + c] = src[from * k + c]!;
    far.setAttribute(name, doc.createAccessor().setType(a.getType()).setNormalized(a.getNormalized()).setArray(dst).setBuffer(buffer));
  }
  const node = doc.createNode('far').setMesh(doc.createMesh('far').addPrimitive(far)).setSkin(lite.getSkin());
  const parent = lite.getParentNode();
  if (parent) parent.addChild(node);
  else root.listScenes()[0]!.addChild(node);
  await io.write(file, doc);
  console.log(hero, 'lite', index.length / 3, 'far', idx.length / 3, 'vertices', map.size, 'error', error.toFixed(3));
}
