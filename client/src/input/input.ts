import type { InputCommand } from '@reincarnate/shared';
import type { Wish } from '../combat/battle';
import { shapeStick } from './stick';

const STICK_RADIUS = 56;
const MOUSE_SENS = 0.0023;
const TOUCH_SENS = 0.0062;
const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight', 'KeyE',
]);
/** Keys for fighting and gestures. */
const WISHES: Readonly<Record<string, Wish>> = {
  KeyJ: 'attack', KeyK: 'skill', KeyF: 'skill', Digit1: 'salute', Digit2: 'wave', Digit3: 'cheer', Digit4: 'giggle', Digit5: 'proud', Digit6: 'kata', Digit7: 'taichi',
};

export interface InputElements {
  surface: HTMLElement;
  stick: HTMLElement;
  knob: HTMLElement;
  jump: HTMLElement;
  sprint: HTMLElement;
  use: HTMLElement;
  attack: HTMLElement;
  skill: HTMLElement;
}

/** Merges keyboard, mouse and multi-touch into one command per tick. */
export class Input {
  /** Accumulated look delta in radians; the camera consumes it every frame. */
  lookX = 0;
  lookY = 0;
  zoom = 0;
  onWish: (wish: Wish) => void = () => {};
  private enabled = false;
  private readonly keys = new Set<string>();
  private readonly stickVec = { x: 0, y: 0 };
  private stickId: number | null = null;
  private stickX = 0;
  private stickY = 0;
  private lookId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private jumpQueued = false;
  private jumpHeldBy: number | null = null;
  private useHeldBy: number | null = null;
  private useQueued = false;
  private touchSprint = false;

  constructor(private readonly el: InputElements) {
    const { surface } = el;
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => document.hidden && this.release());
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('pointerup', this.onUp);
    surface.addEventListener('pointercancel', this.onUp);
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.enabled) this.zoom += Math.sign(e.deltaY);
    }, { passive: false });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== surface || !this.enabled) return;
      this.lookX += e.movementX * MOUSE_SENS;
      this.lookY += e.movementY * MOUSE_SENS;
    });

    el.jump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!this.enabled) return;
      this.jumpQueued = true;
      this.jumpHeldBy = e.pointerId;
    });
    const jumpEnd = (e: PointerEvent) => {
      if (e.pointerId === this.jumpHeldBy) this.jumpHeldBy = null;
    };
    addEventListener('pointerup', jumpEnd);
    addEventListener('pointercancel', jumpEnd);
    el.use.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!this.enabled) return;
      this.useQueued = true;
      this.useHeldBy = e.pointerId;
    });
    const useEnd = (e: PointerEvent) => {
      if (e.pointerId === this.useHeldBy) this.useHeldBy = null;
    };
    addEventListener('pointerup', useEnd);
    addEventListener('pointercancel', useEnd);
    for (const wish of ['attack', 'skill'] as const) {
      el[wish].addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.enabled) this.onWish(wish);
      });
    }
    el.sprint.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.enabled) this.setTouchSprint(!this.touchSprint);
    });
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.release();
  }

  /** Must run inside a user gesture. Dragging still works if the browser refuses. */
  lockPointer(): void {
    try {
      // Older browsers return undefined instead of a promise.
      const p = this.el.surface.requestPointerLock?.() as Promise<void> | undefined;
      p?.catch(() => {});
    } catch {
      // Unsupported (iOS Safari): the drag fallback covers it.
    }
  }

  /** Fills `cmd` for one tick. Jump presses are latched so short taps are never lost. */
  read(cmd: InputCommand): void {
    const k = this.keys;
    const right = k.has('KeyD') || k.has('ArrowRight') ? 1 : 0;
    const left = k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0;
    const fwd = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    const back = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    cmd.moveX = right - left + this.stickVec.x;
    cmd.moveY = fwd - back + this.stickVec.y;
    cmd.sprint = this.touchSprint || k.has('ShiftLeft') || k.has('ShiftRight');
    cmd.jump = this.jumpQueued || this.jumpHeldBy !== null || k.has('Space');
    this.jumpQueued = false;
    cmd.use = this.useQueued || this.useHeldBy !== null || k.has('KeyE');
    this.useQueued = false;
  }

  private setTouchSprint(on: boolean): void {
    this.touchSprint = on;
    this.el.sprint.setAttribute('aria-pressed', String(on));
  }

  private release(): void {
    this.keys.clear();
    this.jumpQueued = this.useQueued = false;
    this.jumpHeldBy = this.useHeldBy = null;
    this.lookId = null;
    this.lookX = this.lookY = this.zoom = 0;
    this.endStick();
    this.setTouchSprint(false);
  }

  private endStick(): void {
    this.stickId = null;
    this.stickVec.x = this.stickVec.y = 0;
    this.el.stick.classList.remove('active');
    this.el.stick.style.removeProperty('left');
    this.el.stick.style.removeProperty('top');
    this.el.knob.style.removeProperty('transform');
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const wish = WISHES[e.code];
    if (!this.enabled || (!wish && !GAME_KEYS.has(e.code)) || (wish && (e.ctrlKey || e.metaKey || e.altKey))) return;
    // Leave Space and arrows to a focused control such as the quality menu.
    if (e.target instanceof HTMLElement && e.target.closest('button, select, input, textarea')) return;
    e.preventDefault();
    if (wish) {
      if (!e.repeat) this.onWish(wish);
      return;
    }
    if (e.code === 'Space' && !e.repeat) this.jumpQueued = true;
    if (e.code === 'KeyE' && !e.repeat) this.useQueued = true;
    this.keys.add(e.code);
  };

  private readonly onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (e.pointerType === 'mouse') {
      // The first click takes hold of the mouse, every later one strikes.
      if (document.pointerLockElement === this.el.surface) {
        if (e.button === 0) this.onWish('attack');
        if (e.button === 2) this.onWish('skill');
        return;
      }
      this.lockPointer();
    }
    const { surface, stick } = this.el;
    if (e.pointerType !== 'mouse' && this.stickId === null && e.clientX < innerWidth * 0.45) {
      this.stickId = e.pointerId;
      this.stickX = e.clientX;
      this.stickY = e.clientY;
      stick.style.left = `${e.clientX}px`;
      stick.style.top = `${e.clientY}px`;
      stick.classList.add('active');
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    } else return;
    if (e.pointerType !== 'mouse') surface.setPointerCapture(e.pointerId);
  };

  private readonly onMove = (e: PointerEvent) => {
    if (e.pointerId === this.stickId) {
      const dx = e.clientX - this.stickX;
      const dy = e.clientY - this.stickY;
      shapeStick(dx, dy, STICK_RADIUS, this.stickVec);
      const c = Math.min(1, STICK_RADIUS / (Math.hypot(dx, dy) || 1));
      this.el.knob.style.transform = `translate(${dx * c}px, ${dy * c}px)`;
    } else if (e.pointerId === this.lookId && document.pointerLockElement !== this.el.surface) {
      const sens = e.pointerType === 'mouse' ? MOUSE_SENS * 1.6 : TOUCH_SENS;
      this.lookX += (e.clientX - this.lastX) * sens;
      this.lookY += (e.clientY - this.lastY) * sens;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  };

  private readonly onUp = (e: PointerEvent) => {
    if (e.pointerId === this.stickId) this.endStick();
    if (e.pointerId === this.lookId) this.lookId = null;
  };
}
