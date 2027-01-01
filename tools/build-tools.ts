/**
 * Axe, pick and hammer from "WEAPONS PACK (LOWPOLY PRO)" for the survival tools, small enough to live in the
 * script: client/src/survival/tools.json. Colours move from the textures to the corners of the faces.
 *   node tools/build-tools.ts <weapons_pack_lowpoly_pro.glb>
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(process.argv[2]!);
await MeshoptSimplifier.ready;
/** Scale, height of the handle's foot below the grip, and most triangles to keep. */
const TOOLS = { axe: ['FireAxe', 1.22, 0.24, 420], pick: ['PickAxe', 1.14, 0.25, 360], hammer: ['Hammer_01', 1.15, 0.11, 210] } as const;
const out: Record<string, { size: number; p: string; n: string; c: string }> = {};

for (const [id, [name, scale, foot, most]] of Object.entries(TOOLS)) {
  const mesh = doc.getRoot().listMeshes().find((m) => m.getName().startsWith(`ThirdPerson${name}`))!;
  const prim = mesh.listPrimitives()[0]!;
  const raw = Float32Array.from(prim.getAttribute('POSITION')!.getArray()!);
  const uv = prim.getAttribute('TEXCOORD_0')!;
  let index = Uint32Array.from(prim.getIndices()!.getArray()!);
  // The head is where the tool is widest; the grip lies at the other end of x.
  const count = raw.length / 3;
  let wide = 0;
  for (let i = 0; i < count; i++) if (Math.abs(raw[i * 3 + 1]!) > Math.abs(raw[wide * 3 + 1]!)) wide = i;
  const up = Math.sign(raw[wide * 3]!);
  const edge = id === 'axe' ? Math.sign(raw[wide * 3 + 1]!) : 1;
  const ys = Array.from({ length: count }, (_, i) => raw[i * 3]! * up);
  const low = Math.min(...ys);
  // The handle does not run through the middle: centre it on the grip.
  const handle = Array.from({ length: count }, (_, i) => i).filter((i) => ys[i]! < low + 12);
  const middle = (k: number) => (Math.min(...handle.map((i) => raw[i * 3 + k]!)) + Math.max(...handle.map((i) => raw[i * 3 + k]!))) / 2;
  const [my, mz] = [middle(1), middle(2)];
  const p = new Float32Array(raw.length);
  for (let i = 0; i < count; i++) {
    p[i * 3 + 1] = (ys[i]! - low) * 0.01 * scale - foot;
    p[i * 3 + 2] = (raw[i * 3 + 1]! - my) * edge * 0.01 * scale;
    p[i * 3] = (raw[i * 3 + 2]! - mz) * up * edge * 0.01 * scale;
  }
  if (index.length / 3 > most) index = Uint32Array.from(MeshoptSimplifier.simplify(index, p, 3, most * 3, 0.02)[0]);
  const { data, info } = await sharp(prim.getMaterial()!.getBaseColorTexture()!.getImage()!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const corners = index.length;
  const P = new Int16Array(corners * 3);
  const N = new Int8Array(corners * 3);
  const C = new Uint8Array(corners * 3);
  const n = prim.getAttribute('NORMAL')!;
  for (let f = 0; f < corners; f += 3) {
    const t = [0, 1, 2].map((k) => uv.getElement(index[f + k]!, [0, 0]) as number[]);
    const mid = [0, 1].map((k) => (t[0]![k]! + t[1]![k]! + t[2]![k]!) / 3);
    for (let k = 0; k < 3; k++) {
      const v = index[f + k]!;
      for (let a = 0; a < 3; a++) P[(f + k) * 3 + a] = Math.round(p[v * 3 + a]! * 20000);
      const [nx, ny, nz] = n.getElement(v, [0, 0, 0]) as [number, number, number];
      N.set([nz * up * edge, nx * up, ny * edge].map((q) => Math.round(q * 127)), (f + k) * 3);
      // A little inside the face, where its own colour is.
      const [x, y] = [0, 1].map((a) => Math.min(info.width - 1, Math.max(0, Math.floor((t[k]![a]! * 0.6 + mid[a]! * 0.4) * info.width)))) as [number, number];
      const c = [0, 1, 2].map((a) => data[(y * info.width + x) * 3 + a]!);
      // Forged iron and dark wood in place of fire-brigade red, and steel that catches some light.
      const red = id === 'axe' && c[0]! > c[1]! * 1.4;
      if (red && p[v * 3 + 1]! < 0.3) c.splice(0, 3, 104, 72, 46);
      const grey = red ? p[v * 3 + 1]! < 0.3 ? 0 : 92 : Math.abs(c[0]! - c[2]!) < 14 ? Math.min(170, 70 + c[1]! * 0.55) : 0;
      C.set(grey ? [grey * 0.97, grey, grey * 1.04] : c, (f + k) * 3);
    }
  }
  const text = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  out[id] = { size: 1 / 20000, p: text(P), n: text(N), c: text(C) };
  console.log(id, corners / 3, 'triangles, head', up, 'edge', edge);
}
writeFileSync(fileURLToPath(new URL('../client/src/survival/tools.json', import.meta.url)), `${JSON.stringify(out)}\n`);
