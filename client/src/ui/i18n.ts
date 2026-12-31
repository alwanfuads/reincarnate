const STRINGS = {
  id: {
    tagline: 'Lahir kembali di lembah para kultivator',
    play: 'Mulai', resume: 'Lanjutkan', paused: 'Jeda', quality: 'Kualitas grafis', language: 'Bahasa',
    low: 'Rendah', medium: 'Sedang', high: 'Tinggi', ultra: 'Ultra',
    jump: 'Lompat', sprint: 'Lari', stamina: 'Stamina', menu: 'Menu', debug: 'Tampilkan data performa',
    keys: 'WASD bergerak · Mouse melihat · Shift lari · Spasi lompat · F3 performa · Esc jeda',
    touch: 'Geser sisi kiri untuk bergerak dan sisi kanan untuk melihat',
    loading: 'Menyiapkan dunia…', time: 'Waktu', weather: 'Cuaca', travel: 'Pindah ke', auto: 'Otomatis',
    morning: 'Pagi', noon: 'Siang', dusk: 'Senja', night: 'Malam', clear: 'Cerah', cloudy: 'Berawan', rain: 'Hujan',
    valley: 'Lembah Sekte', snow: 'Gunung Salju', bamboo: 'Hutan Bambu', lake: 'Danau Roh', desert: 'Gurun Kuno',
    unsupported: 'Perangkat atau browser ini tidak mendukung WebGL 2, jadi game tidak bisa dijalankan.',
    lost: 'Koneksi ke GPU terputus. Muat ulang halaman jika gambar tidak kembali.',
  },
  en: {
    tagline: 'Reborn in the valley of cultivators',
    play: 'Play', resume: 'Resume', paused: 'Paused', quality: 'Graphics quality', language: 'Language',
    low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra',
    jump: 'Jump', sprint: 'Sprint', stamina: 'Stamina', menu: 'Menu', debug: 'Show performance data',
    keys: 'WASD move · Mouse look · Shift sprint · Space jump · F3 performance · Esc pause',
    touch: 'Drag the left side to move and the right side to look',
    loading: 'Preparing the world…', time: 'Time', weather: 'Weather', travel: 'Travel to', auto: 'Automatic',
    morning: 'Morning', noon: 'Noon', dusk: 'Dusk', night: 'Night', clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain',
    valley: 'Sect Valley', snow: 'Snow Mountains', bamboo: 'Bamboo Forest', lake: 'Spirit Lake', desert: 'Ancient Desert',
    unsupported: 'This device or browser does not support WebGL 2, so the game cannot run.',
    lost: 'The GPU connection was lost. Reload the page if the picture does not return.',
  },
} as const;

export type Lang = keyof typeof STRINGS;
export type StringKey = keyof (typeof STRINGS)['id'];

export const isLang = (v: unknown): v is Lang => v === 'id' || v === 'en';
export const t = (lang: Lang, key: StringKey): string => STRINGS[lang][key];

/** Fills every [data-t] (text) and [data-t-label] (aria-label) element. */
export function translatePage(lang: Lang): void {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) {
    el.textContent = t(lang, el.dataset.t as StringKey);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-t-label]')) {
    el.setAttribute('aria-label', t(lang, el.dataset.tLabel as StringKey));
  }
}
