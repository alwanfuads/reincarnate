/**
 * Step 2 of 2: gives each baked hero a skeleton, skin weights and animations, then writes
 * client/public/models/<id>.glb. node tools/build-heroes.ts <cache folder> [hero id]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO, type Accessor, type Node } from '@gltf-transform/core';
import { EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { SIDES, armDir, sampleClips } from './clips.ts';
import { grow, representatives } from './segment.ts';
import { HEROES, type HeroDef, type Joint, type Part, type Rgb } from './heroes.ts';

const [cache, only] = process.argv.slice(2) as [string, string?];
const DOWN = new Vector3(0, -1, 0);

interface Bone { name: string; parent: number; at: Vector3; turn: Quaternion; tail?: Vector3 }

/** Bones carry the rotation from the neutral stance to the model's own pose. */
function skeleton(h: HeroDef): Bone[] {
  const j = h.joints;
  const out: Bone[] = [];
  const find = (n: string) => out.findIndex((b) => b.name === n);
  const add = (name: string, parent: string | null, at: Vector3, turn = new Quaternion(), tail?: Vector3) =>
    out.push({ name, parent: parent ? find(parent) : -1, at, turn, tail });
  const between = (from: Vector3, a: Vector3, b: Vector3) => new Quaternion().setFromUnitVectors(from, b.clone().sub(a).normalize());
  add('hips', null, j.hips, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), h.pelvisYaw));
  add('spine', 'hips', j.spine);
  add('chest', 'spine', j.chest);
  add('neck', 'chest', j.neck);
  add('head', 'neck', j.head);
  for (const [n, s] of SIDES) {
    const arm = between(armDir(s), j[`upperArm${n}`], j[`foreArm${n}`]);
    const fore = between(armDir(s), j[`foreArm${n}`], j[`hand${n}`]);
    add(`upperArm${n}`, 'chest', j[`upperArm${n}`], arm);
    add(`foreArm${n}`, `upperArm${n}`, j[`foreArm${n}`], fore);
    add(`hand${n}`, `foreArm${n}`, j[`hand${n}`], fore.clone());
    add(`thigh${n}`, 'hips', j[`thigh${n}`], between(DOWN, j[`thigh${n}`], j[`shin${n}`]));
    add(`shin${n}`, `thigh${n}`, j[`shin${n}`], between(DOWN, j[`shin${n}`], j[`foot${n}`]));
    const toe = j[`toe${n}`].clone().sub(j[`foot${n}`]);
    add(`foot${n}`, `shin${n}`, j[`foot${n}`], new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(toe.x, toe.z)));
  }
  add('bow', 'chest', new Vector3(0.45, 1.05, 0.02));
  add('cut', 'chest', new Vector3());
  for (const c of h.springs) {
    for (let i = 0; i < c.points.length - 1; i++) {
      add(`spring_${c.name}${i + 1}`, i ? `spring_${c.name}${i}` : c.parent, c.points[i]!, new Quaternion(),
        i === c.points.length - 2 ? c.points[i + 1] : undefined);
    }
  }
  return out;
}

/** Capsules used for first-guess weights: bone, end points, radius. */
function capsules(h: HeroDef): [string, Vector3, Vector3, number][] {
  const j = h.joints;
  const out: [string, Vector3, Vector3, number][] = [
    ['hips', j.thighL.clone().lerp(j.thighR, 0.2), j.thighR.clone().lerp(j.thighL, 0.2), 0.13], ['hips', j.hips, j.spine, 0.13],
    ['spine', j.spine, j.chest, 0.12], ['chest', j.chest, j.neck.clone().lerp(j.chest, 0.15), 0.14],
    ['neck', j.neck, j.head, 0.05], ['head', j.head, j.top, 0.11],
  ];
  for (const [n] of SIDES) {
    const seg = (a: Joint, b: Joint, bone: string, r: number, from = 0, to = 1) =>
      out.push([bone, j[a].clone().lerp(j[b], from), j[a].clone().lerp(j[b], to), r]);
    seg(`upperArm${n}`, `foreArm${n}`, `upperArm${n}`, 0.05, 0.12, 0.95);
    seg(`foreArm${n}`, `hand${n}`, `foreArm${n}`, 0.045, 0.08, 0.95);
    seg(`hand${n}`, `fingers${n}`, `hand${n}`, 0.045, 0.1);
    seg(`thigh${n}`, `shin${n}`, `thigh${n}`, 0.085, 0.22, 0.95);
    seg(`shin${n}`, `foot${n}`, `shin${n}`, 0.06, 0.08, 0.95);
    seg(`foot${n}`, `toe${n}`, `foot${n}`, 0.05, 0.1);
  }
  return out;
}
const closest = (p: Vector3, a: Vector3, b: Vector3): [number, number] => {
  const d = b.clone().sub(a);
  const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / Math.max(d.lengthSq(), 1e-9)));
  return [p.distanceTo(a.clone().addScaledVector(d, t)), t];
};
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Zone = 'core' | 'joint' | 'arm' | 'sleeve' | 'coat' | 'hair' | 'bow' | 'cut';
const APART = ['arm coat', 'core sleeve', 'arm hair', 'hair sleeve', 'coat sleeve', 'arm core'];
const fused = (a: Zone, b: Zone): boolean =>
  a === 'cut' || b === 'cut' || (a !== b && (a === 'bow' || b === 'bow' || APART.includes([a, b].sort().join(' '))));

interface Low { p: Float32Array; n: Float32Array; t: Float32Array; i: Uint32Array }

/** Removes specks left behind where fused surfaces were cut apart. */
function dropScraps(faces: number[], rep: Uint32Array): Uint32Array {
  const root = Uint32Array.from(rep, (_, i) => i);
  const find = (a: number): number => {
    while (root[a] !== a) a = root[a] = root[root[a]!]!;
    return a;
  };
  for (let i = 0; i < faces.length; i += 3) {
    const a = find(rep[faces[i]!]!);
    root[find(rep[faces[i + 1]!]!)] = a;
    root[find(rep[faces[i + 2]!]!)] = a;
  }
  const size = new Map<number, number>();
  for (let i = 0; i < faces.length; i += 3) {
    const a = find(rep[faces[i]!]!);
    size.set(a, (size.get(a) ?? 0) + 1);
  }
  return Uint32Array.from(faces.filter((_, k) => size.get(find(rep[faces[k - (k % 3)]!]!))! >= 120));
}

/** Woven cloth, told from skin, hair, gold and gems by its colour. */
function fabric([r, g, b]: Rgb, part: string, p: Vector3): boolean {
  if (/^(hair|lock|bow)/.test(part) || p.y > 1.53 || p.y < 0.12) return false;
  const top = Math.max(r, g, b);
  const gold = r > 0.4 && g > b * 1.35;
  const skin = r > 0.45 && r > g * 1.07 && r < g * 1.8 && g > b * 0.92;
  return !gold && !skin && (top > 0.3 || part === 'coat' || part === 'skirt' || (part !== 'body' && r > b * 1.1) || r > b * 1.25);
}

/** Dark hair and the locks in front of the chest, which were grown as part of the body. */
const isLock = (y: number, [r, g, b]: Rgb) => y > 0.98 && y < 1.5 && Math.max(r, g, b) < 0.3 && r < b * 1.25;

/** Hair that rests on the body moves with the surface beneath it, so neither slides into the other. */
function layHair(h: HeroDef, m: Low, w: Float32Array, B: number, label: string[], colorAt: (v: number) => Rgb, head: number): void {
  const lock = label.map((l, v) => l === 'body' && isLock(m.p[v * 3 + 1]!, colorAt(v)));
  const skin = label.flatMap((l, v) => (l === 'body' && !lock[v] && m.p[v * 3 + 1]! < 1.5 && m.p[v * 3 + 1]! > 0.95 ? [v] : []));
  const from = w.slice();
  const lifted: [number, number][] = [];
  label.forEach((l, v) => {
    const y = m.p[v * 3 + 1]!;
    if (!(lock[v] || (l === 'hair' && y > 1.0 && y < 1.5))) return;
    const near = skin.map((s) => [s, Math.hypot(m.p[s * 3]! - m.p[v * 3]!, m.p[s * 3 + 1]! - y, m.p[s * 3 + 2]! - m.p[v * 3 + 2]!)] as const)
      .filter((q) => q[1] < 0.14).sort((a, b) => a[1] - b[1]).slice(0, 12);
    if (!near.length) return;
    if (lock[v]) {
      // Lift the locks a little off the cloth.
      const out = new Vector3();
      for (const [s] of near) out.add(new Vector3().fromArray(m.n, s * 3));
      out.normalize().multiplyScalar(0.006).toArray().forEach((d, k) => lifted.push([v * 3 + k, d]));
    }
    const rest = lock[v] ? 1 : step(0.11, 0.035, near[0]![1]) * step(1.08, 1.25, y);
    const sum = near.reduce((s, q) => s + 1 / (q[1] + 0.01), 0);
    const up = step(1.4, 1.5, y);
    for (let k = 0; k < B; k++) {
      const on = near.reduce((s, q) => s + from[q[0] * B + k]! / (q[1] + 0.01), 0) / sum;
      const own = lock[v] ? (k === head ? 1 : 0) : from[v * B + k]!;
      w[v * B + k] = from[v * B + k]! * (1 - rest) + (on * (1 - up) + own * up) * rest;
    }
  });
  for (const [k, d] of lifted) m.p[k]! += d;
}

/** The triangulation of a closed outline in space that has the least area. */
function span(points: Vector3[]): [number, number, number][] {
  const n = points.length;
  const cost = Array.from({ length: n }, () => new Float64Array(n));
  const split = Array.from({ length: n }, () => new Int32Array(n));
  const ab = new Vector3();
  const ac = new Vector3();
  for (let gap = 2; gap < n; gap++) {
    for (let i = 0; i + gap < n; i++) {
      const k = i + gap;
      cost[i]![k] = Infinity;
      for (let j = i + 1; j < k; j++) {
        ab.subVectors(points[j]!, points[i]!);
        ac.subVectors(points[k]!, points[i]!);
        const c = cost[i]![j]! + cost[j]![k]! + ab.cross(ac).length() + 0.002 * ac.length();
        if (c < cost[i]![k]!) {
          cost[i]![k] = c;
          split[i]![k] = j;
        }
      }
    }
  }
  const out: [number, number, number][] = [];
  const walk = (i: number, k: number) => {
    if (k - i < 2) return;
    const j = split[i]![k]!;
    out.push([i, j, k]);
    walk(i, j);
    walk(j, k);
  };
  walk(0, n - 1);
  return out;
}

/** Covers the openings left where parts were cut apart, each with a patch in the colour of its rim. */
function closeHoles(m: Low, w: Float32Array, B: number, label: string[], rim: Set<number>, colorAt: (v: number) => Rgb): { w: Float32Array; holes: number } {
  const rep = representatives(m.p);
  const edges = new Map<string, [number, number]>();
  for (let f = 0; f < m.i.length; f += 3) {
    for (const [x, y] of [[0, 1], [1, 2], [2, 0]] as const) {
      const a = m.i[f + x]!;
      const b = m.i[f + y]!;
      if (!edges.delete(`${rep[b]},${rep[a]}`)) edges.set(`${rep[a]},${rep[b]}`, [a, b]);
    }
  }
  const next = new Map<number, [number, number][]>();
  for (const e of edges.values()) {
    if (!rim.has(rep[e[0]]!) || !rim.has(rep[e[1]]!)) continue;
    const from = rep[e[0]]!;
    next.set(from, [...(next.get(from) ?? []), e]);
  }
  const p = [...m.p];
  const n = [...m.n];
  const t = [...m.t];
  const weights = [...w];
  const twins = new Map<number, number[]>();
  rep.forEach((r, v) => { if (rim.has(r)) twins.set(r, [...(twins.get(r) ?? []), v]); });
  const faces = [...m.i];
  let holes = 0;
  while (next.size) {
    let loop: [number, number][] = [];
    let at = next.keys().next().value!;
    const seen = new Map<number, number>();
    let closed = false;
    while (next.has(at)) {
      const outs = next.get(at)!;
      seen.set(at, loop.length);
      const e = outs.pop()!;
      if (!outs.length) next.delete(at);
      loop.push(e);
      at = rep[e[1]]!;
      const start = seen.get(at);
      if (start === undefined) continue;
      // Rims may touch in a point; close the inner ring and put the rest back.
      for (const back of loop.slice(0, start)) next.set(rep[back[0]]!, [...(next.get(rep[back[0]]!) ?? []), back]);
      loop = loop.slice(start);
      closed = true;
      break;
    }
    if (!closed || loop.length < 3) continue;
    const mean = (src: ArrayLike<number>, size: number) => Array.from({ length: size }, (_, k) => loop.reduce((s, [a]) => s + src[a * size + k]!, 0) / loop.length);
    const centre = mean(m.p, 3);
    const c = new Vector3(...centre as [number, number, number]);
    const reach = Math.max(...loop.map(([a]) => c.distanceTo(new Vector3().fromArray(m.p, a * 3))));
    // An opening that runs over two parts would be stretched as soon as they move apart.
    // Out of sight under the skirt.
    if (label[loop[0]![0]] === 'body' && centre[1]! < 1) continue;
    if (reach > 0.24) console.log(`  left open: ${label[loop[0]![0]]} ${loop.length} edges, ${reach.toFixed(2)} m at ${centre.map((q) => q.toFixed(2))}`);
    if (reach > 0.24 || (centre[1]! < 1.2 && loop.some(([a]) => label[a] !== label[loop[0]![0]]))) continue;
    holes++;
    // Prefer clean skin or white cloth over shadow and lining.
    const light = (v: number) => { const [r, g, b] = colorAt(v); return r > g * 1.7 ? r : r * 3 + 3 * Math.max(0, r - b); };
    let ink = loop.map(([a]) => a).sort((a, b) => light(a) - light(b))[Math.floor(loop.length * 0.93)]!;
    if (label[loop[0]![0]] === 'skirt') {
      // The skirt is closed with the red beside the opening, never with the white of the sleeve.
      const q = new Vector3();
      let gap = Infinity;
      label.forEach((l, v) => {
        const [r, g] = colorAt(v);
        const d = q.fromArray(m.p, v * 3).distanceTo(c);
        if (l === 'skirt' && r > 0.45 && r > g * 2.8 && d < gap) [ink, gap] = [v, d];
      });
    }
    // Cutting leaves a saw-toothed rim; ease it into a clean seam.
    for (let pass = 0; pass < 8; pass++) {
      for (const [src, size] of [[m.p, 3], [w, B]] as const) {
        const was = loop.map(([a]) => Array.from(src.subarray(a * size, a * size + size)));
        loop.forEach(([a], k) => {
          const before = was[(k + loop.length - 1) % loop.length]!;
          const after = was[(k + 1) % loop.length]!;
          const to = was[k]!.map((q, c) => q * 0.5 + (before[c]! + after[c]!) * 0.25);
          for (const v of twins.get(rep[a]!)!) {
            src.set(to, v * size);
            (size === 3 ? p : weights).splice(v * size, size, ...to);
          }
        });
      }
    }
    const points = loop.map(([a]) => new Vector3().fromArray(m.p, a * 3));
    const spot = [[0, 0], [0.0004, 0], [0, 0.0004]] as const;
    for (const tri of span(points)) {
      const base = p.length / 3;
      // The rim runs with the surrounding faces, so the patch has to run against it.
      [...tri].reverse().forEach((k, corner) => {
        const a = loop[k!]![0];
        p.push(...m.p.subarray(a * 3, a * 3 + 3));
        n.push(...m.n.subarray(a * 3, a * 3 + 3));
        // Almost one texel: a flat tone, but shading still gets a direction.
        t.push(m.t[ink * 2]! + spot[corner]![0], m.t[ink * 2 + 1]! + spot[corner]![1]);
        weights.push(...w.subarray(a * B, a * B + B));
      });
      faces.push(base, base + 1, base + 2);
    }
  }
  m.p = Float32Array.from(p);
  m.n = Float32Array.from(n);
  m.t = Float32Array.from(t);
  m.i = Uint32Array.from(faces);
  return { w: Float32Array.from(weights), holes };
}

function weigh(h: HeroDef, m: Low, bones: Bone[], colorAt: (v: number) => Rgb): { w: Float32Array; faces: Uint32Array; label: string[]; rim: Set<number> } {
  const B = bones.length;
  const count = m.p.length / 3;
  const id = (n: string) => {
    const k = bones.findIndex((b) => b.name === n);
    if (k < 0) throw new Error(`Unknown bone ${n}`);
    return k;
  };
  const caps = capsules(h);
  let w = new Float32Array(count * B);
  /** Rigid or cloth vertices keep their weights through most of the smoothing. */
  const kind = new Uint8Array(count);
  /** Body region, to separate surfaces that the source fused together. */
  const zone: Zone[] = [];
  const p = new Vector3();
  const n = new Vector3();
  // Vertices that were split along texture seams count as one.
  const rep = representatives(m.p);
  const links = Array.from({ length: count }, () => new Set<number>());
  for (let i = 0; i < m.i.length; i += 3) {
    const [a, b, c] = [rep[m.i[i]!]!, rep[m.i[i + 1]!]!, rep[m.i[i + 2]!]!];
    links[a]!.add(b).add(c);
    links[b]!.add(a).add(c);
    links[c]!.add(a).add(b);
  }
  // Colour and position decide the part; a vote among neighbours removes speckles.
  const names = new Map<string, Part | null>();
  let label = new Array<string>(count).fill('body');
  if (h.seed) {
    for (const [name, part] of Object.entries(h.parts ?? {})) names.set(name, part);
    label = grow(m, rep, Array.from(rep, (_, i) => h.seed!(p.fromArray(m.p, i * 3), colorAt(i))), colorAt);
  }
  for (let i = 0; i < count && h.part; i++) {
    const part = h.part(p.fromArray(m.p, i * 3), colorAt(i), n.fromArray(m.n, i * 3));
    label[i] = part?.bone ?? part?.chains?.[0] ?? 'body';
    names.set(label[i]!, part);
  }
  for (let pass = 0; pass < 6 && h.part; pass++) {
    const next = label.slice();
    for (let i = 0; i < count; i++) {
      if (rep[i] !== i) continue;
      const votes = new Map([[label[i]!, 1.5]]);
      for (const o of links[i]!) votes.set(label[o]!, (votes.get(label[o]!) ?? 0) + 1);
      next[i] = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    }
    label = next.map((_, i) => next[rep[i]!]!);
  }
  const stats: Record<string, number> = {};
  for (let i = 0; i < count; i++) {
    p.fromArray(m.p, i * 3);
    n.fromArray(m.n, i * 3);
    const part = names.get(label[i]!);
    stats[label[i]!] = (stats[label[i]!] ?? 0) + 1;
    zone[i] = 'core';
    if (part?.bone) {
      zone[i] = part.bone === 'cut' ? 'cut' : 'bow';
      w[i * B + id(part.bone)] = 1;
      kind[i] = 1;
    } else if (part?.arm) {
      kind[i] = 2;
      const k = part.arm;
      const j = h.joints;
      const ds = caps.map(([bone, a, b]) => (/^(upperArm|foreArm|hand)/.test(bone) && bone.endsWith(k) ? closest(p, a, b)[0] : Infinity));
      const near = Math.min(...ds);
      let sum = 0;
      const f = ds.map((d) => (d === Infinity ? 0 : (Math.max(d, 0.02) / Math.max(near, 0.02)) ** -6));
      for (const x of f) sum += x;
      // Cloth well below the forearm swings on its own.
      const [, along] = closest(p, j[`foreArm${k}`], j[`hand${k}`]);
      const axis = j[`foreArm${k}`].y + (j[`hand${k}`].y - j[`foreArm${k}`].y) * along;
      const hang = part.chains ? step(0.06, 0.2, axis - p.y) : 0;
      caps.forEach(([bone], c) => { if (f[c]) w[i * B + id(bone)]! += (f[c]! / sum) * (1 - hang); });
      const chain = h.springs.find((s) => s.name === part.chains?.[0]);
      if (!chain) continue;
      const cs = chain.points.slice(1).map((q, c) => 1 / (closest(p, chain.points[c]!, q)[0] + 0.02) ** 5);
      const total = cs.reduce((a, b) => a + b, 0);
      cs.forEach((c, n) => { w[i * B + id(`spring_${chain.name}${n + 1}`)]! += (c / total) * hang; });
    } else if (part?.chains) {
      kind[i] = 2;
      const root = h.springs.find((s) => s.name === part.chains![0])!.parent;
      zone[i] = root === 'hips' ? 'coat' : root === 'head' ? 'hair' : 'sleeve';
      for (const c of part.chains) {
        const chain = h.springs.find((s) => s.name === c)!;
        for (let k = 0; k < chain.points.length - 1; k++) {
          const [d] = closest(p, chain.points[k]!, chain.points[k + 1]!);
          w[i * B + id(`spring_${c}${k + 1}`)] = 1 / (d + 0.02) ** 5;
        }
      }
      const first = h.springs.find((s) => s.name === part.chains![0])!;
      // Near its root, cloth and hair still move with the body part they grow from.
      const hold = step(0.13, 0.02, Math.min(...part.chains.map((c) => h.springs.find((s) => s.name === c)!.points[0]!.y - p.y)));
      let sum = 0;
      for (let k = 0; k < B; k++) sum += w[i * B + k]!;
      for (let k = 0; k < B; k++) w[i * B + k]! *= (1 - hold) / sum;
      w[i * B + id(first.parent)]! += hold;
    } else {
      let near = Infinity;
      const ds = caps.map(([bone, a, b, r]) => {
        // Arms were grown as parts of their own; only the shoulder blends into the body.
        if (h.seed && (/^(foreArm|hand)/.test(bone) || (/^upper/.test(bone) && p.y < 1.25))) return Infinity;
        const d = closest(p, a, b)[0] / r;
        near = Math.min(near, d);
        return d;
      });
      caps.forEach(([bone], k) => {
        const f = Math.max(ds[k]!, 0.15) / Math.max(near, 0.15);
        if (f < 2) w[i * B + id(bone)]! += f ** -7;
        if (f === 1) zone[i] = /^(hand|foreArm)/.test(bone) ? 'arm' : /^(upper|neck|head)/.test(bone) ? 'joint' : 'core';
      });
    }
  }
  console.log('  parts', stats);

  const faces: number[] = [];
  /** Vertices beside a cut. */
  const rim = new Set<number>();
  for (let i = 0; i < m.i.length; i += 3) {
    const [a, b, c] = [rep[m.i[i]!]!, rep[m.i[i + 1]!]!, rep[m.i[i + 2]!]!];
    const apart = (x: number, y: number) => (h.seed
      ? label[x] !== label[y] && !h.joined!(label[x]!, label[y]!, p.fromArray(m.p, x * 3))
      : fused(zone[x]!, zone[y]!));
    if (apart(a, b) || apart(b, c) || apart(a, c) || zone[a] === 'cut') {
      rim.add(a).add(b).add(c);
      for (const [x, y] of [[a, b], [b, c], [c, a]] as const) {
        if (!apart(x, y)) continue;
        links[x]!.delete(y);
        links[y]!.delete(x);
      }
      continue;
    }
    faces.push(m.i[i]!, m.i[i + 1]!, m.i[i + 2]!);
  }
  const normalise = (a: Float32Array, i: number) => {
    let s = 0;
    for (let k = 0; k < B; k++) s += a[i * B + k]!;
    for (let k = 0; k < B; k++) a[i * B + k]! /= s || 1;
  };
  for (let i = 0; i < count; i++) normalise(w, i);
  for (let pass = 0; pass < 10; pass++) {
    const next = w.slice();
    for (let i = 0; i < count; i++) {
      if (rep[i] !== i || kind[i] === 1) continue;
      let c = 0;
      const sum = new Float32Array(B);
      for (const o of links[i]!) {
        // The bow must not leak into the hand that holds it.
        if (kind[o] === 1) continue;
        c++;
        for (let k = 0; k < B; k++) sum[k]! += w[o * B + k]!;
      }
      if (c) for (let k = 0; k < B; k++) next[i * B + k] = w[i * B + k]! * 0.45 + (sum[k]! / c) * 0.55;
    }
    w = next;
  }
  if (h.parts?.hair) layHair(h, m, w, B, label, colorAt, id('head'));
  for (let i = 0; i < count; i++) if (rep[i] !== i) w.copyWithin(i * B, rep[i]! * B, (rep[i]! + 1) * B);
  return { w, faces: dropScraps(faces, rep), label, rim };
}

async function build(h: HeroDef): Promise<void> {
  console.log(h.id);
  const raw = JSON.parse(readFileSync(join(cache, `${h.id}.json`), 'utf8')) as Record<'p' | 'n' | 't' | 'i', number[]>;
  const m: Low = { p: Float32Array.from(raw.p), n: Float32Array.from(raw.n), t: Float32Array.from(raw.t), i: Uint32Array.from(raw.i) };
  let count = m.p.length / 3;
  const { data: source, info } = await sharp(join(cache, `${h.id}-color.png`)).raw().toBuffer({ resolveWithObject: true });
  const S = info.width;
  const px = source;
  const colorAt = (v: number): Rgb => {
    const x = Math.min(S - 1, Math.floor(m.t[v * 2]! * S));
    const y = Math.min(S - 1, Math.floor(m.t[v * 2 + 1]! * S));
    return [0, 1, 2].map((k) => px[(y * S + x) * 3 + k]! / 255) as Rgb;
  };
  const bones = skeleton(h);
  const B = bones.length;
  const { w: skinning, faces, label, rim } = weigh(h, m, bones, colorAt);
  let w = skinning;
  m.i = faces;

  /** Visits every texel under the mesh with its place in space, colour, byte offset and nearest vertex. */
  const paint = (visit: (p: Vector3, c: Rgb, o: number, v: number) => void): void => {
    const p = new Vector3();
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    const done = new Uint8Array(S * S);
    // Inside first, then the padding around each island.
    for (const edge of [0, 0.15]) {
      for (let f = 0; f < m.i.length; f += 3) {
        const id = [m.i[f]!, m.i[f + 1]!, m.i[f + 2]!];
        const uv = id.map((v) => [m.t[v * 2]! * S, m.t[v * 2 + 1]! * S] as const);
        a.fromArray(m.p, id[0]! * 3); b.fromArray(m.p, id[1]! * 3); c.fromArray(m.p, id[2]! * 3);
        const det = (uv[1]![0] - uv[0]![0]) * (uv[2]![1] - uv[0]![1]) - (uv[2]![0] - uv[0]![0]) * (uv[1]![1] - uv[0]![1]);
        if (Math.abs(det) < 1e-9) continue;
        const xs = uv.map((q) => q[0]);
        const ys = uv.map((q) => q[1]);
        for (let y = Math.max(0, Math.floor(Math.min(...ys)) - 3); y <= Math.min(S - 1, Math.max(...ys) + 3); y++) {
          for (let x = Math.max(0, Math.floor(Math.min(...xs)) - 3); x <= Math.min(S - 1, Math.max(...xs) + 3); x++) {
            const w1 = ((x + 0.5 - uv[0]![0]) * (uv[2]![1] - uv[0]![1]) - (y + 0.5 - uv[0]![1]) * (uv[2]![0] - uv[0]![0])) / det;
            const w2 = ((y + 0.5 - uv[0]![1]) * (uv[1]![0] - uv[0]![0]) - (x + 0.5 - uv[0]![0]) * (uv[1]![1] - uv[0]![1])) / det;
            if (w1 < -edge || w2 < -edge || w1 + w2 > 1 + edge || done[y * S + x]) continue;
            done[y * S + x] = 1;
            p.copy(a).multiplyScalar(1 - w1 - w2).addScaledVector(b, w1).addScaledVector(c, w2);
            const o = (y * S + x) * 3;
            visit(p, [px[o]! / 255, px[o + 1]! / 255, px[o + 2]! / 255], o, id[0]!);
          }
        }
      }
    }
  };
  if (h.repaint) {
    paint((p, c, o, v) => {
      const out = h.repaint!(p, c, label[v]!);
      if (out) for (let k = 0; k < 3; k++) px[o + k] = Math.min(255, Math.round(out[k]! * 255));
    });
  }
  /** 1 on woven cloth, 0 on skin, hair and metal; drives the roughness. */
  const woven = new Uint8Array(S * S);
  paint((p, c, o, v) => {
    const kind = fabric(c, label[v]!, p);
    if (!kind) return;
    woven[o / 3] = 255;
    // Threads in space rather than in the atlas, so they run on across seams.
    const thread = Math.sin(p.y * 1900) * Math.sin((p.x + p.z * 0.83) * 1900);
    for (let k = 0; k < 3; k++) px[o + k] = Math.max(0, Math.min(255, Math.round(c[k]! * 255 * (1 + thread * 0.035))));
  });

  if (h.seed) {
    const patch = closeHoles(m, w, B, label, rim, colorAt);
    w = patch.w;
    count = m.p.length / 3;
    console.log(`  ${patch.holes} holes closed`);
  }

  // Sling the bow across the back: it would otherwise sweep through the ground while running.
  const extra: { p: number[]; n: number[]; t: number[]; i: number[] } = { p: [], n: [], t: [], i: [] };
  if (h.bow) {
    const bow = bones.findIndex((b) => b.name === 'bow');
    const sling = new Matrix4().makeTranslation(0.0, 1.2, -0.185)
      .multiply(new Matrix4().makeRotationZ(-0.75)).multiply(new Matrix4().makeRotationY(Math.PI))
      .multiply(new Matrix4().makeTranslation(-0.42, -0.88, -0.02));
    const spin = new Quaternion().setFromRotationMatrix(sling);
    const v = new Vector3();
    const texel = (want: Rgb): number => {
      let best = 0;
      let gap = Infinity;
      for (let i = 0; i < count; i++) {
        const c = colorAt(i);
        const d = Math.hypot(c[0] - want[0], c[1] - want[1], c[2] - want[2]);
        if (w[i * B + bow]! > 0.5 && d < gap) [best, gap] = [i, d];
      }
      return best;
    };
    /** Straight prism, for the string and for the grip that was hidden inside the fist. */
    const rod = (a: Vector3, b: Vector3, r: number, color: Rgb) => {
      const from = texel(color);
      const dir = b.clone().sub(a).normalize();
      const side = new Vector3(0, 0, 1);
      const up = new Vector3().crossVectors(dir, side).normalize();
      const base = extra.p.length / 3;
      const N = 6;
      for (const end of [a, b]) {
        for (let k = 0; k < N; k++) {
          const n = side.clone().multiplyScalar(Math.cos((k / N) * 6.2832)).addScaledVector(up, Math.sin((k / N) * 6.2832));
          extra.p.push(...end.clone().addScaledVector(n, r).applyMatrix4(sling).toArray());
          extra.n.push(...n.applyQuaternion(spin).toArray());
          extra.t.push(m.t[from * 2]!, m.t[from * 2 + 1]!);
        }
      }
      for (let k = 0; k < N; k++) {
        const q = (k + 1) % N;
        extra.i.push(base + k, base + q, base + N + k, base + q, base + N + q, base + N + k);
      }
    };
    rod(h.bow[0]!, h.bow.at(-1)!, 0.0028, [0.12, 0.11, 0.11]);
    rod(new Vector3(0.483, 1.19, 0.02), new Vector3(0.424, 0.99, 0.02), 0.0135, [0.5, 0.1, 0.08]);
    for (let i = 0; i < count; i++) {
      if (w[i * B + bow]! < 0.5) continue;
      v.fromArray(m.p, i * 3).applyMatrix4(sling).toArray(m.p, i * 3);
      v.fromArray(m.n, i * 3).applyQuaternion(spin).toArray(m.n, i * 3);
    }
  }
  const append = (g: { p: number[]; n: number[]; t: number[]; i: number[] }) => {
    const base = m.p.length / 3;
    m.i = Uint32Array.from([...m.i, ...g.i.map((k) => k + base)]);
    m.p = Float32Array.from([...m.p, ...g.p]);
    m.n = Float32Array.from([...m.n, ...g.n]);
    m.t = Float32Array.from([...m.t, ...g.t]);
  };
  append(extra);
  const total = m.p.length / 3;

  const doc = new Document();
  doc.getRoot().getAsset().generator = 'reincarnate tools/build-heroes.ts';
  doc.getRoot().getAsset().copyright = `"${h.credit.title}" by ${h.credit.author} (${h.credit.license}), ${h.credit.url}. Reduced, re-textured, rigged and animated.`;
  doc.createExtension(EXTTextureWebP).setRequired(true);
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const acc = (type: Parameters<Accessor['setType']>[0], a: Float32Array | Uint8Array | Uint16Array | Uint32Array, norm = false) =>
    doc.createAccessor().setType(type).setArray(a as never).setNormalized(norm).setBuffer(buffer);
  const image = async (name: string, src: sharp.Sharp, quality: number) =>
    doc.createTexture(name).setMimeType('image/webp').setImage(await src.webp({ quality, effort: 5, smartSubsample: true }).toBuffer());
  const sheet = (name: string, size: number) => sharp(join(cache, `${h.id}-${name}.png`)).resize(size);
  const material = doc.createMaterial('hero').setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true)
    .setBaseColorTexture(await image('color', sharp(px, { raw: { width: S, height: S, channels: 3 } }), 88))
    .setNormalTexture(await image('normal', sheet('normal', S), 86));
  const rough = await sheet('rough', 1024).removeAlpha().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  const cloth = await sharp(woven, { raw: { width: S, height: S, channels: 1 } }).resize(1024).blur(0.8).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  const orm = Buffer.alloc(1024 * 1024 * 3);
  for (let i = 0; i < 1024 * 1024; i++) {
    const own = rough.data[i * rough.info.channels]!;
    const share = cloth.data[i * cloth.info.channels]! / 255;
    // Cloth scatters light; skin and hair keep a soft sheen instead of a lacquered one.
    orm.set([255, Math.round(Math.max(own, 125) * (1 - share) + 238 * share), 0], i * 3);
  }
  material.setMetallicRoughnessTexture(await image('rough', sharp(orm, { raw: { width: 1024, height: 1024, channels: 3 } }), 80));

  const joints = new Uint8Array(total * 4);
  const weights = new Uint8Array(total * 4);
  for (let i = count; i < total; i++) {
    joints[i * 4] = bones.findIndex((b) => b.name === 'bow');
    weights[i * 4] = 255;
  }
  for (let i = 0; i < count; i++) {
    const top = Array.from({ length: B }, (_, k) => [k, Math.round(w[i * B + k]! * 1000) / 1000] as const).filter((x) => x[1] > 0.01).sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 4);
    const sum = top.reduce((x, y) => x + y[1], 0);
    let left = 255;
    top.forEach(([k, q], s) => {
      const b = s === top.length - 1 ? left : Math.min(left, Math.round((q / sum) * 255));
      left -= b;
      joints[i * 4 + s] = k;
      weights[i * 4 + s] = b;
    });
  }
  const prim = doc.createPrimitive().setMaterial(material).setIndices(acc('SCALAR', total < 65536 ? new Uint16Array(m.i) : m.i))
    .setAttribute('POSITION', acc('VEC3', m.p)).setAttribute('NORMAL', acc('VEC3', m.n)).setAttribute('TEXCOORD_0', acc('VEC2', m.t))
    .setAttribute('JOINTS_0', acc('VEC4', joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights, true));

  // A lighter index list over the same vertices, for phones.
  await MeshoptSimplifier.ready;
  const skinInfo = new Float32Array(total * 5);
  for (let i = 0; i < total; i++) skinInfo.set([m.n[i * 3]!, m.n[i * 3 + 1]!, m.n[i * 3 + 2]!, m.t[i * 2]! * 4, m.t[i * 2 + 1]! * 4], i * 5);
  const [light] = MeshoptSimplifier.simplifyWithAttributes(m.i, m.p, 3, skinInfo, 5, [0.4, 0.4, 0.4, 0.5, 0.5], null, 15000 * 3, 0.02, ['Permissive']);
  const lite = prim.clone().setIndices(acc('SCALAR', total < 65536 ? new Uint16Array(light) : light));

  const scene = doc.createScene(h.id);
  const root = doc.createNode(h.id);
  scene.addChild(root);
  const skin = doc.createSkin('rig');
  const inverse = new Float32Array(B * 16);
  const nodes: Node[] = [];
  bones.forEach((b, i) => {
    const parent = bones[b.parent];
    const world = new Matrix4().compose(b.at, b.turn, new Vector3(1, 1, 1));
    world.clone().invert().toArray(inverse, i * 16);
    const at = parent ? b.at.clone().sub(parent.at).applyQuaternion(parent.turn.clone().invert()) : new Vector3();
    if (b.name === 'thighL' || b.name === 'thighR') at.z = 0;
    const node = doc.createNode(b.name).setTranslation(at.toArray());
    if (b.tail) node.setExtras({ tail: b.tail.clone().sub(b.at).toArray() });
    nodes.push(node);
    (parent ? nodes[b.parent]! : root).addChild(node);
    skin.addJoint(node);
  });
  skin.setInverseBindMatrices(acc('MAT4', inverse)).setSkeleton(nodes[0]!);
  root.addChild(doc.createNode('body').setSkin(skin).setMesh(doc.createMesh('body').addPrimitive(prim)));

  root.addChild(doc.createNode('lite').setSkin(skin).setMesh(doc.createMesh('lite').addPrimitive(lite)));

  const j = h.joints;
  const legs = {
    thigh: (j.thighL.distanceTo(j.shinL) + j.thighR.distanceTo(j.shinR)) / 2,
    shin: (j.shinL.distanceTo(j.footL) + j.shinR.distanceTo(j.footR)) / 2, sole: h.sole,
  };
  const hipsY = legs.thigh + legs.shin + legs.sole + (j.hips.y - (j.thighL.y + j.thighR.y) / 2);
  nodes[0]!.setTranslation([0, hipsY, 0]);
  for (const clip of sampleClips(legs, h.armSpread)) {
    const input = acc('SCALAR', Float32Array.from(clip.times));
    const anim = doc.createAnimation(clip.name);
    const track = (bone: string, path: 'rotation' | 'translation', data: Float32Array) => {
      const s = doc.createAnimationSampler().setInput(input).setOutput(acc(path === 'rotation' ? 'VEC4' : 'VEC3', data)).setInterpolation('LINEAR');
      anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes[bones.findIndex((b) => b.name === bone)]!).setTargetPath(path).setSampler(s));
    };
    for (const bone of Object.keys(clip.poses[0]!.q)) {
      const data = new Float32Array(clip.times.length * 4);
      let prev = new Quaternion();
      clip.poses.forEach((pose, i) => {
        const q = pose.q[bone]!.clone();
        if (q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        q.toArray(data, i * 4);
        prev = q;
      });
      track(bone, 'rotation', data);
    }
    const hips = new Float32Array(clip.times.length * 3);
    clip.poses.forEach((pose, i) => pose.hips.clone().add(new Vector3(0, hipsY, 0)).toArray(hips, i * 3));
    track('hips', 'translation', hips);
  }
  await doc.transform(quantize({ pattern: /^(NORMAL|TEXCOORD)/, quantizeTexcoord: 14 }));
  const glb = await new NodeIO().registerExtensions([EXTTextureWebP, KHRMeshQuantization]).writeBinary(doc);
  writeFileSync(new URL(`../client/public/models/${h.id}.glb`, import.meta.url), glb);
  console.log(`  ${(glb.length / 1048576).toFixed(2)} MB, ${m.i.length / 3} triangles (${light.length / 3} light), ${B} bones, height of hips ${hipsY.toFixed(2)} m`);
}

for (const h of HEROES) if (!only || only === h.id) await build(h);
