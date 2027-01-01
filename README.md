# Reincarnate

Game sandbox open world bertema Xianxia di browser, untuk mobile dan desktop. Three.js + TypeScript.

**Status: Fase 3 (karakter dan lobby), ditambah wilayah Suaka Sakura dan Lembah Sungai.** Belum ada multiplayer, penyimpanan, crafting, atau pertarungan.

## Menjalankan

Butuh Node.js 20.19 atau lebih baru.

```bash
npm install
```

```bash
npm run dev
```

Buka `http://localhost:5173`. Untuk mencoba di HP, sambungkan ke Wi-Fi yang sama lalu buka alamat "Network" yang muncul di terminal.

| Perintah | Fungsi |
|---|---|
| `npm test` | Tes unit |
| `npm run build` | Cek tipe dan build produksi ke `client/dist` |

## Kontrol

| Aksi | Desktop | Mobile |
|---|---|---|
| Bergerak | WASD / panah | Geser sisi kiri |
| Melihat | Mouse | Geser sisi kanan |
| Lari | Shift | Tombol Lari |
| Lompat | Spasi | Tombol Lompat |
| Buka/tutup payung | Spasi saat di udara | Tombol Payung |
| Memanjat | Dorong ke tebing; Spasi untuk melepas | Sama, tombol Lepas |
| Zoom | Roda mouse | - |
| Data performa | F3 | Lewat menu |

## Struktur

- `shared/`: aturan simulasi murni (gerak, terrain, konstanta), tanpa DOM atau Three.js, supaya server Fase 4 memakai rumus yang sama.
- `client/`: rendering, input, kamera, kualitas grafis, dan UI.

Simulasi berjalan tetap 60 tick per detik; render diinterpolasi. Kualitas grafis dideteksi otomatis dan resolusi turun sendiri saat FPS rendah.

## Dunia

Dunia 4 x 4 km dibuat dari satu seed (`shared/src/constants.ts`), jadi semua client mendapat dunia yang sama tanpa mengunduh peta.

| Arah | Bioma |
|---|---|
| Tengah | Lembah Sekte |
| -Z | Gunung Salju |
| +X | Hutan Bambu |
| +Z | Danau Roh |
| -X | Gurun Kuno |
| +X -Z (600, -600) | Suaka Sakura: istana, taman, kolam koi, patung rubah ekor sembilan |
| +X -Z (600, -1000) | Lembah Sungai: desa berpagar di depan gerbang suaka |

- Terrain: quadtree dengan geomorph, dibuat di Web Worker (`client/src/world/terrain.ts`, `tile.ts`).
- Tanaman: 3 LOD + impostor dengan transisi dither (`scatter.ts`, `shapes.ts`).
- Rumput: sel 16 m yang menipis menurut jarak (`grass.ts`).
- Langit, cuaca, siang-malam, kabut: `sky.ts` dan `uniforms.ts`.
- Lembah awal (kolam, air terjun, rumah teh, tebing): bentuk di `shared/src/terrain.ts`, isi di `props.ts` dan `client/src/world/glen.ts`.
- Suaka Sakura: tata letak dan tabrakan di `shared/src/sanctuary.ts`, tampilan di `client/src/world/sanctuary.ts`.
- Lembah Sungai: `shared/src/river-valley.ts`; posisi ditulis dalam piksel peta acuan.
- Bloom, sinar matahari, warna, dan pantulan air: `client/src/core/post.ts`.
- Tekstur batu, lumut, dan kerikil dibuat oleh `node tools/build-textures.ts`.
- Semua bangunan dibuat oleh `node --import ./tools/resolve.mjs tools/build-sanctuary.ts`. Jalankan ulang bila tata letak berubah.
- Patung rubah dibuat oleh `tools/build-fox.ts` (sekitar 3 menit), lalu `tools/fox-far.ts` untuk versi jauhnya; perintahnya sama.
- Batas tiap preset kualitas: `client/src/core/quality.ts`.

Menu "Waktu", "Cuaca", dan "Pindah ke" adalah alat uji; nantinya diatur server.

## Karakter

Model aslinya tidak punya kerangka atau animasi. Dua langkah ini mengubahnya menjadi GLB siap main (sekitar 2,5 MB):

```bash
node tools/bake-hero.ts swordswoman <folder GLB asli> <folder cache>
```

```bash
node tools/build-heroes.ts <folder cache>
```

Titik sendi, rambut, dan kain tiap karakter diatur di `tools/heroes.ts`; gerakannya di `tools/clips.ts`. Tabrakan, memanjat, berenang, dan melayang memakai Rapier (`shared/src/physics.ts`, `movement.ts`).

### Kredit

Lisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Disederhanakan, diberi tekstur ulang, kerangka, dan animasi.

- [Anime Swordswoman - Image to 3D - SupaVoxel](https://sketchfab.com/3d-models/anime-swordswoman-image-to-3d-supavoxel-3f6e6154eaaa4e2d9693c621c8889bb0), Xavi Vidal
- [Shrine Maiden Archer - Image to 3D - Snapshapy](https://sketchfab.com/3d-models/shrine-maiden-archer-image-to-3d-snapshapy-fbe4ff55cc5c4c869a5524669a23eba1), Yara Visser

## Rencana

1. Fondasi ✅
2. Dunia: terrain, langit, air, rumput, pohon, LOD ✅
3. Karakter: GLB, animasi, fisika Rapier, lobby ✅
4. Multiplayer: Colyseus
5. Penyimpanan: login dan Google Sheets
6. Survival, crafting, bangunan
7. Pertarungan, kultivasi, makhluk roh
8. Sosial, misi, sekte, boss
9. Landing page, audio, optimasi, deploy
