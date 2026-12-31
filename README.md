# Reincarnate

Game sandbox open world bertema Xianxia di browser, untuk mobile dan desktop. Three.js + TypeScript.

**Status: Fase 2 (dunia).** Belum ada multiplayer, penyimpanan, crafting, atau pertarungan.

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
| Utara | Gunung Salju |
| Timur | Hutan Bambu |
| Selatan | Danau Roh |
| Barat | Gurun Kuno |

- Terrain: quadtree dengan geomorph, dibuat di Web Worker (`client/src/world/terrain.ts`, `tile.ts`).
- Tanaman: 3 LOD + impostor dengan transisi dither (`scatter.ts`, `shapes.ts`).
- Rumput: sel 16 m yang menipis menurut jarak (`grass.ts`).
- Langit, cuaca, siang-malam, kabut: `sky.ts` dan `uniforms.ts`.
- Batas tiap preset kualitas: `client/src/core/quality.ts`.

Menu "Waktu", "Cuaca", dan "Pindah ke" adalah alat uji; nantinya diatur server.

## Rencana

1. Fondasi ✅
2. Dunia: terrain, langit, air, rumput, pohon, LOD ✅
3. Karakter: GLB, animasi, fisika Rapier
4. Multiplayer: Colyseus
5. Penyimpanan: login dan Google Sheets
6. Survival, crafting, bangunan
7. Pertarungan, kultivasi, makhluk roh
8. Sosial, misi, sekte, boss
9. Landing page, audio, optimasi, deploy
