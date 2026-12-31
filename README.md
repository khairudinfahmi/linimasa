# Linimasa 2026

Aplikasi web lokal untuk mengubah file ekspor Google Maps Timeline (`Timeline.json` / `Linimasa.json`) menjadi animasi peta perjalanan vertikal 9:16 dan mengekspornya langsung ke video MP4 (H.264) di browser.

Seluruh pemrosesan data dan rendering berjalan lokal di perangkat Anda—koordinat GPS tidak pernah dikirim ke server mana pun.

## Fitur Utama

- **Parser Ganda Google Timeline**: Mendukung format ekspor perangkat terbaru (`semanticSegments` + `rawSignals`) maupun format Google Takeout lama (`timelineObjects`).
- **Koreksi & Presisi Rute**:
  - Menggabungkan titik `rawSignals.position` (`<= 40 m`) untuk mengisi jeda GPS.
  - Memulihkan rute GPS di luar blok `activity` (`GPS_TRACK`).
  - Mengoreksi jarak perjalanan *loop* dan menyingkirkan garis loncatan palsu.
  - Penyederhanaan garis Douglas-Peucker dengan toleransi `±5 m`.
- **Tampilan Peta & Moda Transportasi**:
  - Pilihan peta dasar satelit (Esri World Imagery), peta standar terang (Esri World Topo), hibrida, dan gelap.
  - Pewarnaan rute per moda (Motor, Mobil, Jalan, Rute GPS, Bus) atau variasi per perjalanan.
  - Garis putus-putus untuk jeda sinyal GPS panjang (`> 20 km`), opsi blur zona rumah/kantor (`350 m`), dan watermark kustom di pojok kiri bawah.
- **Ekspor Video MP4 9:16 Presisi Frame**:
  - Menggunakan WebCodecs `VideoEncoder` + muxer MP4 *faststart* (`1080×1920` atau `720×1280`, `30`/`60 FPS`) dengan cadangan `MediaRecorder` dan snapshot PNG.

## Cara Menjalankan

### 1. Ekspor Data Timeline dari HP
- **Android**: *Setelan → Lokasi → Layanan lokasi → Linimasa → pilih akun → Ekspor data Linimasa* (simpan sebagai `Linimasa.json` di folder proyek ini).
- **iPhone**: *Google Maps → Foto profil → Setelan → Konten pribadi / Lokasi dan privasi → Ekspor data Linimasa*.

### 2. Filter Data Tahun Tertentu (Opsional)
Jika file ekspor berukuran besar, jalankan skrip pra-pemrosesan Python (hanya pustaka standar Python 3):

```bash
python scripts/filter_timeline.py --input Linimasa.json --output data/timeline-2026.json --year 2026
```

Anda juga dapat langsung menyeret file `.json` ke panel unggah lokal di browser.

### 3. Jalankan Server Lokal
```bash
python server.py --port 8765
```

Buka `http://127.0.0.1:8765/` di Chrome atau Edge.

## Struktur Proyek

```text
├── app/
│   ├── index.html       # Antarmuka aplikasi
│   ├── styles.css       # Gaya tampilan
│   ├── parser.js        # Parser Timeline.json & proyeksi Web Mercator
│   ├── renderer.js      # Kompositor peta 9:16 HTML5 Canvas 2D
│   ├── mp4-encoder.js   # Encoder MP4 H.264 (WebCodecs + ISO BMFF muxer)
│   └── app.js           # Kontrol pemutaran, filter, dan ekspor
├── scripts/
│   └── filter_timeline.py
├── data/
│   └── .gitkeep         # File JSON hasil filter diabaikan oleh .gitignore
└── server.py            # Server HTTP lokal (127.0.0.1)
```

## Privasi

File `Linimasa.json`, `Timeline.json`, dan `data/*.json` secara bawaan masuk dalam `.gitignore` agar riwayat lokasi pribadi tidak ikut terunggah ke repositori Git.
