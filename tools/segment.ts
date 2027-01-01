import type { Rgb } from './heroes.ts';

interface Surface { p: Float32Array; n: Float32Array; i: Uint32Array }

/** Vertices that were split along texture seams count as one. */
export function representatives(p: Float32Array): Uint32Array {
  const same = new Map<string, number>();
  const rep = new Uint32Array(p.length / 3);
  for (let i = 0; i < rep.length; i++) {
    const key = `${p[i * 3]},${p[i * 3 + 1]},${p[i * 3 + 2]}`;
    rep[i] = same.get(key) ?? i;
    if (rep[i] === i) same.set(key, i);
  }
  return rep;
}

/**
 * Splits a fused surface into named parts. Every part grows from vertices that certainly
 * belong to it. Growing into a fold or across a colour change is expensive, so fronts meet
 * along the line where two pieces of clothing touch.
 */
export function grow(m: Surface, rep: Uint32Array, seeds: (string | null)[], colorAt: (v: number) => Rgb): string[] {
  const count = rep.length;
  const links = Array.from({ length: count }, () => new Map<number, number>());
  const n = new Float32Array(count * 3);
  const c = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = rep[i]!;
    for (let k = 0; k < 3; k++) n[r * 3 + k]! += m.n[i * 3 + k]!;
    const col = colorAt(i);
    for (let k = 0; k < 3; k++) c[r * 4 + k]! += col[k]!;
    c[r * 4 + 3]!++;
  }
  for (let i = 0; i < count; i++) {
    const l = Math.hypot(n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!) || 1;
    for (let k = 0; k < 3; k++) {
      n[i * 3 + k]! /= l;
      c[i * 4 + k]! /= c[i * 4 + 3]! || 1;
    }
  }
  const cost = (a: number, b: number): number => {
    let len = 0;
    let fold = 0;
    let tint = 0;
    for (let k = 0; k < 3; k++) {
      const d = m.p[b * 3 + k]! - m.p[a * 3 + k]!;
      len += d * d;
      fold += (n[b * 3 + k]! - n[a * 3 + k]!) * d;
      tint += (c[b * 4 + k]! - c[a * 4 + k]!) ** 2;
    }
    len = Math.sqrt(len) + 1e-5;
    return len * (1 + 14 * Math.max(0, -fold / len)) + 0.035 * Math.sqrt(tint);
  };
  for (let f = 0; f < m.i.length; f += 3) {
    for (const [x, y] of [[0, 1], [1, 2], [2, 0]] as const) {
      const a = rep[m.i[f + x]!]!;
      const b = rep[m.i[f + y]!]!;
      if (a === b || links[a]!.has(b)) continue;
      const w = cost(a, b);
      links[a]!.set(b, w);
      links[b]!.set(a, w);
    }
  }
  // Dijkstra from all seeds at once, with a binary heap.
  const best = new Float64Array(count).fill(Infinity);
  const label = new Array<string>(count).fill('body');
  const heap: [number, number][] = [];
  const push = (d: number, v: number) => {
    let i = heap.push([d, v]) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up]![0] <= heap[i]![0]) break;
      [heap[up], heap[i]] = [heap[i]!, heap[up]!];
      i = up;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let k = i * 2 + 1;
        if (k >= heap.length) break;
        if (k + 1 < heap.length && heap[k + 1]![0] < heap[k]![0]) k++;
        if (heap[k]![0] >= heap[i]![0]) break;
        [heap[k], heap[i]] = [heap[i]!, heap[k]!];
        i = k;
      }
    }
    return top;
  };
  for (let i = 0; i < count; i++) {
    const s = seeds[i];
    if (!s || best[rep[i]!] === 0) continue;
    best[rep[i]!] = 0;
    label[rep[i]!] = s;
    push(0, rep[i]!);
  }
  while (heap.length) {
    const [d, v] = pop();
    if (d > best[v]!) continue;
    for (const [o, w] of links[v]!) {
      if (d + w >= best[o]!) continue;
      best[o] = d + w;
      label[o] = label[v]!;
      push(d + w, o);
    }
  }
  return label.map((_, i) => label[rep[i]!]!);
}
