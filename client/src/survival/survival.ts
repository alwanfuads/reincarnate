import {
  Kind, MOVE_IDS, canEnchant, canRepair, enchant, equip, guard, isGear, isNight, lavaAt, relicIn, repair, sakuraWeight, strength, wearDown, type GearId, type HeroId, type Relic,
  CELL, CHUNK, COAL_RUNS, COSTS, FULL_POWER, WORKPLACE, blowsFor, canMake, count, facing, grounded, holds, isTool, roomAt, stoke, type Room, EXP, FOOD, HUNGRY, SKILL_COST, TOOLS, buy, fallHurt, learn, maxHp, maxMp, rankOf, recover, sell, type Offer, type ToolId, RECIPES, SIDES, STACK, bounty, cleared, consume, covers, findsIn, give, heightAt, into, isEdge, lanternSpot, levelAt, live, make, nextGoal, out, pace, plan, pointed, propKey,
  propsNear, removable, slot, sourceOf, spend, PROP_STRIDE, WATER_Y, newPack, type Find, type Home, type InputCommand, type ItemId, type Pack, type Piece, type PieceKind, type Plan, type PlayerState, type Problem, type Recipe, type Source, type Station,
} from '@reincarnate/shared';
import type { Physics } from '@reincarnate/shared/physics';
import {
  Color, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector2, Vector3, type BufferGeometry, type MeshLambertMaterial, type PerspectiveCamera,
} from 'three';
import type { Battle } from '../combat/battle';
import type { Palette } from '../combat/spectacle';
import type { Character } from '../world/character';
import type { Environment } from '../world/environment';
import { IMPACT, type Task } from '../world/labour';
import { G, crafted, patchMaterial, setRich } from '../world/uniforms';
import type { Lang } from '../ui/i18n';
import { Folk, type Dweller } from './folk';
import { Foes } from './foes';
import { WHEEL, flywheel, homeModel, itemModel, roomModel, stamp, stump, toolModel } from './models';

/** Something within reach, and what the button says about it. */
export type Target =
  | { kind: 'find'; find: Find }
  | { kind: 'source'; source: Source; lacks: boolean }
  | { kind: 'dweller'; who: Dweller }
  | { kind: 'stele'; stone: Relic }
  | { kind: 'bed' | 'generator' | 'stove' | 'range' | 'kitchen' | 'workbench' | 'kiln' | 'anvil'; home: Home; piece: Piece };

export type Trouble = Problem | 'broken' | 'needAnvil' | 'needOrb' | 'full' | 'costs' | 'hungry' | 'noMana' | 'poor' | 'running' | 'fuelled' | 'needCoal';
interface Job { task: Task; k: number; left: number; low: number; x: number; z: number; struck: boolean; source: Source | null; sound: Station | null; done: () => void }
interface Felled { x: number; y: number; z: number; until: number; scale: number; stump: boolean }

const palette = (main: string, pale: string, petal: string): Palette => ({ main: new Color(main), pale: new Color(pale), petal: new Color(petal) });
const CHIPS = palette('#6b4a2a', '#8d6a3e', '#4f6a24');
const DUST = palette('#6f6a5e', '#8f897a', '#5c574c');
const LIGHT = palette('#c9a253', '#fff0c4', '#8fc7a8');
const WARM = new Color('#ff9c3e');
const COOL = new Color('#8fe6cf');
const SPARKS = palette('#ff9a3a', '#ffe7ae', '#ff5a1e');
/** Where fires and lamps give light after dark: beside the middle of the square, height, size. `power`: only with a generator. */
const GLOW: Partial<Record<PieceKind, { u: number; v: number; y: number; size: number; power?: boolean }>> = {
  stove: { u: 0, v: 0, y: 0.35, size: 1.1 }, lantern: { u: 0, v: 0, y: 0.67, size: 1.1 }, lamp: { u: 0, v: 0, y: 1.3, size: 1.5, power: true }, kiln: { u: 0, v: 0.6, y: 0.4, size: 1.2 },
  range: { u: 0, v: 0, y: 0.35, size: 1 }, kitchen: { u: 0.66, v: -0.3, y: 1, size: 0.6 }, generator: { u: 0, v: -0.12, y: 1.1, size: 0.9, power: true },
};
/** Trees and rocks return after this many seconds, things on the ground a little sooner; never while somebody watches. */
const REGROW = 20 * 60;
const RETURN = 10 * 60;
const UNSEEN = 50;
/** Things on the ground are drawn this far away. */
const SIGHT = 42;
const ITEM_MODELS = new Map<ItemId, BufferGeometry>();
const model = (id: ItemId): BufferGeometry => {
  let g = ITEM_MODELS.get(id);
  if (!g) ITEM_MODELS.set(id, (g = itemModel(id)));
  return g;
};

/** Gathering, crafting and building. Runs only for somebody who plays alone: a shared world would need the server's word. */
export class Survival {
  readonly group = new Group();
  readonly folk: Folk;
  readonly foes: Foes;
  pack: Pack = newPack();
  /** The bag, the houses or the goal changed. */
  onChange: () => void = () => {};
  onTarget: (t: Target | null) => void = () => {};
  onGain: (id: ItemId, n: number) => void = () => {};
  onSay: (who: Dweller, text: string) => void = () => {};
  onProblem: (why: Trouble) => void = () => {};
  /** The player wants to sleep, cook, trade, or lacks a tool. */
  onLevel: (level: number) => void = () => {};
  /** No strength left: the player wakes up somewhere safe. */
  onFaint: () => void = () => {};
  onHurt: () => void = () => {};
  onOpen: (what: 'rest' | 'craft' | 'trade', at?: PieceKind) => void = () => {};
  /** Something was finished at a workplace. */
  onMade: (what: ItemId | ToolId | GearId, n: number) => void = () => {};
  /** An old inscription; `first` when it was never read before. */
  onRead: (story: number, first: boolean) => void = () => {};
  /** What can be built with right now. */
  onPlan: (problem: Problem | 'costs' | null) => void = () => {};
  lang: Lang = 'id';
  target: Target | null = null;
  private building: { kind: PieceKind | 'remove'; turn: number } | null = null;
  private active = true;
  private clock = 0;
  private looked = 0;
  private hungry = false;
  private plunge = 0;
  private physics: Physics | null = null;
  private job: Job | null = null;
  private readonly taken = new Map<string, number>();
  private readonly felled = new Map<string, Felled>();
  private gone: ReadonlySet<string> = new Set();
  private underHomes: ReadonlySet<string> = new Set();
  private falling: { at: Felled; key: string; turn: number; t: number; kind: number } | null = null;
  private shake = 0;
  private litter: { mesh: Mesh; x: number; z: number } | null = null;
  private litterDue = true;
  private readonly wood = crafted();
  private readonly bright = patchMaterial(new MeshBasicMaterial({ color: new Color(1.5, 0.86, 0.36), vertexColors: true }));
  private readonly stump = stump();
  private room: { at: Room; group: Group; home: Home } | null = null;
  private readonly paper = patchMaterial(new MeshBasicMaterial());
  private readonly wheel = new Mesh(flywheel(), this.wood);
  private hum = 0;
  private charged = false;
  private houses: { home: Home; meshes: Mesh[]; material: MeshLambertMaterial; turn: Vector2 }[] = [];
  private readonly ghost: Mesh;
  private ghostKey = '';
  private planned: Plan | null = null;
  private marked: { home: Home; piece: Piece } | null = null;
  private readonly v = new Vector3();

  constructor(private readonly env: Environment, private readonly battle: Battle) {
    this.folk = new Folk((x, z) => this.blocked(x, z), (x, z) => this.active && this.floorAt(x, z) !== null);
    this.ghost = new Mesh(undefined, patchMaterial(new MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, side: DoubleSide })));
    this.ghost.visible = false;
    this.ghost.renderOrder = 4;
    this.wheel.visible = false;
    this.foes = new Foes(battle, (x, z) => this.blocked(x, z));
    this.foes.onHit = (n) => {
      if (wearDown(this.pack, 'armor')) this.onProblem('broken');
      this.hurt(n * (1 - guard(this.pack)));
      this.drop();
    };
    this.foes.onLand = () => { if (wearDown(this.pack, 'weapon')) this.onProblem('broken'); };
    this.foes.onFall = (got) => {
      this.pack.gold += got.gold;
      if (got.bone) this.onGain('bone', give(this.pack, 'bone', got.bone));
      this.learn(got.exp);
      this.onChange();
    };
    this.foes.onOrb = () => {
      if (!give(this.pack, 'orb', 1)) return false;
      battle.sound.effect('sparkle', 0.5, 1.1);
      this.onGain('orb', 1);
      this.onChange();
      return true;
    };
    this.group.add(this.ghost, this.folk.group, this.wheel, this.foes.group);
  }

  attach(physics: Physics): void {
    this.physics = physics;
    this.settle([]);
  }

  /** Takes over what somebody owns, from this device or from the server. */
  load(pack: Pack): void {
    this.pack = pack;
    this.underHomes = cleared(pack.homes);
    this.settle(pack.homes.map((h) => [h.x, h.z, 30, true]));
    this.onChange();
  }

  /** With others around, the world is as the server knows it: nothing felled, nothing built. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.foes.clear();
    this.drop();
    this.build(null);
    this.settle([...this.pack.homes.map((h) => [h.x, h.z, 30, true] as const), ...[...this.felled.values()].map((f) => [f.x, f.z, 1, false] as const)]);
  }
  get alone(): boolean { return this.active; }

  applyRich(rich: boolean): void {
    setRich(this.group, rich);
    this.rich = rich;
  }
  private rich = false;

  /** Height of the floor somebody stands on, if it belongs to a house. */
  floorAt(x: number, z: number): number | null {
    if (this.room) return this.room.home.y;
    for (const h of this.pack.homes) {
      const [u, v] = into(h, x, z);
      if (h.pieces.some((p) => p.k === 'floor' && Math.abs(u - p.i * CELL) <= 1 && Math.abs(v - p.j * CELL) <= 1)) return h.y;
    }
    return null;
  }

  /** Where "home" is: beside the bed, or else in front of a house. */
  get hearth(): { x: number; y: number; z: number; yaw: number } | null {
    for (const wantBed of [true, false]) for (const h of this.pack.homes) {
      const p = h.pieces.find((q) => (wantBed ? q.k === 'bed' : q.k === 'floor'));
      if (!p) continue;
      const free = [[0, 0], ...SIDES].map(([a, b]) => [p.i + a!, p.j + b!] as const).find(([i, j]) => h.pieces.some((q) => q.k === 'floor' && q.i === i && q.j === j) && !h.pieces.some((q) => !['floor', 'roof', 'rug', 'lantern', 'lamp'].includes(q.k) && !isEdge(q.k) && q.i === i && q.j === j));
      const [x, z] = out(h, (free?.[0] ?? p.i) * CELL, (free?.[1] ?? p.j) * CELL);
      return { x, y: h.y + (free ? 0.03 : 0.4), z, yaw: h.yaw };
    }
    return null;
  }

  /** Stations within reach of the hands. */
  get stations(): Station[] {
    const list: Station[] = ['hand'];
    const { x, z } = this.at;
    for (const h of this.around) {
      const [u, v] = into(h, x, z);
      for (const p of h.pieces) {
        const work = WORKPLACE[p.k];
        if (work && Math.hypot(u - p.i * CELL, v - p.j * CELL) < 3.5) for (const s of work) if (!list.includes(s)) list.push(s);
      }
    }
    if (this.folk.all.some((d) => d.role.trades && Math.hypot(d.at.x - x, d.at.z - z) < 4.5)) list.push('merchant');
    return list;
  }
  private readonly at = { x: 0, y: 0, z: 0 };
  /** The houses somebody can touch from here: the room they are in, or else their own. */
  private get around(): readonly Home[] { return this.room ? [this.room.home] : this.pack.homes; }
  /** Whether a running generator reaches this spot. Rooms have their own. */
  driven(x = this.at.x, z = this.at.z, reach = 30): boolean {
    return this.around.some((h) => h.pieces.some((p) => {
      if (p.k !== 'generator' || (!this.room && this.pack.power <= 0)) return false;
      const [gx, gz] = out(h, p.i * CELL, p.j * CELL);
      return Math.hypot(gx - x, gz - z) < reach;
    }));
  }
  /** Goes in or out of an old building. */
  enter(room: Room | null): void {
    if (room === (this.room?.at ?? null)) return;
    this.drop();
    this.build(null);
    if (this.room) {
      this.room.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
      this.room.group.removeFromParent();
    }
    this.room = null;
    this.folk.group.visible = this.foes.group.visible = !room;
    for (const h of this.houses) for (const m of h.meshes) m.visible = !room;
    if (this.litter) this.litter.mesh.visible = !room;
    this.litterDue = true;
    if (!room) return;
    const shape = roomModel(room);
    const group = new Group();
    group.position.set(room.home.x, 0, room.home.z);
    const solid = new Mesh(shape.solid, crafted({ side: DoubleSide }));
    solid.receiveShadow = true;
    group.add(solid, new Mesh(shape.light, this.paper), ...(shape.bright ? [new Mesh(shape.bright, this.bright)] : []));
    this.group.add(group);
    setRich(group, this.rich);
    this.room = { at: room, group, home: room.home };
  }
  get inside(): boolean { return this.room !== null; }

  /** Something was learned by doing it. */
  learn(exp: number): void {
    const up = learn(this.pack, exp);
    if (!up) return;
    this.battle.sound.effect('summon', 0.9);
    this.battle.show.ring(this.v.set(this.at.x, this.at.y, this.at.z), LIGHT, 3.2, 0.9);
    this.battle.show.burst(this.v.set(this.at.x, this.at.y + 1, this.at.z), LIGHT, 40, 2.6);
    this.onLevel(rankOf(this.pack.exp).level);
  }

  /** Takes strength; whoever has none left faints. */
  hurt(n: number): void {
    if (n <= 0 || !this.active) return;
    const { pack } = this;
    pack.hp = Math.max(0, pack.hp - n);
    this.onHurt();
    if (pack.hp > 0) return;
    const { level } = rankOf(pack.exp);
    pack.hp = maxHp(level) * 0.5;
    pack.mp = Math.max(pack.mp, maxMp(level) * 0.5);
    pack.n++;
    this.drop();
    this.foes.clear();
    this.onFaint();
  }

  /** The hero begins a move; whatever it meets will feel it. */
  fight(hero: HeroId, index: number, p: PlayerState): void {
    const move = MOVE_IDS[index];
    if (this.active && move) this.foes.answer(hero, move, p);
  }
  equip(id: GearId): void {
    equip(this.pack, id);
    this.battle.sound.step('rustle', 1, 1.2);
    this.onChange();
  }
  /** One orb makes a weapon or armour whole again, anywhere. */
  repair(id: GearId): void {
    if (!canRepair(this.pack, id) || !repair(this.pack, id)) this.onProblem('needOrb');
    else this.wrought();
  }
  /** Orbs make it stronger, at an anvil. */
  enchant(id: GearId): void {
    if (!this.stations.includes('anvil')) this.onProblem('needAnvil');
    else if (!canEnchant(this.pack, id) || !enchant(this.pack, id)) this.onProblem('needOrb');
    else this.wrought();
  }
  private wrought(): void {
    this.battle.sound.step('mine', 0.7, 1.9);
    this.battle.sound.effect('sparkle', 0.5, 1.1);
    this.battle.show.burst(this.v.set(this.at.x, this.at.y + 1.1, this.at.z), LIGHT, 18, 1.4);
    this.onChange();
  }

  /** Pays for the great move. */
  pay(): boolean {
    if (this.pack.mp < SKILL_COST) {
      this.onProblem('noMana');
      return false;
    }
    this.pack.mp -= SKILL_COST;
    return true;
  }

  buy(o: Offer): boolean {
    const why = buy(this.pack, o, STACK);
    if (why) {
      this.onProblem(why === 'full' ? 'full' : 'poor');
      return false;
    }
    this.battle.sound.step('coin', 1);
    this.onChange();
    return true;
  }
  sell(id: ItemId, n: number): number {
    const gold = sell(this.pack, id, n);
    if (!gold) return 0;
    this.battle.sound.step('coin', 1, 1.1);
    this.onChange();
    return gold;
  }

  /** Makes something. At a workplace the hands have to work for it first. */
  make(r: Recipe): boolean {
    if (this.job || !canMake(this.pack, r, this.stations)) return false;
    const spot = r.at === 'hand' || r.at === 'merchant' ? null : this.workplace(r.at);
    if (!spot) return this.finish(r);
    const beat = r.at === 'anvil' || r.at === 'workbench';
    this.job = {
      task: beat ? 'hammer' : 'pick', k: 0, left: beat ? 3 : 1, low: 0.95, x: spot.x, z: spot.z, struck: false, source: null, sound: r.at,
      done: () => { this.finish(r); },
    };
    return true;
  }
  get busy(): boolean { return this.job !== null; }

  private workplace(at: Station): { x: number; y: number; z: number } | null {
    let best: { x: number; y: number; z: number } | null = null;
    let near = 4;
    for (const h of this.around) for (const p of h.pieces) {
      if (!WORKPLACE[p.k]?.includes(at)) continue;
      const [x, z] = out(h, p.i * CELL, p.j * CELL);
      const d = Math.hypot(x - this.at.x, z - this.at.z);
      if (d < near) [best, near] = [{ x, y: levelAt(h, p.i, p.j), z }, d];
    }
    return best;
  }

  private finish(r: Recipe): boolean {
    const before = isTool(r.make) || isGear(r.make) ? 0 : count(this.pack, r.make);
    if (!make(this.pack, r, this.stations, this.driven())) return false;
    this.onMade(r.make, isTool(r.make) || isGear(r.make) ? 1 : count(this.pack, r.make) - before);
    if (r.at !== 'merchant') this.learn(EXP[TOOLS.includes(r.make as ToolId) || isGear(r.make) ? 'tool' : 'make']);
    this.battle.sound.effect('pop', 0.6);
    this.battle.show.burst(this.v.set(this.at.x, this.at.y + 1.1, this.at.z), LIGHT, 14, 1.2);
    this.onChange();
    return true;
  }

  eat(id: ItemId): boolean {
    if (!consume(this.pack, id)) return false;
    this.hungry = false;
    const { sound } = this.battle;
    sound.step(id === 'soup' || id === 'tonic' ? 'drink' : 'eat', 1.1);
    if (id === 'tonic' || id === 'healing' || id === 'qi') sound.effect('sparkle', 0.5, 1.2);
    this.battle.show.burst(this.v.set(this.at.x, this.at.y + 1.3, this.at.z), LIGHT, 12, 0.9);
    this.onChange();
    return true;
  }

  /** Rests until strength is back. The hour belongs to heaven and stays as it is. */
  rest(): void {
    this.bed = null;
    const { level } = rankOf(this.pack.exp);
    this.pack.hp = maxHp(level);
    this.pack.mp = maxMp(level);
    this.pack.fed = Math.max(0, this.pack.fed - 12);
    this.pack.n++;
    this.onChange();
  }

  /** Starts or ends building; null puts the hammer away. */
  build(kind: PieceKind | 'remove' | null): void {
    this.building = kind ? { kind, turn: this.building?.turn ?? 0 } : null;
    this.ghostKey = '';
    this.ghost.visible = false;
    this.planned = this.marked = null;
    if (kind) this.drop();
  }
  get plan(): PieceKind | 'remove' | null { return this.building?.kind ?? null; }
  turn(): void {
    if (this.building) this.building.turn = (this.building.turn + 1) % 24;
  }

  /** Puts the piece where its shadow stands, or takes the marked one down. */
  place(): void {
    if (!this.building || this.job) return;
    if (this.building.kind === 'remove') {
      const m = this.marked;
      if (!m) return;
      const why = removable(m.home, m.piece);
      if (why) this.onProblem(why);
      else this.labour(m.home, m.piece, () => this.demolish(m.home, m.piece));
      return;
    }
    const p = this.planned;
    if (!p) return;
    const why = this.obstacle(p);
    if (why) {
      this.onProblem(why);
      return;
    }
    this.labour(p.home, p.piece, () => this.raise(p));
  }

  private labour(h: Home, p: Piece, done: () => void): void {
    const [x, z] = out(h, p.i * CELL, p.j * CELL);
    this.job = { task: 'hammer', k: 0, left: 1, low: 1, x, z, struck: false, source: null, sound: null, done };
  }

  private obstacle(p: Plan): Problem | 'costs' | null {
    if (p.problem) return p.problem;
    if (!covers(this.pack, COSTS[p.piece.k])) return 'costs';
    // Nobody walls themselves in.
    if (p.piece.k === 'floor' || p.piece.k === 'roof') return null;
    const [u, v] = into(p.home, this.at.x, this.at.z);
    const [x, z] = [p.piece.i * CELL, p.piece.j * CELL];
    const gap = ['wall', 'window', 'door', 'rail'].includes(p.piece.k)
      ? (p.piece.r ? Math.hypot(Math.max(0, Math.abs(u - x) - 1), v - z + 1) : Math.hypot(u - x + 1, Math.max(0, Math.abs(v - z) - 1))) : Math.hypot(u - x, v - z) - 0.5;
    return gap < 0.42 ? 'inWay' : null;
  }

  private raise(p: Plan): void {
    const { pack } = this;
    if (!spend(pack, COSTS[p.piece.k])) return;
    if (p.fresh) pack.homes.push(p.home);
    p.home.pieces.push(p.piece);
    this.learn(EXP.build);
    this.rebuilt(p.home, p.piece);
  }

  private demolish(h: Home, p: Piece): void {
    const { pack } = this;
    h.pieces = h.pieces.filter((q) => q !== p);
    if (!h.pieces.length) pack.homes = pack.homes.filter((q) => q !== h);
    for (const [id, n] of Object.entries(COSTS[p.k]) as [ItemId, number][]) give(pack, id, n);
    pack.n++;
    this.rebuilt(h, p);
  }

  private rebuilt(h: Home, p: Piece): void {
    const ground = grounded(p.k);
    const before = this.underHomes;
    if (ground) this.underHomes = cleared(this.pack.homes);
    const [x, z] = out(h, p.i * CELL, p.j * CELL);
    if (ground || p.k === 'roof') this.settle([[x, z, 6, ground]], ground && before.size !== this.underHomes.size);
    this.showHomes();
    this.physics?.setHomes(this.active ? this.pack.homes : []);
    this.battle.show.burst(this.v.set(x, this.at.y + 0.5, z), DUST, 16, 1.4);
    this.ghostKey = '';
    this.onChange();
  }

  /** Brings scenery and collision in line with what is felled and built. */
  private settle(places: readonly (readonly [number, number, number, boolean])[], all = true): void {
    this.gone = this.active ? new Set([...this.felled.keys(), ...this.underHomes]) : new Set();
    this.env.change(this.gone, this.active ? this.pack.homes : [], places);
    if (!this.physics) return;
    this.physics.setGone(this.gone);
    if (!all) return;
    this.physics.setHomes(this.active ? this.pack.homes : []);
    this.showHomes();
    this.litterDue = true;
  }

  private showHomes(): void {
    for (const h of this.houses) for (const m of h.meshes) {
      m.geometry.dispose();
      m.removeFromParent();
    }
    const old = this.houses;
    this.houses = (this.active ? this.pack.homes : []).map((home, i) => {
      const turn = old[i]?.turn ?? new Vector2();
      const material = old[i]?.material ?? crafted({ side: DoubleSide }, turn);
      turn.set(Math.cos(home.yaw), Math.sin(home.yaw));
      const shape = homeModel(home, undefined, this.pack.power > 0 && this.pack.homes.some((g) => g.pieces.some((p) => {
        const [x, z] = out(g, p.i * CELL, p.j * CELL);
        return p.k === 'generator' && Math.hypot(x - home.x, z - home.z) < 40;
      })));
      const meshes = !shape ? [] : [new Mesh(shape.solid, material as MeshLambertMaterial), ...(shape.bright ? [new Mesh(shape.bright, this.bright)] : [])];
      meshes.forEach((m, k) => {
        m.position.set(home.x, 0, home.z);
        m.rotation.y = home.yaw;
        m.visible = !this.room;
        m.castShadow = m.receiveShadow = k === 0;
        this.group.add(m);
      });
      return { home, meshes, material: material as MeshLambertMaterial, turn };
    });
    setRich(this.group, this.rich);
  }

  /** What the use button does. True when there was something to do. */
  use(): boolean {
    const t = this.target;
    if (!t || this.job || !this.active || this.building) return false;
    if (t.kind === 'find') this.pick(t.find);
    else if (t.kind === 'stele') {
      const { story } = t.stone;
      const first = !this.pack.read.includes(story);
      if (first) {
        this.pack.read.push(story);
        this.learn(EXP.read);
        this.battle.sound.effect('sparkle', 0.4, 0.8);
        this.onChange();
      }
      this.onRead(story, first);
    }
    else if (t.kind === 'dweller') {
      this.onSay(t.who, t.who.speak(this.lang, this.v.set(this.at.x, this.at.y, this.at.z)));
      if (t.who.role.trades) this.onOpen('trade');
    } else if (t.kind === 'source') {
      if (t.lacks) this.onOpen('craft');
      else this.labourOn(t.source);
    } else if (t.kind === 'bed') this.lie(t);
    else if (t.kind === 'generator') this.feed(t);
    else this.onOpen('craft', t.kind);
    return true;
  }

  /** Gives the generator a piece of charcoal. Those in old houses run by themselves. */
  private feed(t: { home: Home; piece: Piece }): void {
    const [x, z] = out(t.home, t.piece.i * CELL, t.piece.j * CELL);
    if (this.room) {
      this.onProblem('running');
      return;
    }
    if (this.pack.power + COAL_RUNS > FULL_POWER) this.onProblem('fuelled');
    else if (!this.pack.items.coal) this.onProblem('needCoal');
    else this.job = { task: 'pick', k: 0, left: 1, low: 0.5, x, z, struck: false, source: null, sound: 'kiln', done: () => {
      if (!stoke(this.pack)) return;
      this.battle.sound.effect('sparkle', 0.5, 0.7);
      this.onProblem('running');
      this.onChange();
    } };
  }

  /** Lies down on a bed; sleep follows. */
  private lie(t: { home: Home; piece: Piece }): void {
    const { home: h, piece: p } = t;
    const [x, z] = out(h, p.i * CELL, p.j * CELL);
    // The pillow lies towards the bed's own -x.
    const head = h.yaw - (p.r * Math.PI) / 2 - Math.PI / 2;
    this.bed = { x, y: levelAt(h, p.i, p.j) + 0.38, z, head };
    this.battle.sound.step('rustle', 1, 0.8);
    this.onOpen('rest');
  }
  /** Where the player lies, and the way the head points. */
  bed: { x: number; y: number; z: number; head: number } | null = null;

  private pick(f: Find): void {
    if (!this.fits(f.item)) return;
    this.job = {
      task: 'pick', k: 0, left: 1, low: Math.max(0.1, f.y + 0.12 - this.at.y), x: f.x, z: f.z, struck: false, source: null, sound: null, done: () => {
        this.taken.set(f.key, this.clock + RETURN);
        this.litterDue = true;
        this.battle.sound.step('rustle', 1.1, 1.1);
        this.gain(f.item, f.n, EXP.find);
      },
    };
  }

  private labourOn(s: Source): void {
    if (!this.fits(s.item)) return;
    if (this.falling) this.land();
    this.job = {
      task: s.work, k: 0, left: blowsFor(this.pack, s.tool, s.blows), low: 1.75, x: s.x, z: s.z, struck: false, source: s, sound: null, done: () => {
        if (s.work === 'pluck') {
          this.taken.set(`f${s.key}`, this.clock + RETURN);
          this.battle.sound.step('rustle', 1.2);
          this.battle.show.burst(this.v.set(s.x, this.at.y + 1.8, s.z), CHIPS, 8, 0.8);
          this.gain(s.item, s.n, EXP.pluck);
          return;
        }
        if (!s.falls) {
          // Boulders give stone, but they stay.
          this.taken.set(`r${s.key}`, this.clock + RETURN);
          this.gain(s.item, s.n, EXP.mine, s.extra);
          return;
        }
        const at: Felled = { x: s.x, y: s.y, z: s.z, until: this.clock + REGROW, scale: s.scale, stump: s.work === 'chop' && s.kind !== 3 };
        if (s.work === 'mine') {
          this.remove(s.key, at);
          this.battle.sound.effect('boom', 0.14, 1.9);
          this.battle.show.burst(this.v.set(s.x, s.y + 0.4, s.z), DUST, 34, 2.4);
          this.gain(s.item, s.n, EXP.mine, s.extra);
          return;
        }
        this.falling = { key: s.key, at, turn: Math.atan2(s.x - this.at.x, s.z - this.at.z) + 0.25, t: 0, kind: s.kind };
        this.gain(s.item, s.n, EXP.chop);
      },
    };
  }

  private remove(key: string, at: Felled): void {
    this.felled.set(key, at);
    this.settle([[at.x, at.z, 1, false]], false);
    this.litterDue = true;
  }

  private land(): void {
    const f = this.falling;
    if (!f) return;
    this.falling = null;
    G.uFall.value.set(0, 0, 0, 0);
    this.remove(f.key, f.at);
  }

  private gain(id: ItemId, n: number, exp: number, extra?: { item: ItemId; n: number }): void {
    const got = give(this.pack, id, bounty(this.pack, n));
    const more = extra ? give(this.pack, extra.item, bounty(this.pack, extra.n)) : 0;
    if (more) this.onGain(extra!.item, more);
    else if (got) this.onGain(id, got);
    this.learn(exp);
    this.onChange();
  }
  private fits(id: ItemId): boolean {
    if ((this.pack.items[id] ?? 0) < STACK) return true;
    this.onProblem('full');
    return false;
  }

  /** Lets go of whatever the hands are doing. */
  drop(): void { this.job = null; }

  /** Before a command is simulated: working hands stand still, walking away ends the work. */
  steer(cmd: InputCommand, p: PlayerState): void {
    if (!this.active) return;
    if (this.job) {
      if (Math.hypot(cmd.moveX, cmd.moveY) > 0.25 || cmd.jump || p.mode !== 'ground') this.drop();
      else {
        cmd.moveX = cmd.moveY = 0;
        cmd.use = false;
        // Turned the short way round towards the work.
        const to = Math.atan2(this.job.x - p.x, this.job.z - p.z);
        const diff = Math.atan2(Math.sin(to - p.yaw), Math.cos(to - p.yaw));
        p.yaw += diff * 0.25;
      }
    }
    if (this.bed) {
      // Getting up again before sleep comes.
      if (cmd.jump || Math.hypot(cmd.moveX, cmd.moveY) > 0.5) this.bed = null;
      cmd.moveX = cmd.moveY = 0;
      cmd.jump = cmd.use = false;
    }
    const [dx, dz] = this.folk.aside(p.x, p.y, p.z);
    p.x += dx;
    p.z += dz;
  }

  private burn = 0;
  private readonly side = new Vector3();

  update(dt: number, p: PlayerState, hero: Character | null, cam: PerspectiveCamera, playing: boolean): void {
    Object.assign(this.at, { x: p.x, y: p.y, z: p.z });
    this.folk.update(dt, this.v.set(p.x, p.y, p.z), cam);
    this.enter(roomAt(p.x, p.y, p.z) ?? null);
    this.paper.color.setRGB(0.5, 0.44, 0.33).multiplyScalar(0.25 + 1.5 * G.uDay.value);
    if (hero) hero.lying = this.bed;
    if (!this.active) {
      if (hero) hero.work = null;
      this.aim(null);
      return;
    }
    this.clock += dt;
    if (playing) {
      live(this.pack, dt);
      recover(this.pack, dt, this.pack.fed < HUNGRY);
    }
    // The ground is hard; water and the umbrella are kind.
    if (p.mode === 'air') this.plunge = Math.max(0, -p.vy);
    else {
      if (p.mode === 'ground') this.hurt(fallHurt(this.plunge));
      this.plunge = 0;
    }
    // Molten rock burns whoever stands on it.
    if (playing && p.mode === 'ground' && lavaAt(p.x, p.z) > 0.5 && p.y < heightAt(p.x, p.z) + 1) {
      this.burn += dt;
      if (this.burn > 0.45) {
        this.burn = 0;
        this.hurt(maxHp(rankOf(this.pack.exp).level) * 0.07);
      }
    } else this.burn = 0.3;
    if (!this.hungry && this.pack.fed < 15 && playing) {
      this.hungry = true;
      this.onProblem('hungry');
    }
    this.foes.update(dt, p, isNight(this.env.sky.time), rankOf(this.pack.exp).level, strength(this.pack), this.room !== null || p.y < WATER_Y - 2 || this.floorAt(p.x, p.z) !== null || sakuraWeight(p.x, p.z) > 0.05, playing);
    this.toil(dt, hero);
    this.turnWheel(dt);
    this.fell(dt);
    this.looked -= dt;
    if (this.looked < 0) {
      this.looked = 0.14;
      this.regrow();
      this.aim(playing && !this.job && !this.building && !this.bed && p.mode === 'ground' ? this.find(p) : null);
      this.scatter();
    }
    if (this.building) this.point(cam, p);
  }

  /** Soft light around lanterns and fires once it gets dark. Call while the spectacle is being drawn. */
  glow(cam: PerspectiveCamera): void {
    if (this.active && !this.room) this.foes.glow(this.side.setFromMatrixColumn(cam.matrixWorld, 0), this.clock);
    const dark = 1 - G.uDay.value;
    if (dark < 0.15 || !this.active) return;
    const powered = this.room !== null || this.driven();
    for (const h of this.around) for (const p of h.pieces) {
      const look = GLOW[p.k];
      if (!look || (look.power && !powered)) continue;
      const corner = p.k === 'lantern' || p.k === 'lamp';
      const [fu, fv] = corner ? [0, 0] : facing(p, look.u, look.v);
      const [u, v] = corner ? lanternSpot(p) : [p.i * CELL + fu, p.j * CELL + fv];
      const [x, z] = out(h, u, v);
      if (Math.hypot(x - this.at.x, z - this.at.z) > 60) continue;
      const flicker = !corner ? 0.85 + 0.15 * Math.sin(this.clock * 11 + x) * Math.sin(this.clock * 7.3) : 1;
      this.battle.show.orb(this.v.set(x, levelAt(h, p.i, p.j) + look.y, z), look.size, p.k === 'generator' ? COOL : WARM, 0.3 * dark * flicker);
    }
  }

  /** The flywheel of the nearest running generator, and its quiet hum. */
  private turnWheel(dt: number): void {
    const on = this.pack.power > 0;
    if (on !== this.charged) {
      this.charged = on;
      this.showHomes();
    }
    let best: { x: number; y: number; z: number; yaw: number } | null = null;
    let near = 45;
    if (on || this.room) for (const h of this.around) for (const p of h.pieces) {
      if (p.k !== 'generator') continue;
      const [u, v] = facing(p, 0, WHEEL.z);
      const [x, z] = out(h, p.i * CELL + u, p.j * CELL + v);
      const d = Math.hypot(x - this.at.x, z - this.at.z);
      if (d < near) [best, near] = [{ x, z, y: levelAt(h, p.i, p.j) + WHEEL.y, yaw: h.yaw - (p.r * Math.PI) / 2 }, d];
    }
    this.wheel.visible = best !== null;
    if (!best) return;
    this.wheel.position.set(best.x, best.y, best.z);
    this.wheel.rotation.set(0, best.yaw, (this.wheel.rotation.z + dt * 4.2) % (Math.PI * 2), 'YXZ');
    this.hum -= dt;
    if (this.hum > 0 || near > 12) return;
    this.hum = 1.5;
    this.battle.sound.effect('sparkle', 0.1 * (1 - near / 12), 0.55);
  }

  private toil(dt: number, hero: Character | null): void {
    const j = this.job;
    if (!hero) return;
    const tool = j && (j.task === 'chop' ? 'axe' : j.task === 'mine' ? 'pick' : j.task === 'hammer' ? 'hammer' : null);
    if (tool && hero !== this.holder[0] || tool && tool !== this.holder[1]) {
      hero.labour.take(toolModel(tool), this.wood);
      this.holder = [hero, tool];
    }
    hero.work = j ? { task: j.task, k: j.k, low: j.low } : null;
    if (!j) return;
    const before = j.k;
    j.k += dt / (j.task === 'pick' || j.task === 'pluck' ? 0.85 : j.task === 'hammer' ? 0.6 : pace(this.pack));
    const hit = j.task === 'pick' || j.task === 'pluck' ? 0.45 : IMPACT;
    if (before < hit && j.k >= hit && !j.struck) {
      j.struck = true;
      j.left--;
      if (j.source && j.task !== 'pluck') this.strike(j.source);
      if (j.task === 'hammer') this.battle.sound.step(j.sound === 'anvil' ? 'mine' : 'nail', 1, j.sound === 'anvil' ? 1.9 : 1);
      if (j.sound) this.flare(j);
      if (j.left === 0) j.done();
    }
    if (j.k < 1) return;
    if (j.left <= 0) this.job = null;
    else {
      j.k = 0;
      j.struck = false;
    }
  }
  /** Sparks at the anvil, chips at the bench, embers at every fire. */
  private flare(j: Job): void {
    const back = this.room?.home.y ?? this.at.y;
    const k = j.sound === 'anvil' ? 0.55 : 0.6;
    this.v.set(this.at.x + (j.x - this.at.x) * k, back + (j.sound === 'kiln' ? 0.5 : 0.95), this.at.z + (j.z - this.at.z) * k);
    this.battle.show.burst(this.v, j.sound === 'workbench' ? CHIPS : SPARKS, j.sound === 'workbench' ? 10 : 18, 1.6);
    if (j.task === 'pick') this.battle.sound.effect('pop', 0.35, 0.6);
  }
  private holder: [Character | null, string] = [null, ''];

  private strike(s: Source): void {
    const { sound, show } = this.battle;
    const d = Math.hypot(this.at.x - s.x, this.at.z - s.z) || 1;
    const r = Math.min(d * 0.7, s.radius);
    this.v.set(s.x + ((this.at.x - s.x) / d) * r, this.at.y + (s.work === 'mine' ? 0.6 : 0.95), s.z + ((this.at.z - s.z) / d) * r);
    const back = new Vector3(this.at.x - s.x, 0.6, this.at.z - s.z).normalize();
    if (s.work === 'mine') {
      sound.step('mine', 1);
      show.burst(this.v, DUST, 12, 1.5, back);
    } else {
      sound.step('chop', 1);
      show.burst(this.v, CHIPS, 12, 1.5, back);
      this.shake = 1;
    }
  }

  /** The tree that trembles under the axe, and then falls. */
  private fell(dt: number): void {
    const u = G.uFall.value;
    const f = this.falling;
    if (f) {
      f.t += dt;
      const k = Math.min(1, f.t / 1.5);
      u.set(f.at.x, f.at.z, f.turn, Math.max(0.0001, k ** 2.6 * 1.5));
      if (k < 1) return;
      const reach = 4 * f.at.scale;
      const [x, z] = [f.at.x + Math.sin(f.turn) * reach, f.at.z + Math.cos(f.turn) * reach];
      this.battle.sound.effect('boom', 0.2, 1.5);
      for (const s of [0.5, 1, 1.5]) this.battle.show.burst(this.v.set(f.at.x + (x - f.at.x) * s, heightAt(x, z) + 0.5, f.at.z + (z - f.at.z) * s), CHIPS, 18, 2);
      this.battle.onShake(0.25);
      this.land();
      return;
    }
    if (this.shake <= 0) return;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.target?.kind === 'source' ? this.target.source : this.job?.source;
    if (s && this.shake > 0) u.set(s.x, s.z, Math.atan2(s.x - this.at.x, s.z - this.at.z), Math.sin(this.shake * 26) * 0.02 * this.shake ** 2 || 0.0001);
    else u.set(0, 0, 0, 0);
  }

  /** The nearest thing the player faces. */
  private find(p: PlayerState): Target | null {
    const who = this.room ? null : this.folk.near(p.x, p.z);
    if (who) return { kind: 'dweller', who };
    const [sx, cz] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    let best: Target | null = null;
    let score = 1.55;
    const offer = (x: number, y: number, z: number, radius: number, make: () => Target | null) => {
      const [dx, dz] = [x - p.x, z - p.z];
      const d = Math.hypot(dx, dz);
      if (d - radius > 1.5 || Math.abs(y - p.y) > 1.8) return;
      const s = Math.max(0, d - radius) - (d > 0.3 ? ((dx * sx + dz * cz) / d) * 0.5 : 0.5);
      if (s >= score) return;
      const t = make();
      if (t) [best, score] = [t, s];
    };
    const [cx, cy] = [Math.floor(p.x / CHUNK), Math.floor(p.z / CHUNK)];
    for (const h of this.around) for (const q of h.pieces) {
      if (q.k !== 'bed' && q.k !== 'generator' && !WORKPLACE[q.k]) continue;
      const [x, z] = out(h, q.i * CELL, q.j * CELL);
      offer(x, levelAt(h, q.i, q.j), z, 0.7, () => ({ kind: q.k as 'bed', home: h, piece: q }));
    }
    if (this.room) return best;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (Math.max(Math.abs((cx + a + 0.5) * CHUNK - p.x), Math.abs((cy + b + 0.5) * CHUNK - p.z)) > CHUNK / 2 + 5) continue;
      for (const f of findsIn(cx + a, cy + b)) if (!this.hidden(f)) offer(f.x, f.y, f.z, 0.1, () => ({ kind: 'find', find: f }));
      const props = propsNear(cx + a, cy + b);
      for (let k = 0; k < props.length; k += PROP_STRIDE) {
        const [x, y, z] = [props[k]!, props[k + 1]!, props[k + 2]!];
        if (Math.abs(x - p.x) > 5 || Math.abs(z - p.z) > 5) continue;
        const key = propKey(x, z);
        if (this.gone.has(key) || key === this.falling?.key || this.taken.has(`r${key}`)) continue;
        const s = sourceOf(props, k, this.taken.has(`f${key}`));
        if (props[k + 6] === Kind.stele) {
          const stone = relicIn(cx + a, cy + b);
          if (stone?.kind === 'stele') offer(x, p.y, z, stone.size * 0.34, () => ({ kind: 'stele', stone }));
          continue;
        }
        if (s) offer(x, y, z, s.radius, () => ({ kind: 'source', source: s, lacks: s.tool !== null && !holds(this.pack, s.tool) }));
      }
    }
    return best;
  }

  private hidden(f: Find): boolean {
    return this.taken.has(f.key) || this.pack.homes.some((h) => {
      const [u, v] = into(h, f.x, f.z);
      return h.pieces.some((p) => grounded(p.k) && Math.abs(u - p.i * CELL) < 1.2 && Math.abs(v - p.j * CELL) < 1.2);
    });
  }

  private aim(t: Target | null): void {
    const name = (x: Target | null) => !x ? '' : x.kind === 'find' ? x.find.key : x.kind === 'source' ? `${x.source.key}${x.source.work}${x.lacks}` : x.kind === 'dweller' ? x.who.role.id : x.kind === 'stele' ? `s${x.stone.x}` : x.kind + slot(x.piece);
    const same = name(t) === name(this.target);
    this.target = t;
    if (!same) this.onTarget(t);
  }

  private regrow(): void {
    for (const [key, until] of this.taken) {
      if (until > this.clock) continue;
      this.taken.delete(key);
      this.litterDue = true;
    }
    for (const [key, f] of this.felled) {
      if (f.until > this.clock || Math.hypot(f.x - this.at.x, f.z - this.at.z) < UNSEEN) continue;
      this.felled.delete(key);
      this.settle([[f.x, f.z, 1, false]], false);
      this.litterDue = true;
      return;
    }
  }

  /** Draws everything small that lies around, as one mesh. */
  private scatter(): void {
    if (this.room) return;
    const { x, z } = this.at;
    const have = this.litter;
    if (!this.litterDue && have && Math.hypot(have.x - x, have.z - z) < 9) return;
    this.litterDue = false;
    const list: { geo: BufferGeometry; at: Matrix4 }[] = [];
    const pose = (px: number, py: number, pz: number, turn: number, s: number) =>
      new Matrix4().compose(new Vector3(px - x, py, pz - z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(s, s, s));
    const [cx, cz] = [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const f of findsIn(cx + a, cz + b)) {
      if (Math.hypot(f.x - x, f.z - z) < SIGHT && !this.hidden(f)) list.push({ geo: model(f.item), at: pose(f.x, f.y, f.z, f.turn, f.size) });
    }
    for (const f of this.felled.values()) if (f.stump && Math.hypot(f.x - x, f.z - z) < 90) list.push({ geo: this.stump, at: pose(f.x, f.y, f.z, f.x, f.scale) });
    const geo = stamp(list);
    have?.mesh.geometry.dispose();
    have?.mesh.removeFromParent();
    const mesh = new Mesh(geo ?? undefined, this.wood);
    mesh.position.set(x, 0, z);
    mesh.visible = geo !== null;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    setRich(mesh, this.rich);
    this.litter = { mesh, x, z };
  }

  /** Where the camera looks, the shadow of the new piece stands. */
  private point(cam: PerspectiveCamera, p: PlayerState): void {
    const b = this.building!;
    const dir = cam.getWorldDirection(this.v);
    const flat = Math.hypot(dir.x, dir.z) || 1;
    const [fx, fz] = [dir.x / flat, dir.z / flat];
    const fall = dir.y < -0.05 ? ((cam.position.y - p.y) / -dir.y) * flat - Math.hypot(cam.position.x - p.x, cam.position.z - p.z) : 9;
    const d = Math.min(5, Math.max(1.3, fall));
    const [x, z] = [p.x + fx * d, p.z + fz * d];
    if (b.kind === 'remove') {
      this.marked = pointed(this.pack.homes, x, z);
      this.planned = null;
      const m = this.marked;
      this.cast(m ? `-${slot(m.piece)}${m.home.x}` : '', m?.home ?? null, m?.piece ?? null, '#ff6a4d');
      this.onPlan(m ? removable(m.home, m.piece) : 'needFloor');
      return;
    }
    const next = plan(this.pack.homes, b.kind, x, z, Math.atan2(fx, fz), b.turn, this.gone);
    this.planned = next;
    const why = this.obstacle(next);
    const h = next.home;
    this.cast(`${slot(next.piece)}${next.piece.k}${next.piece.r}|${h.x},${h.z},${h.yaw.toFixed(2)},${h.y.toFixed(2)}`, h, next.piece, why ? '#ff6a4d' : '#7be0b0');
    this.onPlan(why);
  }

  private cast(key: string, h: Home | null, p: Piece | null, color: string): void {
    (this.ghost.material as MeshBasicMaterial).color.set(color);
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    this.ghost.geometry.dispose();
    const shape = h && p ? homeModel({ ...h, pieces: h.pieces.includes(p) ? h.pieces : [...h.pieces, p] }, p) : null;
    this.ghost.visible = shape !== null;
    if (!shape || !h) return;
    shape.bright?.dispose();
    this.ghost.geometry = shape.solid;
    this.ghost.position.set(h.x, 0, h.z);
    this.ghost.rotation.y = h.yaw;
    this.ghost.scale.setScalar(p === this.marked?.piece ? 1.01 : 1);
  }

  private blocked(x: number, z: number): boolean {
    const props = propsNear(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
    for (let k = 0; k < props.length; k += PROP_STRIDE) if (Math.hypot(props[k]! - x, props[k + 2]! - z) < (props[k + 6] === 7 ? props[k + 3]! : 0.4 * props[k + 3]!) + 0.7) return true;
    return this.floorAt(x, z) !== null;
  }

  get goal(): ReturnType<typeof nextGoal> { return nextGoal(this.pack); }
  get recipes(): readonly Recipe[] { return RECIPES; }
  edible(id: ItemId): boolean { return id === 'tonic' || id === 'healing' || id === 'qi' || FOOD[id] !== undefined; }
}
