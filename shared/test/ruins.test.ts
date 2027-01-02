import { describe, expect, it } from 'vitest';
import {
  BOREAL, CHUNK, INFERNO, Kind, PROP_STRIDE, WATER_Y, builtUp, chunkProps, columnSolid, daisSolid, fallenSolid, guardianSolid, heightAt, logSolid, ringSolid, ruinsNear, sageSolid, shrineSolid, spireSolid, wallSolid,
} from '../src/index';

const free = () => true;

describe('fallen trees', () => {
  it('never lie across the roads and yards of the two palaces', () => {
    for (const s of [INFERNO, BOREAL]) for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const p = chunkProps(Math.floor(s.x / CHUNK) + i, Math.floor(s.z / CHUNK) + j);
      for (let k = 0; k < p.length; k += PROP_STRIDE) {
        if (p[k + 6] !== Kind.log) continue;
        for (let t = -4; t <= 5.5; t += 0.5) expect(builtUp(p[k]! + Math.cos(p[k + 4]!) * t * p[k + 3]!, p[k + 2]! - Math.sin(p[k + 4]!) * t * p[k + 3]!)).toBe(false);
      }
    }
  });
});

describe('ruins', () => {
  it('are made of sound shapes that a phone can draw', () => {
    for (const s of [columnSolid(), fallenSolid(), wallSolid(), guardianSolid(), shrineSolid(), daisSolid(), logSolid(), ringSolid(), sageSolid(false), sageSolid(true), spireSolid()]) {
      expect(s.positions.every(Number.isFinite)).toBe(true);
      expect(s.colors!.length).toBe(s.positions.length);
      expect(Math.max(...s.indices)).toBeLessThan(s.positions.length / 3);
      expect(s.indices.length / 3).toBeLessThan(1700);
    }
  });
  it('stand in every land, on dry ground and clear of the palaces', () => {
    const all = ruinsNear(-2200, -2600, 4400, 0, free);
    expect(all.length).toBeGreaterThan(40);
    expect(new Set(all.map((r) => r.tone)).size).toBeGreaterThanOrEqual(4);
    for (const r of all) {
      expect(Math.hypot(r.x, r.z)).toBeGreaterThan(200);
      for (const p of r.pieces) {
        expect(builtUp(p.x, p.z)).toBe(false);
        expect(heightAt(p.x, p.z)).toBeGreaterThan(WATER_Y);
        expect(Math.abs(p.y - heightAt(p.x, p.z))).toBeLessThan(2.6);
      }
    }
  });
  it('keep trees and rocks out, and come out the same every time', () => {
    for (const r of ruinsNear(-2200, -2600, 4400, 0, free).slice(0, 12)) {
      const [cx, cz] = [Math.floor(r.x / CHUNK), Math.floor(r.z / CHUNK)];
      const a = chunkProps(cx, cz);
      expect(chunkProps(cx, cz)).toEqual(a);
      for (let k = 0; k < a.length; k += PROP_STRIDE) if (a[k + 6]! <= Kind.rock) expect(Math.hypot(a[k]! - r.x, a[k + 2]! - r.z)).toBeGreaterThan(r.reach);
    }
  });
});
