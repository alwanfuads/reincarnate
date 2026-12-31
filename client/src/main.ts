import './style.css';
import type { BiomeName } from '@reincarnate/shared';
import { detectQuality, isQualityName, type QualityName } from './core/quality';
import { Game } from './game';
import { Input } from './input/input';
import { isLang, t, translatePage, type Lang } from './ui/i18n';
import type { TimeMode, WeatherMode } from './world/sky';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

// Storage throws in some private modes; settings are optional.
const load = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not persisted; the session still works.
  }
};

const canvas = $<HTMLCanvasElement>('view');
const overlay = $('overlay');
const hud = $('hud');
const play = $<HTMLButtonElement>('play');
const title = $('title');
const qualitySelect = $<HTMLSelectElement>('quality');
const langSelect = $<HTMLSelectElement>('lang');
const debugToggle = $<HTMLInputElement>('debug-toggle');

const storedLang = load('lang');
let lang: Lang = isLang(storedLang) ? storedLang : navigator.language.startsWith('en') ? 'en' : 'id';
let started = false;
let ready = false;

const applyLang = () => {
  translatePage(lang);
  play.textContent = t(lang, !ready ? 'loading' : started ? 'resume' : 'play');
  if (started) title.textContent = t(lang, 'paused');
};
langSelect.value = lang;
applyLang();
langSelect.addEventListener('change', () => {
  if (isLang(langSelect.value)) lang = langSelect.value;
  save('lang', lang);
  applyLang();
});

const touch = matchMedia('(pointer: coarse)').matches;
document.documentElement.classList.toggle('touch', touch);
// Hybrid laptops: show touch controls the first time a finger is used.
addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') document.documentElement.classList.add('touch');
}, { capture: true });

const storedQuality = load('quality');
const quality: QualityName = isQualityName(storedQuality)
  ? storedQuality
  : detectQuality({
      touch,
      cores: navigator.hardwareConcurrency || 4,
      memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    });
qualitySelect.value = quality;

const showNotice = (key: 'unsupported' | 'lost' | null) => {
  const n = $('notice');
  n.hidden = key === null;
  if (key) n.textContent = t(lang, key);
};

function boot(): void {
  const input = new Input({
    surface: canvas, stick: $('stick'), knob: $('knob'), jump: $('jump'), sprint: $('sprint'),
  });
  let game: Game;
  try {
    game = new Game(canvas, input, $('stamina-fill'), $('debug'), quality);
  } catch (err) {
    console.error(err);
    play.disabled = true;
    showNotice('unsupported');
    return;
  }

  const toast = $('place');
  let toastTimer = 0;
  game.onBiome = (name) => {
    toast.textContent = t(lang, name);
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3500);
  };
  game.onReady = () => {
    ready = true;
    play.disabled = false;
    applyLang();
  };

  const setPlaying = (on: boolean) => {
    game.setPlaying(on);
    overlay.hidden = on;
    hud.hidden = !on;
    if (on) {
      started = true;
      play.blur();
    } else {
      if (document.pointerLockElement) document.exitPointerLock();
      applyLang();
      play.focus({ preventScroll: true });
    }
  };
  play.addEventListener('click', (e) => {
    setPlaying(true);
    // Keyboard activation reports no pointer type but is a desktop gesture too.
    if ((e as PointerEvent).pointerType !== 'touch') input.lockPointer();
  });
  $('menu').addEventListener('click', () => setPlaying(false));
  // Esc is swallowed by the browser while the pointer is locked, so watch the lock.
  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (wasLocked && !locked && !hud.hidden) setPlaying(false);
    wasLocked = locked;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !hud.hidden) setPlaying(false);
  });

  const setDebug = (on: boolean) => {
    game.debug.setVisible(on);
    debugToggle.checked = on;
    save('debug', on ? '1' : '0');
  };
  setDebug(load('debug') === '1');
  debugToggle.addEventListener('change', () => setDebug(debugToggle.checked));
  addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      setDebug(!game.debug.visible);
    } else if (e.code === 'Escape' && !hud.hidden && !document.pointerLockElement) {
      setPlaying(false);
    }
  });

  qualitySelect.addEventListener('change', () => {
    if (!isQualityName(qualitySelect.value)) return;
    save('quality', qualitySelect.value);
    game.setQuality(qualitySelect.value);
  });
  const time = $<HTMLSelectElement>('time');
  time.addEventListener('change', () => (game.env.sky.timeMode = time.value as TimeMode));
  const weather = $<HTMLSelectElement>('weather');
  weather.addEventListener('change', () => {
    game.env.sky.weatherMode = weather.value as WeatherMode;
    game.env.sky.settle();
  });
  const travel = $<HTMLSelectElement>('travel');
  travel.addEventListener('change', () => {
    if (travel.value) game.travel(travel.value as BiomeName);
    travel.value = '';
  });
  canvas.addEventListener('webglcontextlost', () => showNotice('lost'));
  canvas.addEventListener('webglcontextrestored', () => showNotice(null));

  // Read-only handle for automated browser checks; stripped from production builds.
  if (import.meta.env.DEV) Object.assign(window, { __game: game });
}

boot();
