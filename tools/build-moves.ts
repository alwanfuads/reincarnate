/**
 * Writes the fighting moves and gestures of the heroes to client/public/moves/<id>.glb.
 *   node tools/build-moves.ts <folder with the CMU recordings as BVH: 135/135_01.bvh ...> [hero id]
 * Martial arts come from recordings (tools/mocap.ts), archery and gestures are written by hand (tools/routines.ts),
 * and so is the staff (tools/wanderer.ts), which needs no recordings.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { Quaternion } from 'three';
import { inHand, wear, type Legs, type Pose } from './clips.ts';
import { HEROES } from './heroes.ts';
import { BONES, retarget } from './mocap.ts';
import { ROUTINES, measure } from './routines.ts';
import { Wielder, perform } from './staff.ts';
import { PRIESTESS, WANDERER } from './wanderer.ts';

const [folder, only] = process.argv.slice(2) as [string, string?];
const FPS = 40;

for (const h of HEROES) {
  if (only && only !== h.id) continue;
  const j = h.joints;
  const legs: Legs = {
    thigh: (j.thighL.distanceTo(j.shinL) + j.thighR.distanceTo(j.shinR)) / 2,
    shin: (j.shinL.distanceTo(j.footL) + j.shinR.distanceTo(j.footR)) / 2, sole: h.sole,
  };
  const drop = j.hips.y - (j.thighL.y + j.thighR.y) / 2;
  legs.drop = drop;
  const hipsY = legs.thigh + legs.shin + legs.sole + drop;
  const spread = h.armSpread ?? 0;
  wear(legs, spread);
  measure({
    shoulder: (j.upperArmL.x - j.upperArmR.x) / 2, rise: (j.upperArmL.y + j.upperArmR.y) / 2 - j.chest.y,
    upper: (j.upperArmL.distanceTo(j.foreArmL) + j.upperArmR.distanceTo(j.foreArmR)) / 2, fore: (j.foreArmL.distanceTo(j.handL) + j.foreArmR.distanceTo(j.handR)) / 2,
  });

  const doc = new Document();
  const buffer = doc.createBuffer();
  const wielder = h.staff && new Wielder(h, hipsY);
  const bones = wielder ? [...BONES, 'staff', 'curlL'] : h.blade ? [...BONES, 'sword'] : BONES;
  const nodes = new Map(bones.map((b) => [b, doc.createNode(b)]));
  const scene = doc.createScene();
  for (const n of nodes.values()) scene.addChild(n);
  const report: string[] = [];
  for (const [name, r] of Object.entries(wielder ? (h.id === 'priestess' ? PRIESTESS : WANDERER) : ROUTINES[h.id]!)) {
    if (wielder) wielder.miss = 0;
    const poses: Pose[] = 'staff' in r ? perform(wielder!, r, FPS) : 'from' in r ? retarget(folder, r, legs, spread, FPS) : r.poses(FPS);
    if (h.blade) for (const p of poses) inHand(p, 'ready');
    const n = poses.length;
    const input = doc.createAccessor().setType('SCALAR').setArray(Float32Array.from({ length: n }, (_, i) => i / FPS)).setBuffer(buffer);
    const anim = doc.createAnimation(name);
    const track = (bone: string, path: 'rotation' | 'translation' | 'scale', data: Int16Array | Float32Array) => {
      const out = doc.createAccessor().setType(path === 'rotation' ? 'VEC4' : 'VEC3').setNormalized(data instanceof Int16Array).setArray(data).setBuffer(buffer);
      const s = doc.createAnimationSampler().setInput(input).setOutput(out).setInterpolation('LINEAR');
      anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(bone)!).setTargetPath(path).setSampler(s));
    };
    for (const bone of bones) {
      const data = new Int16Array(n * 4);
      let prev = new Quaternion();
      poses.forEach((p, i) => {
        const q = p.q[bone]!.clone().normalize();
        if (q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        data.set(q.toArray().map((v) => Math.round(v * 32767)), i * 4);
        prev = q;
      });
      track(bone, 'rotation', data);
    }
    track('hips', 'translation', Float32Array.from(poses.flatMap((p) => [p.hips.x, p.hips.y + hipsY, p.hips.z])));
    if (h.blade) track('sword', 'scale', new Float32Array(n * 3).fill(1));
    if (wielder) track('staff', 'translation', Float32Array.from(poses.flatMap((p) => p.staff!.toArray())));
    report.push(`${name} ${((n - 1) / FPS).toFixed(2)}s${wielder && wielder.miss > 0.02 ? ` (hand off by ${(wielder.miss * 100).toFixed(0)} cm)` : ''}`);
  }
  const file = fileURLToPath(new URL(`../client/public/moves/${h.id}.glb`, import.meta.url));
  mkdirSync(new URL('../client/public/moves/', import.meta.url), { recursive: true });
  const glb = await new NodeIO().writeBinary(doc);
  writeFileSync(file, glb);
  console.log(h.id, `${(glb.length / 1024).toFixed(0)} KB:`, report.join(', '));
}
