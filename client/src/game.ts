import {
  FIXED_DT, PLAYER, SAKURA, WATER_Y, createPlayerState, dominantBiome, heightAt, isClear, lerp, lerpAngle, slopeAt, stepPlayer,
  type BiomeName, type InputCommand, type MoveMode, type PlayerState,
} from '@reincarnate/shared';
import type { Physics } from '@reincarnate/shared/physics';
import { ACESFilmicToneMapping, PCFShadowMap, Vector3, WebGLRenderer } from 'three';
import { FollowCamera } from './core/follow-camera';
import { FixedStepper } from './core/loop';
import { Mirror, Post } from './core/post';
import { DynamicResolution, QUALITY, type QualityName } from './core/quality';
import type { Input } from './input/input';
import { DebugOverlay } from './ui/debug-overlay';
import { heroInfo, type HeroId } from './heroes';
import { Character } from './world/character';
import { Environment } from './world/environment';
import { Lobby } from './world/lobby';

export const PLACES: Record<BiomeName, readonly [x: number, z: number]> = {
  valley: [0, 0], sakura: [SAKURA.x, SAKURA.z - 89], river: [SAKURA.x + 48, SAKURA.z - 441], snow: [-20, -640], bamboo: [660, 20], lake: [40, 500], desert: [-660, 30],
};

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
  private physics: Physics | null = null;
  private character: Character | null = null;
  readonly lobby: Lobby;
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
    this.post = new Post(this.renderer);
    this.debug = new DebugOverlay(debugEl, this.renderer);
    this.quality = quality;
    this.resolution = new DynamicResolution(QUALITY[quality].targetFps);

    this.player = createPlayerState(0, 0, GROUND);
    this.prev = { ...this.player };
    this.cam.snap(this.player.x, this.player.y, this.player.z);
    this.env = new Environment(this.renderer);
    this.lobby = new Lobby();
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
  }

  /** Loads a hero and shows it in the lobby. Resolves to false when another choice came first. */
  async choose(id: HeroId): Promise<boolean> {
    const turn = ++this.choice;
    const next = await Character.load(`${import.meta.env.BASE_URL}models/${id}.glb`, heroInfo(id).umbrella);
    if (turn !== this.choice) {
      next.dispose();
      return false;
    }
    const old = this.character;
    this.character = next;
    next.setLite(QUALITY[this.quality].liteHero && !this.lobbyOn);
    this.lobby.show(next);
    old?.dispose();
    return true;
  }

  get canEnter(): boolean {
    return this.character !== null && this.physics !== null && this.env.readyAt(this.player.x, this.player.z);
  }

  /** Swaps between the character selection and the world. Call while the screen is covered. */
  setLobby(on: boolean): void {
    this.lobbyOn = on;
    const hero = this.character;
    if (!hero) return;
    hero.setLite(QUALITY[this.quality].liteHero && !on);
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
    this.character?.setLite(q.liteHero && !this.lobbyOn);
    this.env.applyQuality(q);
    this.post.samples = q.postSamples;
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

  /** Moves the player to a clear spot near a biome's viewpoint. */
  travel(name: BiomeName): void {
    const built = name === 'sakura' || name === 'river';
    const [x, z] = built ? PLACES[name] : this.clearSpot(...PLACES[name]);
    Object.assign(this.player, createPlayerState(x, z, GROUND));
    Object.assign(this.prev, this.player);
    // Arrive facing the castle; the village lies on the way there.
    if (built) {
      this.cam.yaw = Math.PI;
      this.player.yaw = this.prev.yaw = 0;
      // Opens on a high view that glides down behind the character.
      this.cam.intro = 1;
    }
    this.cam.snap(this.player.x, this.player.y, this.player.z);
    this.enterBiome(name);
  }

  /** Flattest dry, unobstructed point near the target, so nobody lands on a cliff or in a trunk. */
  private clearSpot(x: number, z: number): [number, number] {
    let best: [number, number] = [x, z];
    let bestSlope = Infinity;
    for (let i = 0; i < 90; i++) {
      const px = x + Math.cos(i * 2.4) * i * 0.7;
      const pz = z + Math.sin(i * 2.4) * i * 0.7;
      if (heightAt(px, pz) < WATER_Y + 0.6 || !isClear(px, pz, 2.5)) continue;
      const slope = slopeAt(px, pz, 3) + i * 0.002;
      if (slope < bestSlope) {
        bestSlope = slope;
        best = [px, pz];
      }
    }
    return best;
  }

  private enterBiome(name: BiomeName): void {
    if (name === this.biome) return;
    this.biome = name;
    this.onBiome(name);
  }

  private readonly resize = () => {
    const q = QUALITY[this.quality];
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.pixelRatio) * this.resolution.scale);
    this.renderer.setSize(w, h, false);
    this.cam.resize(w, h, q.viewDistance, !this.playing);
    this.lobby.resize(w, h);
  };

  private tick(): void {
    if (!this.physics) return;
    Object.assign(this.prev, this.player);
    this.input.read(this.cmd);
    this.cmd.viewYaw = this.cam.yaw;
    stepPlayer(this.player, this.cmd, this.physics, FIXED_DT);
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

    const a = this.playing ? this.stepper.advance(dt) : 1;
    const { player: p, prev } = this;
    const x = lerp(prev.x, p.x, a);
    const y = lerp(prev.y, p.y, a);
    const z = lerp(prev.z, p.z, a);
    // Slow orbit behind the title and pause screens.
    if (!this.playing && !this.lobbyOn) this.input.lookX = -0.04 * visualDt;

    if (!this.playing) this.physics?.ensure(x, z);
    if (!this.lobbyOn) this.character?.update(p, x, y, z, lerpAngle(prev.yaw, p.yaw, a), visualDt, this.playing);
    this.cam.update(this.input, x, y, z, visualDt);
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
    if (this.resolution.update(dt)) this.resize();
    this.renderer.info.reset();
    if (this.lobbyOn) this.lobby.render(this.renderer, visualDt);
    else {
      const lite = QUALITY[this.quality].mirrorInterval > 1;
      const hidden = this.env.unreflected(lite);
      this.mirror.update(this.renderer, this.env.scene, this.cam.camera, this.env.nearWater,
        lite && this.character ? [...hidden, this.character.root] : hidden);
      this.post.render(this.env.scene, this.cam.camera);
    }

    const stamina = Math.round((p.stamina / PLAYER.maxStamina) * 200) / 200;
    if (stamina !== this.shownStamina) {
      this.shownStamina = stamina;
      this.staminaBar.style.transform = `scaleX(${stamina})`;
      this.staminaBar.parentElement!.classList.toggle('exhausted', p.exhausted);
      this.staminaBar.parentElement!.classList.toggle('full', stamina === 1);
    }
    this.cpuMs = lerp(this.cpuMs, performance.now() - t0, 0.1);
    this.debug.update(dt, this.cpuMs, this.resolution.scale, x, y, z);
  };
}
