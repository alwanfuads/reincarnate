/**
 * Gives the baked people a light skeleton, breath, and a greeting, into client/public/folk/<id>.glb.
 *   node --import ./tools/resolve.mjs tools/bake-hero.ts <id> <folder with source GLBs> <cache>
 *   node --import ./tools/resolve.mjs tools/build-people.ts <cache> [id]
 * They stand where they are, so the whole figure leans and sways in one soft curve: nothing can tear.
 */
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { Euler, Line3, Quaternion, Vector3 } from 'three';
import { PEOPLE, type Person } from './people.ts';

const [cache, only] = process.argv.slice(2) as [string, string?];
const step = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const BONES = ['root', 'hips', 'chest', 'head', 'hair', 'hem'] as const;
type Bone = (typeof BONES)[number];

/** How much each bone carries a point. */
function weigh(p: Vector3, who: Person): Record<Bone, number> {
  const { hips, neck, chin, head: [hx, hz] } = who;
  const near = new Vector3();
  const stiff = who.rod && new Line3(...who.rod).closestPointToPoint(p, true, near).distanceTo(p) < 0.09;
  const up = step(0.08, hips, p.y);
  const torso = step(hips + 0.03, neck - 0.12, p.y);
  const face = step(neck, chin, p.y) * (1 - step(0.24, 0.38, Math.hypot(p.x - hx, p.z - hz)));
  const back = stiff ? 0 : step(0.1, 0.3, hz - p.z) * (1 - face) * step(hips - 0.5, hips, p.y);
  const cloth = stiff ? 0 : step(0.17, 0.36, Math.hypot(p.x, p.z)) * (1 - step(hips - 0.3, hips - 0.04, p.y)) * step(0.06, 0.2, p.y);
  const body = 1 - cloth;
  const w = { root: body * (1 - up), hips: body * up * (1 - torso), chest: body * up * torso * (1 - face), head: body * up * torso * face, hair: 0, hem: cloth };
  w.hair = (w.hips + w.chest) * back;
  w.hips *= 1 - back;
  w.chest *= 1 - back;
  return w;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
for (const who of PEOPLE) {
  if (only && only !== who.id) continue;
  const mesh = JSON.parse(readFileSync(`${cache}/${who.id}.json`, 'utf8')) as Record<'p' | 'n' | 't' | 'i', number[]>;
  // Leftovers of the scan: long splinters between an arm and the body.
  const v = (i: number): Vector3 => new Vector3().fromArray(mesh.p, i * 3);
  mesh.i = mesh.i.filter((_, k, all) => {
    const f = k - (k % 3);
    const [a, b, c] = [v(all[f]!), v(all[f + 1]!), v(all[f + 2]!)];
    const long = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    const thin = b.clone().sub(a).cross(c.clone().sub(a)).length() / long;
    const middle = a.add(b).add(c).divideScalar(3);
    const stiff = who.rod && new Line3(...who.rod).closestPointToPoint(middle, true, new Vector3()).distanceTo(middle) < 0.09;
    return stiff || !((long > 0.09 && thin < 0.011) || (long > 0.22 && thin < 0.05));
  });
  const doc = new Document();
  const buffer = doc.createBuffer();
  const data = (type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR' | 'MAT4', array: Float32Array | Uint16Array) => doc.createAccessor().setType(type).setArray(array as never).setBuffer(buffer);

  const at: Record<Bone, Vector3> = {
    root: new Vector3(), hips: new Vector3(0, who.hips, 0), chest: new Vector3(0, who.hips + 0.1, 0),
    head: new Vector3(who.head[0], who.neck, who.head[1] - 0.02), hair: new Vector3(who.head[0], who.neck + 0.1, who.head[1] - 0.08), hem: new Vector3(0, who.hips, 0),
  };
  const parent: Partial<Record<Bone, Bone>> = { hips: 'root', chest: 'hips', head: 'chest', hair: 'chest', hem: 'hips' };
  const joints = {} as Record<Bone, Node>;
  for (const b of BONES) {
    const up = parent[b];
    joints[b] = doc.createNode(b).setTranslation(at[b].clone().sub(up ? at[up] : new Vector3()).toArray());
    if (up) joints[up].addChild(joints[b]);
  }
  const skin = doc.createSkin().setSkeleton(joints.root).setInverseBindMatrices(data('MAT4', new Float32Array(BONES.flatMap((b) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -at[b].x, -at[b].y, -at[b].z, 1]))));
  for (const b of BONES) skin.addJoint(joints[b]);

  const n = mesh.p.length / 3;
  const ids = new Uint16Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = weigh(new Vector3().fromArray(mesh.p, i * 3), who);
    const top = BONES.map((b, k) => [k, w[b]] as const).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, [, x]) => a + x, 0);
    top.forEach(([k, x], j) => { ids[i * 4 + j] = x > 0 ? k : 0; weights[i * 4 + j] = x / sum; });
  }
  const picture = async (kind: string, size: number, quality: number) => doc.createTexture(kind).setMimeType('image/webp').setImage(await sharp(`${cache}/${who.id}-${kind}.png`).resize(size, size).webp({ quality }).toBuffer());
  const material = doc.createMaterial(who.id).setMetallicFactor(0).setRoughnessFactor(0.78).setBaseColorTexture(await picture('color', 1024, 86)).setNormalTexture(await picture('normal', 512, 88));
  const prim = doc.createPrimitive().setMaterial(material).setIndices(data('SCALAR', Uint16Array.from(mesh.i)))
    .setAttribute('POSITION', data('VEC3', Float32Array.from(mesh.p))).setAttribute('NORMAL', data('VEC3', Float32Array.from(mesh.n))).setAttribute('TEXCOORD_0', data('VEC2', Float32Array.from(mesh.t)))
    .setAttribute('JOINTS_0', data('VEC4', ids)).setAttribute('WEIGHTS_0', data('VEC4', weights));
  const scene = doc.createScene().addChild(joints.root).addChild(doc.createNode(who.id).setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin));
  doc.getRoot().setDefaultScene(scene);

  const clip = (name: string, seconds: number, turn: (t: number) => Partial<Record<Bone, [number, number, number]>>, drift?: (t: number) => number) => {
    const a = doc.createAnimation(name);
    const count = Math.round(seconds * 10) + 1;
    const times = data('SCALAR', Float32Array.from({ length: count }, (_, i) => i / 10));
    const frames = Array.from({ length: count }, (_, i) => turn(i / 10));
    const add = (b: Bone, path: 'rotation' | 'translation', type: 'VEC4' | 'VEC3', values: number[]) => {
      const s = doc.createAnimationSampler().setInput(times).setOutput(data(type, Float32Array.from(values)));
      a.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(joints[b]).setTargetPath(path).setSampler(s));
    };
    for (const b of ['hips', 'chest', 'head', 'hair', 'hem'] as const) add(b, 'rotation', 'VEC4', frames.flatMap((f) => new Quaternion().setFromEuler(new Euler(...(f[b] ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180) as [number, number, number])).toArray()));
    add('hips', 'translation', 'VEC3', frames.flatMap((_, i) => [(drift?.(i / 10) ?? 0), who.hips, 0]));
  };
  const TAU = Math.PI * 2;
  /** One loop holds whole turns of every wave, so it closes without a jump. */
  const wave = (t: number, turns: number, lag = 0): number => Math.sin((t / 12) * TAU * turns - lag);
  const calm = (t: number): Partial<Record<Bone, [number, number, number]>> => ({
    hips: [0, 0, 0.5 * wave(t, 1)],
    chest: [-0.7 * wave(t, 3), 1.2 * wave(t, 1, 0.5), -0.8 * wave(t, 1, 0.2)],
    head: [1.2 * wave(t, 3, 0.9) + 1.2 * wave(t, 1, 2), 6 * wave(t, 1, 1.2) + 3 * wave(t, 2, 0.4), 1.2 * wave(t, 2, 1)],
    hair: [1.6 * wave(t, 3, 1.4) + 1.2 * wave(t, 5), 0, 1.4 * wave(t, 2, 0.8)],
    hem: [1.6 * wave(t, 4, 0.6), 0, 1.7 * wave(t, 3, 1.3)],
  });
  clip('idle', 12, calm, (t) => 0.009 * wave(t, 1));
  clip('greet', 3, (t) => {
    const k = step(0.1, 0.9, t) * (1 - step(1.5, 2.6, t));
    const late = step(0.3, 1.2, t) * (1 - step(1.7, 2.9, t));
    return { chest: [who.bow * k, 0, 0], head: [(who.bow ? 9 : 13) * k, 0, 0], hair: [-who.bow * 0.7 * late, 0, 0], hem: [1.5 * Math.sin(t * 3) * k, 0, 0] };
  });

  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(quantize({ quantizePosition: 13 }), reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const out = fileURLToPath(new URL(`../client/public/folk/${who.id}.glb`, import.meta.url));
  await io.write(out, doc);
  console.log(who.id, mesh.i.length / 3, 'triangles,', Math.round(statSync(out).size / 1024), 'KB');
}
