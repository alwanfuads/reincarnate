import '@fontsource/marcellus/latin.css';
import './style.css';
import { setUpHeroes } from './heroes';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const header = document.querySelector('header')!;

// Parallax: each layer moves by its depth times how far its section is from the middle of the screen.
const layers = [...document.querySelectorAll<HTMLElement>('[data-depth]')].map((el) => ({
  el, depth: Number(el.dataset.depth), home: el.closest<HTMLElement>('figure, article, section')!,
}));
let [lookX, lookY, x, y, due] = [0, 0, 0, 0, false];
const draw = (): void => {
  due = false;
  header.classList.toggle('solid', scrollY > 40);
  if (calm) return;
  x += (lookX - x) * 0.08;
  y += (lookY - y) * 0.08;
  const places = layers.map(({ home }) => home.getBoundingClientRect());
  layers.forEach(({ el, depth, home }, i) => {
    const r = places[i]!;
    if (r.bottom < -200 || r.top > innerHeight + 200) return;
    const first = home.id === 'awal';
    const off = first ? r.top : r.top + r.height / 2 - innerHeight / 2;
    // A frame only has a small margin around its picture.
    const limit = first ? Infinity : r.height * 0.055;
    const shift = Math.max(-limit, Math.min(limit, -off * depth));
    el.style.transform = `translate3d(${first ? x * depth * -90 : 0}px, ${shift + (first ? y * depth * -50 : 0)}px, 0)`;
  });
  if (Math.abs(lookX - x) + Math.abs(lookY - y) > 0.004) ask();
};
const ask = (): void => {
  if (due) return;
  due = true;
  requestAnimationFrame(draw);
};
addEventListener('scroll', ask, { passive: true });
addEventListener('resize', ask);
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || scrollY > innerHeight) return;
  lookX = (e.clientX / innerWidth) * 2 - 1;
  lookY = (e.clientY / innerHeight) * 2 - 1;
  ask();
}, { passive: true });
draw();

// Nobody needs a broken picture where a face should be.
const photo = document.querySelector<HTMLImageElement>('#dev-foto')!;
photo.addEventListener('error', () => photo.remove());
if (photo.complete && photo.naturalWidth === 0 && photo.currentSrc) photo.remove();

// The clip plays by itself only while it can be seen, and not for people who asked for less motion or data.
const film = document.querySelector<HTMLVideoElement>('#film')!;
const thrifty = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
setUpHeroes(thrifty);
if (!calm && !thrifty) {
  let stopped = false;
  let ours = false;
  new IntersectionObserver(([e]) => {
    if (e!.isIntersecting && !stopped) void film.play().catch(() => {});
    else if (!e!.isIntersecting && !film.paused) {
      ours = true;
      film.pause();
    }
  }, { threshold: 0.35 }).observe(film);
  // Whoever pauses it wants it to stay that way.
  film.addEventListener('pause', () => {
    stopped = !ours;
    ours = false;
  });
}

// A few petals drift across the first scene while it is on screen.
const canvas = document.querySelector<HTMLCanvasElement>('#petals')!;
const pen = canvas.getContext('2d');
if (pen && !calm) {
  const petals = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), z: 0.4 + Math.random() * 0.9, a: Math.random() * 6.3 }));
  let seen = false;
  let last = 0;
  const fit = (): void => {
    const k = Math.min(devicePixelRatio, 2);
    canvas.width = canvas.clientWidth * k;
    canvas.height = canvas.clientHeight * k;
  };
  const fall = (now: number): void => {
    if (!seen) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const { width: w, height: h } = canvas;
    pen.clearRect(0, 0, w, h);
    for (const p of petals) {
      p.x -= dt * 0.035 * p.z;
      p.y += dt * 0.055 * p.z;
      p.a += dt * 1.4 * p.z;
      if (p.y > 1.05 || p.x < -0.05) [p.x, p.y] = [0.2 + Math.random(), -0.05];
      const size = (h / 130) * p.z;
      pen.setTransform(Math.cos(p.a), Math.sin(p.a), -Math.sin(p.a), Math.cos(p.a), (p.x + Math.sin(p.a) * 0.008) * w, p.y * h);
      pen.fillStyle = `rgb(${236 + p.z * 12} ${170 + p.z * 30} 196 / ${0.45 + p.z * 0.35})`;
      pen.beginPath();
      pen.ellipse(0, 0, size, size * (0.35 + 0.25 * Math.abs(Math.sin(p.a * 1.7))), 0, 0, 7);
      pen.fill();
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    requestAnimationFrame(fall);
  };
  addEventListener('resize', fit);
  fit();
  new IntersectionObserver(([e]) => {
    const now = e!.isIntersecting;
    if (now && !seen) requestAnimationFrame((t) => { last = t; fall(t); });
    seen = now;
  }).observe(canvas);
}

// Version, size and notes come from the files of the current release.
interface Apk { file: string; size: number; sha256: string; version: string }
const json = (url: string): Promise<unknown> => fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
const buttons = document.querySelectorAll<HTMLAnchorElement>('[data-apk]');
json('./download/apk.json').then((v) => {
  const apk = v as Apk;
  for (const b of buttons) {
    b.href = `./download/${encodeURIComponent(apk.file)}`;
    b.download = apk.file;
  }
  const mb = (apk.size / 1e6).toLocaleString('id', { maximumFractionDigits: 0 });
  for (const f of document.querySelectorAll('[data-facts]')) f.textContent = `Versi ${apk.version} · ${mb} MB · Gratis · Android 8 ke atas`;
  const sum = document.querySelector<HTMLElement>('#sum')!;
  sum.textContent = `SHA-256 berkas: ${apk.sha256}`;
  sum.hidden = false;
}).catch(() => {
  for (const b of buttons) {
    b.textContent = 'APK segera hadir';
    b.removeAttribute('href');
    b.setAttribute('aria-disabled', 'true');
  }
});
json('./patch/latest.json').then((v) => {
  const { version, notes } = v as { version: string; notes: { id: string[] } };
  const box = document.querySelector<HTMLElement>('#notes')!;
  box.querySelector('h3')!.textContent = `Yang baru di versi ${version}`;
  box.querySelector('ul')!.replaceChildren(...notes.id.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  box.hidden = false;
}).catch(() => {});
