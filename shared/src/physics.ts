import RAPIER from '@dimforge/rapier3d-compat';
import { CHUNK, PLAYER, WATER_Y } from './constants';
import type { MotionWorld, RayHit } from './movement';
import { CELL, homeBricks, homeSeats, out as homeToWorld, propKey, propsNear, roofShell, type Home } from './homes';
import { Kind, PROP_STRIDE, towers } from './props';
import { valleyWeight } from './river-valley';
import { SAKURA, sakuraBoxes, sakuraHulls } from './sanctuary';
import { beastSolid, blockSolid, mammothSolid, mineSolid, skullSolid, steleSolid } from './relics';
import { columnSolid, daisSolid, fallenSolid, guardianSolid, logSolid, ringSolid, sageSolid, shrineSolid, spireSolid, wallSolid } from './ruins';
import { placeSolid, rockSolid, shardSolid, towerSolid, type Solid } from './solids';
import { CRAGS } from './crag';
import { INFERNO, SPAN, outOfSite, realmBlocks, spanDeck } from './realms';
import { ROOMS, roomBricks } from './rooms';
import { FOOTBRIDGES, GATE, LANTERNS, PAGODA, PAVILION, SEATS, TEAHOUSE, footbridgeY, heightAt, type Seat } from './terrain';

/** Collision layers, as bits. */
export const Layer = { terrain: 1, solid: 2, tree: 4, building: 8 } as const;
const ALL = 0xffff;
const groups = (member: number, hits: number): number => ((member << 16) | hits) >>> 0;
const CLIMBABLE = groups(ALL, Layer.terrain | Layer.solid);
const VIEW_BLOCKERS = groups(ALL, Layer.solid | Layer.building);
const STEPS = groups(ALL, Layer.terrain | Layer.solid | Layer.building);

const TERRAIN_SEG = 32;
const ROCK = rockSolid(1);
const SOLIDS = new Map([[Kind.shard, shardSolid()], [Kind.block, blockSolid()], [Kind.beast, beastSolid()], [Kind.skull, skullSolid()], [Kind.mammoth, mammothSolid()], [Kind.mine, mineSolid()], [Kind.stele, steleSolid()],
  [Kind.column, columnSolid()], [Kind.fallen, fallenSolid()], [Kind.wall, wallSolid()], [Kind.guardian, guardianSolid()], [Kind.shrine, shrineSolid()], [Kind.dais, daisSolid()], [Kind.log, logSolid()], [Kind.ring, ringSolid()],
  [Kind.sage, sageSolid(false)], [Kind.warlord, sageSolid(true)], [Kind.spire, spireSolid()]] as [number, Solid][]);
const TOWER = towerSolid(16, 14);
const HALF = PLAYER.height / 2 - PLAYER.radius;

type Collider = InstanceType<typeof RAPIER.Collider>;

/**
 * Static world geometry in Rapier, streamed in chunks around players.
 * Runs unchanged in the browser and in Node.
 */
export class Physics implements MotionWorld {
  readonly waterLevel = WATER_Y;
  readonly heightAt = heightAt;
  private readonly world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  private readonly controller = this.world.createCharacterController(0.02);
  private readonly capsule: Collider;
  private readonly chunks = new Map<string, Collider[]>();
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private readonly delta = { x: 0, y: 0, z: 0 };
  /** Trees and rocks that were felled, by name, and the colliders of those that stand. */
  private gone: ReadonlySet<string> = new Set();
  private readonly props = new Map<string, Collider>();
  private built: Collider[] = [];
  seats: readonly Seat[] = [];

  /** Loads the WASM module; call once before creating an instance. */
  static async create(chunkLimit = 48): Promise<Physics> {
    await RAPIER.init();
    return new Physics(chunkLimit);
  }

  private constructor(private readonly chunkLimit: number) {
    const c = this.controller;
    c.setMaxSlopeClimbAngle(Math.atan(PLAYER.maxSlope));
    c.setMinSlopeSlideAngle(Math.atan(PLAYER.maxSlope));
    this.capsule = this.world.createCollider(RAPIER.ColliderDesc.capsule(HALF, PLAYER.radius).setCollisionGroups(0));
  }

  /** Makes sure colliders exist here now, and prepares one neighbouring chunk per call. */
  ensure(x: number, z: number): void {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    let changed = false;
    let spare = 1;
    for (let ring = 0; ring <= 1; ring++) {
      for (let j = -ring; j <= ring; j++) {
        for (let i = -ring; i <= ring; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const key = `${cx + i},${cz + j}`;
          const have = this.chunks.get(key);
          if (have) {
            // Re-inserting keeps the map ordered by last use.
            this.chunks.delete(key);
            this.chunks.set(key, have);
            continue;
          }
          // Within reach of a border the neighbour is needed immediately.
          const gapX = i === 0 ? 0 : i > 0 ? (cx + 1) * CHUNK - x : x - cx * CHUNK;
          const gapZ = j === 0 ? 0 : j > 0 ? (cz + 1) * CHUNK - z : z - cz * CHUNK;
          if (Math.max(gapX, gapZ) > 4 && spare-- <= 0) continue;
          this.chunks.set(key, this.build(cx + i, cz + j));
          changed = true;
        }
      }
    }
    if (!changed) return;
    while (this.chunks.size > this.chunkLimit) {
      const [key, list] = this.chunks.entries().next().value!;
      const dead = new Set(list);
      for (const [name, c] of this.props) if (dead.has(c)) this.props.delete(name);
      for (const c of list) this.world.removeCollider(c, false);
      this.chunks.delete(key);
    }
    // Queries only see colliders after a step refreshes the acceleration structure.
    this.world.step();
  }

  /** What players have changed: names of felled trees and broken rocks. Only the difference costs time. */
  setGone(gone: ReadonlySet<string>): void {
    for (const key of gone) {
      const c = this.props.get(key);
      if (c) c.setEnabled(false);
    }
    for (const key of this.gone) if (!gone.has(key)) this.props.get(key)?.setEnabled(true);
    this.gone = gone;
    this.world.step();
  }

  /** Puts up houses in place of the earlier ones. */
  setHomes(homes: readonly Home[]): void {
    for (const c of this.built) this.world.removeCollider(c, false);
    this.built = [];
    this.seats = homes.flatMap(homeSeats);
    const D = RAPIER.ColliderDesc;
    for (const h of homes) {
      const turn = { x: 0, y: Math.sin(h.yaw / 2), z: 0, w: Math.cos(h.yaw / 2) };
      const add = (desc: InstanceType<typeof D> | null, u: number, y: number, v: number, layer: number) => {
        const [x, z] = homeToWorld(h, u, v);
        if (desc) this.built.push(this.world.createCollider(desc.setTranslation(x, y, z).setRotation(turn).setCollisionGroups(groups(layer, ALL))));
      };
      const { bricks, wedges } = homeBricks(h);
      for (const b of bricks) add(D.cuboid(b.hx, b.hy, b.hz), b.x, b.y, b.z, b.thin ? Layer.tree : Layer.building);
      for (const w of wedges) add(D.convexHull(Float32Array.from(w)), 0, 0, 0, Layer.building);
      const roof = roofShell(h);
      if (roof) add(D.trimesh(roof.positions, roof.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES), 0, 0, 0, Layer.building);
    }
    this.world.step();
  }

  move(x: number, y: number, z: number, dx: number, dy: number, dz: number, snap: boolean, out: { x: number; y: number; z: number }): boolean {
    const c = this.controller;
    if (snap) c.enableSnapToGround(PLAYER.groundSnap);
    else c.disableSnapToGround();
    this.capsule.setTranslation({ x, y: y + PLAYER.height / 2, z });
    this.delta.x = dx;
    this.delta.y = dy;
    this.delta.z = dz;
    c.computeColliderMovement(this.capsule, this.delta, undefined, groups(ALL, ALL));
    const m = c.computedMovement();
    out.x = x + m.x;
    out.y = y + m.y;
    out.z = z + m.z;
    return c.computedGrounded();
  }

  climbRay(x: number, y: number, z: number, dx: number, dz: number, max: number): RayHit | null {
    return this.cast(x, y, z, dx, 0, dz, max, CLIMBABLE);
  }

  stepRay(x: number, y: number, z: number, dx: number, dz: number, max: number): RayHit | null {
    return this.cast(x, y, z, dx, 0, dz, max, STEPS);
  }

  groundRay(x: number, y: number, z: number, max: number): RayHit | null {
    return this.cast(x, y, z, 0, -1, 0, max, groups(ALL, ALL));
  }

  /** Free distance for the camera boom. Trees are ignored: they would make it jerk. */
  viewDistance(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number): number {
    return this.cast(x, y, z, dx, dy, dz, max, VIEW_BLOCKERS)?.distance ?? max;
  }

  private cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number, mask: number): RayHit | null {
    const r = this.ray;
    r.origin.x = x;
    r.origin.y = y;
    r.origin.z = z;
    r.dir.x = dx;
    r.dir.y = dy;
    r.dir.z = dz;
    const hit = this.world.castRayAndGetNormal(r, max, true, undefined, mask, this.capsule);
    if (!hit) return null;
    return { distance: hit.timeOfImpact, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z };
  }

  private build(cx: number, cz: number): Collider[] {
    const out: Collider[] = [];
    const D = RAPIER.ColliderDesc;
    const add = (desc: InstanceType<typeof D> | null, x: number, y: number, z: number, layer: number) => {
      if (desc) out.push(this.world.createCollider(desc.setTranslation(x, y, z).setCollisionGroups(groups(layer, ALL))));
    };
    const fix = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES;

    // Same grid and diagonals as the finest visible terrain, so feet meet the drawn ground.
    const n = TERRAIN_SEG + 1;
    const step = CHUNK / TERRAIN_SEG;
    const heights = new Float32Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) heights[i * n + j] = heightAt(cx * CHUNK + i * step, cz * CHUNK + j * step);
    }
    add(D.heightfield(TERRAIN_SEG, TERRAIN_SEG, heights, { x: CHUNK, y: 1, z: CHUNK }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES),
      (cx + 0.5) * CHUNK, 0, (cz + 0.5) * CHUNK, Layer.terrain);

    const props = propsNear(cx, cz);
    for (let i = 0; i < props.length; i += PROP_STRIDE) {
      const [x, y, z, scale, rot, , kind, tall] = props.subarray(i, i + PROP_STRIDE) as unknown as number[];
      if (kind === Kind.rock) {
        add(D.convexHull(placeSolid(ROCK, rot!, scale!, tall!)), x!, y!, z!, Layer.solid);
      } else if (SOLIDS.has(kind!)) {
        const s = SOLIDS.get(kind!)!;
        add(D.trimesh(placeSolid(s, rot!, scale!, tall!), s.indices, fix), x!, y!, z!, Layer.solid);
      } else {
        const h = 3.5 * scale!;
        add(D.cylinder(h, (kind === Kind.bamboo ? 0.12 : 0.24) * scale!), x!, y! + h, z!, Layer.tree);
      }
      const name = propKey(x!, z!);
      const made = out[out.length - 1]!;
      this.props.set(name, made);
      if (this.gone.has(name)) made.setEnabled(false);
    }
    const inside = (x: number, z: number) => Math.floor(x / CHUNK) === cx && Math.floor(z / CHUNK) === cz;
    const all = towers();
    for (let i = 0; i < all.length; i += PROP_STRIDE) {
      const reach = all[i + 3]! * 1.2 + CHUNK / 2;
      // A tower can span chunks; each chunk keeps its own copy so it can unload freely.
      if (Math.abs(all[i]! - (cx + 0.5) * CHUNK) > reach || Math.abs(all[i + 2]! - (cz + 0.5) * CHUNK) > reach) continue;
      const verts = placeSolid(TOWER, all[i + 4]!, all[i + 3]!, all[i + 7]!);
      add(D.trimesh(verts, TOWER.indices, fix), all[i]!, all[i + 1]!, all[i + 2]!, Layer.solid);
    }
    const [lx, lz] = [SAKURA.x - (cx + 0.5) * CHUNK, SAKURA.z - (cz + 0.5) * CHUNK];
    if (Math.hypot(lx, lz) < SAKURA.radius + CHUNK || valleyWeight(lx, lz) > 0) {
      // Long walls span chunks, so every chunk they touch keeps a copy.
      const near = (x: number, z: number, rx: number, rz: number) =>
        Math.abs(x - (cx + 0.5) * CHUNK) < rx + CHUNK / 2 && Math.abs(z - (cz + 0.5) * CHUNK) < rz + CHUNK / 2;
      for (const [x, y, z, hx, hy, hz] of sakuraBoxes()) {
        if (near(SAKURA.x - x, SAKURA.z - z, hx, hz)) add(D.cuboid(hx, hy, hz), SAKURA.x - x, y, SAKURA.z - z, Layer.building);
      }
      for (const p of sakuraHulls()) {
        if (!near(SAKURA.x - p[0]!, SAKURA.z - p[2]!, 32, 32)) continue;
        add(D.convexHull(Float32Array.from(p, (v, i) => (i % 3 === 0 ? SAKURA.x - v : i % 3 === 2 ? SAKURA.z - v : v))), 0, 0, 0, Layer.building);
      }
    }
    if (inside(GATE.x + 0.1, GATE.z)) {
      const y = heightAt(GATE.x, GATE.z);
      for (const dx of [-5.6, -2.9, 2.9, 5.6]) {
        add(D.cylinder(3.5, 0.34), GATE.x + dx, y + 3.5, GATE.z, Layer.building);
        add(D.cuboid(0.55, 0.65, 0.55), GATE.x + dx, y + 0.25, GATE.z, Layer.building);
      }
    }
    if (inside(PAGODA.x, PAGODA.z)) {
      const y = heightAt(PAGODA.x, PAGODA.z);
      add(D.cuboid(6.2, 1.2, 6.2), PAGODA.x, y - 0.5, PAGODA.z, Layer.building);
      add(D.cuboid(1.5, 0.35, 1), PAGODA.x, y, PAGODA.z + 6.8, Layer.building);
      add(D.cuboid(4.35, 8, 4.35), PAGODA.x, y + 8.7, PAGODA.z, Layer.building);
    }
    for (const bridge of FOOTBRIDGES) {
      const { a, b, hw } = bridge;
      if (!inside(a[0], a[1])) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const n = 10;
      for (let i = 0; i < n; i++) {
        for (const [s0, s1, lo, hi] of [[-hw, hw, -0.4, 0], [-hw - 0.1, -hw + 0.02, 0, 0.75], [hw - 0.02, hw + 0.1, 0, 0.75]] as const) {
          const p: number[] = [];
          for (const t of [i / n, (i + 1) / n]) for (const s of [s0, s1]) for (const y of [lo, hi]) {
            p.push(a[0] + dx * len * t - dz * s, footbridgeY(bridge, t) + y, a[1] + dz * len * t + dx * s);
          }
          add(D.convexHull(Float32Array.from(p)), 0, 0, 0, Layer.building);
        }
      }
    }
    if (inside(PAVILION.x, PAVILION.z)) {
      const { x, z, floor, half } = PAVILION;
      add(D.cuboid(half, 0.8, half), x, floor - 0.8, z, Layer.building);
      add(D.cuboid(0.35, 0.5, 0.9), x + half + 0.3, floor - 0.68, z, Layer.building);
      add(D.cuboid(3.3, 0.3, 3.3), x, floor + 3.2, z, Layer.building);
      // Thin and low things count as trees: the camera looks past them and nobody steps up on the table.
      add(D.cylinder(0.36, 0.5), x, floor + 0.36, z, Layer.tree);
      for (const s of SEATS) add(D.cylinder(0.22, 0.19), s.x, floor + 0.22, s.z, Layer.tree);
      for (const s of [-1, 1]) {
        for (const q of [-1, 1]) add(D.cylinder(1.4, 0.13), x + s * 2.15, floor + 1.4, z + q * 2.15, Layer.tree);
        add(D.cuboid(2.15, 0.45, 0.06), x, floor + 0.45, z + s * 2.15, Layer.tree);
      }
      add(D.cuboid(0.06, 0.45, 2.15), x - 2.15, floor + 0.45, z, Layer.tree);
    }
    if (inside(TEAHOUSE.x, TEAHOUSE.z)) {
      const { x, y, z } = TEAHOUSE;
      add(D.cuboid(6.2, 0.6, 4.7), x, y, z, Layer.building);
      add(D.cuboid(1.4, 0.3, 0.7), x - 6.8, y, z, Layer.building);
      add(D.cuboid(3.4, 1.7, 2.4), x + 0.6, y + 2.3, z, Layer.building);
      add(D.cuboid(6.6, 0.9, 5.2), x, y + 4.6, z, Layer.building);
    }
    // Last, so that everything above keeps its order: contacts are solved in it.
    for (const [x, z, s] of LANTERNS) if (inside(x, z)) add(D.cylinder(0.9 * s, 0.3 * s), x, heightAt(x, z) + 0.9 * s, z, Layer.tree);
    for (const r of ROOMS) {
      const reach = CHUNK / 2 + Math.max(r.w, r.d) * CELL;
      if (Math.abs(r.home.x - (cx + 0.5) * CHUNK) > reach || Math.abs(r.home.z - (cz + 0.5) * CHUNK) > reach) continue;
      for (const b of roomBricks(r)) add(D.cuboid(b.hx, b.hy, b.hz), r.home.x + b.x, b.y, r.home.z + b.z, b.thin ? Layer.tree : Layer.building);
    }
    for (const b of realmBlocks(heightAt)) {
      const reach = CHUNK / 2 + Math.max(b.hx, b.hz) * 1.42;
      if (Math.abs(b.x - (cx + 0.5) * CHUNK) > reach || Math.abs(b.z - (cz + 0.5) * CHUNK) > reach) continue;
      add(D.cuboid(b.hx, b.hy, b.hz).setRotation({ x: 0, y: Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) }), b.x, b.y, b.z, Layer.building);
    }
    const [sx, sz] = outOfSite(INFERNO, 0, (SPAN.v0 + SPAN.v1) / 2);
    if (Math.abs(sx - (cx + 0.5) * CHUNK) < CHUNK / 2 + 16 && Math.abs(sz - (cz + 0.5) * CHUNK) < CHUNK / 2 + 16) {
      const deck = spanDeck();
      add(D.trimesh(deck.positions, deck.indices, fix), 0, 0, 0, Layer.building);
    }
    for (const c of CRAGS) {
      if (!inside(c.x + c.face * 19, c.z)) continue;
      const { position, index } = c.mesh();
      add(D.trimesh(position, index, fix), 0, 0, 0, Layer.solid);
    }
    return out;
  }
}
