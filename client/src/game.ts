import {
  FIXED_DT, PLAYER, createObstacles, createPlayerState, heightAt, lerp, lerpAngle, stepPlayer,
  type InputCommand, type MovementWorld, type PlayerState,
} from '@reincarnate/shared';
import { ACESFilmicToneMapping, PCFShadowMap, WebGLRenderer } from 'three';
import { FollowCamera } from './core/follow-camera';
import { FixedStepper } from './core/loop';
import { DynamicResolution, QUALITY, type QualityName } from './core/quality';
import type { Input } from './input/input';
import { DebugOverlay } from './ui/debug-overlay';
import { Avatar } from './world/avatar';
import { ValleyScene } from './world/scene';

export class Game {
  readonly debug: DebugOverlay;
  readonly player: PlayerState;
  private readonly prev: PlayerState;
  private readonly renderer: WebGLRenderer;
  private readonly world: MovementWorld = { heightAt, obstacles: createObstacles() };
  private readonly valley = new ValleyScene(this.world);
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
    this.valley.scene.add(this.avatar.root);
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
    this.valley.applyQuality(q);
    this.resize();
  }

  setPlaying(on: boolean): void {
    this.playing = on;
    this.resize();
    this.input.setEnabled(on);
    this.stepper.reset();
    Object.assign(this.prev, this.player);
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
    this.valley.follow(x, y, z, this.cam.camera.position);
    if (this.resolution.update(dt)) this.resize();
    this.renderer.render(this.valley.scene, this.cam.camera);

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
