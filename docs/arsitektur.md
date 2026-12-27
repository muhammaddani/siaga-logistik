# Arsitektur

Satu aplikasi modular: API dan web dirilis sebagai satu kontainer di samping satu PostgreSQL. Saat bencana, yang memasang bisa jadi satu relawan dengan satu server. Lebih sedikit bagian berarti lebih sedikit yang rusak.

```mermaid
flowchart LR
  subgraph HP["Perangkat petugas"]
    UI[React PWA] --> Q[(IndexedDB<br/>data terakhir + antrean)]
  end
  UI -->|HTTPS, cookie sesi,<br/>Idempotency-Key| API[Fastify]
  API --> DB[(PostgreSQL)]
  API -. fungsi murni .-> ALOKASI[Mesin alokasi]
```

## Keputusan

### 1. Monorepo TypeScript

Kontrak API ditulis sekali dengan Zod di `packages/shared`. Server memakainya untuk validasi dan web untuk tipe, sehingga perubahan yang tidak cocok gagal saat `typecheck`.

### 2. Kebenaran stok dijaga PostgreSQL

- `stock_movements` hanya bisa ditambah (dijaga trigger). `stock_balances` adalah ringkasannya dan diubah dalam transaksi yang sama.
- `CHECK (reserved <= on_hand)` membuat janji melebihi stok mustahil disimpan, sekalipun kode aplikasi salah.
- Semua perubahan stok lewat satu fungsi, `changeStock`, yang mengunci baris dengan urutan tetap agar tidak deadlock.
- Urutan kunci dalam transaksi: pengiriman → permintaan → saldo stok → audit.

SQL ditulis langsung, tanpa ORM, karena penguncian dan agregasi adalah inti sistem dan perlu terlihat jelas saat ditinjau.

### Stok per tanggal kedaluwarsa

Satu baris saldo adalah lokasi + barang + tanggal kedaluwarsa. Barang tanpa kedaluwarsa memakai tanggal `infinity`, yang di PostgreSQL terurut paling akhir, sehingga aturan "yang lebih dulu kedaluwarsa keluar lebih dulu" cukup dengan satu `ORDER BY`.

Koordinator menyetujui jumlah per barang; server yang memilih tanggalnya. Tanggal itu ikut tercetak di surat jalan, dan penerima menghitung per tanggal. Barang yang masa pakainya habis hari ini dianggap kedaluwarsa, menurut `APP_TIMEZONE`.

### 3. Alokasi adalah fungsi murni dan hanya usulan

`planAllocation` tidak menyentuh database. Masukan yang sama selalu memberi hasil yang sama, jadi bisa diuji dengan ratusan kasus acak dan dijelaskan ke publik.

Skor 5–100 = urgensi (maks 40) + kekurangan terhadap target 3 hari (maks 40) + kelompok rentan (maks 20). Stok dibagi proporsional terhadap `sisa kebutuhan × skor`, lalu diambil dari gudang terdekat. Pembagian proporsional dipilih alih-alih "yang tertinggi mengambil semua" agar posko berskor rendah tidak dibiarkan kosong.

Saat disetujui, server memeriksa ulang sisa kebutuhan dan stok di bawah kunci. Usulan yang basi ditolak dengan 409.

**Kondisi jalan** (`route_conditions`) dicatat koordinator per pasangan gudang dan posko, dan ikut menjadi masukan fungsi yang sama. Jalan putus tidak pernah dipakai, dan jarak tempuh yang dicatat menggantikan garis lurus. Karena bagian proporsional dihitung sebelum memilih gudang, ada putaran kedua yang membagikan stok terjangkau yang masih tersisa ke posko yang bagiannya tidak terpenuhi akibat jalan putus. Tanpa jalan putus, putaran itu tidak mengubah apa pun, dan uji sifat acak memastikannya tidak pernah lewat jalan putus. Persetujuan juga menolak baris yang jalannya ditandai putus setelah usulan dihitung.

**Kode batang** (`item_barcodes`) memetakan banyak kode kemasan ke satu barang; satu kode hanya untuk satu barang. Browser memakai `BarcodeDetector` bawaan bila ada, dan selain itu pembaca WebAssembly (`barcode-detector` dengan `zxing-wasm`) yang ikut di dalam aplikasi, bukan dari CDN. Berkas WebAssembly sekitar 1 MB itu tidak ikut diunduh saat memasang aplikasi; ia disimpan service worker saat pertama dipakai. CSP mengizinkan `'wasm-unsafe-eval'` untuk itu, tanpa membuka `'unsafe-eval'`. Kode juga bisa diketik atau dikirim pemindai genggam yang bekerja seperti papan ketik.

### 4. Luring lewat antrean, bukan sinkronisasi dua arah

Petugas lapangan hanya menambah kejadian, jadi tidak perlu CRDT atau penggabungan konflik.

- Setiap catatan membawa `Idempotency-Key`. Kunci, perubahan data, dan jawaban server disimpan dalam satu transaksi, sehingga pengiriman ulang aman.
- Catatan dikirim berurutan. Bila server menolak isinya, catatan ditahan dan alasannya ditampilkan.
- Persetujuan alokasi, pembatalan, dan penyesuaian stok sengaja butuh sambungan karena bergantung pada keadaan terkini.

### Foto bukti serah terima

Foto disimpan sebagai `bytea` di PostgreSQL, bukan di folder atau layanan penyimpanan objek. Untuk skala satu operasi (ribuan kiriman, paling banyak 5 foto masing-masing, paling besar 1 MB), ini menjaga satu hal yang penting saat bencana: satu database, satu perintah cadangan, satu pemulihan. Kalau skalanya jauh lebih besar, pindahkan isi foto ke penyimpanan objek dan simpan hanya hash-nya di database.

Setiap foto punya tahap: `BERANGKAT` (gudang asal, selama kiriman disiapkan atau di jalan) atau `TIBA` (posko tujuan, selama di jalan atau setelah diterima). Batas 5 foto berlaku per tahap. Unggahan tanpa tahap dianggap `TIBA`, sehingga catatan yang masih di antrean HP dari versi sebelumnya tetap terkirim dengan benar.

- Foto dikecilkan dan dikodekan ulang menjadi JPEG di perangkat. Ini menghemat data di jaringan lemah dan membuang EXIF, termasuk lokasi GPS.
- Foto dikirim sebagai berkas mentah, bukan base64 di dalam JSON, dan lewat antrean luring yang sama dengan catatan lain. IndexedDB menyimpan Blob apa adanya.
- Server mengenali jenis gambar dari isinya, bukan dari header. Tabelnya hanya bisa ditambah, foto yang sama dalam satu kiriman tercatat sekali, dan SHA-256 setiap foto masuk rantai audit.

### Notifikasi ke HP

Notifikasi memakai Web Push standar: tanpa akun pihak ketiga, dan isinya terenkripsi ujung ke ujung, sehingga layanan push browser tidak bisa membacanya.

- **Kotak keluar dalam transaksi.** Notifikasi dicatat di tabel `notifications` dalam transaksi yang sama dengan kejadiannya, lalu `NOTIFY` membangunkan pekerja setelah transaksi tersimpan. Kejadian yang batal tidak pernah memberi tahu siapa pun, dan notifikasi tidak hilang bila server mati sebelum sempat mengirim.
- Pekerja mengambil antrean dengan `FOR UPDATE SKIP LOCKED` dan jatah waktu, lalu mengirim sampai 32 sekaligus, karena setiap kiriman ke layanan push bisa makan ratusan milidetik. Pengiriman satu per satu terbukti tidak cukup: dalam uji beban, antreannya terus memanjang dan notifikasi terlambat sampai beberapa menit.
- **Kabar sejenis digabung.** Semua kabar dikelompokkan per penerima dan jenis: permintaan kritis dan kiriman dengan selisih untuk pusat, kiriman baru untuk gudang, dan kiriman berangkat untuk posko. Yang pertama langsung dikirim; yang menyusul digabung ke kabar yang belum terkirim, atau ditahan sampai `DIGEST_MINUTES` (2 menit) sejak kabar sejenis terakhir lalu dikirim sebagai ringkasan. Kunci advisory 727003 diambil sebelum kunci audit agar kejadian yang bersamaan benar-benar tergabung. Isi notifikasi membawa `count`, sehingga uji beban bisa memastikan tidak ada kejadian yang hilang dari hitungan. Untuk gudang, satu persetujuan alokasi bisa berisi beberapa kiriman; `count` menghitung kirimannya. Dalam uji beban, 5.078 kejadian menjadi 150 notifikasi: 2.394 untuk pusat menjadi 30, 1.808 kiriman untuk gudang menjadi 40, dan 876 kiriman berangkat untuk posko menjadi 80. Aplikasi justru lebih ringan karena kiriman berkurang.
- Coba ulang dengan jeda yang makin panjang saat layanan push sibuk atau galat, **hanya ke perangkat yang belum menerima** (`pending_devices`). Tanpa ini, satu HP yang sibuk membuat HP lain milik orang yang sama menerima notifikasi ganda. Langganan yang dijawab 404, 410, atau 403 dibuang.
- Kunci VAPID dibuat sekali dan disimpan di `app_settings`, jadi ikut tercadangkan. Kalau kunci hilang, setiap perangkat perlu mengaktifkan ulang.
- Alamat langganan hanya boleh mengarah ke layanan push resmi (Google, Mozilla, Apple, Microsoft), agar server tidak bisa disuruh menghubungi alamat internal (SSRF).
- Langganan dilepas saat pengguna keluar, saat kata sandinya direset, atau saat akunnya dinonaktifkan, agar HP yang hilang atau dipakai bergantian tidak menerima kabar milik orang lain.

### Impor, peta, pesan, dan beberapa operasi

- **Impor dari CSV** dibaca di browser (titik koma ala Excel Indonesia atau koma, angka dan tanggal gaya Indonesia), lalu server memeriksa setiap baris dengan skema yang sama dengan formulirnya. Satu baris salah membatalkan semuanya, dengan nomor baris seperti di Excel. Impor pengguna tidak lewat `runCommand`, karena jawabannya berisi kata sandi awal acak yang tidak boleh tersimpan di tabel idempotensi.
- **Jarak dari peta** diminta ke layanan kompatibel OSRM (`/table/v1/driving`) dan disimpan di `road_distances` beserta koordinat saat dihitung, sehingga usulan tidak menunggu peta setiap kali. Peta gagal berarti jarak tersimpan dan garis lurus, bukan galat. Urutannya: tanda koordinator, lalu peta, lalu garis lurus.
- **WhatsApp/SMS** adalah saluran cadangan di pekerja notifikasi yang sama: kabar untuk pengguna tanpa perangkat Web Push dikirim ke nomornya. Penggabungan kabar dan coba ulang berlaku sama; jawaban 4xx dari penyedia tidak dicoba ulang. Aplikasi menolak menyala bila penyedia dipilih tetapi isiannya tidak lengkap.
- **Beberapa operasi** dijalankan sebagai instans terpisah di belakang satu gerbang Caddy (`compose.gerbang.yaml`, `compose.operasi.yaml`, `scripts/operasi.sh`), bukan sebagai kolom `operation_id` di setiap tabel. Pemisahan di tingkat database membuat kebocoran data antaroperasi mustahil karena satu kueri yang lupa disaring, menjaga satu rantai audit per operasi, dan membuat penutupan operasi cukup dengan menghapus satu proyek. Bayarannya: akun tidak dibagi antaroperasi, dan setiap operasi memakai memori sendiri.

### 5. Jejak audit berantai

Setiap baris menyimpan SHA-256 dari isinya dan hash baris sebelumnya. Penulisan diserialkan dengan advisory lock. Ini membatasi jumlah tulis per detik, dan dapat diterima untuk beban kerja logistik.

Rantai saja tidak bisa membuktikan bahwa catatan terakhir tidak dipotong, atau bahwa seluruh rantai tidak dihitung ulang oleh pemegang akses database. **Kode penutup** (`nomor-16 huruf hash`, 64 bit) dicetak atau dicatat di luar sistem setiap hari. `POST /audit/seal-check` memeriksa seluruh rantai lalu mencocokkan baris bernomor itu: tidak ada berarti dipotong, hash berbeda berarti ditulis ulang. Menulis ulang rantai sambil tetap cocok dengan 64 bit hash yang sudah tercetak tidak mungkin dilakukan dalam praktik.

### 6. Keamanan

- Sesi berupa token acak dalam cookie `HttpOnly`; database hanya menyimpan hash-nya. Kata sandi memakai scrypt.
- Permintaan tulis dari origin lain ditolak. CSP hanya mengizinkan sumber sendiri.
- Petugas dibatasi ke lokasinya di server, bukan hanya disembunyikan di tampilan.
- Yang memberangkatkan barang tidak bisa mengonfirmasi penerimaannya. Aturan ini juga dijaga `CHECK` di database.
- Kata sandi yang dibuatkan admin wajib diganti sebelum akun bisa dipakai; aturan ini ditegakkan di server.
- Tes memeriksa hak akses setiap rute untuk setiap peran. Rute baru yang belum diputuskan hak aksesnya menggagalkan tes.
- Teks di unduhan CSV yang bisa dijalankan Excel sebagai rumus dinetralkan.
- Data pengungsi hanya berupa jumlah. Tidak ada nama, NIK, atau data kesehatan perorangan, dan sebaiknya tetap begitu.
- Data terakhir tersimpan di perangkat petugas sampai keluar, jadi perangkat perlu dikunci dengan PIN.

## Kinerja

Diukur 26 Desember 2026 di satu mesin 4 inti, dengan 170 lokasi, 84 barang, 10.000 permintaan, dan 300.000 pergerakan stok. Angka adalah nilai tengah dari tiga permintaan berurutan, satu pengguna.

| Permintaan                | Waktu      |
| ------------------------- | ---------- |
| Stok semua lokasi         | 0,07 detik |
| Daftar permintaan         | 0,11 detik |
| Usulan alokasi            | 0,07 detik |
| Ringkasan laporan 30 hari | 0,05 detik |
| CSV 30 hari (30 MB)       | 1,0 detik  |

Beban banyak pengguna bersamaan belum diukur.
