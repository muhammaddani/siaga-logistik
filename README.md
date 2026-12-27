# Siaga Logistik

[![CI](https://github.com/muhammaddani/siaga-logistik/actions/workflows/ci.yml/badge.svg)](https://github.com/muhammaddani/siaga-logistik/actions/workflows/ci.yml)
[![Lisensi: Apache-2.0](https://img.shields.io/badge/lisensi-Apache--2.0-blue.svg)](LICENSE)

Sistem informasi penyaluran bantuan bencana, dari gudang sampai posko. Bisa dipakai petugas lapangan saat tidak ada sinyal.

**English.** An open-source relief logistics system: multi-warehouse stock, explainable allocation, first-expired-first-out batches, chain-of-custody shipments, offline-first field app, and a tamper-evident audit log. The interface is in Indonesian.

![Usulan alokasi dengan alasan prioritas](docs/alokasi.png)

## Masalah yang diselesaikan

| Di lapangan                                          | Di sistem ini                                                                                                                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bantuan menumpuk di satu posko, kosong di posko lain | Usulan alokasi memakai urgensi, sisa hari stok, dan porsi kelompok rentan. Skornya dirinci, dan keputusan tetap di koordinator                                            |
| Barang yang sama dijanjikan ke dua posko             | Stok dikunci saat alokasi disetujui, dan dijaga oleh aturan di database                                                                                                   |
| Makanan dan obat basi di gudang                      | Stok dicatat per tanggal kedaluwarsa. Yang lebih dulu kedaluwarsa keluar lebih dulu, dan yang sudah lewat tidak bisa dikirim                                              |
| Barang berkurang di jalan tanpa penjelasan           | Gudang memotret muatan saat berangkat, penerima menghitung sendiri dan memotret saat tiba, juga tanpa sinyal. Selisih wajib dijelaskan dan kembali menjadi sisa kebutuhan |
| Sinyal hilang, catatan hilang atau tercatat dua kali | Catatan disimpan di perangkat, dikirim otomatis, dan hanya dihitung sekali                                                                                                |
| Laporan bisa diubah belakangan                       | Riwayat stok hanya bisa ditambah. Jejak audit saling mengunci dengan hash, dan kode penutup harian dicetak sebagai pembanding di luar sistem                              |

Ada juga daftar "perlu tindakan" untuk tiap peran, notifikasi ke HP untuk kabar yang perlu segera ditindaklanjuti, pindai kode batang kemasan dengan kamera HP, penanda jalan putus dan jarak lewat jalan dari peta untuk usulan alokasi, impor data dari Excel, kabar cadangan lewat WhatsApp atau SMS, beberapa operasi di satu server, surat jalan dan berita acara siap cetak, laporan per periode, dan unduhan CSV untuk Excel.

Proyek ini masih tahap awal dan **belum pernah dipakai pada bencana sungguhan**. Lihat [batasannya](#batasan).

## Panduan

| Untuk                    | Panduan                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| Semua pengguna           | [Mulai memakai, bekerja tanpa sinyal, istilah](docs/panduan/README.md) |
| Petugas posko            | [Panduan petugas posko](docs/panduan/posko.md)                         |
| Petugas gudang           | [Panduan petugas gudang](docs/panduan/gudang.md)                       |
| Koordinator              | [Panduan koordinator](docs/panduan/koordinator.md)                     |
| Admin                    | [Panduan admin](docs/panduan/admin.md)                                 |
| Pemasang server          | [Panduan pemasangan](docs/panduan/pemasangan.md)                       |
| Saat ada pesan penolakan | [Pemecahan masalah](docs/panduan/pemecahan-masalah.md)                 |
| Uji coba sebelum bencana | [Uji coba satu hari](docs/panduan/uji-coba.md)                         |

## Coba di komputer sendiri

Perlu [Docker](https://www.docker.com/products/docker-desktop/) yang sedang berjalan.

```sh
cp .env.example .env          # Windows: copy .env.example .env, lalu ganti kata sandinya
docker compose up --build -d
docker compose exec app node dist/cli.js seed-demo
```

Buka <http://localhost:3000>. Kata sandi semua akun contoh: `siaga-demo-2026`.

| Akun                                             | Peran                                          |
| ------------------------------------------------ | ---------------------------------------------- |
| `koordinator`                                    | Menyetujui alokasi, melihat semua lokasi       |
| `gudang.padang`, `gudang.agam`                   | Mencatat bantuan masuk, memberangkatkan barang |
| `posko.melati`, `posko.anggrek`, `posko.kenanga` | Meminta, menerima, dan membagikan barang       |
| `admin`                                          | Semua hak koordinator, ditambah mengelola akun |

Semua lokasi, orang, dan angka pada data contoh adalah fiktif.

## Alur kerja

```mermaid
flowchart LR
  A[Posko meminta] --> B[Sistem mengusulkan pembagian]
  B --> C[Koordinator menyetujui<br/>stok dikunci]
  C --> D[Gudang memberangkatkan<br/>stok keluar]
  D --> E[Posko menghitung dan menerima<br/>stok masuk]
  E -->|barang kurang| B
  E --> F[Posko membagikan ke pengungsi]
```

## Pengembangan

**Teknologi:** TypeScript, React 19 dengan PWA dan penyimpanan IndexedDB untuk mode tanpa sinyal, Fastify 5, Zod 4, dan PostgreSQL 16 dengan SQL langsung tanpa ORM. Tes memakai Vitest, fast-check, dan Playwright dengan axe-core. Gaya kode dijaga Biome.

Perlu Node.js 22, pnpm 10, dan PostgreSQL 16 dengan pengguna `siaga` (kata sandi `siaga`) serta database `siaga` dan `siaga_test`.

```sh
pnpm install
pnpm db:seed      # migrasi dan data contoh
pnpm dev          # web di http://localhost:5173, API di :3000
```

| Perintah                                                      | Isi                                                                                                                                                       |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                                                   | Tes unit, tes sifat (property-based), dan tes API terhadap PostgreSQL sungguhan. **Menghapus isi `siaga_test`**                                           |
| `pnpm build && pnpm test:e2e`                                 | Alur penuh di browser, mode tanpa sinyal, dan pemeriksaan otomatis WCAG 2.2 AA. Perlu database kosong `siaga_e2e`                                         |
| `node scripts/uji-beban.mjs`, `node scripts/uji-keamanan.mjs` | Banyak pengguna sekaligus dan serangan umum, terhadap pemasangan percobaan. Lihat [panduan pemasangan](docs/panduan/pemasangan.md#uji-beban-dan-keamanan) |
| `pnpm lint`, `pnpm typecheck`                                 | Gaya kode dan tipe                                                                                                                                        |

```
apps/api         API Fastify, migrasi SQL, dan CLI
apps/web         Aplikasi React (PWA)
packages/shared  Kontrak API (Zod) dan mesin alokasi
```

Keputusan teknis dan alasannya ada di [docs/arsitektur.md](docs/arsitektur.md). Dokumen OpenAPI tersedia di `/api/openapi.json`.

## Pemasangan untuk dipakai sungguhan

`compose.prod.yaml` menambahkan HTTPS otomatis lewat Caddy (sertifikat Let's Encrypt) dan cadangan database terjadwal. Langkah lengkapnya ada di [panduan pemasangan](docs/panduan/pemasangan.md). Ringkasnya:

1. Arahkan domain ke server, lalu di `.env` isi `POSTGRES_PASSWORD`, `DOMAIN`, dan `COMPOSE_FILE=compose.yaml:compose.prod.yaml`.
2. Jalankan `docker compose up -d --build --wait`.
3. Jangan jalankan `seed-demo`. Buat admin pertama:

   ```sh
   docker compose exec -e ADMIN_PASSWORD app node dist/cli.js create-admin nama.admin "Nama Admin"
   ```

   Isi variabel `ADMIN_PASSWORD` di terminal lebih dulu, lalu ganti kata sandinya setelah masuk.
4. Periksa semuanya secara otomatis, termasuk uji pemulihan cadangan: `node scripts/uji-server.mjs <domain>`.
5. Salin folder `cadangan/` ke luar server secara berkala.
6. Simpan hash terakhir dari halaman Audit di luar sistem secara berkala.

Versi server ini bisa dicoba di komputer sendiri dengan `DOMAIN=localhost`.

## Batasan

- Bobot prioritas adalah titik awal yang masuk akal, belum divalidasi ahli kebencanaan. Angkanya ada di [`allocation.ts`](packages/shared/src/allocation.ts).
- Jarak lewat jalan butuh peta OpenStreetMap yang disiapkan di server; tanpa itu, garis lurus. Peta belum tentu tahu jalan yang baru putus, jadi koordinator tetap menandainya.
- Pembagian di posko dianggap mengambil stok yang lebih dulu kedaluwarsa. Bila di lapangan berbeda, samakan lewat hitung fisik.
- Notifikasi aplikasi lewat Web Push. Di iPhone, notifikasi baru tersedia setelah aplikasi dipasang di layar utama (iOS 16.4 ke atas). Kabar cadangan lewat WhatsApp atau SMS butuh akun penyedia berbayar milik lembaga, dan pesan WhatsApp butuh templat yang disetujui Meta.
- Kode batang kemasan harus didaftarkan dulu oleh koordinator; belum ada basis data produk bawaan. Foto bukti disimpan di database. Admin melihat sisa ruang disk di aplikasi, tetapi menambah disk tetap pekerjaan pemasang server.
- Pemeriksaan aksesibilitas baru otomatis, belum diuji dengan pengguna pembaca layar.
- Satu server bisa menjalankan beberapa operasi, tetapi setiap operasi terpisah penuh: akun dan data tidak dibagi antaroperasi.
- Jejak audit mendeteksi perubahan di tengah rantai. Pemotongan bagian akhir, atau penulisan ulang seluruh rantai oleh pemegang akses database, hanya ketahuan bila kode penutup harian dicetak atau dicatat di luar sistem.

## Ikut berkontribusi

Baca [CONTRIBUTING.md](CONTRIBUTING.md). Celah keamanan dilaporkan lewat jalur di [SECURITY.md](SECURITY.md).

Lisensi: [Apache-2.0](LICENSE).
