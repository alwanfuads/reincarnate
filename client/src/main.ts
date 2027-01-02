import '@fontsource/marcellus/latin.css';
import './style.css';
import { SKILL_COST, cleanName, maxHp, maxMp, rankOf, roomAt, type BiomeName } from '@reincarnate/shared';
import { detectQuality, isQualityName, type QualityName } from './core/quality';
import { Game, type Use } from './game';
import { HEROES, heroInfo, isHeroId, type HeroId } from './heroes';
import type { MoveId } from '@reincarnate/shared';
import { Input } from './input/input';
import { isLang, t, translatePage, type Lang, type StringKey } from './ui/i18n';
import { App } from '@capacitor/app';
import { megabytes } from './app/release';
import { openPage } from './app/desktop';
import { IN_APP, SITE, Updater, type PatchState } from './app/updater';
import { Account, type Problem } from './net/account';
import { Connection } from './net/connection';
import { readKept, reconcile } from './net/pack';
import { SKILL_REST } from './combat/moves';
import { Bag, fillPurses, useIcon, useLabel } from './ui/bag';
import { Hud, label } from './ui/hud';
import { drawIcons, icon, setIcon, type IconName } from './ui/icons';
import { Shop } from './ui/shop';
import { parse, readJourney, type Journey } from './net/journey';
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

/** What this device remembers of the last visit. */
const remembered = () => readJourney(parse(load('journey')));
const account = new Account();
/** Set once the game runs; refreshes the account button and dialog. */
let showAccount = () => {};
/** Set with the account; reminds the player that a name is missing. */
let askName = () => {};
/** Set in the app; refreshes the data button and dialog. */
let showPatch = () => {};
/** Back to the lobby when the account is gone. */
let leaveWorld = () => {};
/** Set once the game runs; refreshes texts that depend on the connection. */
let showNet = () => {};
/** Set once the game runs; puts the bag into the chosen language. */
let showBag = () => {};
/** Fetches the bag of the account that just logged in. */
let fetchPack = async (): Promise<void> => {};
const nameField = $<HTMLInputElement>('player-name');
nameField.value = cleanName(load('name'));
/** The app is for players with an account; `?login` shows the same start in a browser during development. */
const GATED = IN_APP || (import.meta.env.DEV && new URLSearchParams(location.search).has('login'));
const locked = () => GATED && account.email === null;
drawIcons();
/** Set once the game runs; refreshes name, level and purse of the player. */
let showProfile = () => {};

const applyLang = () => {
  translatePage(lang);
  title.textContent = t(lang, inWorld ? 'paused' : 'settings');
  play.textContent = t(lang, inWorld ? 'resume' : 'close');
  $('to-lobby').hidden = !inWorld;
  showHero();
  showNet();
  showAccount();
  showPatch();
  showBag();
  showProfile();
};
/** Reflects the chosen hero and loading state in the lobby. */
const showHero = () => {
  const info = heroInfo(hero);
  $('hero-name').textContent = info.name;
  $('hero-path').textContent = info.text[lang].path;
  $('hero-about').textContent = info.text[lang].about;
  $('hero-skill').lastElementChild!.textContent = info.skill;
  for (const b of document.querySelectorAll<HTMLElement>('#heroes button')) {
    const on = b.dataset.hero === hero;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  // First the account, then the character.
  lobbyUi.classList.toggle('locked', locked());
  enter.disabled = heroLoading || !ready;
  enter.textContent = t(lang, heroLoading ? 'loadingHero' : ready ? 'enter' : 'loading');
  showProfile();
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
    surface: canvas, stick: $('stick'), knob: $('knob'), jump: $('jump'), sprint: $('sprint'), use: $('use'), attack: $('attack'), skill: $('skill'),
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
  /** Runs once the essentials are in. Other heroes load when somebody chooses them: five at once would fill a phone's memory. */
  const loadRest = () => {
    if (!resting) return;
    resting = false;
    void collision.then(() => game.loadRest());
  };

  /** Once a hero stands in the lobby this version has proven itself, and the phone is free to check files. */
  let patching = false;
  const startPatch = () => {
    if (!IN_APP || patching) return;
    patching = true;
    setUpPatches();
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
      if (locked()) $('account').hidden = false;
      loadRest();
      startPatch();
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
  let dragged = 0;
  addEventListener('pointermove', (e) => {
    if (inWorld) return;
    game.lobby.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    if (e.pointerId !== dragId) return;
    game.lobby.spin += (e.clientX - dragX) * 0.011;
    dragged += Math.abs(e.clientX - dragX);
    dragX = e.clientX;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (inWorld) return;
    dragId = e.pointerId;
    dragX = e.clientX;
    dragged = 0;
  });
  canvas.addEventListener('pointerup', (e) => {
    // A tap, not a turn: the hero answers.
    if (!inWorld && e.pointerId === dragId && dragged < 8) game.touch((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  });

  const { battle } = game;
  const soundToggle = $<HTMLInputElement>('sound-toggle');
  battle.sound.on = soundToggle.checked = load('sound') !== '0';
  soundToggle.addEventListener('change', () => {
    battle.sound.on = soundToggle.checked;
    save('sound', soundToggle.checked ? '1' : '0');
  });
  for (const type of ['pointerdown', 'keydown', 'pointerup']) addEventListener(type, () => battle.sound.wake(hero), { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) battle.sound.sleep();
    else if (navigator.userActivation?.hasBeenActive) battle.sound.wake();
  });
  const line = $('line');
  let lineTimer = 0;
  let wasLocked = false;
  battle.onSay = (cue) => {
    line.firstElementChild!.textContent = cue.ja;
    line.lastElementChild!.textContent = cue[lang];
    line.hidden = false;
    clearTimeout(lineTimer);
    lineTimer = window.setTimeout(() => (line.hidden = true), 900 + cue.for * 1000);
  };
  input.onWish = (wish) => game.act(wish);
  const skill = $('skill');
  let cooling = -1;
  setInterval(() => {
    skill.style.setProperty('--rest', String(game.survival.plan ? 0 : battle.rest / SKILL_REST));
    skill.classList.toggle('dry', !game.survival.plan && game.survival.alone && game.survival.pack.mp < SKILL_COST);
    if (game.survival.plan) {
      cooling = -1;
      skill.lastElementChild!.textContent = '';
      skill.classList.remove('resting');
      return;
    }
    const left = Math.ceil(battle.rest);
    if (left === cooling) return;
    cooling = left;
    skill.classList.toggle('resting', left > 0);
    skill.lastElementChild!.textContent = left > 0 ? String(left) : '';
  }, 100);
  const emote = $('emote');
  const emotes = $('emotes');
  const openEmotes = (on: boolean) => {
    emotes.hidden = !on;
    emote.setAttribute('aria-expanded', String(on));
  };
  emote.addEventListener('click', () => openEmotes(emotes.hidden === true));
  for (const id of ['salute', 'wave', 'cheer', 'giggle', 'proud', 'kata', 'taichi'] as const satisfies readonly MoveId[]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.t = id;
    b.textContent = t(lang, id);
    b.addEventListener('click', () => {
      openEmotes(false);
      game.act(id);
    });
    emotes.append(b);
  }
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
    game.onBiome(game.biomeHere);
    game.name = playerName();
    const info = heroInfo(hero);
    bag.weapon = info.weapon;
    setIcon($('attack'), info.weapon);
    ($('face').firstElementChild as HTMLImageElement).src = `${import.meta.env.BASE_URL}lobby/${hero}.webp`;
    joinWorld();
    remember();
  };
  /** Keeps the journey on this device and, when logged in, on the server. */
  const remember = () => {
    if (!inWorld) return;
    // Whoever is inside a building wakes up in front of its door.
    const { x, z } = roomAt(game.player.x, game.player.y, game.player.z)?.outside ?? game.player;
    // Turning around and around adds up; only the direction matters.
    const yaw = Math.atan2(Math.sin(game.player.yaw), Math.cos(game.player.yaw));
    const j: Journey = { name: cleanName(load('name')), hero, x, z, yaw };
    save('journey', JSON.stringify(j));
    void account.save(j);
    keepPack();
  };
  setInterval(remember, 15_000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); });
  const restore = (j: Journey) => {
    if (inWorld) return;
    game.place(j.x, j.z, j.yaw);
    // Entering waits until the scenery there is ready.
    ready = false;
    showHero();
    if (j.name) {
      nameField.value = j.name;
      save('name', j.name);
      showProfile();
    }
    if (j.hero !== hero) choose(j.hero);
  };
  const { survival } = game;
  const kept = readKept(parse(load('pack')));
  let owner = kept?.owner ?? null;
  if (kept) survival.load(kept.pack);
  const keepPack = () => {
    save('pack', JSON.stringify({ owner, pack: survival.pack }));
    if (owner === account.id) void account.savePack(survival.pack);
  };
  fetchPack = async () => {
    const user = account.id;
    if (!user) return;
    const pack = reconcile({ owner, pack: survival.pack }, user, await account.loadPack());
    owner = user;
    if (pack !== survival.pack) survival.load(pack);
    keepPack();
  };
  const bag = new Bag(survival, game.graphics, lang);
  const shop = new Shop(survival, bag);
  shop.lang = lang;
  const signs = new Hud(game, bag, load('quick'), (pins) => save('quick', pins));
  showBag = () => {
    bag.translate(lang);
    signs.refresh(lang);
    shop.lang = lang;
    shop.draw();
  };
  bag.onShop = () => {
    if (document.pointerLockElement) {
      wasLocked = false;
      document.exitPointerLock();
    }
    shop.open();
  };
  shop.onClose = () => { if (inWorld && !touch && !hud.hidden) input.lockPointer(); };
  const openMap = () => {
    if (document.pointerLockElement) {
      wasLocked = false;
      document.exitPointerLock();
    }
    signs.world.open();
  };
  signs.world.onClose = () => { if (!touch && !hud.hidden) input.lockPointer(); };
  signs.world.onTravel = (to) => game.travel(to);
  $('map-open').addEventListener('click', openMap);
  $('open-shop').addEventListener('click', () => shop.open());
  $('card-shop').addEventListener('click', () => {
    $('account').hidden = true;
    shop.open();
  });
  const playerName = () => cleanName(load('name')) || 'Pengelana';
  showProfile = () => {
    const { pack } = survival;
    const rank = rankOf(pack.exp);
    const face = `${import.meta.env.BASE_URL}lobby/${hero}.webp`;
    for (const id of ['me', 'open-shop']) $(id).hidden = locked();
    for (const img of [$('me-face').firstElementChild, $('card-face')] as HTMLImageElement[]) if (img.getAttribute('src') !== face) img.src = face;
    $('me-name').textContent = cleanName(load('name')) || t(lang, 'username');
    for (const id of ['me-level', 'card-level']) $(id).textContent = `Lv. ${rank.level}`;
    for (const id of ['me-exp', 'card-exp']) $(id).style.transform = `scaleX(${rank.into / rank.need})`;
    $('card-need').textContent = `${Math.round(rank.into)} / ${rank.need} EXP`;
    const stats: [IconName, string, string][] = [['gold', 'gold', pack.gold.toLocaleString('id')], ['gem', 'gems', pack.gems.toLocaleString('id')], ['heart', 'hp', `${Math.round(pack.hp)}/${maxHp(rank.level)}`], ['mana', 'mp', `${Math.round(pack.mp)}/${maxMp(rank.level)}`]];
    $('card-stats').replaceChildren(...stats.map(([sign, key, value]) => {
      const li = document.createElement('li');
      li.className = sign;
      li.title = t(lang, key as StringKey);
      li.innerHTML = icon(sign);
      li.append(value);
      return li;
    }));
    fillPurses(pack.gold, pack.gems);
  };
  showProfile();
  let packTimer = 0;
  survival.onChange = () => {
    bag.refresh();
    shop.draw();
    if (!inWorld) showProfile();
    clearTimeout(packTimer);
    packTimer = window.setTimeout(keepPack, 2000);
  };
  survival.onGain = (id, n) => bag.gained(id, n);
  survival.onMade = (what, n) => bag.made(what, n);
  survival.onProblem = (why) => bag.problem(why);
  survival.onLevel = (level) => announce(`Level ${level}`);
  survival.onHurt = () => {
    const { classList } = $('vitals');
    classList.remove('hurt');
    void $('vitals').offsetWidth;
    classList.add('hurt');
    hud.classList.remove('struck');
    void hud.offsetWidth;
    hud.classList.add('struck');
  };
  // Beaten or fallen: awake again at home, or where travellers reach this region.
  survival.onFaint = () => change(() => {
    const home = survival.hearth;
    if (home) game.place(home.x, home.z, home.yaw);
    else game.travel(game.biomeHere);
    bag.tip('rise');
    remember();
  });
  game.net.onBeaten = () => bag.tip('beaten');
  battle.onSkill = () => announce(heroInfo(hero).skill, 1500);
  const duel = $('duel');
  const setDuel = (on: boolean) => {
    save('duel', on ? '1' : '0');
    game.setDuel(on);
    if (on) bag.tip(game.others.count ? 'duelOn' : 'duelAlone');
    else if (game.duel) window.setTimeout(() => { if (game.duel && game.net.status === 'online') bag.tip('duelHeld'); }, 600);
  };
  duel.addEventListener('click', () => setDuel(!game.duel));
  game.duel = load('duel') === '1';
  survival.onOpen = (what, at) => {
    if (what !== 'rest') bag.open(what, at);
    // A moment on the pillow before the eyes close.
    else setTimeout(() => {
      if (survival.bed) change(() => {
        survival.rest();
        keepPack();
      });
    }, 1500);
  };
  survival.onSay = (who, text) => {
    line.firstElementChild!.textContent = who.role.name[lang];
    line.lastElementChild!.textContent = text;
    line.hidden = false;
    clearTimeout(lineTimer);
    lineTimer = window.setTimeout(() => (line.hidden = true), 2200 + text.length * 55);
  };
  bag.onHome = () => {
    const home = survival.hearth;
    if (home) change(() => game.place(home.x, home.z, home.yaw));
  };
  bag.onOpen = (open) => {
    // The mouse is needed for the panel; closing it again hands it back.
    if (open && document.pointerLockElement) {
      wasLocked = false;
      document.exitPointerLock();
    } else if (!open && !touch && !hud.hidden) input.lockPointer();
  };
  setInterval(() => bag.refresh(), 500);

  const before = remembered();
  if (before) restore(before);
  if (Account.available) setUpAccount(restore);

  const joinWorld = () => void game.net.join({ name: playerName(), hero }, () => game.player);
  // Closing the page is a goodbye, not a lost connection. The browser may still bring the page back.
  addEventListener('pagehide', () => {
    remember();
    game.net.leave();
  });
  addEventListener('pageshow', (e) => {
    if (e.persisted && inWorld) joinWorld();
  });
  enter.addEventListener('click', (e) => {
    if (GATED && !cleanName(load('name'))) {
      $('me').click();
      nameField.focus();
      askName();
      return;
    }
    if ((e as PointerEvent).pointerType !== 'touch') input.lockPointer();
    change(toWorld);
  });
  const toLobby = () => change(() => {
    remember();
    inWorld = false;
    game.net.leave();
    overlay.hidden = true;
    lobbyUi.hidden = false;
    game.setLobby(true);
    applyLang();
    enter.focus({ preventScroll: true });
  });
  $('to-lobby').addEventListener('click', toLobby);
  if (IN_APP) {
    leaveWorld = () => { if (inWorld) { setPlaying(false); toLobby(); } };
    // The back gesture closes what is open, pauses the game, and only then leaves it.
    void App.addListener('backButton', () => {
      if (!$('patch').hidden) { if (!$('patch-close').hidden) $('patch-close').click(); }
      else if (!$('account').hidden) $('account-close').click();
      else if (shop.isOpen) shop.close();
      else if (signs.world.isOpen) signs.world.close();
      else if (!inWorld && !overlay.hidden) play.click();
      else if (bag.isOpen) bag.close();
      else if (survival.plan) bag.build(null);
      else if (inWorld && overlay.hidden) setPlaying(false);
      else if (inWorld) play.click();
      else void App.minimizeApp();
    });
  }
  $('open-settings').addEventListener('click', () => {
    applyLang();
    overlay.hidden = false;
    play.focus({ preventScroll: true });
  });

  const jump = $('jump');
  const jumpLabel = () => {
    const { mode } = game.player;
    const [key, sign] = mode === 'sit' ? ['stand', 'up'] as const : mode === 'climb' ? ['letGo', 'down'] as const : mode === 'air' ? ['glide', 'umbrella'] as const : mode === 'glide' ? ['fold', 'down'] as const : ['jump', 'jump'] as const;
    label(jump, lang, key, sign);
  };
  game.onMode = jumpLabel;
  const useButton = $('use');
  let seat: Use | null = null;
  game.onDoor = () => change(() => game.knock());
  const showUse = () => {
    const target = survival.target;
    useButton.hidden = seat === null && target === null;
    if (useButton.hidden) return;
    setIcon(useButton, seat ? ({ sit: 'sit', drink: 'tea', stand: 'up', goIn: 'door', goOut: 'door', dive: 'dive' } as const)[seat] : useIcon(target!));
    useButton.setAttribute('aria-label', seat ? t(lang, seat) : useLabel(lang, target!));
    useButton.classList.toggle('lacks', !seat && target?.kind === 'source' && target.lacks);
  };
  game.onUse = (what) => {
    seat = what;
    showUse();
  };
  survival.onTarget = showUse;

  const toast = $('place');
  let toastTimer = 0;
  const announce = (text: string, ms = 3500) => {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), ms);
  };
  game.onBiome = (name) => announce(t(lang, name));
  game.onReady = () => {
    ready = true;
    showHero();
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('skip')) toWorld();
  };

  const setPlaying = (on: boolean) => {
    if (!on) {
      remember();
      bag.close();
      bag.build(null);
    }
    game.setPlaying(on);
    overlay.hidden = on;
    hud.hidden = !on;
    if (!on) signs.world.close();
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
    } else if (hud.hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.code === 'KeyB') bag.toggle();
    else if (e.code === 'KeyM') openMap();
    else if (e.code === 'KeyG') bag.build();
    else if (e.code === 'KeyR') survival.turn();
    else if (e.code === 'KeyP') setDuel(!game.duel);
    else if (e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyC') signs.useSlot('ZXC'.indexOf(e.code[3]!));
    else if (e.code === 'Escape' && !document.pointerLockElement) {
      if (bag.isOpen) bag.close();
      else if (survival.plan) bag.build(null);
      else setPlaying(false);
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
    chip.hidden = !Connection.available || status === 'solo';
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
    if (status === 'online') game.net.duel(load('duel') === '1');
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

/** The account button in the lobby and its dialog. `restore` continues a journey from another device. */
function setUpAccount(restore: (j: Journey) => void): void {
  const sheet = $('account');
  const open = $('me');
  const form = $<HTMLFormElement>('login');
  const note = $('account-note');
  const email = $<HTMLInputElement>('email');
  const password = $<HTMLInputElement>('password');
  const erase = $('erase');
  let sure = false;
  let message: StringKey | null = null;
  const say = (key: StringKey | null) => {
    message = key;
    note.textContent = key ? t(lang, key) : '';
  };
  showAccount = () => {
    const inside = account.email !== null;
    $('account-title').textContent = t(lang, inside || !GATED ? 'myAccount' : 'login');
    form.hidden = inside;
    $('signed-in').hidden = !inside;
    $('account-why').textContent = t(lang, GATED ? 'accountNeeded' : 'accountWhy');
    // There is nothing behind the login to go back to.
    $('account-close').hidden = GATED;
    $('save-state').lastElementChild!.textContent = t(lang, account.saved ? 'saveOk' : 'saveBad');
    say(message);
  };
  account.onChange = () => {
    showAccount();
    showHero();
    if (account.email !== null) return;
    leaveWorld();
    if (GATED) sheet.hidden = false;
  };
  showAccount();

  const close = () => {
    if (locked()) return;
    sheet.hidden = true;
    password.value = '';
    sure = false;
    say(null);
    open.focus({ preventScroll: true });
  };
  /** One request at a time. */
  const work = async (job: () => Promise<Problem | null>) => {
    const buttons = sheet.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    say('wait');
    const result = await job().catch((): Problem => 'accountFailed');
    buttons.forEach((b) => (b.disabled = false));
    say(result);
    return result === null;
  };
  /** The journey on the server wins over the one on this device. */
  let newcomer = false;
  const fetchJourney = async (): Promise<null> => {
    // A bag that cannot be reached must not keep anybody from their journey.
    await fetchPack().catch((e: unknown) => console.warn('Bag unavailable', e));
    const j = await account.load();
    const here = remembered();
    if (j) restore(j);
    else if (here) await account.save(here);
    // A newcomer chooses a name before anything else.
    newcomer = !cleanName(load('name'));
    return null;
  };

  open.addEventListener('click', () => {
    sheet.hidden = false;
    nameField.value = cleanName(load('name'));
    showProfile();
    if (!touch) (account.email === null ? email : $('account-back')).focus({ preventScroll: true });
  });
  $('account-close').addEventListener('click', close);
  /** Takes over the name in the field, if nobody else has it. */
  const rename = async (): Promise<boolean> => {
    const name = cleanName(nameField.value);
    nameField.value = name;
    if (!name) {
      say('nameFirst');
      return false;
    }
    if (name === cleanName(load('name')) && !newcomer) return true;
    say('wait');
    const free = await account.claim(name);
    say(free ? null : 'nameTaken');
    if (!free) return false;
    newcomer = false;
    save('name', name);
    showProfile();
    return true;
  };
  askName = () => say('nameFirst');
  $('account-back').addEventListener('click', () => void rename().then((ok) => { if (ok) close(); }));
  nameField.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('account-back').click(); });
  sheet.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  const arrive = (ok: boolean) => {
    if (!ok) return;
    if (newcomer) askName();
    else close();
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const mode = (e.submitter as HTMLButtonElement | null)?.value === 'register' ? 'register' : 'login';
    void work(async () => {
      const wrong = await account.enter(mode, email.value.trim(), password.value);
      return wrong ?? fetchJourney();
    }).then(arrive);
  });
  if (IN_APP) {
    $('google').addEventListener('click', () => void work(() => account.google()));
    account.onReturn = (result) => void work(async () => result ?? fetchJourney()).then(arrive);
    void account.watchReturn().catch((e: unknown) => console.warn('No way back from the browser', e));
    void account.hasGoogle().then((on) => ($('google-row').hidden = !on)).catch(() => {});
  }
  $('logout').addEventListener('click', () => void work(async () => {
    await account.logout();
    // The next account brings a name of its own.
    save('name', '');
    nameField.value = '';
    return null;
  }));
  erase.addEventListener('click', () => {
    if (!sure) {
      sure = true;
      say('eraseSure');
      return;
    }
    sure = false;
    void work(async () => (await account.erase() ? null : 'accountFailed'));
  });
  // Only somebody who logged in before needs the account service at the start.
  if (load('account') !== null) void account.resume().then(() => account.email === null ? null : fetchJourney().then(() => arrive(true))).catch((e: unknown) => console.warn('Account unavailable', e));
}

/** The data button and its dialog: are all files there, is there a patch, and does the player want it. */
function setUpPatches(): void {
  const updater = new Updater();
  const sheet = $('patch');
  const open = $('open-patch');
  const go = $<HTMLButtonElement>('patch-go');
  const close = $<HTMLButtonElement>('patch-close');
  const LABEL = { checking: 'pChecking', full: 'pFull', broken: 'pBroken', apk: 'pApk', patch: 'pPatch', repair: 'pRepair', loading: 'pLoading', failed: 'pFailed' } as const;
  const ABOUT = { broken: 'dBroken', apk: 'dApk', patch: 'dPatch', repair: 'dRepair', loading: 'dLoading', failed: 'dFailed' } as const;
  const ACTION = { full: 'checkNow', broken: 'checkNow', apk: 'getApk', patch: 'updateNow', repair: 'repairNow', failed: 'retry' } as const;
  const about = (s: PatchState): string => s.kind === 'checking' ? '' : t(lang, s.kind === 'full' ? (s.online ? 'dFull' : 'dOffline') : ABOUT[s.kind]);
  const facts = (s: PatchState): string => {
    const now = updater.version && `${t(lang, 'version')} ${updater.version}`;
    if (s.kind === 'checking') return s.total ? `${s.done} / ${s.total} ${t(lang, 'files')}` : '';
    if (s.kind === 'full') return `${now} · ${s.total} / ${s.total} ${t(lang, 'files')}`;
    if (s.kind === 'broken') return `${now} · ${s.total - s.damaged} / ${s.total} ${t(lang, 'files')}`;
    if (s.kind === 'patch' || s.kind === 'repair') {
      return `${now}${s.kind === 'patch' ? ` → ${s.release.version}` : ''} · ${t(lang, 'size')}: ${megabytes(s.bytes, lang)} (${s.files} ${t(lang, 'files')})`;
    }
    return s.kind === 'apk' ? `${now} → ${s.release.version}` : '';
  };
  let offered = false;
  showPatch = () => {
    const s = updater.state;
    const busy = s.kind === 'checking' || s.kind === 'loading';
    const label = t(lang, LABEL[s.kind]) + (s.kind === 'loading' ? ` ${Math.round(s.percent)}%` : '');
    open.setAttribute('aria-label', label);
    open.title = label;
    open.classList.toggle('news', s.kind !== 'checking' && s.kind !== 'full');
    $('patch-state').textContent = label;
    $('patch-about').textContent = about(s);
    $('patch-facts').textContent = facts(s);
    $('patch-bar').hidden = !busy;
    const share = s.kind === 'loading' ? s.percent / 100 : s.kind === 'checking' && s.total ? s.done / s.total : 0;
    ($('patch-bar').firstElementChild as HTMLElement).style.transform = `scaleX(${share})`;
    $('patch-notes').replaceChildren(...('release' in s && s.kind !== 'repair' ? s.release.notes[lang] : []).map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    go.hidden = busy;
    if (!busy) go.textContent = t(lang, ACTION[s.kind as keyof typeof ACTION]);
    close.hidden = s.kind === 'loading';
    close.textContent = t(lang, s.kind === 'patch' || s.kind === 'repair' || s.kind === 'apk' ? 'later' : 'close');
    // Shown by itself once, over the login too: a version with a broken login must still be able to mend itself.
    // Whoever says no finds it behind the button.
    if (!offered && !busy && s.kind !== 'full' && !inWorld) {
      offered = true;
      sheet.hidden = false;
      go.focus({ preventScroll: true });
    }
  };
  updater.onChange = showPatch;
  open.hidden = false;
  open.addEventListener('click', () => {
    sheet.hidden = false;
    close.focus({ preventScroll: true });
  });
  close.addEventListener('click', () => {
    sheet.hidden = true;
    open.focus({ preventScroll: true });
  });
  go.addEventListener('click', () => {
    const s = updater.state;
    if (s.kind === 'apk') void openPage(SITE);
    else if ('release' in s) void updater.install(s.release);
    else void updater.check();
  });
  void updater.alive().catch((e: unknown) => console.warn('Updater unavailable', e));
  void updater.check();
}

boot();
