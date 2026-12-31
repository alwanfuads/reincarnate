import {
  FIXED_DT, PLAYER, World, createPlayerState, dominantBiome, lerp, lerpAngle, slopeAt, stepPlayer,
  type BiomeName, type InputCommand, type PlayerState,
} from '@reincarnate/shared';
import { ACESFilmicToneMapping, PCFShadowMap, Vector3, WebGLRenderer } from 'three';
import { FollowCamera } from './core/follow-camera';
import { FixedStepper } from './core/loop';
import { DynamicResolution, QUALITY, type QualityName } from './core/quality';
import type { Input } from './input/input';
import { DebugOverlay } from './ui/debug-overlay';
import { Avatar } from './world/avatar';
import { Environment } from './world/environment';

export const PLACES: Record<BiomeName, readonly [x: number, z: number]> = {
  valley: [0, 0], snow: [-20, -640], bamboo: [660, 20], lake: [40, 500], desert: [-660, 30],
};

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
  private readonly world = new World();
  private readonly position = new Vector3();
  private biome: BiomeName = 'valley';
  private biomeTimer = 0;
  private ready = false;
  private readonly avatar = new Avatar();
  private readonly cam = new FollowCamera(this.world);
  private readonly cmd: InputCommand = { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false };
  private readonly stepper = new FixedStepper(FIXED_DT, 8, () => this.tick());
  private readonly resolution: DynamicResolution;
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
    this.debug = new DebugOverlay(debugEl, this.renderer);
    this.quality = quality;
    this.resolution = new DynamicResolution(QUALITY[quality].targetFps);

    this.player = createPlayerState(0, 0, this.world);
    this.prev = { ...this.player };
    this.cam.snap(this.player.x, this.player.y, this.player.z);
    this.env = new Environment(this.renderer);
    this.env.scene.add(this.avatar.root);
    this.setQuality(quality);

    addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', () => {
      this.renderer.setAnimationLoop(document.hidden ? null : this.frame);
      this.last = 0;
    });
    this.renderer.setAnimationLoop(this.frame);
  }

  setQuality(name: QualityName): void {
    this.quality = name;
    const q = QUALITY[name];
    this.resolution.reset(q.targetFps);
    this.env.applyQuality(q);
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
    const [x, z] = this.clearSpot(...PLACES[name]);
    Object.assign(this.player, createPlayerState(x, z, this.world));
    Object.assign(this.prev, this.player);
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
      if (this.world.heightAt(px, pz) < this.world.waterLevel + 0.6) continue;
      if (this.world.obstaclesNear(px, pz).some((o) => Math.hypot(o.x - px, o.z - pz) < o.radius + 2.5)) continue;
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
  };

  private tick(): void {
    Object.assign(this.prev, this.player);
    this.input.read(this.cmd);
    this.cmd.viewYaw = this.cam.yaw;
    stepPlayer(this.player, this.cmd, this.world, FIXED_DT);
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
    if (!this.playing) this.input.lookX = -0.04 * visualDt;

    this.avatar.root.position.set(x, y, z);
    this.avatar.root.rotation.y = lerpAngle(prev.yaw, p.yaw, a);
    this.avatar.update(this.playing ? Math.hypot(p.vx, p.vz) : 0, p.grounded, now / 1000, visualDt);
    this.cam.update(this.input, x, y, z, visualDt);
    this.env.update(visualDt, this.position.set(x, y, z), this.cam.camera);
    if (!this.ready && this.env.readyAt(x, z)) {
      this.ready = true;
      this.onReady();
    }
    this.biomeTimer += dt;
    if (this.playing && this.biomeTimer > 1) {
      this.biomeTimer = 0;
      this.enterBiome(dominantBiome(x, z));
    }
    if (this.resolution.update(dt)) this.resize();
    this.renderer.render(this.env.scene, this.cam.camera);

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
