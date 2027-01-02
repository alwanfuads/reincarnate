import { G } from './world/uniforms';
import { WORLD, waterNear, smoothstep, snowAt,
  FIXED_DT, FOOTBRIDGES, PAVILION, PLAYER, SAKURA, VIEWS, WATER_Y, arrival, createPlayerState, biomeAt, newBiome, damp, dominantBiome, handyNear, indoors, heightAt, oasisDistance, shoreAt, lerp, lerpAngle, roadDistance, seatNear, stepPlayer,
  type BiomeName, type InputCommand, type MoveMode, type PlayerState,
} from '@reincarnate/shared';
import type { Physics } from '@reincarnate/shared/physics';
import { ACESFilmicToneMapping, PCFShadowMap, Vector3, WebGLRenderer, type Sprite } from 'three';
import { FollowCamera } from './core/follow-camera';
import { FixedStepper } from './core/loop';
import { prepareTextures } from './core/ktx2';
import { Mirror, Post } from './core/post';
import { DynamicResolution, QUALITY, type QualityName } from './core/quality';
import type { Input } from './input/input';
import { DebugOverlay } from './ui/debug-overlay';
import { Battle, type Ground, type Wish } from './combat/battle';
import { heroInfo, type HeroId } from './heroes';
import { Character } from './world/character';
import { walkLift } from './world/walk';
import { Environment } from './world/environment';
import { Lobby } from './world/lobby';
import { Travellers, dropLabel, hang, nameplate } from './world/travellers';
import { Wake } from './world/wake';
import { Connection } from './net/connection';
import { Survival } from './survival/survival';

const modelUrl = (id: HeroId): string => `${import.meta.env.BASE_URL}models/${id}.glb`;

export type Use = 'sit' | 'drink' | 'stand' | 'goIn' | 'goOut' | 'dive';
const GROUND = { waterLevel: WATER_Y, heightAt };

export class Game {
  readonly debug: DebugOverlay;
  readonly player: PlayerState;
  private readonly prev: PlayerState;
  private readonly renderer: WebGLRenderer;
  readonly env: Environment;
  /** Called when the player enters another biome. */
  onBiome: (name: BiomeName) => void = () => {};
  /** Called once, when the surroundings are ready to be shown. */
  onReady: () => void = () => {};
  /** Called when the way of moving changes, for button labels. */
  onMode: (mode: MoveMode) => void = () => {};
  /** Called when something to do comes within reach, or no longer is. */
  /** Somebody wants to go through a door; answer with `knock` once the screen is covered. */
  onDoor: () => void = () => {};
  onUse: (what: Use | null) => void = () => {};
  /** Runs after every picture, for the signs on the screen. */
  onFrame: () => void = () => {};
  get look(): number { return this.cam.yaw; }
  private use: Use | null = null;
  private knocking = false;
  private physics: Physics | null = null;
  private character: Character | null = null;
  readonly lobby: Lobby;
  readonly net = new Connection();
  readonly battle = new Battle();
  readonly others = new Travellers(this.battle);
  readonly survival: Survival;
  private readonly wake = new Wake();
  private plate: Sprite | null = null;
  private plateKey = '';
  /** Open to fights with other players. */
  duel = false;
  /** Strength in percent as the server counts it, while others are around. */
  shared: { hp: number } | null = null;
  private useDown = false;
  /** What is left of the last corrections; fades out so they are not seen as jumps. */
  private readonly slip = new Vector3();
  /** True while the character selection is on screen instead of the world. */
  private lobbyOn = true;
  private choice = 0;
  private mode: MoveMode = 'ground';
  private readonly position = new Vector3();
  private biome: BiomeName = 'valley';
  private biomeTimer = 0;
  private ready = false;
  private readonly cam = new FollowCamera();
  private readonly cmd: InputCommand = { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false };
  private readonly stepper = new FixedStepper(FIXED_DT, 8, () => this.tick());
  private readonly resolution: DynamicResolution;
  private readonly post: Post;
  private readonly mirror = new Mirror();
  private quality: QualityName;
  private playing = false;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private last = 0;
  private cpuMs = 0;
  private shownStamina = -1;

  /** Throws when WebGL 2 is unavailable. */
  constructor(
    canvas: HTMLCanvasElement,
    private readonly input: Input,
    private readonly staminaBar: HTMLElement,
    debugEl: HTMLElement,
    quality: QualityName,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Several passes make up one frame; the statistics should cover all of them.
    this.renderer.info.autoReset = false;
    prepareTextures(this.renderer);
    this.post = new Post(this.renderer);
    this.debug = new DebugOverlay(debugEl, this.renderer);
    this.quality = quality;
    this.resolution = new DynamicResolution(QUALITY[quality].targetFps);

    this.player = createPlayerState(...arrival('valley'), GROUND);
    this.prev = { ...this.player };
    this.cam.snap(this.player.x, this.player.y, this.player.z);
    this.env = new Environment(this.renderer);
    this.lobby = new Lobby();
    this.survival = new Survival(this.env, this.battle);
    this.env.scene.add(this.others.group, this.survival.group, this.wake.group);
    this.battle.pay = () => this.survival.alone ? this.survival.pay() : true;
    this.battle.onWater = (speed) => this.wake.plunge(this.player.x, this.player.z, speed);
    this.battle.onStroke = (side, speed) => this.wake.stroke(this.player.x, this.player.z, this.player.yaw, side, speed, this.player.mode === 'swim');
    this.battle.onShake = (power) => { if (!this.calm) this.cam.jolt = Math.max(this.cam.jolt, power); };
    this.battle.onAct = (index, hero) => {
      this.net.act(index);
      if (!this.lobbyOn) this.survival.fight(hero, index, this.player);
    };
    this.net.onState = (state, self) => {
      this.others.receive(state, self);
      const me = state.players.get(self);
      if (me) {
        if (this.shared && me.hp < this.shared.hp - 4) this.survival.onHurt();
        this.shared = { hp: me.hp };
        this.duel = me.duel;
      }
      this.env.sky.sync(state.clock + state.now / 1000);
    };
    this.net.onClosed = () => {
      this.others.clear();
      this.shared = null;
    };
    this.setQuality(quality);

    addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', () => {
      this.renderer.setAnimationLoop(document.hidden ? null : this.frame);
      this.last = 0;
    });
    this.renderer.setAnimationLoop(this.frame);
  }

  /** Loads collision. The scenery is generated meanwhile. */
  async load(): Promise<void> {
    const { Physics } = await import('@reincarnate/shared/physics');
    this.physics = this.cam.physics = await Physics.create();
    this.survival.attach(this.physics);
  }

  /**
   * Everything else, in the background and one step after another, so that nothing competes with
   * what the player is waiting for. Starts once the first hero stands in the lobby.
   */
  async loadRest(): Promise<void> {
    for (const step of [() => this.env.loadSurfaces(), () => this.env.loadFar()]) await step().catch((e: unknown) => console.warn('Background loading failed', e));
  }

  /** Loads a hero and shows it in the lobby. Resolves to false when another choice came first. */
  async choose(id: HeroId): Promise<boolean> {
    const turn = ++this.choice;
    const next = await Character.load(modelUrl(id), heroInfo(id).umbrella);
    if (turn !== this.choice) {
      next.dispose();
      return false;
    }
    const old = this.character;
    this.character = next;
    this.pickDetail(next);
    this.lobby.show(next);
    this.stageLights();
    void this.battle.take(id, next).catch((e: unknown) => console.warn('Could not load the moves', e));
    old?.dispose();
    return true;
  }

  /** The lights of a fight belong to whichever scene is on screen. */
  private stageLights(): void {
    this.battle.show.ground = this.lobbyOn ? null : heightAt;
    (this.lobbyOn ? this.lobby.stage : this.env.scene).add(this.battle.show.group);
  }

  /** Opens or closes the player for fights. With others around the server decides. */
  setDuel(on: boolean): void {
    if (this.net.status === 'online') this.net.duel(on);
    else this.duel = on;
  }

  /** Attack, great move or gesture. */
  act(wish: Wish): void {
    if (!this.playing || this.lobbyOn) return;
    // With the hammer out, the same buttons place and turn.
    if (this.survival.plan) {
      if (wish === 'attack') this.survival.place();
      else if (wish === 'skill') this.survival.turn();
      return;
    }
    this.survival.drop();
    this.battle.ask(wish);
  }

  /** Touches the hero in the lobby at a point of the screen (-1..1). */
  touch(x: number, y: number): boolean {
    return this.lobbyOn && this.character !== null && this.battle.touch(this.character, this.lobby.view, x, y);
  }

  private pickDetail(c: Character): void {
    c.setDetail(QUALITY[this.quality].liteHero && !this.lobbyOn ? 'lite' : 'full');
  }

  get graphics(): WebGLRenderer { return this.renderer; }

  get canEnter(): boolean {
    return this.character !== null && this.physics !== null && this.env.readyAt(this.player.x, this.player.z);
  }

  /** Swaps between the character selection and the world. Call while the screen is covered. */
  setLobby(on: boolean): void {
    this.lobbyOn = on;
    const hero = this.character;
    if (!hero) return;
    this.pickDetail(hero);
    this.battle.halt();
    this.stageLights();
    if (on) {
      this.env.scene.remove(hero.root);
      this.lobby.show(hero);
    } else {
      this.lobby.release();
      this.env.scene.add(hero.root);
      this.cam.snap(this.player.x, this.player.y, this.player.z);
      this.cam.intro = 1;
    }
  }

  setQuality(name: QualityName): void {
    this.quality = name;
    const q = QUALITY[name];
    this.resolution.reset(q.targetFps);
    if (this.character) this.pickDetail(this.character);
    this.env.applyQuality(q);
    this.others.applyQuality(q);
    this.survival.applyRich(q.materials !== 'matte');
    this.survival.folk.shadows = this.survival.foes.shadows = q.shadowSize > 0;
    this.wake.plenty = q.mirrorInterval > 1 ? 0.55 : 1;
    this.battle.show.plenty = q.mirrorInterval > 1 ? 0.55 : 1;
    this.post.samples = q.postSamples;
    this.post.occlusion = q.occlusion;
    this.mirror.scale = q.mirror;
    this.mirror.interval = q.mirrorInterval;
    this.resize();
  }

  setPlaying(on: boolean): void {
    this.playing = on;
    this.resize();
    this.input.setEnabled(on);
    this.stepper.reset();
    Object.assign(this.prev, this.player);
  }

  /** Moves the player to a clear spot near a biome's viewpoint. The server does the same and has the last word. */
  travel(name: BiomeName): void {
    Object.assign(this.player, createPlayerState(...arrival(name), GROUND));
    this.net.travel(name);
    Object.assign(this.prev, this.player);
    const view = VIEWS[name];
    if (view !== undefined) {
      // The pond view looks slightly up, so the cliffs fill the sky.
      this.cam.face(view, name === 'valley' ? -0.05 : undefined);
      this.player.yaw = this.prev.yaw = view + Math.PI;
      // Opens on a high view that glides down behind the character.
      this.cam.intro = 1;
    }
    this.cam.snap(this.player.x, this.player.y, this.player.z);
    this.enterBiome(name);
  }

  /** Puts the player where an earlier visit ended. */
  place(x: number, z: number, yaw: number): void {
    Object.assign(this.player, createPlayerState(x, z, this.physics ?? GROUND), { yaw });
    const floor = this.survival.floorAt(x, z);
    if (floor !== null) this.player.y = floor + 0.03;
    Object.assign(this.prev, this.player);
    this.ready = false;
    // The camera looks the way the character does.
    this.cam.face(yaw - Math.PI);
    this.cam.snap(this.player.x, this.player.y, this.player.z);
  }

  /** Where the player is now, for the next visit. */
  get biomeHere(): BiomeName { return dominantBiome(this.player.x, this.player.z); }

  private enterBiome(name: BiomeName): void {
    if (name === this.biome) return;
    this.biome = name;
    this.onBiome(name);
  }

  private readonly resize = () => {
    const q = QUALITY[this.quality];
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    // Under load only the 3D image shrinks; the last pass still fills a sharp canvas.
    const direct = q.postSamples === 0;
    const ratio = Math.min(devicePixelRatio || 1, q.pixelRatio);
    this.post.scale = direct ? 1 : Math.min(1, (q.pixelRatio * q.sceneScale) / ratio) * this.resolution.scale;
    this.renderer.setPixelRatio(ratio * (direct ? this.resolution.scale : 1));
    this.renderer.setSize(w, h, false);
    this.cam.resize(w, h, q.viewDistance, !this.playing);
    this.lobby.resize(w, h);
    this.wake.resize(w * ratio, h * ratio);
  };

  /** Paving lies a little above the ground the physics knows. */
  private lift = 0;

  /** What the feet stand on, by ear. */
  private ground(p: PlayerState): Ground {
    if (p.y < WATER_Y - 0.06) return 'wade';
    const brook = waterNear(p.x, p.z, 4);
    if (brook.edge < 0 && p.y < brook.level - 0.1) return 'wade';
    if (this.survival.floorAt(p.x, p.z) !== null || Math.max(Math.abs(p.x - PAVILION.x), Math.abs(p.z - PAVILION.z)) < PAVILION.half) return 'wood';
    for (const { a, b, hw } of FOOTBRIDGES) {
      const [ux, uz] = [b[0] - a[0], b[1] - a[1]];
      const t = ((p.x - a[0]) * ux + (p.z - a[1]) * uz) / (ux * ux + uz * uz);
      if (t > 0 && t < 1 && Math.hypot(p.x - a[0] - ux * t, p.z - a[1] - uz * t) < hw + 0.1) return 'wood';
    }
    if (this.lift > 0.015 || p.y > heightAt(p.x, p.z) + 0.35) return 'stone';
    const b = biomeAt(p.x, p.z, this.around);
    if (b.ice > 0.5 || snowAt(p.x, p.y, p.z) > 0.5) return 'snow';
    if (b.demon > 0.3) return 'stone';
    if ((b.desert > 0.5 && oasisDistance(p.x, p.z) > 14) || (p.y < WATER_Y + 2.4 && shoreAt(p.x, p.z).inland < 40)) return 'sand';
    return roadDistance(SAKURA.x - p.x, SAKURA.z - p.z) < 1.6 || p.y < WATER_Y + 0.5 ? 'dirt' : 'grass';
  }
  private readonly around = newBiome();
  private mood = 0;
  private chill = 0;
  private moodIn = 0;

  /** The player's own name above their head; red while they may be fought. */
  name = '';
  private sign(x: number, y: number, z: number): void {
    const key = `${this.duel}${this.name}`;
    if (key !== this.plateKey) {
      this.plateKey = key;
      if (this.plate) dropLabel(this.plate);
      this.plate = this.name ? nameplate(this.name, this.duel) : null;
      if (this.plate) this.env.scene.add(this.plate);
    }
    if (!this.plate) return;
    this.plate.visible = this.playing;
    hang(this.plate, x, this.player.mode === 'sit' ? y - 0.5 : y, z, this.cam.camera.position.distanceTo(this.position));
  }

  private tick(): void {
    if (!this.physics) return;
    this.reconcile(this.physics);
    Object.assign(this.prev, this.player);
    this.input.read(this.cmd);
    this.cmd.viewYaw = this.cam.yaw;
    const press = this.cmd.use === true && !this.useDown;
    this.useDown = this.cmd.use === true;
    if (press && this.use === null && this.survival.use()) this.cmd.use = false;
    if ((this.use === 'goIn' || this.use === 'goOut') && !this.knocking && this.cmd.use) {
      this.cmd.use = false;
      if (press) this.onDoor();
    }
    this.survival.steer(this.cmd, this.player);
    this.battle.steer(this.cmd, this.player);
    this.net.prepare(this.cmd);
    if (this.knocking) Object.assign(this.cmd, { moveX: 0, moveY: 0, jump: false, use: true });
    if (this.knocking) this.player.useHeld = false;
    this.knocking = false;
    stepPlayer(this.player, this.cmd, this.physics, FIXED_DT);
    this.net.sent(this.cmd, this.player);
    // Through a door: no journey in between.
    if (Math.abs(this.player.y - this.prev.y) > 50) {
      Object.assign(this.prev, this.player);
      this.cam.face(this.player.yaw - Math.PI);
      this.cam.snap(this.player.x, this.player.y, this.player.z);
    }
  }

  /** Goes through the door the player stands at. */
  knock(): void { this.knocking = true; }

  /** Lets the server's answer overrule the prediction, without a visible jump when the difference is small. */
  private reconcile(physics: Physics): void {
    const { x, y, z } = this.player;
    const result = this.net.reconcile(this.player, physics);
    if (!result) return;
    this.slip.x += x - this.player.x;
    this.slip.y += y - this.player.y;
    this.slip.z += z - this.player.z;
    if (this.slip.length() < 3) return;
    this.slip.set(0, 0, 0);
    this.cam.snap(this.player.x, this.player.y, this.player.z);
  }

  private readonly frame = (now: number) => {
    const t0 = performance.now();
    if (this.last === 0) {
      this.last = now;
      this.resolution.clearSamples();
      return;
    }
    const dt = (now - this.last) / 1000;
    this.last = now;
    const visualDt = Math.min(dt, 0.1);

    // The shared world does not wait for a menu: the body goes on, only the controls are let go.
    const live = this.playing || (!this.lobbyOn && this.net.status !== 'solo');
    const a = live ? this.stepper.advance(dt) : 1;
    const { player: p, prev, slip } = this;
    slip.multiplyScalar(1 - damp(9, visualDt));
    const x = lerp(prev.x, p.x, a) + slip.x;
    const y = lerp(prev.y, p.y, a) + slip.y;
    const z = lerp(prev.z, p.z, a) + slip.z;
    // Slow orbit behind the title and pause screens.
    if (!this.playing && !this.lobbyOn) this.input.lookX = -0.04 * visualDt;

    if (!live) this.physics?.ensure(x, z);
    this.lift = lerp(this.lift, p.mode === 'ground' ? walkLift(x, y, z) : 0, damp(16, visualDt));
    const { battle } = this;
    const own = battle.pace(visualDt, live && !this.lobbyOn ? p : null);
    battle.show.before(visualDt, this.lobbyOn ? this.lobby.view : this.cam.camera);
    this.survival.setActive(this.net.status !== 'online' && this.net.status !== 'lost');
    if (this.lobbyOn) this.lobby.pose(visualDt, own);
    else {
      this.survival.update(visualDt, p, this.character, this.cam.camera, this.playing);
      this.survival.glow(this.cam.camera);
      this.character?.update(p, x, y + this.lift, z, lerpAngle(prev.yaw, p.yaw, a), own, live);
      if (live) battle.listen(p, visualDt, this.ground(p));
      if (y > WATER_Y - 1.7) this.wake.update(live ? visualDt : 0, p, x, y, z, 1.7);
      this.sign(x, y + this.lift, z);
    }
    battle.update(own);
    this.cam.update(this.input, x, p.mode === 'sit' ? y - 0.5 : y, z, visualDt);
    if (!this.lobbyOn) this.others.update(this.cam.camera, visualDt);
    battle.show.after();
    if ((this.moodIn -= visualDt) < 0) {
      this.moodIn = 0.5;
      const land = biomeAt(x, z, this.around);
      [this.mood, this.chill] = [land.demon, land.ice];
    }
    this.env.sky.gloom = lerp(this.env.sky.gloom, this.mood, damp(0.6, visualDt));
    this.env.sky.frost = lerp(this.env.sky.frost, this.chill, damp(0.6, visualDt));
    this.env.sky.edge = smoothstep(130, 8, Math.min(x - WORLD.west, WORLD.east - x, z - WORLD.north, WORLD.south - z));
    this.env.update(visualDt, this.position.set(x, y, z), this.cam.camera);
    if (!this.ready && this.canEnter) {
      this.ready = true;
      this.onReady();
    }
    this.biomeTimer += dt;
    if (this.playing && this.biomeTimer > 1) {
      this.biomeTimer = 0;
      this.enterBiome(dominantBiome(x, z));
    }
    if (p.mode !== this.mode) {
      this.mode = p.mode;
      this.onMode(p.mode);
    }
    const seats = this.physics?.seats ?? [];
    if (this.character) this.character.seats = seats;
    const { seat, door } = p.mode === 'sit' ? { seat: seatNear(p.x, p.y, p.z, seats) } : p.mode === 'ground' ? handyNear(p.x, p.y, p.z, seats) : {};
    const use: Use | null = p.mode === 'sit' ? (p.ny > 0 ? null : seat?.tea === false ? 'stand' : 'drink') : p.mode === 'swim' && heightAt(p.x, p.z) < WATER_Y - 2.2 ? 'dive' : p.mode !== 'ground' || this.survival.bed ? null : seat ? 'sit' : door ? (indoors(p.y) ? 'goOut' : 'goIn') : null;
    if (use !== this.use) this.onUse(this.use = use);
    if (this.resolution.update(dt)) this.resize();
    this.renderer.info.reset();
    // The lobby is a room of its own; the world's baked light does not belong there.
    G.uBakedAt.value.z = this.lobbyOn ? 0 : 1;
    if (this.lobbyOn) this.lobby.render(this.renderer);
    else {
      const lite = QUALITY[this.quality].mirrorInterval > 1;
      const hidden = this.env.unreflected(lite);
      this.mirror.update(this.renderer, this.env.scene, this.cam.camera, this.env.nearWater,
        lite && this.character ? [...hidden, this.character.root, this.others.group, this.survival.group] : hidden, this.post.scale);
      this.post.render(this.env.scene, this.cam.camera);
    }

    this.onFrame();
    const stamina = Math.round((p.stamina / PLAYER.maxStamina) * 200) / 200;
    if (stamina !== this.shownStamina) {
      this.shownStamina = stamina;
      this.staminaBar.style.transform = `scaleX(${stamina})`;
      this.staminaBar.parentElement!.classList.toggle('exhausted', p.exhausted);
      this.staminaBar.parentElement!.classList.toggle('full', stamina === 1);
    }
    this.cpuMs = lerp(this.cpuMs, performance.now() - t0, 0.1);
    this.debug.update(dt, this.cpuMs, this.post.scale * (this.post.samples ? 1 : this.resolution.scale), x, y, z);
  };
}
