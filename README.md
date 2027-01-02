# Reincarnate

Game sandbox open world bertema Xianxia untuk Android, iPhone, dan Windows. Three.js + TypeScript, dibungkus Capacitor (HP) dan Electron (PC). Situsnya hanya memperkenalkan game dan menyediakan unduhannya; versi browser dipakai untuk pengembangan.

**Status: Fase 6 (survival).** Mengumpulkan bahan, membuat alat, memasak, dan membangun rumah sudah bisa. Hewan, binatang roh, dan monster sudah menghuni dunia, tetapi belum ada pertarungan dan obrolan.

## Menjalankan

Butuh Node.js 20.19 atau lebih baru.

```bash
npm install
```

```bash
npm run dev
```

Perintah ini menyalakan server game dan client sekaligus. Buka `http://localhost:5173` di dua jendela untuk melihat dua pemain. Untuk mencoba di HP, sambungkan ke Wi-Fi yang sama lalu buka alamat "Network" yang muncul di terminal.

| Perintah | Fungsi |
|---|---|
| `npm test` | Tes unit dan tes server |
| `npm run build` | Cek tipe dan build produksi ke `client/dist` |
| `npm start` | Server game sekaligus situs hasil build, satu alamat (`PORT`, bawaan 2567) |
| `npx tsx tools/bots.ts 8` | Mengisi server dengan 8 pemain buatan untuk uji beban |

## Kontrol

| Aksi | Desktop | Mobile |
|---|---|---|
| Bergerak | WASD / panah | Geser sisi kiri |
| Melihat | Mouse | Geser sisi kanan |
| Lari | Shift | Tombol Lari |
| Lompat | Spasi | Tombol Lompat |
| Buka/tutup payung | Spasi saat di udara | Tombol Payung |
| Memanjat | Dorong ke tebing; Spasi untuk melepas | Sama, tombol Lepas |
| Serang (tiga kali untuk kombo, sambil lari untuk tendangan terbang) | Klik kiri atau J | Tombol Serang |
| Jurus pamungkas | Klik kanan, K, atau F | Tombol Jurus |
| Emote dan kata | 1 sampai 7 | Tombol Aksi |
| Zoom | Roda mouse | - |
| Data performa | F3 | Lewat menu |

## Struktur

- `shared/`: aturan simulasi murni (gerak, terrain, konstanta), tanpa DOM atau Three.js, dipakai client dan server.
- `server/`: server game Colyseus.
- `client/`: rendering, input, kamera, kualitas grafis, dan UI.
- `app/`: proyek Android dan iPhone (Capacitor), nomor versi, dan catatan rilis (`release.json`).
- `desktop/`: program Windows (Electron) dengan pembaruan yang sama seperti di HP. Paketnya dipasang terpisah: `npm ci` di folder itu.
- `site/`: situs perkenalan, unduhan, lisensi, dan privasi.

Simulasi berjalan tetap 60 tick per detik; render diinterpolasi. Kualitas grafis dideteksi otomatis dan resolusi turun sendiri saat FPS rendah.

## Jurus dan suara

- `shared/src/moves.ts`: daftar gerakan, urutannya dipakai di jaringan. Server hanya meneruskan gerakan; belum ada kerusakan.
- `client/src/combat/moves.ts`: apa yang terjadi pada detik ke berapa (suara, sabetan, segel, guncangan). `fighter.ts` menjalankannya, `spectacle.ts` menggambar cahayanya dalam satu draw call, `stage.ts` adalah panggung 3D di situs.
- `node tools/build-moves.ts <folder BVH CMU>` membuat `client/public/moves/`. Rekaman mentahnya tidak disimpan di repo.
- `tools/voices.py` dengan naskah `tools/voices.json` membuat suara tokoh lewat VOICEVOX Core. `tools/steps.py` menyusun langkah, air, dan efek gerakan dari rekaman asli (CC0).

Sumber: gerakan dari CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu, NSF EIA-0196217). Suara dari VOICEVOX:四国めたん, VOICEVOX:中国うさぎ, VOICEVOX:雨晴はう, VOICEVOX:玄野武宏, dan VOICEVOX:九州そら; kredit ini wajib tetap ada. Lengkapnya di `site/lisensi.html`.

## Multiplayer

- Server memegang kebenaran (`server/src/world-room.ts`). Client hanya mengirim tombol yang ditekan; server menjalankan rumus gerak yang sama dan membatasi jumlah langkah per detik, jadi mempercepat game tidak membuat pemain lebih cepat.
- Client memprediksi gerakannya sendiri supaya tidak terasa lag, lalu mengoreksi bila server berbeda (`shared/src/prediction.ts`).
- Pemain lain ditampilkan 120 ms di belakang agar halus (`client/src/net/track.ts`, `client/src/world/travellers.ts`).
- Satu dunia berisi sampai 24 pemain; selebihnya masuk ke dunia baru. Waktu dan cuaca sama untuk semua.
- Koneksi putus: tempat pemain disimpan 20 detik. Tanpa server, game berjalan sendiri dan terus mencoba menyambung.

### Menaruh di internet

Hosting harus bisa menjalankan proses Node terus-menerus dan WebSocket; hosting statis saja tidak cukup. `Dockerfile` berisi server dan situsnya. Pakai HTTPS dan satu instance.

Bila situs dan server berbeda alamat, isi `VITE_SERVER_URL` (contoh `https://game.example.com`) saat build. Nilai `off` membuat versi tanpa multiplayer.

## Akun dan penyimpanan

Karakter dan tempat terakhir selalu diingat di perangkat (`client/src/net/journey.ts`). Dengan akun, keduanya juga disimpan di Supabase dan bisa dilanjutkan di perangkat lain (`client/src/net/account.ts`). Di APK, login wajib: email dan kata sandi, atau Google. Saat pengembangan di browser, login tetap pilihan, dan tanpa dua variabel di bawah tombol Masuk tidak muncul.

Login Google membuka browser HP karena Google menolak login di dalam aplikasi. Browser kembali ke `io.github.alwanfuads.reincarnate://login` dengan kode sekali pakai (PKCE). Tombolnya muncul bila Google dinyalakan di Supabase (Authentication, Providers), dan alamat kembali itu harus terdaftar di Authentication, URL Configuration.

| Variabel build | Isi |
|---|---|
| `VITE_SUPABASE_URL` | Alamat proyek Supabase |
| `VITE_SUPABASE_KEY` | Kunci *publishable*. Kunci ini memang publik; jangan pernah memakai kunci *secret* atau *service role* di sini |

Tabel dan aturan aksesnya ada di `supabase/migrations/`: tiap pemain hanya bisa membaca dan mengubah simpanannya sendiri. `supabase/test/` mengujinya di Postgres sungguhan.

## Rilis dan pembaruan

Setiap `main` berubah, `.github/workflows/pages.yml` mengetes semuanya lalu menaruh di GitHub Pages:

| Alamat | Isi |
|---|---|
| `/` | Situs (`site/`) |
| `/download/` | APK, IPA, dan EXE, masing-masing dengan berkas `.json` (ukuran, SHA-256) |
| `/patch/latest.json` | Versi terbaru, catatan rilis, dan sidik jari (SHA-256) tiap berkas game |
| `/patch/files/` | Berkas game, dinamai menurut sidik jarinya |

Cabang `claude/**` dibangun dengan cara yang sama tanpa ditaruh di internet; aplikasinya ada di bagian Artifacts.

Saat APK dibuka, `client/src/app/updater.ts` mencocokkan semua berkas di HP dengan sidik jarinya dan menanyakan patch terbaru. Pemain memilih memperbarui atau tidak. Hanya berkas yang berubah yang diunduh. Versi yang gagal menyala dibatalkan sendiri oleh [capacitor-updater](https://github.com/Cap-go/capacitor-updater); server milik pembuat plugin itu tidak dipakai.

- Rilis biasa: ubah `version` dan `notes` di `app/release.json`, lalu gabungkan ke `main`.
- Bila `app/android`, plugin Capacitor, atau `capacitor.config.json` berubah: naikkan juga `apk`. Pemain diminta mengambil APK baru. `ios` berlaku sama untuk `app/ios`, dan `desktop` untuk `desktop/main.cjs` (naikkan juga `SHELL` di sana).
- IPA tidak ditandatangani: pemain memasangnya lewat AltStore atau Sideloadly. Untuk App Store dibutuhkan akun Apple Developer berbayar.
- EXE belum bersertifikat, jadi Windows SmartScreen memberi peringatan saat pertama dibuka.
- `.github/workflows/android-update.yml`, `ios-update.yml`, dan `desktop-update.yml` memasang versi lama dan membiarkannya memperbarui diri.

Membuat APK sendiri (butuh Node.js 24, Java 21, dan Android SDK):

```bash
node tools/release.mjs 1 && npm run sync -w app && cd app/android && ./gradlew assembleDebug
```

Pengaturan repo (Settings, Secrets and variables, Actions):

| Nama | Jenis | Isi |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_KEY` | Variable | Seperti di atas. Kosong berarti proyek `reincarnate` yang tertulis di `pages.yml` |
| `SERVER_URL` | Variable | Alamat server game untuk multiplayer. Kosong berarti tanpa multiplayer |
| `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD` | Secret | Kunci tanda tangan APK, alias `reincarnate`. Tanpa ini tiap APK memakai kunci sekali pakai, sehingga APK baru hanya bisa dipasang setelah yang lama dihapus |

## Dunia

Dunia berbentuk peta Asia dari Persia sampai seluruh Jepang dan Indonesia, sekitar 5,9 x 5,3 km (batasnya `WORLD`). Garis pantai, danau, dan sungai dari Natural Earth (public domain); tinggi darat dan dalam laut dari [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM dan GMTED2010 milik USGS/NASA, ETOPO1 milik NOAA); iklim dari peta Köppen-Geiger oleh Rubel, Brugger, Haslinger, dan Auer (2017). Semuanya diringkas oleh `tools/earth.mjs` ke `shared/src/earth.ts` dan dipakai oleh `shared/src/lands.ts`. Di atas kerangka itu `tools/land.ts` membentuk reliefnya: lipatan pegunungan, erosi aliran sungai, longsor lereng, erosi tetes hujan, lalu jaringan sungai, danau, gletser, kawah, dan lava dari aliran yang sesungguhnya. Hasilnya `shared/src/relief-data.ts`, dibaca lewat `shared/src/relief.ts`; game hanya mengambil sampelnya. Buat ulang dengan `node --experimental-transform-types --import ./tools/resolve.mjs tools/land.ts`, lalu lukis ulang peta dunia. Detailnya dibuat dari satu seed (`shared/src/constants.ts`), jadi semua client mendapat dunia yang sama tanpa mengunduh peta.

| Wilayah | Letaknya di Asia |
|---|---|
| Lembah Sekte | Sichuan, di utara Sungai Yangtze |
| Suaka Sakura | Manchuria |
| Lembah Sungai | Sungai Amur |
| Hutan Bambu | Zhejiang |
| Danau Roh | Baikal |
| Taiga | Siberia |
| Padang rumput | Kazakhstan dan Mongolia |
| Pegunungan | Tibet dan Himalaya |
| Gurun | Persia |
| Savana | India |
| Hutan hujan | Nusantara |
| Negeri Iblis | barat laut, rekaan: pegunungan hitam yang tajam, ngarai lava, jurang, istana iblis dan kota mati (`realms.ts`); batasnya `DEMON_BORDER` |
| Negeri Es | timur laut, daratan pesisir Siberia timur tanpa pulau-pulaunya; batasnya `ICE_BORDER` |
| Coral Depths | terumbu karang Maladewa di Samudra Hindia, bisa diselami |

- Terrain: quadtree dengan geomorph, dibuat di Web Worker (`client/src/world/terrain.ts`, `tile.ts`). Petak yang jauh memakai jaring segitiga adaptif (`thinIndex`): rapat di lekukan dan batas warna, renggang di bagian rata. Batas galatnya `terrainSlack` di `client/src/core/quality.ts`.
- Tanaman: 3 LOD + impostor dengan transisi dither (`scatter.ts`, `shapes.ts`).
- Rumput: sel 16 m yang menipis menurut jarak (`grass.ts`).
- Pakis, azalea, iris, dan tanaman rambat di dekat kamera: `undergrowth.ts`.
- Lembah mengikuti aliran air: mata air (`SPRING`), sungai kecil (`CREEK`), air terjun (`BLUFF`), kolam (`POND`), ambang dan sungai keluar (`OUTLET`), semuanya di `shared/src/terrain.ts`.
- Teratai, koi, kuntul, itik, capung, dan jembatan merah di Lembah: `pond-life.ts`; letak jembatan: `FOOTBRIDGES`.
- Paviliun teh: letak dan bangku di `PAVILION` dan `SEATS`, bentuk di `pavilion.ts`, pose duduk dan minum di `seated.ts`. Tombol E (atau tombol di layar sentuh) untuk duduk, lalu minum; bergerak untuk berdiri.
- Rendering: material dunia dibuat lewat `surface()` di `uniforms.ts` dalam dua versi, sederhana dan PBR. Kualitas Rendah memakai versi sederhana, Sedang memakai PBR untuk bangunan dan pantulan langit HDR, Tinggi dan Ultra memakai PBR untuk semuanya, relief tanah, dan SSAO (`post.ts`).
- Jalan taman: `GARDEN_WALKS` di `shared/src/terrain.ts` (tanah di bawahnya diratakan), batunya dibuat di `client/src/world/walk.ts`.
- Ringan di HP: `sceneScale` di `quality.ts` mengecilkan gambar 3D, lalu pass terakhir `post.ts` memperbesar dan menajamkannya. Resolusi otomatis hanya mengubah gambar 3D. Suaka Sakura dilewati bila tertutup bukit (`inSight`).
- Air terjun Lembah: tebing tegaknya di `shared/src/crag.ts` (dipakai gambar dan tabrakan), airnya di `client/src/world/falls.ts` mengikuti gravitasi, posisinya `FALL_LANES`. Lumpur dan rumput tepi air diatur di `tile.ts`.
- Tekstur: KTX2, tetap terkompresi di memori GPU. Berkas induk ada di `assets/`; `node tools/compress-assets.ts [nama]` membuat isi `client/public/tex` dan GLB karakter. Jalankan lagi setelah mengubah berkas induk.
- Urutan muat: karakter terpilih, fisika, dan tanah sekitar dulu; lalu di latar belakang tekstur permukaan, Suaka Sakura, dan karakter lain (`Game.loadRest`).
- Baked lighting: `cover.ts` (worker) mencatat tinggi tanah dan penutupnya per meter, `baked-light.ts` menghitung keterbukaan ke langit sekali per tempat dan bayangan matahari hanya saat matahari bergeser. Bayangan real-time cukup untuk area dekat pemain; kualitas Rendah memakai hasil bake sepenuhnya.
- Titik tiba dan arah pandang tiap wilayah: `PLACES` dan `VIEWS` di `shared/src/net.ts`.
- Prompt berisi ukuran dari gambar referensi: `docs/prompt-referensi.md`.
- Dua istana utara: letak, tanah, tabrakan, dan rumah di `shared/src/realms.ts`; bentuknya di `client/src/world/realm-shapes.ts`, kabut, danau, cahaya roh, dan kawanan burung di `realms.ts`. Masing-masing baru dirakit saat pemain mendekat.
- Jam dan cuaca dihitung dari waktu nyata (`shared/src/heaven.ts`), 10 kali lebih cepat dan sama untuk semua pemain. Langit merah, aurora, dan salju: `uRealm` dan `frost` di `sky.ts`.
- Fosil, tambang, dan prasasti: `shared/src/relics.ts`; isi prasasti di `client/src/survival/steles.ts`.
- Reruntuhan (pelataran, kuil kecil, gerbang bulan, patung, pagoda batu) dan pohon tumbang: `shared/src/ruins.ts`; semak kering, embun beku, tanaman roh, dan kerikil di `client/src/world/undergrowth.ts`.
- Langit, cuaca, siang-malam, kabut: `sky.ts` dan `uniforms.ts`.
- Lembah awal (kolam, air terjun, rumah teh, tebing): bentuk di `shared/src/terrain.ts`, isi di `props.ts` dan `client/src/world/glen.ts`.
- Suaka Sakura: tata letak dan tabrakan di `shared/src/sanctuary.ts`, tampilan di `client/src/world/sanctuary.ts`.
- Air Suaka: tiga air terjun -> parit (`GARDEN_CREEKS`, dasar selalu menurun) -> undakan batu (`STEP`) -> kolam -> sungai kecil (`CHANNELS`) -> Lembah Sungai. Jalan menyeberang di `GARDEN_BRIDGES`.
- Setelah mengubah tanah, jalan, atau jembatan Suaka, buat ulang bangunannya (sekitar 1 menit): `node --import ./tools/resolve.mjs tools/build-sanctuary.ts`.
- Air Lembah Sungai (`shared/src/river-valley.ts`): dua air terjun (`SOURCES`) dan sungai kecil dari Suaka masuk, semuanya keluar lewat ngarai selatan (`gorgeHeight`). `riverBank` memberi jarak ke tepi dan sisi tikungan: dalam = gosong kerikil landai, luar = tebing curam. Penghuninya di `client/src/world/river-life.ts`.
- Kelopak sakura di tanah dan air mengikuti letak pohon: `petal-map.ts` (dihitung sekali di worker).
- Lembah Sungai: `shared/src/river-valley.ts`; posisi ditulis dalam piksel peta acuan.
- Bloom, sinar matahari, warna, dan pantulan air: `client/src/core/post.ts`.
- Tekstur batu, lumut, dan kerikil dibuat oleh `node tools/build-textures.ts`.
- Semua bangunan dibuat oleh `node --import ./tools/resolve.mjs tools/build-sanctuary.ts`. Jalankan ulang bila tata letak berubah.
- Patung rubah dibuat oleh `tools/build-fox.ts` (sekitar 3 menit), lalu `tools/fox-far.ts` untuk versi jauhnya; perintahnya sama.
- Batas tiap preset kualitas: `client/src/core/quality.ts`.

Menu "Waktu", "Cuaca", dan "Pindah ke" adalah alat uji. Waktu dan cuaca hanya bisa diubah saat bermain sendiri.

## Karakter

Model aslinya tidak punya kerangka atau animasi. Langkah ini mengubahnya menjadi GLB siap main (sekitar 2,8 MB); yang terakhir menambah versi ringkas untuk pemain jauh:

```bash
node tools/bake-hero.ts swordswoman <folder GLB asli> <folder cache>
```

```bash
node tools/build-heroes.ts <folder cache>
```

```bash
node --import ./tools/resolve.mjs tools/hero-far.ts
```

Titik sendi, rambut, dan kain tiap karakter diatur di `tools/heroes.ts`; gerakannya di `tools/clips.ts`. Tabrakan, memanjat, berenang, dan melayang memakai Rapier (`shared/src/physics.ts`, `movement.ts`).

### Kredit

Lisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Disederhanakan, diberi tekstur ulang, kerangka, dan animasi.

- [Anime Swordswoman - Image to 3D - SupaVoxel](https://sketchfab.com/3d-models/anime-swordswoman-image-to-3d-supavoxel-3f6e6154eaaa4e2d9693c621c8889bb0), Xavi Vidal
- [Shrine Maiden Archer - Image to 3D - Snapshapy](https://sketchfab.com/3d-models/shrine-maiden-archer-image-to-3d-snapshapy-fbe4ff55cc5c4c869a5524669a23eba1), Yara Visser
- [FENWILLOW // The Meadowlight Wanderer](https://sketchfab.com/3d-models/fenwillow-the-meadowlight-wanderer-e71b5a8e823547e981a5b035959be275), 6
- [White-Haired Swordsman](https://sketchfab.com/3d-models/white-haired-swordsman-image-to-3d-snapshapy-207fa4fd788f43e0b45f68a80410521d), Lars Keller
- [Moonlit Temple Priestess](https://sketchfab.com/3d-models/moonlit-temple-priestess-image-to-stl-aada0a9e806c449992311899b5ee7a4e), Gil Weber

Penghuni dunia yang bisa diajak bicara (`client/public/folk/`, tempat dan ucapannya di `client/src/survival/folk.ts`), juga CC BY 4.0, diubah dengan cara yang sama:

- Xue Mei: [Black-Ponytail Priestess - Image to STL](https://sketchfab.com/3d-models/black-ponytail-priestess-image-to-stl-c0a0b7be276f419681c0243c624834bc), Erin Mendes
- Zi Ying: [Purple-Haired Shinobi - Image to STL - Snapshapy](https://sketchfab.com/3d-models/purple-haired-shinobi-image-to-stl-snapshapy-0bd8e186912a422c83164f143f427ffc), Sara Marin
- Sha Yan: [Desert Mercenary Woman - Image to STL](https://sketchfab.com/3d-models/desert-mercenary-woman-image-to-stl-52ebd30caf494c36abfb0275476802de), Wen Eriksen
- Jin Yao: [Golden Sun Priestess - Image to 3D - Snapshapy](https://sketchfab.com/3d-models/golden-sun-priestess-image-to-3d-snapshapy-a8dda497ad484bc088c3e40bf1202a59), Noor Souza
- Mo Li: [Desert Sorceress - Image to 3D - Snapshapy](https://sketchfab.com/3d-models/desert-sorceress-image-to-3d-snapshapy-ca1e0859b36f478bb951ee7236cac537), Zoe Kimura

```bash
node --import ./tools/resolve.mjs tools/bake-hero.ts shinobi <folder GLB asli> <folder cache>
```

```bash
node --import ./tools/resolve.mjs tools/build-people.ts <folder cache>
```

Tanaman kampung dan alat, juga CC BY 4.0, disederhanakan dan disesuaikan warnanya:

- Pisang dan monstera: [Tropical Plants Pack M02P](https://sketchfab.com/3d-models/tropical-plants-pack-m02p-2f093afb792742438f0f7ba7eaab90f0), MozzarellaARC (`tools/build-plants.ts`)
- Kapak, beliung, palu: [WEAPONS PACK (LOWPOLY PRO)](https://sketchfab.com/3d-models/weapons-pack-lowpoly-pro-094a428a5dc54bb1a7a06eabae6b7f87), 00amza (`tools/build-tools.ts`)

Hewan, binatang roh, dan monster (`client/public/folk/`) juga CC BY 4.0, diambil lewat [ancientlightelf/AF](https://github.com/ancientlightelf/AF); segitiga dan teksturnya dikurangi, sebagian teksturnya dilukis ulang:

- Semua selain kuda: `xiuxian-clay-models`, gaojing-ops
- Kuda: "Horse", MAXDESIGN-3D

```bash
node tools/build-folk.ts <folder models dari AF>
```

## Survival

Peta dunia (`client/public/map.webp`) dilukis oleh `node --experimental-transform-types --import ./tools/resolve.mjs tools/world-map.ts`; jalankan lagi setelah bentuk dunia berubah.

Resep, harga, dan aturan lapar ada di `shared/src/craft.ts`; bahan yang tergeletak di `forage.ts`; aturan bangunan di `homes.ts`; bagian dalam istana dan rumah lama di `rooms.ts`. Tas dan rumah disimpan di perangkat, dan di tabel `packs` bila pemain login. Pohon dan batu yang diambil tumbuh kembali. Semua ini hanya aktif saat bermain sendiri, karena server belum mengenalnya.

## Rencana

1. Fondasi ✅
2. Dunia: terrain, langit, air, rumput, pohon, LOD ✅
3. Karakter: GLB, animasi, fisika Rapier, lobby ✅
4. Multiplayer: Colyseus ✅
5. Penyimpanan: login dan Supabase ✅
6. Survival, crafting, bangunan ✅ (baru saat bermain sendiri)
7. Pertarungan, kultivasi, makhluk roh
8. Sosial, misi, sekte, boss
9. Landing page, audio, optimasi, deploy
