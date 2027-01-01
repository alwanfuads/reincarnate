import '@fontsource/marcellus/latin.css';
import './style.css';
import { cleanName, type BiomeName } from '@reincarnate/shared';
import { detectQuality, isQualityName, type QualityName } from './core/quality';
import { Game } from './game';
import { HEROES, heroInfo, isHeroId, type HeroId } from './heroes';
import { Input } from './input/input';
import { isLang, t, translatePage, type Lang } from './ui/i18n';
import { Connection } from './net/connection';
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
const lobbyUi = $('lobby');
const veil = $('veil');
const play = $<HTMLButtonElement>('play');
const title = $('title');
const qualitySelect = $<HTMLSelectElement>('quality');
const langSelect = $<HTMLSelectElement>('lang');
const debugToggle = $<HTMLInputElement>('debug-toggle');

const storedLang = load('lang');
let lang: Lang = isLang(storedLang) ? storedLang : navigator.language.startsWith('en') ? 'en' : 'id';
const storedHero = load('hero');
let hero: HeroId = isHeroId(storedHero) ? storedHero : 'swordswoman';
/** Where the player is: choosing a character, or in the world. */
let inWorld = false;
let ready = false;
let heroLoading = true;
const enter = $<HTMLButtonElement>('enter');

/** Set once the game runs; refreshes texts that depend on the connection. */
let showNet = () => {};
const nameField = $<HTMLInputElement>('player-name');
nameField.value = cleanName(load('name'));
nameField.hidden = !Connection.available;

const applyLang = () => {
  translatePage(lang);
  title.textContent = t(lang, inWorld ? 'paused' : 'settings');
  play.textContent = t(lang, inWorld ? 'resume' : 'close');
  $('to-lobby').hidden = !inWorld;
  showHero();
  showNet();
};
/** Reflects the chosen hero and loading state in the lobby. */
const showHero = () => {
  const info = heroInfo(hero);
  $('hero-name').textContent = info.name;
  $('hero-path').textContent = info.text[lang].path;
  $('hero-about').textContent = info.text[lang].about;
  for (const b of document.querySelectorAll<HTMLElement>('#heroes button')) {
    const on = b.dataset.hero === hero;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  enter.disabled = heroLoading || !ready;
  enter.textContent = t(lang, heroLoading ? 'loadingHero' : ready ? 'enter' : 'loading');
};
for (const h of HEROES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.hero = h.id;
  b.setAttribute('role', 'radio');
  const face = new Image();
  face.src = `${import.meta.env.BASE_URL}lobby/${h.id}.webp`;
  face.alt = '';
  b.append(face, h.name);
  $('heroes').append(b);
  const p = document.createElement('p');
  const a = document.createElement('a');
  a.href = h.credit.url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = h.credit.title;
  const note = document.createElement('span');
  note.dataset.t = 'creditNote';
  p.append(a, ` · ${h.credit.author} · `, note);
  $('credits').append(p);
}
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

const showNotice = (key: 'unsupported' | 'gpuLost' | 'failed' | null) => {
  const n = $('notice');
  n.hidden = key === null;
  if (key) n.textContent = t(lang, key);
};

function boot(): void {
  const input = new Input({
    surface: canvas, stick: $('stick'), knob: $('knob'), jump: $('jump'), sprint: $('sprint'), use: $('use'),
  });
  let game: Game;
  try {
    game = new Game(canvas, input, $('stamina-fill'), $('debug'), quality);
  } catch (err) {
    console.error(err);
    enter.disabled = true;
    veil.classList.add('open');
    showNotice('unsupported');
    return;
  }

  const failed = (err: unknown) => {
    console.error(err);
    showNotice('failed');
  };
  const collision = game.load().catch(failed);
  let resting = true;
  /** Runs once the essentials are in. A phone on a data budget fetches the other hero only when chosen. */
  const loadRest = () => {
    if (!resting) return;
    resting = false;
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    void collision.then(() => game.loadRest(saving ? [] : HEROES.map((h) => h.id).filter((id) => id !== hero)));
  };

  const choose = (id: HeroId) => {
    hero = id;
    save('hero', id);
    heroLoading = true;
    showHero();
    game.choose(id).then((current) => {
      if (!current) return;
      heroLoading = false;
      showHero();
      // The lobby is only revealed once somebody is standing in it.
      veil.classList.add('open');
      loadRest();
    }, failed);
  };
  choose(hero);
  const cards = [...document.querySelectorAll<HTMLButtonElement>('#heroes button')];
  cards.forEach((b, i) => {
    b.addEventListener('click', () => {
      if (b.dataset.hero !== hero) choose(b.dataset.hero as HeroId);
    });
    b.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = cards[(i + step + cards.length) % cards.length]!;
      next.focus();
      next.click();
    });
  });

  // Dragging turns the hero; moving the pointer shifts the depth of the painting.
  let dragId = -1;
  let dragX = 0;
  addEventListener('pointermove', (e) => {
    if (inWorld) return;
    game.lobby.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    if (e.pointerId !== dragId) return;
    game.lobby.spin += (e.clientX - dragX) * 0.011;
    dragX = e.clientX;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (inWorld) return;
    dragId = e.pointerId;
    dragX = e.clientX;
  });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (dragId = -1));

  /** Covers the screen, swaps the scene behind it, then reveals the result. */
  let changing = false;
  const change = (swap: () => void) => {
    if (changing) return;
    changing = true;
    veil.classList.remove('open');
    setTimeout(() => {
      swap();
      // Two frames let the new scene draw, shaders included, before it is shown.
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
        veil.classList.add('open');
        changing = false;
      }, 120)));
    }, 650);
  };
  const toWorld = () => {
    inWorld = true;
    lobbyUi.hidden = true;
    game.setLobby(false);
    setPlaying(true);
    game.onBiome('valley');
    const name = cleanName(nameField.value);
    nameField.value = name;
    save('name', name);
    joinWorld();
  };
  const joinWorld = () => void game.net.join({ name: nameField.value, hero }, () => game.player);
  // Closing the page is a goodbye, not a lost connection. The browser may still bring the page back.
  addEventListener('pagehide', () => game.net.leave());
  addEventListener('pageshow', (e) => {
    if (e.persisted && inWorld) joinWorld();
  });
  enter.addEventListener('click', (e) => {
    if ((e as PointerEvent).pointerType !== 'touch') input.lockPointer();
    change(toWorld);
  });
  $('to-lobby').addEventListener('click', () => change(() => {
    inWorld = false;
    game.net.leave();
    overlay.hidden = true;
    lobbyUi.hidden = false;
    game.setLobby(true);
    applyLang();
    enter.focus({ preventScroll: true });
  }));
  $('open-settings').addEventListener('click', () => {
    applyLang();
    overlay.hidden = false;
    play.focus({ preventScroll: true });
  });

  const jump = $('jump');
  const jumpLabel = () => {
    const { mode } = game.player;
    jump.dataset.t = mode === 'sit' ? 'stand' : mode === 'climb' ? 'letGo' : mode === 'air' ? 'glide' : mode === 'glide' ? 'fold' : 'jump';
    jump.textContent = t(lang, jump.dataset.t as 'jump');
  };
  game.onMode = jumpLabel;
  const useButton = $('use');
  game.onUse = (what) => {
    useButton.hidden = what === null;
    if (!what) return;
    useButton.lastElementChild!.textContent = t(lang, what);
    (useButton.lastElementChild as HTMLElement).dataset.t = what;
  };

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
    showHero();
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('skip')) toWorld();
  };

  const setPlaying = (on: boolean) => {
    game.setPlaying(on);
    overlay.hidden = on;
    hud.hidden = !on;
    if (on) {
      play.blur();
    } else {
      if (document.pointerLockElement) document.exitPointerLock();
      applyLang();
      play.focus({ preventScroll: true });
    }
  };
  play.addEventListener('click', (e) => {
    if (!inWorld) {
      overlay.hidden = true;
      $('open-settings').focus({ preventScroll: true });
      return;
    }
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
  const weather = $<HTMLSelectElement>('weather');

  const chip = $('net');
  let shown = '';
  showNet = () => {
    const { status, outdated } = game.net;
    const text = status === 'online' ? `${game.others.count + 1} ${t(lang, 'online')}` : t(lang, outdated ? 'outdated' : status);
    if (text === shown) return;
    shown = text;
    chip.hidden = !Connection.available;
    chip.className = status;
    chip.textContent = text;
  };
  game.net.onStatus = (status) => {
    // One sky for everybody: while connected the server sets hour and weather.
    const shared = status === 'online' || status === 'lost';
    for (const el of [time, weather]) {
      el.disabled = shared;
      el.title = shared ? t(lang, 'serverTime') : '';
      if (shared) el.value = 'auto';
    }
    if (shared) game.env.sky.timeMode = game.env.sky.weatherMode = 'auto';
    showNet();
  };
  showNet();
  const news = $('news');
  const tell = (name: string, what: 'joined' | 'left') => {
    const li = document.createElement('li');
    li.textContent = `${name} ${t(lang, what)}`;
    li.addEventListener('animationend', () => li.remove());
    news.append(li);
    while (news.childElementCount > 4) news.firstElementChild!.remove();
    showNet();
  };
  game.others.onJoin = (name) => tell(name, 'joined');
  game.others.onLeave = (name) => tell(name, 'left');
  setInterval(showNet, 1000);

  time.addEventListener('change', () => (game.env.sky.timeMode = time.value as TimeMode));
  weather.addEventListener('change', () => {
    game.env.sky.weatherMode = weather.value as WeatherMode;
    game.env.sky.settle();
  });
  const travel = $<HTMLSelectElement>('travel');
  travel.addEventListener('change', () => {
    if (travel.value) game.travel(travel.value as BiomeName);
    travel.value = '';
  });
  canvas.addEventListener('webglcontextlost', () => showNotice('gpuLost'));
  canvas.addEventListener('webglcontextrestored', () => showNotice(null));

  // Read-only handle for automated browser checks; stripped from production builds.
  if (import.meta.env.DEV) Object.assign(window, { __game: game });
}

boot();
