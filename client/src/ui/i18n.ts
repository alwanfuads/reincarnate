const STRINGS = {
  id: {
    account: 'Masuk', myAccount: 'Akun', email: 'Email', password: 'Kata sandi', login: 'Masuk', register: 'Daftar', logout: 'Keluar', erase: 'Hapus akun',
    accountWhy: 'Simpan karakter dan tempat terakhir Anda, lalu lanjutkan di perangkat lain. Tanpa akun pun tetap bisa bermain.', signedInAs: 'Masuk sebagai',
    eraseSure: 'Tekan sekali lagi untuk menghapus akun dan simpanannya selamanya.', saveOk: 'Perjalanan tersimpan otomatis.', saveBad: 'Belum bisa menyimpan. Akan dicoba lagi.', wait: 'Tunggu sebentar…',
    wrongLogin: 'Email atau kata sandi salah.', weakPassword: 'Kata sandi terlalu lemah. Pakai minimal 8 karakter.', badEmail: 'Alamat email tidak valid.', emailTaken: 'Email ini sudah terdaftar. Silakan masuk.',
    confirmEmail: 'Periksa email Anda dan buka tautan konfirmasinya, lalu masuk.', tooMany: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', noSignup: 'Pendaftaran belum dibuka untuk email ini.', accountFailed: 'Akun tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.',
    name: 'Nama', namePlaceholder: 'Nama pengelana', solo: 'Bermain sendiri', connecting: 'Menyambung…', online: 'pemain di sini', lost: 'Menyambung ulang…',
    outdated: 'Versi baru tersedia. Muat ulang halaman untuk bermain bersama.', joined: 'datang', left: 'pergi', serverTime: 'Diatur server saat bermain bersama',
    enter: 'Masuk ke dunia', resume: 'Lanjutkan', close: 'Kembali', paused: 'Jeda', settings: 'Pengaturan',
    chooseHero: 'Pilih karakter', changeHero: 'Ganti karakter', loadingHero: 'Memuat karakter…',
    credits: 'Model karakter', creditNote: 'CC BY 4.0. Disederhanakan, diberi tekstur ulang, kerangka, dan animasi.', quality: 'Kualitas grafis', language: 'Bahasa',
    low: 'Rendah', medium: 'Sedang', high: 'Tinggi', ultra: 'Ultra',
    jump: 'Lompat', sprint: 'Lari', stamina: 'Stamina', menu: 'Menu', debug: 'Tampilkan data performa',
    glide: 'Payung', fold: 'Tutup', letGo: 'Lepas', sit: 'Duduk', drink: 'Minum teh', stand: 'Berdiri',
    keys: 'WASD bergerak · Mouse melihat · Shift lari · Spasi lompat · E duduk dan minum · F3 performa · Esc jeda',
    touch: 'Geser sisi kiri untuk bergerak dan sisi kanan untuk melihat',
    moves: 'Dorong ke tebing untuk memanjat. Tekan lompat lagi di udara untuk membuka payung.',
    failed: 'Sebagian data game gagal dimuat. Periksa koneksi, lalu muat ulang halaman.',
    loading: 'Menyiapkan dunia…', time: 'Waktu', weather: 'Cuaca', travel: 'Pindah ke', auto: 'Otomatis',
    morning: 'Pagi', noon: 'Siang', dusk: 'Senja', night: 'Malam', clear: 'Cerah', cloudy: 'Berawan', rain: 'Hujan',
    valley: 'Lembah Sekte', sakura: 'Suaka Sakura', river: 'Lembah Sungai', snow: 'Gunung Salju', bamboo: 'Hutan Bambu', lake: 'Danau Roh', desert: 'Gurun Kuno',
    unsupported: 'Perangkat atau browser ini tidak mendukung WebGL 2, jadi game tidak bisa dijalankan.',
    gpuLost: 'Koneksi ke GPU terputus. Muat ulang halaman jika gambar tidak kembali.',
  },
  en: {
    account: 'Log in', myAccount: 'Account', email: 'Email', password: 'Password', login: 'Log in', register: 'Register', logout: 'Log out', erase: 'Delete account',
    accountWhy: 'Keep your character and last place, and continue on another device. You can also play without an account.', signedInAs: 'Logged in as',
    eraseSure: 'Press once more to delete the account and its saved journey for good.', saveOk: 'Your journey is saved automatically.', saveBad: 'Could not save yet. It will be tried again.', wait: 'One moment…',
    wrongLogin: 'Wrong email or password.', weakPassword: 'That password is too weak. Use at least 8 characters.', badEmail: 'That email address is not valid.', emailTaken: 'This email is already registered. Please log in.',
    confirmEmail: 'Open the confirmation link in your email, then log in.', tooMany: 'Too many attempts. Try again in a few minutes.', noSignup: 'Registration is not open for this email.', accountFailed: 'The account service cannot be reached. Check your connection and try again.',
    name: 'Name', namePlaceholder: 'Traveller name', solo: 'Playing alone', connecting: 'Connecting…', online: 'players here', lost: 'Reconnecting…',
    outdated: 'A new version is available. Reload the page to play together.', joined: 'arrived', left: 'left', serverTime: 'Set by the server while playing together',
    enter: 'Enter the world', resume: 'Resume', close: 'Back', paused: 'Paused', settings: 'Settings',
    chooseHero: 'Choose a character', changeHero: 'Change character', loadingHero: 'Loading character…',
    credits: 'Character models', creditNote: 'CC BY 4.0. Simplified, re-textured, rigged and animated.', quality: 'Graphics quality', language: 'Language',
    low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra',
    jump: 'Jump', sprint: 'Sprint', stamina: 'Stamina', menu: 'Menu', debug: 'Show performance data',
    glide: 'Umbrella', fold: 'Close', letGo: 'Let go', sit: 'Sit down', drink: 'Drink tea', stand: 'Stand up',
    keys: 'WASD move · Mouse look · Shift sprint · Space jump · E sit and drink · F3 performance · Esc pause',
    touch: 'Drag the left side to move and the right side to look',
    moves: 'Push into a cliff to climb. Press jump again in the air to open the umbrella.',
    failed: 'Some game data could not be loaded. Check your connection, then reload the page.',
    loading: 'Preparing the world…', time: 'Time', weather: 'Weather', travel: 'Travel to', auto: 'Automatic',
    morning: 'Morning', noon: 'Noon', dusk: 'Dusk', night: 'Night', clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain',
    valley: 'Sect Valley', sakura: 'Sakura Sanctuary', river: 'River Valley', snow: 'Snow Mountains', bamboo: 'Bamboo Forest', lake: 'Spirit Lake', desert: 'Ancient Desert',
    unsupported: 'This device or browser does not support WebGL 2, so the game cannot run.',
    gpuLost: 'The GPU connection was lost. Reload the page if the picture does not return.',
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
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-t-hint]')) el.placeholder = t(lang, el.dataset.tHint as StringKey);
}
