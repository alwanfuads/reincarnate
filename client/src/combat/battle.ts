import { MOVE_IDS, PLAYER, type HeroId, type InputCommand, type MoveId, type PlayerState } from '@reincarnate/shared';
import { Vector3, type PerspectiveCamera } from 'three';
import type { Character } from '../world/character';
import { Fighter } from './fighter';
import { COMBO, SKILL_REST } from './moves';
import { Sound, type Cue } from './sound';
import { Spectacle } from './spectacle';
import { Manners, touched } from './touch';

/** What lies under the feet; `wade` is shallow water. */
export type Ground = 'grass' | 'dirt' | 'stone' | 'wood' | 'snow' | 'sand' | 'wade';
/** What the player asks for; `attack` becomes the right blow for the moment. */
export type Wish = 'attack' | MoveId;
/** A press this long before a move ends still counts. */
const EARLY = 0.45;
/** A chain of blows breaks after this pause. */
const CHAIN = 0.9;

/** The player's own fights, and every sound of their way through the world. */
export class Battle {
  readonly sound = new Sound(import.meta.env.BASE_URL);
  readonly show = new Spectacle();
  /** The player made a move that others should see. */
  onAct: (index: number, hero: HeroId) => void = () => {};
  onSay: (cue: Cue) => void = () => {};
  onShake: (power: number) => void = () => {};
  /** The player broke the surface of the water at this speed, or went through it with an arm or a foot. */
  onWater: (speed: number) => void = () => {};
  onStroke: (side: number, speed: number) => void = () => {};
  /** Pays for the great move; false when there is not enough strength. */
  pay: () => boolean = () => true;
  onSkill: () => void = () => {};
  /** Seconds until the great move is ready again. */
  rest = 0;
  private fighter: Fighter | null = null;
  private wish: Wish | null = null;
  private wishAge = 0;
  private last: MoveId | null = null;
  private since = 9;
  private turn = 0;
  private readonly manners = new Manners();
  private mode: PlayerState['mode'] = 'ground';
  private walked = 0;
  private foot = 1;
  private fell = 0;

  /** Takes over a hero. Until the clips are in, they simply do not fight. */
  async take(hero: HeroId, body: Character): Promise<void> {
    const turn = ++this.turn;
    this.fighter = null;
    const f = await Fighter.load(import.meta.env.BASE_URL, hero, body, this.show, this.sound);
    if (turn !== this.turn) return;
    f.onShake = (p) => this.onShake(p);
    f.onSay = (c) => this.onSay(c);
    this.fighter = f;
  }

  ask(wish: Wish): void {
    this.wish = wish;
    this.wishAge = 0;
  }

  /** Before a command is simulated: fighters stand firm, and walking on ends what is nearly over. */
  steer(cmd: InputCommand, p: PlayerState): void {
    const f = this.fighter;
    if (!f?.move) return;
    if (p.mode !== 'ground') {
      if (p.mode !== 'air' || p.airTime > 0.25) f.stop();
      return;
    }
    const moving = Math.hypot(cmd.moveX, cmd.moveY) > 0.15;
    if (!f.busy) {
      if (moving || cmd.jump || cmd.use) f.stop();
      return;
    }
    cmd.moveX = cmd.moveY = 0;
    cmd.sprint = cmd.jump = cmd.use = false;
    if (f.lunging) {
      cmd.viewYaw = p.yaw - Math.PI;
      cmd.moveY = 1;
    }
  }

  /** Begins the move the player asked for, once the last one leaves room. */
  private begin(p: PlayerState): void {
    const f = this.fighter;
    if (!this.wish || !f || p.mode !== 'ground' || f.busy) return;
    let id: MoveId;
    if (this.wish === 'attack') {
      const running = Math.hypot(p.vx, p.vz) > PLAYER.walkSpeed * 1.15;
      const chained = this.last && this.since < CHAIN ? COMBO[this.last] : undefined;
      id = chained ?? (running ? 'leap' : 'strike1');
    } else id = this.wish;
    this.wish = null;
    if (id === 'skill') {
      if (this.rest > 0 || !this.pay()) return;
      this.onSkill();
      this.rest = SKILL_REST;
    }
    this.last = id;
    f.play(id);
    this.onAct(MOVE_IDS.indexOf(id), f.hero);
  }

  /** The body's own time for this frame. Call before the character is posed. */
  pace(dt: number, p: PlayerState | null): number {
    this.rest = Math.max(0, this.rest - dt);
    this.wishAge += dt;
    if (this.wishAge > EARLY) this.wish = null;
    this.since = this.fighter?.busy ? 0 : this.since + dt;
    if (p) this.begin(p);
    return this.fighter?.pace(dt) ?? dt;
  }

  /** Call after the character has been posed. */
  update(dt: number): void { this.fighter?.update(dt); }

  /** Steps, leaps, landings and splashes. `ground` is what lies under the feet. */
  listen(p: PlayerState, dt: number, ground: Ground): void {
    const { sound } = this;
    if (p.mode !== this.mode) {
      const was = this.mode;
      this.mode = p.mode;
      if (p.mode === 'swim') {
        // Wading in is no fall.
        const falls = was === 'air' || was === 'glide';
        if (falls && this.fell > 6) sound.step('plunge', Math.min(1.25, 0.55 + this.fell * 0.045), 1.12 - Math.min(0.3, this.fell * 0.012));
        else sound.step('plop', falls ? 0.9 : 0.5);
        this.onWater(falls ? this.fell : 2);
      } else if (was === 'swim') sound.step('emerge', 0.9);
      else if (p.mode === 'glide') sound.effect('umbrella', 0.8);
      else if (was === 'glide') sound.effect('umbrella', 0.5, 1.3);
      if (p.mode === 'air' && p.vy > 2) sound.effect('jump', 0.8);
      if (p.mode === 'ground' && was === 'air' && this.fell > 2.5) {
        // Both feet come down at once, with the whole body above them.
        sound.step(`${ground}-run`, Math.min(1.3, 0.5 + this.fell / 12), 0.86);
        sound.step(`${ground}-run`, Math.min(1, 0.3 + this.fell / 14), 0.95);
        if (this.fell > 9) sound.effect('land', Math.min(0.8, this.fell / 20));
        if (ground === 'wade') this.onWater(this.fell);
      }
    }
    this.fell = p.mode === 'air' || p.mode === 'glide' ? Math.max(0, -p.vy) : 0;
    const speed = Math.hypot(p.vx, p.vz);
    if (p.mode !== 'ground' && p.mode !== 'swim' && p.mode !== 'climb') return;
    this.walked += (p.mode === 'climb' ? Math.hypot(speed, p.vy) * 1.6 : speed) * dt;
    // Arms are slower than legs: about one pull a second.
    const stride = p.mode === 'swim' ? 1.5 + speed * 0.6 : 0.62 + speed * 0.14;
    if (this.walked < stride) return;
    this.walked = 0;
    this.foot = -this.foot;
    const runs = speed > PLAYER.walkSpeed * 1.25;
    const sunk = p.mode === 'swim' && p.airTime > 0;
    // Under water a stroke is a dull push, without a splash.
    if (p.mode === 'swim') sound.step('stroke', sunk ? 0.16 : 0.5 + speed * 0.08, sunk ? 0.55 : 0.95 + speed * 0.02);
    else if (p.mode === 'climb') sound.step('stone-walk', 0.7, 1.1);
    else sound.step(`${ground}-${runs ? 'run' : 'walk'}`, runs ? 0.72 : 0.35 + speed * 0.09, 1 + this.foot * 0.035);
    if (!sunk && (p.mode === 'swim' || ground === 'wade')) this.onStroke(this.foot, speed);
  }

  /** Answers a touch at a point of the screen (-1..1). */
  touch(body: Character, cam: PerspectiveCamera, x: number, y: number): boolean {
    const f = this.fighter;
    const zone = f && touched(body.root, cam, x, y, cam.aspect);
    if (!f || !zone) return false;
    const { move, say } = this.manners.answer(zone, performance.now());
    f.play(move, true);
    f.say(say);
    return true;
  }

  /** Greets in the lobby. */
  greet(): void { this.fighter?.play('wave'); }
  halt(): void { this.fighter?.stop(); }
}

const ear = new Vector3();
/** How loud something is from `at`, heard at the camera. */
export function loudness(at: Vector3, cam: PerspectiveCamera): number {
  const d = cam.getWorldPosition(ear).distanceTo(at);
  return d > 45 ? 0 : 1 / (1 + (d / 9) ** 2);
}
