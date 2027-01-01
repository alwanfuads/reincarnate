const STRINGS = {
  id: {
    loginFirst: 'Masuk untuk bermain', loginMissing: 'Login belum tersedia', google: 'Lanjutkan dengan Google', or: 'atau dengan email', googleFailed: 'Login Google tidak selesai. Coba lagi.',
    accountNeeded: 'Masuk dulu untuk bermain. Karakter dan tempat terakhir Anda tersimpan di akun.',
    patch: 'Data game', checkNow: 'Periksa lagi', later: 'Nanti saja', updateNow: 'Perbarui', repairNow: 'Perbaiki', getApk: 'Unduh APK baru', retry: 'Coba lagi',
    pChecking: 'Memeriksa data…', pFull: 'Data lengkap', pPatch: 'Ada patch baru', pRepair: 'Data kurang', pBroken: 'Data rusak', pApk: 'Perlu APK baru', pLoading: 'Mengunduh', pFailed: 'Unduhan gagal',
    dFull: 'Semua berkas game lengkap dan ini versi terbaru.', dOffline: 'Semua berkas game lengkap. Patch baru belum bisa diperiksa karena tidak ada koneksi.',
    dPatch: 'Hanya berkas yang berubah yang diunduh. Tidak perlu memasang ulang APK, dan Anda boleh melewatinya.', dRepair: 'Sebagian berkas game hilang atau rusak. Unduh lagi berkas itu supaya game berjalan normal.',
    dBroken: 'Sebagian berkas game hilang atau rusak dan belum bisa diperbaiki. Sambungkan internet lalu periksa lagi, atau pasang ulang APK.', dApk: 'Versi ini mengubah bagian aplikasi yang tidak bisa diganti dari dalam game. Unduh APK terbaru dari situs resmi.',
    dLoading: 'Biarkan game terbuka. Setelah selesai, game dimulai ulang sendiri.', dFailed: 'Unduhan terputus. Berkas yang sudah selesai tidak diunduh ulang.', files: 'berkas', size: 'Ukuran unduhan', version: 'Versi',
    account: 'Masuk', myAccount: 'Akun', email: 'Email', password: 'Kata sandi', login: 'Masuk', register: 'Daftar', logout: 'Keluar', erase: 'Hapus akun',
    accountWhy: 'Simpan karakter dan tempat terakhir Anda, lalu lanjutkan di perangkat lain. Tanpa akun pun tetap bisa bermain.', signedInAs: 'Masuk sebagai',
    eraseSure: 'Tekan sekali lagi untuk menghapus akun dan simpanannya selamanya.', saveOk: 'Perjalanan tersimpan otomatis.', saveBad: 'Belum bisa menyimpan. Akan dicoba lagi.', wait: 'Tunggu sebentar…',
    wrongLogin: 'Email atau kata sandi salah.', weakPassword: 'Kata sandi terlalu lemah. Pakai minimal 8 karakter.', badEmail: 'Alamat email tidak valid.', emailTaken: 'Email ini sudah terdaftar. Silakan masuk.',
    confirmEmail: 'Periksa email Anda dan buka tautan konfirmasinya, lalu masuk.', tooMany: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', noSignup: 'Pendaftaran belum dibuka untuk email ini.', accountFailed: 'Akun tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.',
    name: 'Nama', namePlaceholder: 'Nama pengelana', solo: 'Bermain sendiri', connecting: 'Menyambung…', online: 'pemain di sini', lost: 'Menyambung ulang…',
    outdated: 'Versi baru tersedia. Muat ulang halaman untuk bermain bersama.', joined: 'datang', left: 'pergi', serverTime: 'Diatur server saat bermain bersama',
    enter: 'Masuk ke dunia', resume: 'Lanjutkan', close: 'Kembali', paused: 'Jeda', settings: 'Pengaturan',
    chooseHero: 'Pilih karakter', changeHero: 'Ganti karakter', loadingHero: 'Memuat karakter…',
    quality: 'Kualitas grafis', language: 'Bahasa',
    low: 'Rendah', medium: 'Sedang', high: 'Tinggi', ultra: 'Ultra',
    attack: 'Serang', skill: 'Jurus', emote: 'Aksi', sound: 'Suara dan dialog', salute: 'Salam', wave: 'Sapa', cheer: 'Sorak', giggle: 'Tertawa', proud: 'Bangga', kata: 'Jurus silat', taichi: 'Tai chi',
    jump: 'Lompat', sprint: 'Lari', stamina: 'Stamina', menu: 'Menu', debug: 'Tampilkan data performa',
    glide: 'Payung', fold: 'Tutup', letGo: 'Lepas', sit: 'Duduk', drink: 'Minum teh', stand: 'Berdiri',
    keys: 'WASD bergerak · Mouse melihat · Shift lari · Spasi lompat · Klik kiri atau J serang · Klik kanan atau K jurus · 1–7 aksi · E duduk dan minum · F3 performa · Esc jeda',
    touch: 'Geser sisi kiri untuk bergerak dan sisi kanan untuk melihat',
    moves: 'Dorong ke tebing untuk memanjat. Tekan lompat lagi di udara untuk membuka payung. Serang tiga kali untuk kombo, atau sambil berlari untuk tendangan terbang.',
    failed: 'Sebagian data game gagal dimuat. Periksa koneksi, lalu muat ulang halaman.',
    loading: 'Menyiapkan dunia…', time: 'Waktu', weather: 'Cuaca', travel: 'Pindah ke', auto: 'Otomatis',
    morning: 'Pagi', noon: 'Siang', dusk: 'Senja', night: 'Malam', clear: 'Cerah', cloudy: 'Berawan', rain: 'Hujan',
    valley: 'Lembah Sekte', sakura: 'Suaka Sakura', river: 'Lembah Sungai', snow: 'Gunung Salju', bamboo: 'Hutan Bambu', lake: 'Danau Roh', desert: 'Gurun Kuno',
    unsupported: 'Perangkat atau browser ini tidak mendukung WebGL 2, jadi game tidak bisa dijalankan.',
    gpuLost: 'Koneksi ke GPU terputus. Muat ulang halaman jika gambar tidak kembali.',
  },
  en: {
    loginFirst: 'Log in to play', loginMissing: 'Login is not available yet', google: 'Continue with Google', or: 'or with email', googleFailed: 'The Google login was not completed. Try again.',
    accountNeeded: 'Log in to play. Your character and last place are kept in your account.',
    patch: 'Game data', checkNow: 'Check again', later: 'Not now', updateNow: 'Update', repairNow: 'Repair', getApk: 'Get the new APK', retry: 'Try again',
    pChecking: 'Checking data…', pFull: 'Data complete', pPatch: 'New patch', pRepair: 'Data missing', pBroken: 'Data damaged', pApk: 'New APK needed', pLoading: 'Downloading', pFailed: 'Download failed',
    dFull: 'All game files are complete and this is the latest version.', dOffline: 'All game files are complete. New patches could not be checked without a connection.',
    dPatch: 'Only changed files are downloaded. There is no need to reinstall the APK, and you may skip it.', dRepair: 'Some game files are missing or damaged. Download them again so the game runs properly.',
    dBroken: 'Some game files are missing or damaged and cannot be repaired yet. Connect to the internet and check again, or reinstall the APK.', dApk: 'This version changes parts of the app that cannot be replaced from inside the game. Get the latest APK from the official site.',
    dLoading: 'Keep the game open. It restarts by itself when done.', dFailed: 'The download was interrupted. Finished files are not downloaded again.', files: 'files', size: 'Download size', version: 'Version',
    account: 'Log in', myAccount: 'Account', email: 'Email', password: 'Password', login: 'Log in', register: 'Register', logout: 'Log out', erase: 'Delete account',
    accountWhy: 'Keep your character and last place, and continue on another device. You can also play without an account.', signedInAs: 'Logged in as',
    eraseSure: 'Press once more to delete the account and its saved journey for good.', saveOk: 'Your journey is saved automatically.', saveBad: 'Could not save yet. It will be tried again.', wait: 'One moment…',
    wrongLogin: 'Wrong email or password.', weakPassword: 'That password is too weak. Use at least 8 characters.', badEmail: 'That email address is not valid.', emailTaken: 'This email is already registered. Please log in.',
    confirmEmail: 'Open the confirmation link in your email, then log in.', tooMany: 'Too many attempts. Try again in a few minutes.', noSignup: 'Registration is not open for this email.', accountFailed: 'The account service cannot be reached. Check your connection and try again.',
    name: 'Name', namePlaceholder: 'Traveller name', solo: 'Playing alone', connecting: 'Connecting…', online: 'players here', lost: 'Reconnecting…',
    outdated: 'A new version is available. Reload the page to play together.', joined: 'arrived', left: 'left', serverTime: 'Set by the server while playing together',
    enter: 'Enter the world', resume: 'Resume', close: 'Back', paused: 'Paused', settings: 'Settings',
    chooseHero: 'Choose a character', changeHero: 'Change character', loadingHero: 'Loading character…',
    quality: 'Graphics quality', language: 'Language',
    low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra',
    attack: 'Attack', skill: 'Skill', emote: 'Emote', sound: 'Sound and voices', salute: 'Salute', wave: 'Wave', cheer: 'Cheer', giggle: 'Giggle', proud: 'Proud', kata: 'Forms', taichi: 'Tai chi',
    jump: 'Jump', sprint: 'Sprint', stamina: 'Stamina', menu: 'Menu', debug: 'Show performance data',
    glide: 'Umbrella', fold: 'Close', letGo: 'Let go', sit: 'Sit down', drink: 'Drink tea', stand: 'Stand up',
    keys: 'WASD move · Mouse look · Shift sprint · Space jump · Left click or J attack · Right click or K skill · 1–7 emotes · E sit and drink · F3 performance · Esc pause',
    touch: 'Drag the left side to move and the right side to look',
    moves: 'Push into a cliff to climb. Press jump again in the air to open the umbrella. Attack three times for a combo, or while sprinting for a flying kick.',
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
