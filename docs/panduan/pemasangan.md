# Panduan pemasangan

Untuk orang yang memasang dan merawat server Siaga Logistik. Panduan ini mengandaikan Anda terbiasa dengan terminal. Petugas lapangan tidak perlu membacanya.

Siaga Logistik berjalan sebagai dua kontainer Docker: aplikasi (web dan API sekaligus) dan database PostgreSQL 16. Satu pemasangan dipakai untuk satu operasi tanggap darurat.

## Mencoba di komputer sendiri

Perlu [Git](https://git-scm.com/downloads) dan [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS) atau Docker Engine dengan Compose (Linux). Pastikan Docker sudah berjalan.

**Windows (PowerShell):**

```powershell
git clone https://github.com/muhammaddani/siaga-logistik.git
cd siaga-logistik
copy .env.example .env
notepad .env                  # ganti POSTGRES_PASSWORD, simpan
docker compose up --build -d
docker compose exec app node dist/cli.js seed-demo
```

**Linux dan macOS:**

```sh
git clone https://github.com/muhammaddani/siaga-logistik.git
cd siaga-logistik
cp .env.example .env          # ganti POSTGRES_PASSWORD
docker compose up --build -d
docker compose exec app node dist/cli.js seed-demo
```

Buka <http://localhost:3000>. Semua akun contoh memakai kata sandi `siaga-demo-2026`. Daftar akunnya ada di [README](../../README.md#coba-di-komputer-sendiri).

Pembangunan pertama makan beberapa menit karena mengunduh image dan memasang dependensi.

## Memasang untuk dipakai sungguhan

### Yang perlu disiapkan

- Satu server Linux dengan Docker Engine dan Compose, yang bisa dijangkau petugas lewat internet atau jaringan lokal.
- Nama domain yang diarahkan ke server itu, misalnya `siaga.lembaga-anda.or.id`.
- Port 80 dan 443 terbuka untuk HTTPS.
- Tempat menyimpan cadangan di luar server, misalnya penyimpanan awan atau komputer lain.

**HTTPS wajib, bukan pilihan.** Tanpa HTTPS, browser tidak mengizinkan mode tanpa sinyal dan pemasangan di layar utama, kecuali dibuka dari `localhost`. Kata sandi juga terkirim tanpa enkripsi.

Spesifikasi server minimum belum diukur. Sebagai gambaran, di sebuah laptop dengan 8 inti:

- Data berisi 10.000 permintaan dan 300.000 pergerakan stok tetap menampilkan halaman utama dalam sekitar 0,1 detik.
- 53 pengguna yang bekerja bersamaan tanpa jeda (141 permintaan per detik, kira-kira setara beban 700 petugas yang membuka aplikasi) dilayani tanpa galat. Median waktu membaca data 0,12 detik, dan setelahnya semua angka stok tetap benar.

Ulangi uji ini dengan `scripts/uji-beban.mjs` di server Anda sendiri. Lihat [uji beban dan keamanan](#uji-beban-dan-keamanan).

**Ruang disk untuk foto bukti.** Foto disimpan di database agar ikut tercadangkan. Satu foto biasanya 200–400 KB, paling besar 1 MB, dan paling banyak 5 per kiriman. Sebagai perkiraan, 1.000 kiriman dengan 3 foto masing-masing butuh sekitar 1 GB, di database dan di setiap berkas cadangan. Sediakan ruang untuk database ditambah beberapa cadangan.

### 1. Ambil kode dan atur `.env`

```sh
git clone https://github.com/muhammaddani/siaga-logistik.git /opt/siaga-logistik
cd /opt/siaga-logistik
cp .env.example .env
chmod 600 .env
```

Isi `.env`:

| Variabel            | Isi                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_PASSWORD` | Kata sandi database yang panjang dan acak, misalnya hasil `openssl rand -base64 24`. Jangan pakai contoh                                                                                         |
| `APP_ORIGIN`        | Alamat yang dibuka petugas, persis, misalnya `https://siaga.lembaga-anda.or.id`. Permintaan tulis dari alamat lain ditolak, dan cookie sesi otomatis hanya lewat HTTPS bila alamatnya `https://` |
| `APP_TIMEZONE`      | `Asia/Jakarta` (WIB), `Asia/Makassar` (WITA), atau `Asia/Jayapura` (WIT). Menentukan pergantian hari untuk kedaluwarsa dan laporan                                                               |
| `TRUSTED_PROXIES`   | Alamat reverse proxy, lihat langkah 3                                                                                                                                                            |

`POSTGRES_PASSWORD` dipakai saat database pertama kali dibuat. Mengubahnya di `.env` setelah itu tidak mengubah kata sandi di database.

### 2. Jalankan

```sh
docker compose up --build -d
docker compose ps
```

Kedua kontainer harus berstatus `healthy`. Aplikasi hanya mendengarkan di `127.0.0.1:3000`, jadi belum bisa dibuka dari luar server sampai reverse proxy dipasang.

Migrasi database berjalan otomatis setiap aplikasi dinyalakan.

### 3. Pasang HTTPS dengan reverse proxy

Contoh dengan [Caddy](https://caddyserver.com/docs/install), yang mengurus sertifikat HTTPS otomatis. Isi `/etc/caddy/Caddyfile`:

```
siaga.lembaga-anda.or.id {
	reverse_proxy 127.0.0.1:3000
}
```

Lalu `sudo systemctl reload caddy`. Nginx atau proxy lain juga bisa, asalkan meneruskan header `X-Forwarded-For`.

Isi `TRUSTED_PROXIES` dengan alamat yang dipakai proxy saat menghubungi aplikasi, supaya batas percobaan masuk dihitung per alamat petugas, bukan per proxy. Untuk proxy di server yang sama, alamat itu biasanya gateway jaringan Docker:

```sh
docker network inspect siaga-logistik_default --format '{{(index .IPAM.Config 0).Gateway}}'
```

Tulis hasilnya ke `.env`, lalu jalankan `docker compose up -d` lagi. Jangan isi dengan rentang yang terlalu lebar: alamat yang dipercaya bisa memalsukan alamat asal.

### 4. Membuat admin pertama

Jangan jalankan `seed-demo` di server sungguhan. Buat admin pertama dengan kata sandi minimal 10 karakter:

```sh
read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
docker compose exec -e ADMIN_PASSWORD app node dist/cli.js create-admin nama.admin "Nama Lengkap Admin"
unset ADMIN_PASSWORD
```

Perintah `read -rs` meminta kata sandi tanpa menampilkannya dan tanpa menyimpannya di riwayat terminal. Setelah itu admin masuk lewat browser, mengganti kata sandinya, dan menyiapkan data sesuai [panduan admin](admin.md#menyiapkan-operasi-baru).

### 5. Cadangan otomatis

`scripts/cadangkan.sh` membuat cadangan lengkap database, memeriksa bahwa berkasnya bisa dibaca, lalu mencetak nama berkasnya. Berkas cadangan hanya bisa dibaca pemiliknya.

```sh
scripts/cadangkan.sh /var/backups/siaga
```

Jadwalkan, misalnya setiap 6 jam, dengan `crontab -e`:

```
0 */6 * * * cd /opt/siaga-logistik && scripts/cadangkan.sh /var/backups/siaga >> /var/log/siaga-cadangan.log 2>&1
```

Lalu:

- **Salin cadangan ke luar server** secara berkala. Cadangan yang hanya ada di server yang sama ikut hilang kalau servernya rusak.
- **Hapus cadangan lama** sesuai kebijakan lembaga, misalnya simpan 14 hari terakhir.
- **Perlakukan cadangan sebagai data rahasia.** Isinya termasuk nama petugas dan lokasi posko.

### 6. Uji pemulihan

Cadangan yang belum pernah dipulihkan belum terbukti. Uji sekali setelah pemasangan, lalu setiap beberapa minggu, sebaiknya di server lain:

```sh
scripts/pulihkan.sh /var/backups/siaga/siaga-20270101-060000.dump
```

Skrip meminta Anda mengetik `pulihkan` untuk melanjutkan, karena **semua data saat ini akan diganti**. Aplikasi dihentikan sebentar, database dipulihkan dalam satu transaksi (kalau gagal di tengah, data lama tetap utuh), lalu aplikasi dinyalakan lagi.

Setelah pulih, masuk sebagai koordinator, buka **Audit**, tekan **Periksa keutuhan**, dan bandingkan hash terakhirnya dengan yang tersimpan di luar sistem.

Kedua skrip sudah diuji di Linux. Di Windows, jalankan lewat Git Bash (`sh scripts/cadangkan.sh`). Cara itu belum diuji.

## Perawatan

### Memperbarui ke versi baru

```sh
cd /opt/siaga-logistik
scripts/cadangkan.sh /var/backups/siaga      # selalu cadangkan dulu
git pull
docker compose up --build -d
docker compose ps
```

Migrasi database berjalan otomatis saat aplikasi baru menyala. Migrasi tidak bisa dibatalkan otomatis. Kalau pembaruan bermasalah, kembali ke versi sebelumnya dengan `git checkout` lalu pulihkan cadangan tadi.

Petugas tidak perlu memasang ulang apa pun. Aplikasi di HP mereka memperbarui diri sendiri saat dibuka dengan sinyal. Kalau nomor versinya naik, data tersimpan dari versi lama dibuang dan diambil ulang. Catatan di antrean tidak ikut terhapus.

### Memantau

| Perintah atau alamat         | Gunanya                                              |
| ---------------------------- | ---------------------------------------------------- |
| `docker compose ps`          | Status kedua kontainer                               |
| `docker compose logs -f app` | Log aplikasi, termasuk kesalahan                     |
| `/healthz`                   | Menjawab `{"ok":true}` kalau aplikasi hidup          |
| `/readyz`                    | Menjawab 200 kalau aplikasi bisa menjangkau database |
| `/api/openapi.json`          | Dokumen API untuk integrasi                          |

Arahkan pemantau uptime ke `/readyz`.

Kontainer otomatis menyala lagi setelah server dinyalakan ulang atau aplikasi berhenti karena kesalahan.

### Menghentikan

```sh
docker compose down        # data tetap tersimpan
docker compose up -d       # menyalakan lagi
```

`docker compose down -v` **menghapus seluruh data** secara permanen. Jangan jalankan kecuali Anda memang ingin membuang semuanya dan sudah punya cadangan.

### Mengakhiri operasi

Setelah operasi selesai:

1. Pastikan semua kiriman selesai dan stok posko sudah habis dibagikan atau dipindahkan.
2. Unduh laporan untuk seluruh periode operasi dari halaman **Laporan**.
3. Simpan hash audit terakhir dan satu cadangan akhir di tempat arsip lembaga.
4. Nonaktifkan semua akun, lalu matikan server.

Untuk operasi baru di tempat lain, buat pemasangan baru dengan database kosong.

## Keamanan server

- Jangan buka port 3000 atau 5432 ke internet. Bawaan `compose.yaml` sudah membatasi aplikasi ke `127.0.0.1` dan tidak membuka database sama sekali.
- Perbarui sistem operasi dan Docker secara berkala.
- Batasi siapa yang bisa masuk ke server lewat SSH. Siapa pun yang punya akses ke server bisa mengubah database secara langsung, dan hanya hash audit yang disimpan di luar sistem yang bisa membuktikannya.
- Jangan simpan `.env` atau berkas cadangan di Git.
- Laporkan celah keamanan lewat jalur di [SECURITY.md](../../SECURITY.md).

### Batas permintaan

Aplikasi menahan permintaan yang berlebihan dan menjawab **"Terlalu banyak percobaan"**:

| Batas                                              | Untuk                                                                                  |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 10 kali masuk per menit, per akun dan per alamat   | Menghentikan tebakan kata sandi dari satu perangkat tanpa mengunci rekan satu jaringan |
| 30 kali masuk per 15 menit, per akun               | Menahan penyerang yang berganti-ganti alamat                                           |
| 600 permintaan per menit, per perangkat yang masuk | Perangkat yang berulah tidak menghabiskan jatah orang lain                             |
| 10.000 permintaan per menit, per alamat            | Batas atas penyalahgunaan. Satu kantor atau proxy bisa membawa ratusan petugas         |

Aplikasi yang terbuka menyegarkan data sekitar 12 kali semenit, jadi batas-batas ini jauh di atas pemakaian wajar. Batas dihitung per proses aplikasi dan diatur ulang saat aplikasi dinyalakan ulang.

## Uji beban dan keamanan

Dua skrip menguji pemasangan dari luar. Keduanya **mengubah data dan sengaja memicu pemblokiran**, jadi jalankan hanya di pemasangan percobaan yang diisi `seed-demo`, jangan pernah di server sungguhan.

```sh
docker compose down -v                      # hanya di pemasangan percobaan: menghapus semua data
TRUSTED_PROXIES=172.16.0.0/12,192.168.0.0/16 docker compose up -d --wait
docker compose exec app node dist/cli.js seed-demo
node scripts/uji-beban.mjs http://localhost:3000 60 40 10
node scripts/uji-keamanan.mjs http://localhost:3000
```

- `uji-beban.mjs` membuat posko, gudang, dan akun uji, menjalankan semuanya bersamaan, mengirim sebagian catatan dua kali seperti saat sinyal putus, lalu memeriksa bahwa stok, kiriman, dan jejak audit tetap benar.
- `uji-keamanan.mjs` mencoba sekitar 60 cara serangan yang umum, di antaranya masuk tanpa akun, menebak kata sandi, injeksi SQL, mengakses lokasi lain, permintaan dari situs lain, rumus Excel jahat, dan membaca berkas server.

`TRUSTED_PROXIES` di sini membuat alamat palsu dari skrip dipercaya, supaya setiap pengguna uji punya alamatnya sendiri. Jangan pakai rentang selebar itu di server sungguhan.
