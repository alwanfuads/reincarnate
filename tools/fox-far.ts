/**
 * Adds `fox_far`, a distant copy of the guardian statue, to client/public/models/fox.glb.
 *   node --import ./tools/resolve.mjs tools/fox-far.ts
 */
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const file = fileURLToPath(new URL('../client/public/models/fox.glb', import.meta.url));
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions([KHRMeshQuantization, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
const root = doc.getRoot();
for (const n of root.listNodes()) if (n.getName() === 'fox_far') { n.getMesh()?.dispose(); n.dispose(); }
const lite = root.listNodes().find((n) => n.getName() === 'fox_lite')!;
const prim = lite.getMesh()!.listPrimitives()[0]!;
const pos = prim.getAttribute('POSITION')!;
const xyz = new Float32Array(pos.getCount() * 3);
for (let i = 0; i < pos.getCount(); i++) xyz.set(pos.getElement(i, []), i * 3);
const index = Uint32Array.from(prim.getIndices()!.getArray()!);
const [out, error] = MeshoptSimplifier.simplifySloppy(index, xyz, 3, null, 700 * 3, 1);
// Compact the vertices so that the small copy stays small.
const map = new Map<number, number>();
const idx = Uint16Array.from(out, (v) => { if (!map.has(v)) map.set(v, map.size); return map.get(v)!; });
const buffer = root.listBuffers()[0]!;
const far = doc.createPrimitive().setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer));
for (const name of prim.listSemantics()) {
  const a = prim.getAttribute(name)!;
  const src = a.getArray()!;
  const k = a.getElementSize();
  const Typed = src.constructor as new (n: number) => typeof src;
  const dst = new Typed(map.size * k);
  for (const [from, to] of map) for (let c = 0; c < k; c++) dst[to * k + c] = src[from * k + c]!;
  far.setAttribute(name, doc.createAccessor().setType(a.getType()).setNormalized(a.getNormalized()).setArray(dst).setBuffer(buffer));
}
const node = doc.createNode('fox_far').setMesh(doc.createMesh('fox_far').addPrimitive(far))
  .setTranslation(lite.getTranslation()).setRotation(lite.getRotation()).setScale(lite.getScale());
root.listScenes()[0]!.addChild(node);
await io.write(file, doc);
console.log('fox_far', idx.length / 3, 'triangles, error', error.toFixed(3));
