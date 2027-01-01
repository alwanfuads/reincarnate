# Prompt: bangun adegan 3D sesuai gambar referensi

Cara pakai: lampirkan gambar, lalu salin **Bagian A** ditambah **satu** blok dari Bagian B yang sesuai gambarnya.
Posisi dalam % diukur dari gambar. Jarak dalam meter adalah **perkiraan**, dihitung dari ukuran benda yang diasumsikan, karena satu foto tidak menyimpan data kedalaman.

---

## Bagian A: aturan umum (selalu disertakan)

```text
Kamu adalah environment artist senior dan engineer Three.js. Bangun ulang gambar terlampir sebagai adegan 3D yang bisa dijelajahi. Gambar itu adalah target, bukan inspirasi: jangan menambah, memindah, atau mengganti elemen utamanya.

SATUAN
- 1 unit = 1 meter. Manusia 1,75 m. Pintu 2,1 m. Anak tangga 0,16 m. Pagar 1,0 m.
- Posisi di gambar ditulis x% (0 kiri, 100 kanan) dan y% (0 atas, 100 bawah).
- Hitung jarak benda: jarak = tinggi_asli / (2 × tan(FOV/2) × tinggi_di_gambar). FOV vertikal, tinggi_di_gambar sebagai pecahan 0–1.
- Contoh: patung 7,5 m, mengisi 38% tinggi gambar, FOV 45° → 7,5 / (0,828 × 0,38) = 24 m.

URUTAN KERJA
1. Tulis tabel semua benda yang terlihat: nama, x%, y%, lebar%, tinggi%, ukuran asli (m), jarak (m), bahan, warna hex. Jangan menulis kode sebelum tabel selesai.
2. Kunci kamera: tinggi mata, FOV, arah. Kamera ini tidak boleh berubah selama penyesuaian.
3. Blockout: kotak abu-abu pada posisi dan ukuran dari tabel. Render, lalu cocokkan dengan gambar.
4. Setelah posisi cocok, baru buat bentuk, bahan, tumbuhan, dan terakhir cahaya.

KOMPOSISI KEDALAMAN (wajib ada keempatnya)
- Depan, 1–8 m: benda yang membingkai gambar, detail penuh.
- Tengah, 8–60 m: subjek utama.
- Jauh, 60–300 m: pepohonan dan bangunan, kontras menurun.
- Latar, 300 m ke atas: gunung, warnanya mendekati warna langit.

REALISME
- Satu sumber cahaya matahari, arahnya dibaca dari bayangan di gambar. Cahaya langit mengisi bayangan, jadi bayangan tidak hitam.
- Kabut bertambah menurut jarak dan lebih tebal di tempat rendah.
- Batu: pecahan dan retakan, lumut hanya di sisi atas. Bukan bola halus.
- Pohon: batang bercabang, tajuk dari gugusan daun dengan celah langit. Atas terang, bawah gelap. Bukan bola polos.
- Tumbuhan berkelompok dengan ruang kosong di antaranya. Jangan disebar merata. Ukuran bervariasi ±30%.
- Air: pantulan, dasar terlihat di tepi dangkal, warna makin gelap di tempat dalam.
- Warna diambil dari gambar. Saturasi tidak melebihi gambar.

LARANGAN
- Jangan menambah rumput tinggi atau pohon yang tidak ada di gambar.
- Jangan menutupi subjek utama dengan tanaman di depan kamera.
- Jangan ada tekstur yang berulang terlihat, benda melayang, atau bidang tanah kosong yang luas.

LOGIKA ALAM (jawab dulu sebelum membentuk tanah)
- Asal air: hujan dan kabut meresap di gunung berhutan, keluar sebagai mata air di kaki batu, lalu mengalir. Air selalu turun, tidak pernah muncul dari puncak bukit yang terpisah.
- Terbentuknya kolam: air terjun mengikis cekungan di bawahnya, batu besar menahan air di ujung hilir. Terdalam di bawah air terjun, makin dangkal ke arah keluar.
- Jalan keluar: setiap kolam punya ambang dan sungai keluar yang menuju sungai lebih besar.
- Batu: besar, bersudut, dan berlumut di bawah tebing; kecil dan bulat di hilir. Setiap batu menapak, tidak melayang.
- Sabuk tumbuhan dari air ke darat: air, kerikil gundul bekas banjir, lumut dan iris di tempat tenang, pakis di daerah percikan, semak di tanah lembap, pinus di tanah kering.
- Tanah terbuka: rumput TIDAK menutupi semuanya. Serasah cokelat dan tanah di bawah pohon karena kurang cahaya, tanah padat di jalur yang diinjak, tanah terkikis di lereng, tebing tanah di tepi sungai. Di hutan, tanah lebih luas daripada rumput.
- Kabut: udara dingin mengalir turun dan mengendap di kaki tebing, bukan di puncak.
- Penghuni: teratai berakar di lumpur teluk yang tenang, ekor kucing (cattail) di tepi dangkal, koi di air terbuka, kuntul di air dangkal, itik, kura-kura berjemur di kayu, katak di daun teratai, capung di atasnya.
- Jalan tidak pernah memotong aliran air. Di titik silang selalu ada jembatan; untuk gaya Jepang kuno: lengkung, kayu lak merah, kepala tiang perunggu.
- Kayu hanyut tersangkut di tepi, di tempat banjir meninggalkannya.

KOREKSI (ulang sampai lolos)
- Render dari kamera terkunci dengan rasio yang sama, taruh bersebelahan dengan gambar.
- Tulis selisih tiap benda: posisi (% gambar), ukuran (%), warna.
- Perbaiki 5 selisih terbesar, lalu render lagi.
- Lolos bila posisi benda utama meleset ≤ 3% lebar gambar dan ukurannya ≤ 10%.
- Di akhir, tunjukkan render bersebelahan dengan gambar dan sebutkan dengan jujur apa yang masih berbeda.

TEKNIS
- Three.js + TypeScript. Instancing dan LOD untuk tumbuhan dan batu, impostor untuk pohon jauh.
- Target HP: < 120 draw call dan < 250 ribu segitiga. Target desktop: < 400 dan < 1,5 juta. Laporkan angka hasil ukur.
```

---

## Bagian B1: Lembah (rasio 1344×750)

```text
KAMERA: tinggi mata 2 m di atas air, di tepi kolam yang dekat, FOV vertikal 50°, hampir datar.
CAHAYA: pagi, matahari rendah dari kiri atas di balik kabut. Kiri atas emas pucat, kanan atas biru kehijauan.

BENDA (x%, y%, perkiraan jarak)
- Pinus besar menggantung: x 0–21, y 0–35. Jarak 10 m, membingkai kiri atas.
- Air terjun bertingkat: x 1–20, y 43–80. Tinggi total 6 m, jarak 17 m. Beberapa aliran sempit di batu gelap berlumut.
- Bongkah berlumut di depan: x 0–21 y 80–100; x 22–32 y 86–98; x 39–47 y 87–96. Jarak 3–6 m, diselingi batu kecil lepas.
- Kolam: x 28–85, y 65–100. Hijau kebiruan, jernih, dasar batu terlihat.
- Kelompok batu di kolam: x 50–71, y 76–86. Batu pipih dan bulat, sebagian terendam.
- Pinus payung di seberang: x 22–70, y 43–57. Tinggi 6 m, jarak 60–80 m, tajuk datar dan jarang.
- Bangku kabut: x 20–58, y 34–48, di kaki gunung.
- Gunung tengah: x 26–62, puncak y 13. Tinggi 180 m, jarak 600 m. Punggungnya berhutan gelap, tebing cokelat muda vertikal di x 27–54, y 17–37.
- Celah V: x 62, y 31.
- Gunung kanan: x 63–100, puncak y 8. Lempeng tebing terang di x 80–83, y 14–36.
- Rumah teh: x 78–93, y 43–55. Lebar 10 m, jarak 40 m, di atas gundukan berlumut.
- Tangga batu kasar: x 82–90, y 67–80, naik ke arah rumah teh.
- Rumput kuning-hijau terkena matahari: HANYA x 84–100, y 68–100.
WARNA: lumut #5f7a1e, air #2f6f68, tebing #b39a78, hutan jauh #24404a, langit kanan #4f8fa6, kabut #d9d6c6.
```

---

## Bagian B2: Suaka Sakura (rasio 1672×941)

```text
KAMERA: tinggi mata 2,5 m di teras batu, FOV vertikal 45°, menghadap istana sedikit serong dari kiri.
CAHAYA: siang cerah, langit biru jenuh, awan tipis, lentera menyala hangat.

BENDA (x%, y%, perkiraan jarak)
- Lentera merah besar: x 5–19, y 57–98. Tinggi 2,6 m, jarak 8 m.
- Pagar kayu merah: dari (0, 78) turun ke (54, 100). Tiang berkepala gelap, jarak 5–10 m.
- Patung rubah putih ekor sembilan: x 2–26, y 16–54. Tinggi 7,5 m, jarak 24 m, menghadap kanan, selempang merah tua, kalung emas. Alas batu berukir emas: y 51–60.
- Dahan sakura pembingkai: kiri atas x 0–44, y 0–25; kanan atas x 75–100, y 0–33. Jarak 4–8 m, bunga terlihat satu per satu.
- Istana lima tingkat: x 40–81, y 2–52. Tinggi 45 m, jarak 110 m. Dinding putih, atap genteng biru gelap, hiasan emas, aula gerbang merah di x 54–73, y 28–50.
- Panji merah: x 39 (y 18–35), x 53 (y 34–52), x 74 (y 42–52), x 95 (y 41–50).
- Pohon sakura tengah: x 24–51, y 28–58. Gugusan terkumpul, bukan hutan.
- Air terjun batu kecil: x 41–46, y 69–80. Tinggi 2 m.
- Jembatan lengkung merah: x 48–77, y 61–75. Panjang 18 m, jarak 42 m.
- Paviliun: x 68–87, y 49–69. Tinggi 7 m, jarak 42 m.
- Patung rubah kedua: x 88–97, y 45–63. Jarak 50 m, menghadap kiri.
- Air terjun jauh: x 85–87, y 27–38, di gunung berkabut.
- Kolam: x 23–80, y 74–100. Koi jingga-putih di x 44–78, y 83–96. Teratai besar di x 80–98, y 79–97.
- Batu bulat kanan depan: x 74–97, y 90–100.
- Pinus awan yang dipangkas dan semak berbunga mengisi sela-sela batu.
WARNA: sakura #f3a9c6, kayu merah #a32a24, genteng #353c4c, dinding #e9dfdc, emas #c99a3c, langit #4f86dc, air #2b4453.
```

---

## Bagian B3: Lembah Sungai (peta dari atas, 1762×860)

```text
JENIS GAMBAR: peta dari atas. x% ke timur, y% ke selatan. Skala 0,386 m per piksel, jadi luas peta 680 × 332 m.
Bangunan pada peta digambar miring. Pakai titik kakinya sebagai posisi.

SUNGAI: lebar 40–55 m. Masuk dari kiri (0, 42), membelok ke selatan desa (43, 78), keluar ke kanan (100, 33). Cabang utara dari (54, 0) melingkari sisi barat desa. Cabang selatan keluar di (64, 100). Pulau kecil di (21, 62).

DESA di tikungan sungai
- Pagoda merah 6 tingkat (42, 46), tinggi 28 m.
- Menara jaga atap merah: (35, 61), (51, 65), (62, 68), (60, 46). Tinggi 12 m.
- Balai atap hijau: (41, 54), (45, 61), (39, 63), (35, 52).
- Arena latihan berpagar: (48, 49), garis tengah 27 m.
- Gubuk dan kebun: (56, 53).
- Pagar kayu dan gerbang selatan: (43, 66). Rumah dermaga: (43, 75).

JEMBATAN LENGKUNG: (66, 62) dan (53, 17).
PILAR BATU dengan pinus di dinding dan puncaknya, tinggi 25–45 m: (22, 38), (38, 32), (48, 32), (57, 33), (76, 30), (88, 70).
HUTAN BULAT RAPAT: (33, 42), (43, 16), (35, 70), (55, 68), (74, 11).
BAMBU: tepian sungai, rumpun 3–8 m.
SAKURA: HANYA di (91, 22), (39, 4), (3, 31), (31, 87), (77, 97). Di luar titik itu tidak ada sakura.
JALAN TANAH lebar 4 m menghubungkan gerbang, kedua jembatan, dan tepi peta.
WARNA: tanah #8a8052, jalan #b39f6c, hutan #4c5a1e, batu #7d5f50, air #3f7f92, sakura #d5609a.

PANDANGAN PEMAIN: mata 2 m di tepi selatan (44, 89), FOV 50°, menghadap utara. Dermaga dan gerbang di tengah, pagoda di belakangnya, pilar batu di kiri dan kanan.
```

---

## Bagian C: satu aset untuk generator 3D (Meshy dan sejenisnya)

Generator aset membuat **satu benda**, bukan satu dunia. Potong gambar sampai hanya berisi benda itu, lalu pakai:

```text
[NAMA BENDA] tunggal dari gambar terlampir, utuh dan tidak terpotong, tanpa tanah dan latar. Proporsi sama dengan gambar: tinggi [T] m, lebar [L] m. Bahan: [BAHAN]. Gaya realistis, PBR, tekstur tanpa bayangan yang ikut tercetak. Target [N] segitiga, titik pusat di tengah bawah.
```

Contoh: `Patung rubah ekor sembilan duduk` · T 7,5 · L 7 · marmer putih, selempang merah tua, kalung emas · 20.000 segitiga.
