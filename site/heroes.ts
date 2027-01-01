import type { HeroId, MoveId } from '@reincarnate/shared';
import type { Stage } from '../client/src/combat/stage';
import type { Sound } from '../client/src/combat/sound';

interface Act { id: MoveId; name: string; from: string; combo?: boolean }
interface Hero { name: string; path: string; story: string; acts: readonly Act[] }

const COMMON: readonly Act[] = [
  { id: 'salute', name: 'Salam kepalan', from: 'Bao quan li: telapak menutup kepalan, salam sebelum berlatih wushu.' },
  { id: 'wave', name: 'Sapa', from: '' },
  { id: 'cheer', name: 'Sorak', from: '' },
];
const HEROES: Record<HeroId, Hero> = {
  swordswoman: {
    name: 'Yue Lan', path: 'Pendekar Pedang', story: 'Pedang bulan dari puncak berkabut. Jubah malamnya menyimpan peta bintang sekte yang hilang.',
    acts: [
      { id: 'strike1', name: 'Kombo pedang', combo: true, from: 'Tebas, sapu, dan tusuk pedang jian, ditutup tendangan kupu-kupu (xuan zi) dari wushu.' },
      { id: 'skill', name: 'Starfall Blades', from: 'Putaran kupu-kupu (butterfly twist) di dalam segel delapan trigram.' },
      { id: 'leap', name: 'Tendangan terbang', from: 'Tendangan loncat, direkam dari gerakan orang sungguhan.' },
      { id: 'kata', name: 'Kata Bassai', from: 'Bassai, kata karate yang berarti menembus benteng.' },
      { id: 'taichi', name: 'Tai chi', from: 'Aliran tangan tai chi, pelan dan tanpa putus.' },
      ...COMMON,
    ],
  },
  swordsman: {
    name: 'Bai Ye', path: 'Pendekar Malam', story: 'Rambutnya memutih dalam satu malam gerhana. Sejak itu katananya tidak pernah masuk sarung.',
    acts: [
      { id: 'strike1', name: 'Kombo katana', combo: true, from: 'Tebas dari atas, sapu datar, tusuk, lalu tendangan kupu-kupu (xuan zi) dari wushu.' },
      { id: 'skill', name: 'Crimson Eclipse', from: 'Iai: badan merendah dengan pedang di pinggul, lalu tiga tebasan dalam satu tarikan napas.' },
      { id: 'leap', name: 'Tendangan terbang', from: 'Tendangan loncat, direkam dari gerakan orang sungguhan.' },
      { id: 'kata', name: 'Kata Empi', from: 'Empi, kata karate yang meniru burung layang-layang, dengan pedang di tangan.' },
      { id: 'taichi', name: 'Tai chi', from: 'Aliran tangan tai chi, pelan dan tanpa putus.' },
      ...COMMON,
    ],
  },
  archer: {
    name: 'Hong Ying', path: 'Pemanah Kuil', story: 'Penjaga kuil di tepi kolam. Satu anak panahnya cukup untuk menenangkan roh yang gelisah.',
    acts: [
      { id: 'strike1', name: 'Kombo panah', combo: true, from: 'Tembakan cepat, tembakan berlutut, lalu lompatan berputar dari kata Empi.' },
      { id: 'skill', name: 'Ninefold Crimson Arrow', from: 'Hassetsu, delapan tahap kyudo: busur diangkat tinggi, ditarik penuh, lalu dilepas.' },
      { id: 'leap', name: 'Lompatan putar', from: 'Lompatan berputar, direkam dari gerakan orang sungguhan.' },
      { id: 'kata', name: 'Kata Empi', from: 'Empi, kata karate yang meniru burung layang-layang.' },
      { id: 'taichi', name: 'Tai chi', from: 'Aliran tangan tai chi, pelan dan tanpa putus.' },
      ...COMMON,
    ],
  },
  wanderer: {
    name: 'Fern Willow', path: 'Pengembara Padang', story: 'Peri dari padang yang jauh. Tongkatnya menuntun langkah, dan rumput berbunga di tempat ia singgah.',
    acts: [
      { id: 'strike1', name: 'Kombo tongkat', combo: true, from: 'Pi gun (hantam dari atas), sao gun (sapuan), dan chuo gun (tusukan), jurus dasar tongkat panjang wushu.' },
      { id: 'skill', name: 'Verdant Bloom', from: 'Tongkat diputar di atas kepala seperti baling-baling, lalu ditancapkan.' },
      { id: 'leap', name: 'Lompat galah', from: 'Tongkat menahan badan, dua kaki menendang ke depan.' },
      { id: 'kata', name: 'Bunga tongkat', from: 'Wu hua gun: tongkat berputar di kiri dan kanan badan seperti kelopak bunga.' },
      { id: 'taichi', name: 'Tongkat tai chi', from: 'Lingkaran pelan dengan tongkat, berat badan mengalir dari kaki ke kaki.' },
      { id: 'salute', name: 'Salam', from: 'Tangan di dada dan badan sedikit membungkuk.' },
      ...COMMON.slice(1),
    ],
  },
  priestess: {
    name: 'Ling Xi', path: 'Pendeta Bulan', story: 'Penjaga kuil cahaya bulan. Tongkat sabitnya menyimpan satu malam purnama yang tidak pernah usai.',
    acts: [
      { id: 'strike1', name: 'Kombo tongkat bulan', combo: true, from: 'Pi gun (hantam dari atas), sao gun (sapuan), dan chuo gun (tusukan), jurus dasar tongkat panjang wushu.' },
      { id: 'skill', name: 'Moonlit Sanctum', from: 'Tongkat diputar di atas kepala, lalu ditancapkan; lingkaran cahaya terbuka di sekelilingnya.' },
      { id: 'leap', name: 'Lompat galah', from: 'Tongkat menahan badan, dua kaki menendang ke depan.' },
      { id: 'kata', name: 'Bunga tongkat', from: 'Wu hua gun: tongkat berputar di kiri dan kanan badan seperti kelopak bunga.' },
      { id: 'taichi', name: 'Tongkat tai chi', from: 'Lingkaran pelan dengan tongkat, berat badan mengalir dari kaki ke kaki.' },
      { id: 'salute', name: 'Salam', from: 'Tangan di dada dan badan sedikit membungkuk.' },
      ...COMMON.slice(1),
    ],
  },
};

/** Class of the section, which picks its picture and colour. */
const BACKDROP: Record<HeroId, string> = { swordswoman: 'moon', swordsman: 'moon', archer: 'shrine', wanderer: 'meadow', priestess: 'moon' };

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** The heroes in 3D. Everything heavy is fetched only when the section comes near. */
export function setUpHeroes(thrifty: boolean): void {
  const section = $('tokoh');
  const canvas = $<HTMLCanvasElement>('panggung');
  const poster = $<HTMLImageElement>('poster');
  const status = $('status');
  const origin = $('asal');
  const bubble = $('ucap');
  const list = $('jurus');
  const wake = $<HTMLButtonElement>('hidupkan');
  const mute = $<HTMLButtonElement>('bisu');
  const picks = [...section.querySelectorAll<HTMLButtonElement>('.pick button')];
  let hero: HeroId = 'swordswoman';
  let stage: Stage | null = null;
  let sound: Sound | null = null;
  let loading: Promise<void> | null = null;
  let near = false;
  let quiet = 0;

  const showActs = (): void => {
    list.replaceChildren(...HEROES[hero].acts.map((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = a.name;
      b.dataset.move = a.id;
      b.className = a.id === 'skill' ? 'strong' : '';
      b.disabled = !section.classList.contains('live');
      b.addEventListener('click', () => {
        origin.textContent = a.from;
        stage?.play(a.id, a.combo);
      });
      return b;
    }));
  };
  const ready = (on: boolean): void => {
    section.classList.toggle('live', on);
    for (const b of list.querySelectorAll('button')) b.disabled = !on;
  };

  const load = (): Promise<void> => (loading ??= (async () => {
    wake.hidden = true;
    status.textContent = 'Memuat tokoh 3D…';
    const [{ Stage }, { Sound }] = await Promise.all([import('../client/src/combat/stage'), import('../client/src/combat/sound')]);
    sound = new Sound('./');
    sound.on = mute.getAttribute('aria-pressed') === 'true';
    stage = new Stage(canvas, './', sound, matchMedia('(pointer: coarse)').matches);
    stage.onSay = (cue) => {
      bubble.firstElementChild!.textContent = cue.ja;
      bubble.lastElementChild!.textContent = cue.id;
      bubble.hidden = false;
      clearTimeout(quiet);
      quiet = window.setTimeout(() => (bubble.hidden = true), 1100 + cue.for * 1000);
    };
    stage.onMove = (move) => {
      const first = move === 'strike2' || move === 'strike3' ? 'strike1' : move;
      for (const b of list.querySelectorAll<HTMLElement>('button')) b.classList.toggle('now', b.dataset.move === first);
    };
    await bring();
  })().catch((e: unknown) => {
    // No WebGL 2, or no connection: the pictures stay, and trying again is possible.
    console.warn('The 3D heroes could not be shown', e);
    status.textContent = 'Tokoh 3D belum bisa ditampilkan di perangkat atau koneksi ini.';
    loading = stage = null;
    wake.textContent = 'Coba lagi';
    wake.hidden = false;
  }));
  const bring = async (): Promise<void> => {
    const wanted = hero;
    await stage!.cue(wanted);
    if (wanted !== hero) return;
    stage!.run(near && !document.hidden);
    status.textContent = '';
    ready(true);
  };

  const choose = (id: HeroId): void => {
    if (id === hero) return;
    hero = id;
    const h = HEROES[id];
    section.className = BACKDROP[id];
    for (const b of picks) b.setAttribute('aria-pressed', String(b.dataset.hero === id));
    $('tokoh-nama').textContent = h.name;
    $('tokoh-jalan').textContent = h.path;
    $('tokoh-kisah').textContent = h.story;
    canvas.setAttribute('aria-label', `${h.name} dalam 3D. Geser untuk memutar, sentuh untuk menyapa.`);
    poster.src = poster.src.replace(/swordswoman|archer|wanderer/, id);
    poster.hidden = false;
    origin.textContent = '';
    bubble.hidden = true;
    showActs();
    if (!stage) return;
    status.textContent = `Memuat ${h.name}…`;
    bring().catch((e: unknown) => {
      console.warn('The hero could not be loaded', e);
      status.textContent = `${h.name} belum bisa dimuat. Periksa koneksi, lalu pilih lagi.`;
    });
  };
  for (const b of picks) b.addEventListener('click', () => choose(b.dataset.hero as HeroId));
  showActs();

  // A drag turns, a tap is a touch.
  let finger = -1;
  let [fromX, moved] = [0, 0];
  canvas.addEventListener('pointerdown', (e) => {
    finger = e.pointerId;
    fromX = e.clientX;
    moved = 0;
    if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    moved += Math.abs(e.movementX) + Math.abs(e.movementY);
    stage?.drag(e.clientX - fromX);
    fromX = e.clientX;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerId === finger && moved < 10) stage?.touch(e.clientX, e.clientY);
    finger = -1;
  });
  canvas.addEventListener('pointercancel', () => (finger = -1));
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') stage?.drag(e.key === 'ArrowLeft' ? -24 : 24);
    else if (e.key === 'Enter' || e.key === ' ') {
      const r = canvas.getBoundingClientRect();
      stage?.touch(r.left + r.width / 2, r.top + r.height / 2);
    } else return;
    e.preventDefault();
  });
  for (const type of ['pointerdown', 'pointerup', 'keydown']) section.addEventListener(type, () => sound?.wake(hero), { capture: true, passive: true });
  mute.addEventListener('click', () => {
    const on = mute.getAttribute('aria-pressed') !== 'true';
    mute.setAttribute('aria-pressed', String(on));
    mute.textContent = on ? 'Suara: nyala' : 'Suara: mati';
    if (sound) sound.on = on;
  });

  const watch = (): void => {
    stage?.run(near && !document.hidden && section.classList.contains('live'));
    if (!near || document.hidden) sound?.sleep();
  };
  wake.addEventListener('click', () => void load());
  wake.hidden = !thrifty;
  new IntersectionObserver(([e]) => {
    near = e!.isIntersecting;
    if (near && !thrifty) void load();
    watch();
  }, { rootMargin: '300px 0px' }).observe(section);
  document.addEventListener('visibilitychange', watch);
  new ResizeObserver(() => stage?.resize()).observe(canvas);
}
