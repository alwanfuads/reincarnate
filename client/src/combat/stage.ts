import { createPlayerState, damp, type HeroId, type MoveId } from '@reincarnate/shared';
import {
  ACESFilmicToneMapping, CircleGeometry, DirectionalLight, HemisphereLight, MathUtils, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial,
  ShadowMaterial, Timer, Vector3, WebGLRenderer,
} from 'three';
import { prepareTextures } from '../core/ktx2';
import { Character } from '../world/character';
import { COMBO } from './moves';
import { Fighter, PALETTE } from './fighter';
import type { Cue, Sound } from './sound';
import { Spectacle } from './spectacle';
import { Manners, touched } from './touch';

const STILL = createPlayerState(0, 0, { heightAt: () => 0, waterLevel: -100 });

/** A hero on a stage of their own: turn them around, let them fight, touch them. Used by the website. */
export class Stage {
  onSay: (cue: Cue) => void = () => {};
  onMove: (move: MoveId | null) => void = () => {};
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(27, 1, 0.1, 60);
  private readonly show = new Spectacle();
  private readonly timer = new Timer();
  private readonly manners = new Manners();
  private readonly cast = new Map<HeroId, Promise<{ body: Character; fighter: Fighter }>>();
  private readonly floor: ShaderMaterial;
  private body: Character | null = null;
  private fighter: Fighter | null = null;
  private hero: HeroId = 'swordswoman';
  private spin = 0;
  private turn = 0;
  private yaw = -2.4;
  private jolt = 0;
  private chain = false;
  private height = 0.95;
  private aspect = 1;
  private shown: MoveId | null = null;
  private running = false;
  private readonly hips = new Vector3();

  /** Throws when WebGL 2 is missing. `base` is the folder with `models/`, `moves/` and `voice/`. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly base: string, private readonly sound: Sound, lite: boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, lite ? 1.5 : 2));
    prepareTextures(this.renderer);
    this.show.plenty = lite ? 0.6 : 1;

    const key = new DirectionalLight('#fff0d8', 3);
    key.position.set(-2.6, 4.4, 3.8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 3, bottom: -1.5, near: 1, far: 14 });
    const rim = new DirectionalLight('#a9c6ff', 3.4);
    rim.position.set(2.4, 2.8, -3.6);
    this.scene.add(key, rim, new HemisphereLight('#c9d8f0', '#3a3650', 1.9), this.show.group);

    this.floor = new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTint: { value: PALETTE.swordswoman.main.clone() }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uTint; uniform float uTime; varying vec2 vP;
        float line(float r, float at, float w) { return smoothstep(w, 0.0, abs(r - at)); }
        void main() {
          float r = length(vP);
          float a = atan(vP.y, vP.x);
          float dash = smoothstep(0.1, 0.2, abs(fract(a * 24.0 / 6.28318 + uTime * 0.15) - 0.5));
          float rings = line(r, 1.5, 0.012) + line(r, 1.58, 0.03) * dash * 0.6 + line(r, 1.0, 0.006) * 0.5;
          float pool = smoothstep(1.9, 0.0, r);
          gl_FragColor = vec4(mix(uTint, vec3(1.0, 0.95, 0.9), rings * 0.4), pool * 0.2 + rings * 0.42);
        }`,
    });
    const disc = new Mesh(new CircleGeometry(2, 48), this.floor);
    const shade = new Mesh(new PlaneGeometry(6, 6), new ShadowMaterial({ opacity: 0.42, fog: false }));
    // The world's atmosphere is part of every built-in material; this one does without.
    shade.material.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', '').replace('#include <fog_pars_vertex>', '');
      s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', '').replace('#include <fog_pars_fragment>', '');
    };
    shade.receiveShadow = true;
    for (const m of [disc, shade]) m.rotation.x = -Math.PI / 2;
    disc.position.y = -0.004;
    shade.position.y = -0.002;
    this.scene.add(disc, shade);
    this.resize();
  }

  /** Brings a hero on stage; resolves once they stand there. */
  async cue(hero: HeroId): Promise<void> {
    this.hero = hero;
    let part = this.cast.get(hero);
    if (!part) {
      part = Character.load(`${this.base}models/${hero}.glb`, '#333').then(async (body) => {
        const fighter = await Fighter.load(this.base, hero, body, this.show, this.sound);
        fighter.onShake = (p) => { this.jolt = Math.max(this.jolt, p); };
        fighter.onSay = (cue) => this.onSay(cue);
        return { body, fighter };
      });
      this.cast.set(hero, part);
      part.catch(() => this.cast.delete(hero));
    }
    const { body, fighter } = await part;
    if (this.hero !== hero || this.body === body) return;
    this.body?.root.removeFromParent();
    this.fighter?.stop();
    this.body = body;
    this.fighter = fighter;
    (this.floor.uniforms.uTint!.value as typeof PALETTE.archer.main).copy(PALETTE[hero].main);
    this.scene.add(body.root);
    this.yaw = -2.4;
    this.spin = this.turn = 0;
  }

  /** Plays a move; `combo` carries the first blow on through the whole chain. */
  play(id: MoveId, combo = false): void {
    const f = this.fighter;
    if (!f) return;
    this.chain = combo;
    f.play(id);
    this.turn = Math.round(this.turn / (Math.PI * 2)) * Math.PI * 2;
  }

  /** Answers a touch at a place on the canvas, in CSS pixels. */
  touch(x: number, y: number): boolean {
    const f = this.fighter;
    if (!f || !this.body || (f.busy && f.move && !['happy', 'startled', 'giggle', 'cheer', 'proud', 'wave'].includes(f.move))) return false;
    const r = this.canvas.getBoundingClientRect();
    const zone = touched(this.body.root, this.camera, ((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2, this.aspect);
    if (!zone) return false;
    const { move, say } = this.manners.answer(zone, performance.now());
    this.chain = false;
    f.play(move, true);
    f.say(say);
    return true;
  }

  drag(dx: number): void { this.turn += dx * 0.011; }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  run(on: boolean): void {
    if (on === this.running) return;
    this.running = on;
    this.timer.reset();
    this.renderer.setAnimationLoop(on ? (t) => this.frame(t) : null);
  }

  private frame(now: number): void {
    this.timer.update(now);
    this.step(Math.min(this.timer.getDelta(), 0.05));
  }

  step(dt: number): void {
    const { body, fighter: f } = this;
    this.floor.uniforms.uTime!.value += dt;
    this.spin = MathUtils.lerp(this.spin, this.turn, damp(9, dt));
    this.yaw = MathUtils.lerp(this.yaw, 0, damp(3.4, dt));
    this.show.before(dt, this.camera);
    if (body && f) {
      const own = f.pace(dt);
      body.update(STILL, 0, 0, 0, this.yaw + this.spin, own, false);
      f.update(own);
      const next = this.chain && f.move && !f.busy ? COMBO[f.move] : undefined;
      if (next) f.play(next);
      body.root.getObjectByName('hips')!.getWorldPosition(this.hips);
      if (f.move !== this.shown) this.onMove(this.shown = f.move);
    }
    this.show.after();
    // The camera goes along with great leaps, and steps back for great moves.
    const far = (this.aspect < 0.8 ? 5.4 : 4.9) * (f?.move === 'skill' ? 1.45 : f?.move && /strike|leap/.test(f.move) ? 1.25 : f?.move ? 1.06 : 1);
    this.height = MathUtils.lerp(this.height, Math.max(0.93, 0.93 + (this.hips.y - 1) * 0.55), damp(7, dt));
    this.camera.position.z = MathUtils.lerp(this.camera.position.z || far, far, damp(4, dt));
    this.jolt *= Math.exp(-dt * 9);
    const t = this.floor.uniforms.uTime!.value as number;
    this.camera.position.x = Math.sin(t * 61) * this.jolt * 0.05;
    this.camera.position.y = this.height + 0.22 + Math.sin(t * 73) * this.jolt * 0.05;
    this.camera.lookAt(0, this.height, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
