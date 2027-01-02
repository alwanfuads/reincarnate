const STRINGS = {
  id: {
    healing: 'Healing Pill', qi: 'Qi Pill', hp: 'HP', mp: 'Mana', exp: 'EXP', worldMap: 'Peta dunia', closer: 'Perbesar', farther: 'Perkecil', whereAmI: 'Posisi saya', shop: 'Shop', profile: 'Profile', username: 'Username', peace: 'Peace', pvp: 'PVP', level: 'Level', gold: 'Gold', gems: 'Diamond', buyGold: 'Beli dengan Gold', buyGems: 'Beli dengan Diamond', sell: 'Jual', sellAll: 'Jual semua', nothing: 'Belum ada yang bisa dijual.', gemsFrom: 'Diamond didapat dari naik level.', ready: 'Selesai', pinned: 'Di slot cepat', pin: 'Taruh di slot cepat',
    noMana: 'Mana belum cukup.', poor: 'Gold atau Diamond belum cukup.', rise: 'Anda bangkit kembali.', nameFirst: 'Isi username dulu.', nameTaken: 'Username sudah dipakai. Coba yang lain.', duelOn: 'PVP menyala. Pemain lain yang PVP bisa menyerang Anda.', duelAlone: 'PVP menyala, tetapi belum ada pemain lain di sini.', duelHeld: 'Tidak bisa Peace di tengah pertarungan.', beaten: 'Anda kalah dalam duel.',
    wood: 'Kayu', cane: 'Bambu', stone: 'Batu', straw: 'Jerami', herb: 'Lingzhi', mushroom: 'Jamur', peach: 'Persik', soup: 'Sup jamur', tonic: 'Ramuan lingzhi', axe: 'Kapak', pick: 'Beliung', hammer: 'Palu',
    clay: 'Tanah liat', ore: 'Bijih besi', plank: 'Papan', brick: 'Bata', coal: 'Arang', iron: 'Besi', glass: 'Kaca', gear: 'Gear', bun: 'Bakpao', feast: 'Hidangan istana', steelaxe: 'Steel Axe', steelpick: 'Steel Pickaxe',
    chair: 'Kursi', throne: 'Singgasana', shelf: 'Rak', rug: 'Permadani', lamp: 'Lampu', workbench: 'Workbench', kiln: 'Kiln', range: 'Kompor', kitchen: 'Dapur', anvil: 'Anvil', generator: 'Generator',
    goIn: 'Masuk', goOut: 'Keluar', running: 'Generator menyala. Lampu terang dan hasil kerja bertambah.', fuelled: 'Generator sudah penuh arang.', needCoal: 'Perlu arang. Buat di Kiln.',
    floor: 'Lantai', wall: 'Dinding', window: 'Jendela', door: 'Pintu', rail: 'Pagar', stairs: 'Tangga', roof: 'Atap', stove: 'Api unggun', bed: 'Kasur', table: 'Meja', lantern: 'Lentera', remove: 'Bongkar', refund: 'Bahan kembali',
    bag: 'Bag', craft: 'Craft', trade: 'Trade', build: 'Build', goHome: 'Pulang', make: 'Buat', swap: 'Tukar', owned: 'Sudah punya', done: 'selesai', max: '(penuh)', eat: 'Makan', sip: 'Minum', emptyBag: 'Bag masih kosong. Ranting, batu, dan jerami ada di sekitar pohon.',
    fed: 'Kenyang', starving: 'Lapar', boosted: 'hasil kerja lebih banyak', notHungry: 'Belum perlu.', take: 'Ambil', talk: 'Bicara dengan', pluck: 'Petik persik', mine: 'Pecah batu', chop: 'Tebang pohon', chopPeach: 'Tebang pohon persik', chopPine: 'Tebang pinus', chopBamboo: 'Tebang bambu', chopSakura: 'Tebang sakura', needAxe: 'Perlu kapak', needPick: 'Perlu beliung', sleep: 'Tidur sampai pagi', cook: 'Masak',
    finish: 'Selesai', place: 'Pasang', turn: 'Putar', placeHint: 'Arahkan, lalu tekan Pasang', removeHint: 'Tekan Pasang untuk membongkar', pointAt: 'Arahkan ke bagian rumah', needHammer: 'Buat palu dulu di Craft.', aloneOnly: 'Membangun hanya bisa saat bermain sendiri.',
    taken: 'Sudah ada bangunan di sini', needFloor: 'Perlu lantai di bawahnya', needWall: 'Perlu dinding di dekatnya', holds: 'Masih menopang bagian lain', joinFloor: 'Harus menyambung ke lantai lain', steep: 'Tanahnya terlalu miring', wet: 'Terlalu dekat dengan air', inWay: 'Ada yang menghalangi', sacred: 'Tidak boleh membangun di sini', limit: 'Batas bangunan sudah tercapai', costs: 'Bahan belum cukup', full: 'Bag penuh untuk barang ini.', hungry: 'Lapar. Kerja jadi lambat, makanlah sesuatu.',
    g_gather: 'Kumpulkan bahan di sekitar pohon', g_axe: 'Buka Bag lalu Craft: buat kapak', g_chop: 'Tebang pohon untuk kayu', g_hammer: 'Buka Bag lalu Craft: buat palu', g_floor: 'Tekan Build, pasang lantai di tanah datar', g_walls: 'Pasang dinding, jendela, dan pintu', g_roof: 'Pasang atap di atas dinding', g_bed: 'Buat kasur, supaya ini jadi rumah', g_workbench: 'Pasang Workbench untuk membuat papan', g_kiln: 'Pasang Kiln untuk bata, arang, dan besi', g_anvil: 'Pasang Anvil untuk alat baja', g_generator: 'Pasang Generator, beri arang, lalu lampu menyala',
    loginFirst: 'Masuk untuk bermain', loginMissing: 'Login belum tersedia', google: 'Lanjutkan dengan Google', or: 'atau dengan email', googleFailed: 'Login Google tidak selesai. Coba lagi.',
    accountNeeded: 'Progres Anda tersimpan di akun.',
    patch: 'Data game', checkNow: 'Periksa lagi', later: 'Nanti saja', updateNow: 'Perbarui', repairNow: 'Perbaiki', getApk: 'Unduh versi baru', retry: 'Coba lagi',
    pChecking: 'Memeriksa data…', pFull: 'Data lengkap', pPatch: 'Ada patch baru', pRepair: 'Data kurang', pBroken: 'Data rusak', pApk: 'Perlu pasang versi baru', pLoading: 'Mengunduh', pFailed: 'Unduhan gagal',
    dFull: 'Semua berkas game lengkap dan ini versi terbaru.', dOffline: 'Semua berkas game lengkap. Patch baru belum bisa diperiksa karena tidak ada koneksi.',
    dPatch: 'Hanya berkas yang berubah yang diunduh. Tidak perlu memasang ulang game, dan Anda boleh melewatinya.', dRepair: 'Sebagian berkas game hilang atau rusak. Unduh lagi berkas itu supaya game berjalan normal.',
    dBroken: 'Sebagian berkas game hilang atau rusak dan belum bisa diperbaiki. Sambungkan internet lalu periksa lagi, atau pasang ulang game.', dApk: 'Versi ini mengubah bagian aplikasi yang tidak bisa diganti dari dalam game. Unduh yang terbaru dari situs resmi.',
    dLoading: 'Biarkan game terbuka. Setelah selesai, game dimulai ulang sendiri.', dFailed: 'Unduhan terputus. Berkas yang sudah selesai tidak diunduh ulang.', files: 'berkas', size: 'Ukuran unduhan', version: 'Versi',
    account: 'Login', myAccount: 'Profile', email: 'Email', password: 'Kata sandi', login: 'Login', register: 'Daftar', logout: 'Logout', erase: 'Hapus akun',
    accountWhy: 'Simpan karakter dan tempat terakhir Anda, lalu lanjutkan di perangkat lain. Tanpa akun pun tetap bisa bermain.', signedInAs: 'Masuk sebagai',
    eraseSure: 'Tekan sekali lagi untuk menghapus akun dan simpanannya selamanya.', saveOk: 'Tersimpan otomatis', saveBad: 'Belum bisa menyimpan. Akan dicoba lagi.', wait: 'Tunggu sebentar…',
    wrongLogin: 'Email atau kata sandi salah.', weakPassword: 'Kata sandi terlalu lemah. Pakai minimal 8 karakter.', badEmail: 'Alamat email tidak valid.', emailTaken: 'Email ini sudah terdaftar. Silakan masuk.',
    confirmEmail: 'Periksa email Anda dan buka tautan konfirmasinya, lalu masuk.', tooMany: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', noSignup: 'Pendaftaran belum dibuka untuk email ini.', accountFailed: 'Akun tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.',
    name: 'Nama', namePlaceholder: 'Nama pengelana', solo: 'Bermain sendiri', connecting: 'Menyambung…', online: 'pemain di sini', lost: 'Menyambung ulang…',
    outdated: 'Versi baru tersedia. Muat ulang halaman untuk bermain bersama.', joined: 'datang', left: 'pergi', serverTime: 'Diatur server saat bermain bersama',
    enter: 'Enter World', resume: 'Lanjutkan', close: 'Kembali', paused: 'Jeda', settings: 'Pengaturan',
    chooseHero: 'Pilih karakter', changeHero: 'Ganti karakter', loadingHero: 'Memuat karakter…',
    quality: 'Kualitas grafis', language: 'Bahasa',
    low: 'Rendah', medium: 'Sedang', high: 'Tinggi', ultra: 'Ultra',
    attack: 'Attack', skill: 'Skill', emote: 'Emote', sound: 'Suara dan dialog', salute: 'Salute', wave: 'Wave', cheer: 'Cheer', giggle: 'Giggle', proud: 'Proud', kata: 'Kata', taichi: 'Tai Chi',
    jump: 'Jump', sprint: 'Sprint', stamina: 'Stamina', menu: 'Menu', debug: 'Tampilkan data performa',
    glide: 'Umbrella', fold: 'Tutup', letGo: 'Lepas', sit: 'Duduk', drink: 'Minum teh', stand: 'Berdiri',
    keys: 'WASD bergerak · Mouse melihat · Shift sprint · Spasi jump · Klik kiri atau J attack · Klik kanan atau K skill · 1–7 emote · E ambil, bicara, duduk · M peta dunia · Z X C item cepat · B bag · G build · P PVP · F3 performa · Esc jeda',
    touch: 'Geser sisi kiri untuk bergerak dan sisi kanan untuk melihat',
    moves: 'Dorong ke tebing untuk memanjat. Jump lagi di udara untuk membuka payung, supaya jatuh tidak melukai. Attack tiga kali untuk kombo, atau sambil sprint untuk tendangan terbang.',
    failed: 'Sebagian data game gagal dimuat. Periksa koneksi, lalu muat ulang halaman.',
    loading: 'Menyiapkan dunia…', time: 'Waktu', weather: 'Cuaca', travel: 'Pindah ke', auto: 'Otomatis',
    morning: 'Pagi', noon: 'Siang', dusk: 'Senja', night: 'Malam', clear: 'Cerah', cloudy: 'Berawan', rain: 'Hujan',
    valley: 'Sect Valley', sakura: 'Sakura Sanctuary', river: 'River Valley', snow: 'Snow Mountains', bamboo: 'Bamboo Forest', lake: 'Spirit Lake', desert: 'Ancient Desert',
    unsupported: 'Perangkat atau browser ini tidak mendukung WebGL 2, jadi game tidak bisa dijalankan.',
    gpuLost: 'Koneksi ke GPU terputus. Muat ulang halaman jika gambar tidak kembali.',
  },
  en: {
    healing: 'Healing Pill', qi: 'Qi Pill', hp: 'HP', mp: 'Mana', exp: 'EXP', worldMap: 'World map', closer: 'Zoom in', farther: 'Zoom out', whereAmI: 'Where I am', shop: 'Shop', profile: 'Profile', username: 'Username', peace: 'Peace', pvp: 'PVP', level: 'Level', gold: 'Gold', gems: 'Diamond', buyGold: 'Buy with Gold', buyGems: 'Buy with Diamonds', sell: 'Sell', sellAll: 'Sell all', nothing: 'Nothing to sell yet.', gemsFrom: 'Diamonds come from new levels.', ready: 'Done', pinned: 'In a quick slot', pin: 'Put in a quick slot',
    noMana: 'Not enough mana.', poor: 'Not enough Gold or Diamonds.', rise: 'You rise again.', nameFirst: 'Choose a username first.', nameTaken: 'That username is taken. Try another.', duelOn: 'PVP is on. Others with PVP can attack you.', duelAlone: 'PVP is on, but nobody else is here yet.', duelHeld: 'No Peace in the middle of a fight.', beaten: 'You lost the duel.',
    wood: 'Wood', cane: 'Bamboo', stone: 'Stone', straw: 'Straw', herb: 'Lingzhi', mushroom: 'Mushroom', peach: 'Peach', soup: 'Mushroom soup', tonic: 'Lingzhi tonic', axe: 'Axe', pick: 'Pickaxe', hammer: 'Hammer',
    clay: 'Clay', ore: 'Iron ore', plank: 'Plank', brick: 'Brick', coal: 'Charcoal', iron: 'Iron', glass: 'Glass', gear: 'Gear', bun: 'Steamed buns', feast: 'Palace feast', steelaxe: 'Steel Axe', steelpick: 'Steel Pickaxe',
    chair: 'Chair', throne: 'Throne', shelf: 'Shelf', rug: 'Rug', lamp: 'Lamp', workbench: 'Workbench', kiln: 'Kiln', range: 'Stove', kitchen: 'Kitchen', anvil: 'Anvil', generator: 'Generator',
    goIn: 'Go in', goOut: 'Go out', running: 'The generator runs. Lamps shine and work yields more.', fuelled: 'The generator is full of charcoal.', needCoal: 'Needs charcoal. Make it in a kiln.',
    floor: 'Floor', wall: 'Wall', window: 'Window', door: 'Door', rail: 'Railing', stairs: 'Steps', roof: 'Roof', stove: 'Campfire', bed: 'Bed', table: 'Table', lantern: 'Lantern', remove: 'Take down', refund: 'Materials return',
    bag: 'Bag', craft: 'Craft', trade: 'Trade', build: 'Build', goHome: 'Go home', make: 'Make', swap: 'Trade', owned: 'You have one', done: 'done', max: '(full)', eat: 'Eat', sip: 'Drink', emptyBag: 'The bag is empty. Branches, stones and straw lie around the trees.',
    fed: 'Fed', starving: 'Hungry', boosted: 'work yields more', notHungry: 'Not needed yet.', take: 'Take', talk: 'Talk to', pluck: 'Pick peaches', mine: 'Break rock', chop: 'Fell tree', chopPeach: 'Fell peach tree', chopPine: 'Fell pine', chopBamboo: 'Cut bamboo', chopSakura: 'Fell cherry tree', needAxe: 'Needs an axe', needPick: 'Needs a pick', sleep: 'Sleep until morning', cook: 'Cook',
    finish: 'Done', place: 'Place', turn: 'Turn', placeHint: 'Aim, then press Place', removeHint: 'Press Place to take it down', pointAt: 'Point at part of a house', needHammer: 'Make a wooden hammer first.', aloneOnly: 'Building only works while playing alone.',
    taken: 'Something is already here', needFloor: 'Needs a floor below', needWall: 'Needs a wall nearby', holds: 'Something still rests on it', joinFloor: 'Must join another floor', steep: 'The ground is too steep', wet: 'Too close to the water', inWay: 'Something is in the way', sacred: 'Building is not allowed here', limit: 'The building limit is reached', costs: 'Not enough materials', full: 'The bag holds no more of this.', hungry: 'Hungry. Work is slow, eat something.',
    g_gather: 'Gather materials around the trees', g_axe: 'Make an axe: open Bag, then Craft', g_chop: 'Fell trees for wood', g_hammer: 'Make a hammer: open Bag, then Craft', g_floor: 'Press Build and lay a floor on level ground', g_walls: 'Put up walls, windows and a door', g_roof: 'Put a roof on the walls', g_bed: 'Make a bed, and it becomes a home', g_workbench: 'Put up a workbench for planks', g_kiln: 'Put up a kiln for bricks, charcoal and iron', g_anvil: 'Put up an anvil for steel tools', g_generator: 'Put up a generator and feed it charcoal to light the lamps',
    loginFirst: 'Log in to play', loginMissing: 'Login is not available yet', google: 'Continue with Google', or: 'or with email', googleFailed: 'The Google login was not completed. Try again.',
    accountNeeded: 'Your progress is kept in your account.',
    patch: 'Game data', checkNow: 'Check again', later: 'Not now', updateNow: 'Update', repairNow: 'Repair', getApk: 'Get the new version', retry: 'Try again',
    pChecking: 'Checking data…', pFull: 'Data complete', pPatch: 'New patch', pRepair: 'Data missing', pBroken: 'Data damaged', pApk: 'New version to install', pLoading: 'Downloading', pFailed: 'Download failed',
    dFull: 'All game files are complete and this is the latest version.', dOffline: 'All game files are complete. New patches could not be checked without a connection.',
    dPatch: 'Only changed files are downloaded. There is no need to reinstall the game, and you may skip it.', dRepair: 'Some game files are missing or damaged. Download them again so the game runs properly.',
    dBroken: 'Some game files are missing or damaged and cannot be repaired yet. Connect to the internet and check again, or reinstall the game.', dApk: 'This version changes parts of the app that cannot be replaced from inside the game. Get the latest one from the official site.',
    dLoading: 'Keep the game open. It restarts by itself when done.', dFailed: 'The download was interrupted. Finished files are not downloaded again.', files: 'files', size: 'Download size', version: 'Version',
    account: 'Log in', myAccount: 'Profile', email: 'Email', password: 'Password', login: 'Log in', register: 'Register', logout: 'Log out', erase: 'Delete account',
    accountWhy: 'Keep your character and last place, and continue on another device. You can also play without an account.', signedInAs: 'Logged in as',
    eraseSure: 'Press once more to delete the account and its saved journey for good.', saveOk: 'Saved automatically', saveBad: 'Could not save yet. It will be tried again.', wait: 'One moment…',
    wrongLogin: 'Wrong email or password.', weakPassword: 'That password is too weak. Use at least 8 characters.', badEmail: 'That email address is not valid.', emailTaken: 'This email is already registered. Please log in.',
    confirmEmail: 'Open the confirmation link in your email, then log in.', tooMany: 'Too many attempts. Try again in a few minutes.', noSignup: 'Registration is not open for this email.', accountFailed: 'The account service cannot be reached. Check your connection and try again.',
    name: 'Name', namePlaceholder: 'Traveller name', solo: 'Playing alone', connecting: 'Connecting…', online: 'players here', lost: 'Reconnecting…',
    outdated: 'A new version is available. Reload the page to play together.', joined: 'arrived', left: 'left', serverTime: 'Set by the server while playing together',
    enter: 'Enter World', resume: 'Resume', close: 'Back', paused: 'Paused', settings: 'Settings',
    chooseHero: 'Choose a character', changeHero: 'Change character', loadingHero: 'Loading character…',
    quality: 'Graphics quality', language: 'Language',
    low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra',
    attack: 'Attack', skill: 'Skill', emote: 'Emote', sound: 'Sound and voices', salute: 'Salute', wave: 'Wave', cheer: 'Cheer', giggle: 'Giggle', proud: 'Proud', kata: 'Kata', taichi: 'Tai Chi',
    jump: 'Jump', sprint: 'Sprint', stamina: 'Stamina', menu: 'Menu', debug: 'Show performance data',
    glide: 'Umbrella', fold: 'Close', letGo: 'Let go', sit: 'Sit down', drink: 'Drink tea', stand: 'Stand up',
    keys: 'WASD move · Mouse look · Shift sprint · Space jump · Left click or J attack · Right click or K skill · 1–7 emotes · E take, talk, sit · M world map · Z X C quick items · B bag · G build · P PVP · F3 performance · Esc pause',
    touch: 'Drag the left side to move and the right side to look',
    moves: 'Push into a cliff to climb. Jump again in the air to open the umbrella, so that falls do no harm. Attack three times for a combo, or while sprinting for a flying kick.',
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
