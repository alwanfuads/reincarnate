import { NodeIO, type Texture } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { Matrix4, Vector3 } from 'three';

export interface HeroMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  textures: { color: Texture; normal: Texture | null; roughness: Texture | null };
}

/** Reads a static GLB, joins its parts and applies `place` to them. */
export async function readHero(file: string, place: Matrix4): Promise<HeroMesh> {
  const doc = await new NodeIO().read(file);
  const parts: { p: Float32Array; n: Float32Array; t: Float32Array; i: ArrayLike<number> }[] = [];
  const v = new Vector3();
  for (const node of doc.getRoot().listNodes()) {
    const world = place.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix()));
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const src = (name: string) => Float32Array.from(prim.getAttribute(name)!.getArray()!);
      const p = src('POSITION');
      const n = src('NORMAL');
      for (let i = 0; i < p.length; i += 3) {
        v.fromArray(p, i).applyMatrix4(world).toArray(p, i);
        v.fromArray(n, i).transformDirection(world).toArray(n, i);
      }
      parts.push({ p, n, t: src('TEXCOORD_0'), i: prim.getIndices()!.getArray()! });
    }
  }
  const verts = parts.reduce((a, x) => a + x.p.length / 3, 0);
  const count = parts.reduce((a, x) => a + x.i.length, 0);
  const out = {
    positions: new Float32Array(verts * 3), normals: new Float32Array(verts * 3),
    uvs: new Float32Array(verts * 2), indices: new Uint32Array(count),
  };
  let at = 0;
  let k = 0;
  for (const x of parts) {
    out.positions.set(x.p, at * 3);
    out.normals.set(x.n, at * 3);
    out.uvs.set(x.t, at * 2);
    for (let i = 0; i < x.i.length; i++) out.indices[k++] = x.i[i]! + at;
    at += x.p.length / 3;
  }
  const mat = doc.getRoot().listMaterials()[0]!;
  return {
    ...out,
    textures: { color: mat.getBaseColorTexture()!, normal: mat.getNormalTexture(), roughness: mat.getMetallicRoughnessTexture() },
  };
}

export interface LowMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/** Welds by position (texture seams no longer matter once we re-bake) and simplifies. */
export async function reduce(m: HeroMesh, triangles: number): Promise<LowMesh> {
  await MeshoptSimplifier.ready;
  const n = m.positions.length / 3;
  const ids = new Map<string, number>();
  const map = new Uint32Array(n);
  const normals = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((k) => Math.round(m.positions[i * 3 + k]! * 2e4)).join();
    const to = ids.get(key) ?? i;
    if (to === i) ids.set(key, i);
    map[i] = to;
    for (let k = 0; k < 3; k++) normals[to * 3 + k]! += m.normals[i * 3 + k]!;
  }
  for (let i = 0; i < n * 3; i += 3) {
    const l = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    for (let k = 0; k < 3; k++) normals[i + k]! /= l;
  }
  const welded = m.indices.map((i) => map[i]!);
  const [idx, error] = MeshoptSimplifier.simplifyWithAttributes(
    welded, m.positions, 3, normals, 3, [0.25, 0.25, 0.25], null, triangles * 3, 0.03, ['Permissive', 'Prune']);
  const [remap, count] = MeshoptSimplifier.compactMesh(idx);
  const out = { positions: new Float32Array(count * 3), normals: new Float32Array(count * 3), uvs: new Float32Array(0), indices: idx };
  for (let i = 0; i < n; i++) {
    const to = remap[i]!;
    if (to === 0xffffffff) continue;
    out.positions.set(m.positions.subarray(i * 3, i * 3 + 3), to * 3);
    out.normals.set(normals.subarray(i * 3, i * 3 + 3), to * 3);
  }
  console.log(`  ${idx.length / 3} triangles, ${count} vertices, error ${error.toFixed(4)}`);
  return out;
}
