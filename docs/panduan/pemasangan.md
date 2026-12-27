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

### Mencoba versi server di komputer sendiri

Pemasangan server lengkap, dengan HTTPS lewat Caddy dan cadangan otomatis, juga bisa dicoba di komputer sendiri dengan domain `localhost`. Port 80 dan 443 harus kosong.

**Windows (PowerShell):**

```powershell
$env:DOMAIN='localhost'; $env:COMPOSE_FILE='compose.yaml;compose.prod.yaml'
docker compose up -d --build --wait
docker compose exec app node dist/cli.js seed-demo
docker compose restart backup    # cadangkan data contoh yang baru diisi
node scripts/uji-server.mjs localhost
```

**Linux dan macOS:**

```sh
export DOMAIN=localhost COMPOSE_FILE=compose.yaml:compose.prod.yaml
docker compose up -d --build --wait
docker compose exec app node dist/cli.js seed-demo
docker compose restart backup
node scripts/uji-server.mjs localhost
```

`uji-server.mjs` memeriksa semuanya secara otomatis dan mempercayai sertifikat lokal Caddy selama uji. Kalau dibuka di browser, <https://localhost> menampilkan peringatan sertifikat, karena sertifikat itu buatan Caddy di komputer Anda sendiri. Di server sungguhan, sertifikatnya dari Let's Encrypt dan tidak ada peringatan.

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
- Dengan 71 HP berlangganan notifikasi dan layanan push yang menjawab dalam 150 ms, 5.078 kejadian dalam semenit semuanya diberitahukan, tanpa yang hilang atau ganda. Kabar sejenis digabung, sehingga yang sampai ke HP hanya 150 notifikasi: paling banyak 5 per koordinator dan 2 per HP gudang dalam 3 menit. Kabar pertama sampai dalam median 0,08 detik; kabar yang digabung menunggu paling lama 2 menit.

Ulangi uji ini dengan `scripts/uji-beban.mjs` di server Anda sendiri. Lihat [uji beban dan keamanan](#uji-beban-dan-keamanan).

**Ruang disk untuk foto bukti.** Foto disimpan di database agar ikut tercadangkan. Satu foto biasanya 200–400 KB, paling besar 1 MB, dan paling banyak 5 per kiriman. Sebagai perkiraan, 1.000 kiriman dengan 3 foto masing-masing butuh sekitar 1 GB, di database dan di setiap berkas cadangan. Sediakan ruang untuk database ditambah beberapa cadangan. Admin bisa memantaunya di aplikasi; lihat [ruang disk](#ruang-disk).

### 1. Ambil kode dan atur `.env`

```sh
git clone https://github.com/muhammaddani/siaga-logistik.git /opt/siaga-logistik
cd /opt/siaga-logistik
cp .env.example .env
chmod 600 .env
```

Isi `.env`:

| Variabel             | Isi                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`  | Kata sandi database yang panjang dan acak, misalnya hasil `openssl rand -base64 24`. Jangan pakai contoh                           |
| `DOMAIN`             | Nama domain yang dibuka petugas, tanpa `https://`, misalnya `siaga.lembaga-anda.or.id`                                             |
| `COMPOSE_FILE`       | `compose.yaml:compose.prod.yaml`, agar semua perintah `docker compose` memakai pemasangan server                                   |
| `APP_TIMEZONE`       | `Asia/Jakarta` (WIB), `Asia/Makassar` (WITA), atau `Asia/Jayapura` (WIT). Menentukan pergantian hari untuk kedaluwarsa dan laporan |
| `BACKUP_EVERY_HOURS` | Selang cadangan otomatis dalam jam. Bawaannya 6                                                                                    |
| `BACKUP_KEEP_DAYS`   | Berapa hari cadangan disimpan sebelum dihapus. Bawaannya 14                                                                        |
| `BACKUP_DIR`         | Folder cadangan di server. Bawaannya `./cadangan` di folder proyek                                                                 |

`APP_ORIGIN` dan `TRUSTED_PROXIES` diatur otomatis oleh `compose.prod.yaml`, jadi biarkan kosong.

`POSTGRES_PASSWORD` dipakai saat database pertama kali dibuat. Mengubahnya di `.env` setelah itu tidak mengubah kata sandi di database.

Arahkan domain ke alamat IP server **sebelum** langkah berikutnya, karena Caddy langsung meminta sertifikat HTTPS ke Let's Encrypt saat pertama kali menyala.

### 2. Jalankan

```sh
docker compose up -d --build --wait
docker compose ps
```

Empat layanan harus berjalan:

| Layanan  | Gunanya                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------ |
| `app`    | Aplikasi web dan API. Tidak membuka port ke luar; hanya bisa dijangkau lewat Caddy               |
| `db`     | PostgreSQL. Tidak membuka port ke luar                                                           |
| `caddy`  | HTTPS di port 443, dan mengalihkan port 80 ke HTTPS. Mengurus dan memperbarui sertifikat sendiri |
| `backup` | Cadangan otomatis. Berstatus `unhealthy` bila tidak ada cadangan baru sesuai jadwal              |

Migrasi database berjalan otomatis setiap aplikasi dinyalakan.

### 3. Membuat admin pertama

Jangan jalankan `seed-demo` di server sungguhan. Buat admin pertama dengan kata sandi minimal 10 karakter:

```sh
read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
docker compose exec -e ADMIN_PASSWORD app node dist/cli.js create-admin nama.admin "Nama Lengkap Admin"
unset ADMIN_PASSWORD
```

Perintah `read -rs` meminta kata sandi tanpa menampilkannya dan tanpa menyimpannya di riwayat terminal. Setelah itu admin masuk lewat browser, mengganti kata sandinya, dan menyiapkan data sesuai [panduan admin](admin.md#menyiapkan-operasi-baru).

### 4. Periksa pemasangan secara otomatis

Perlu Node.js 22 di server. Jalankan dari folder proyek:

```sh
node scripts/uji-server.mjs siaga.lembaga-anda.or.id
```

Skrip ini memeriksa tanpa uji manual: pengalihan HTTP ke HTTPS, HSTS, kebijakan keamanan konten, service worker untuk mode tanpa sinyal, alamat palsu yang tidak bisa menembus proxy, port aplikasi dan database yang tertutup, kesehatan setiap layanan, dan **memulihkan cadangan terbaru ke database sementara** untuk membuktikan cadangannya bisa dipakai. Database sementara itu langsung dihapus lagi, jadi aman dijalankan di server sungguhan.

Untuk memeriksa cookie sesi juga, tambahkan akun uji sebagai `nama-pengguna:kata-sandi` setelah domain. Jangan pakai akun admin, karena kata sandinya tersimpan di riwayat terminal.

Jalankan skrip ini setelah memasang, setelah setiap pembaruan, dan secara berkala, misalnya setiap minggu lewat `crontab -e`:

```
30 2 * * 1 cd /opt/siaga-logistik && node scripts/uji-server.mjs siaga.lembaga-anda.or.id >> /var/log/siaga-uji.log 2>&1
```

### 5. Cadangan otomatis

Layanan `backup` membuat cadangan lengkap database setiap `BACKUP_EVERY_HOURS` jam ke `BACKUP_DIR`, memeriksa bahwa setiap berkas bisa dibaca, dan menghapus cadangan yang lebih tua dari `BACKUP_KEEP_DAYS` hari. Kalau gagal, misalnya karena database mati, layanan itu mencoba lagi 5 menit kemudian dan statusnya menjadi `unhealthy`. Lihat catatannya dengan `docker compose logs backup`.

Cadangan juga bisa dibuat kapan saja, misalnya sebelum pembaruan:

```sh
scripts/cadangkan.sh /var/backups/siaga
```

Yang tetap harus Anda atur:

- **Salin cadangan ke luar server** secara berkala, misalnya dengan `rsync` atau `rclone` ke komputer lain atau penyimpanan awan. Cadangan yang hanya ada di server yang sama ikut hilang kalau servernya rusak.
- **Perlakukan cadangan sebagai data rahasia.** Isinya termasuk nama petugas, lokasi posko, dan foto bukti.

### 6. Uji pemulihan penuh

`scripts/uji-server.mjs` sudah memulihkan cadangan terbaru ke database sementara setiap kali dijalankan. Untuk latihan pemulihan penuh, sebaiknya di server lain:

```sh
scripts/pulihkan.sh /opt/siaga-logistik/cadangan/siaga-20270101-060000.dump
```

Skrip meminta Anda mengetik `pulihkan` untuk melanjutkan, karena **semua data saat ini akan diganti**. Aplikasi dihentikan sebentar, database dipulihkan dalam satu transaksi (kalau gagal di tengah, data lama tetap utuh), lalu aplikasi dinyalakan lagi.

Setelah pulih, masuk sebagai koordinator, buka **Audit**, tekan **Periksa keutuhan**, dan bandingkan hash terakhirnya dengan yang tersimpan di luar sistem.

`scripts/cadangkan.sh` dan `scripts/pulihkan.sh` sudah diuji di Linux. Di Windows, jalankan lewat Git Bash (`sh scripts/cadangkan.sh`). Cara itu belum diuji.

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

| Perintah atau alamat                   | Gunanya                                                 |
| -------------------------------------- | ------------------------------------------------------- |
| `docker compose ps`                    | Status kedua kontainer                                  |
| `docker compose logs -f app`           | Log aplikasi, termasuk kesalahan                        |
| `docker compose logs backup`           | Catatan cadangan otomatis, termasuk yang gagal          |
| `docker compose logs caddy`            | Catatan HTTPS dan perpanjangan sertifikat               |
| `node scripts/uji-server.mjs <domain>` | Pemeriksaan menyeluruh, termasuk uji pemulihan cadangan |
| `/healthz`                             | Menjawab `{"ok":true}` kalau aplikasi hidup             |
| `/readyz`                              | Menjawab 200 kalau aplikasi bisa menjangkau database    |
| `/api/openapi.json`                    | Dokumen API untuk integrasi                             |

Arahkan pemantau uptime ke `/readyz`.

Kontainer otomatis menyala lagi setelah server dinyalakan ulang atau aplikasi berhenti karena kesalahan.

### Ruang disk

Halaman pertama admin menampilkan besar database dan foto bukti, sisa ruang disk, dan perkiraan kapan disk penuh pada laju foto seminggu terakhir. Kalau sisa disk di bawah 15% atau diperkirakan habis dalam 30 hari, peringatannya muncul juga di **Perlu tindakan** admin.

Sisa disk dibaca dari disk tempat database berada: `compose.yaml` memasang volume database ke kontainer aplikasi hanya untuk dibaca, di `/var/lib/siaga/database` (`STORAGE_PATH`). Aplikasi tidak membaca isinya. Kalau database Anda berada di server lain, isi `STORAGE_PATH` dengan folder di disk yang ingin dipantau, atau pantau disk server database dengan alat Anda sendiri.

Saat disk hampir penuh:

1. Pindahkan berkas cadangan lama di `BACKUP_DIR` (bawaannya folder `cadangan`) ke tempat lain, atau perkecil `BACKUP_KEEP_DAYS`. Lihat [cadangan otomatis](#5-cadangan-otomatis).
2. Perbesar disk server, lalu jalankan `docker compose up -d` lagi.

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

Untuk operasi baru di tempat lain, buat pemasangan baru dengan database kosong, atau tambahkan operasi di server yang sama. Lihat [beberapa operasi di satu server](#beberapa-operasi-di-satu-server).

## Beberapa operasi di satu server

Satu server bisa menjalankan beberapa operasi sekaligus, misalnya banjir di Padang dan gempa di Cianjur. Setiap operasi punya aplikasi, database, cadangan, jejak audit, akun, dan domainnya sendiri. Satu gerbang HTTPS bersama meneruskan setiap domain ke operasinya. Data antaroperasi tidak tercampur, dan satu operasi bisa ditutup atau dihapus tanpa menyentuh yang lain.

Mode ini menggantikan `compose.prod.yaml`; jangan jalankan keduanya bersamaan karena sama-sama memakai port 80 dan 443.

1. Arahkan setiap domain operasi ke server, misalnya `banjir-padang.lembaga-anda.or.id`.
2. Buat operasinya:

   ```sh
   scripts/operasi.sh tambah banjir-padang banjir-padang.lembaga-anda.or.id
   ```

   Ini membuat folder `operasi/banjir-padang/` berisi `.env` dengan kata sandi database acak, menyalakan gerbang bila belum, membangun dan menyalakan aplikasinya, lalu mendaftarkan domainnya di gerbang.

3. Buat admin pertamanya:

   ```sh
   ADMIN_PASSWORD='kata-sandi-panjang' scripts/operasi.sh admin banjir-padang admin "Nama Admin"
   ```

Perintah lain:

| Perintah                                                          | Gunanya                                            |
| ----------------------------------------------------------------- | -------------------------------------------------- |
| `scripts/operasi.sh daftar`                                       | Semua operasi, domain, dan keadaannya              |
| `scripts/operasi.sh jalankan <nama> docker compose logs -f app`   | Log satu operasi                                   |
| `scripts/operasi.sh jalankan <nama> scripts/cadangkan.sh`         | Cadangan satu operasi                              |
| `scripts/operasi.sh jalankan <nama> scripts/pulihkan.sh <berkas>` | Pulihkan satu operasi                              |
| `scripts/operasi.sh perbarui`                                     | Cadangkan, lalu bangun ulang semua operasi         |
| `scripts/operasi.sh hentikan <nama>` / `nyalakan <nama>`          | Matikan sementara atau nyalakan lagi               |
| `scripts/operasi.sh hapus <nama>`                                 | Cadangan terakhir, lalu hapus seluruh data operasi |

Pengaturan tambahan untuk satu operasi, misalnya `MESSAGE_CHANNEL` atau `BACKUP_KEEP_DAYS`, ditulis di `operasi/<nama>/.env`, lalu `scripts/operasi.sh nyalakan <nama>`. Untuk jarak lewat jalan, siapkan peta wilayah operasi itu dengan `scripts/siapkan-peta.sh <wilayah> operasi/<nama>/peta`, lalu tambahkan `PETA=ya` dan `PETA_DIR=./operasi/<nama>/peta` ke `.env` operasinya. Setiap operasi memuat petanya sendiri, karena bencana di wilayah berbeda butuh peta berbeda.

Folder `operasi/` berisi rahasia dan cadangan: jangan masukkan ke Git, dan salin cadangannya ke luar server seperti cadangan biasa.

## Keamanan server

- Buka hanya port 80 dan 443 (dan SSH) di firewall server. Dengan `compose.prod.yaml`, aplikasi dan database tidak membuka port apa pun ke luar, dan `scripts/uji-server.mjs` memeriksanya.
- Perbarui sistem operasi dan Docker secara berkala.
- Batasi siapa yang bisa masuk ke server lewat SSH. Siapa pun yang punya akses ke server bisa mengubah database secara langsung, dan hanya [kode penutup audit](koordinator.md#kode-penutup) yang dicatat di luar sistem yang bisa membuktikannya.
- Jangan simpan `.env` atau berkas cadangan di Git.
- Laporkan celah keamanan lewat jalur di [SECURITY.md](../../SECURITY.md).

### Notifikasi ke HP

Notifikasi berjalan tanpa pengaturan tambahan. Yang perlu diperhatikan:

- **Server harus bisa menghubungi layanan push browser** di internet lewat HTTPS: `fcm.googleapis.com` (Chrome, Edge Android), `updates.push.services.mozilla.com` (Firefox), `*.push.apple.com` (iPhone dan Safari), dan `*.notify.windows.com` (Edge di Windows). Kalau firewall membatasi lalu lintas keluar, izinkan alamat-alamat ini.
- **Kunci VAPID** dibuat otomatis sekali dan disimpan di database, jadi ikut tercadangkan. Kalau database dibuat baru tanpa memulihkan cadangan, setiap petugas perlu menekan **Aktifkan notifikasi** lagi.
- `PUSH_CONTACT` (tidak wajib) diisi alamat `mailto:` atau `https:` yang bisa dihubungi penyedia layanan push bila ada masalah. Bawaannya alamat aplikasi.
- `PUSH_DELIVERY=off` mematikan pengiriman, misalnya di pemasangan percobaan. Notifikasi tetap diantrekan.

### Kabar lewat WhatsApp atau SMS

Tidak wajib. Petugas yang HP-nya belum menerima notifikasi aplikasi, misalnya HP lama atau iPhone yang belum memasang aplikasinya, mendapat kabar yang sama lewat WhatsApp atau SMS ke nomor di akunnya. Kabar sejenis tetap digabung, jadi biaya pesan terkendali. Yang HP-nya sudah menerima notifikasi tidak dikirimi pesan.

**WhatsApp** memakai WhatsApp Cloud API resmi dari Meta:

1. Buat aplikasi WhatsApp Business di developers.facebook.com, daftarkan nomor pengirim, dan buat token akses permanen (pengguna sistem).
2. Buat templat pesan kategori **Utility** bernama `kabar_siaga`, bahasa Indonesia, dengan isi berisi dua isian, misalnya: `{{1}}` di baris pertama dan `{{2}}` di baris kedua. Tunggu sampai disetujui Meta.
3. Di `.env` isi:

   ```sh
   MESSAGE_CHANNEL=whatsapp
   WHATSAPP_TOKEN=token-akses
   WHATSAPP_PHONE_NUMBER_ID=id-nomor-pengirim
   # WHATSAPP_TEMPLATE=kabar_siaga
   ```

**SMS** memakai API bergaya Twilio, yang juga ditiru sejumlah penyedia lain. Untuk penyedia lain, isi `SMS_API_URL` dengan alamat API-nya yang sejenis.

```sh
MESSAGE_CHANNEL=sms
SMS_ACCOUNT_SID=AC...
SMS_AUTH_TOKEN=...
SMS_FROM=+62...          # nomor atau nama pengirim yang terdaftar di penyedia
# SMS_API_URL=https://api.twilio.com/2010-04-01
```

Lalu jalankan `docker compose up -d`. Aplikasi menolak menyala kalau isian penyedianya belum lengkap, agar tidak ada yang mengira kabar terkirim padahal tidak. Server harus bisa menghubungi `graph.facebook.com` (WhatsApp) atau alamat API SMS lewat HTTPS. Pesan yang ditolak penyedia (misalnya nomor tidak terdaftar di WhatsApp) tercatat di log aplikasi dan tidak dicoba ulang; saat penyedia sibuk, pesan dicoba ulang.

### Jarak lewat jalan

Tidak wajib. Tanpa peta, usulan alokasi memakai jarak garis lurus ditambah tanda **Kondisi jalan** dari koordinator. Dengan peta OpenStreetMap dan layanan OSRM di server yang sama, jaraknya jarak lewat jalan.

1. Siapkan peta wilayah operasi sekali. Contoh untuk Sumatra:

   ```sh
   scripts/siapkan-peta.sh asia/indonesia/sumatra
   ```

   Wilayah lain: `asia/indonesia/java`, `sulawesi`, `kalimantan`, `nusa-tenggara`, `maluku`, `papua`, atau `asia/indonesia` untuk seluruh Indonesia. Persiapan Sumatra butuh sekitar 4 GB RAM dan puluhan menit; seluruh Indonesia beberapa kali lipat.

2. Tambahkan `compose.peta.yaml` ke `COMPOSE_FILE` di `.env`, misalnya `COMPOSE_FILE=compose.yaml:compose.prod.yaml:compose.peta.yaml`, lalu jalankan `docker compose up -d`.

Jarak dari peta disimpan di database dan dihitung ulang setelah 7 hari atau bila koordinat lokasi berubah. Kalau layanan peta mati, usulan tetap jalan dengan jarak tersimpan dan garis lurus, dan koordinator melihat peringatannya. Peta dari OpenStreetMap belum tentu tahu jalan yang baru putus karena bencana; untuk itu tetap pakai **Kondisi jalan**. Jalankan ulang `scripts/siapkan-peta.sh` sesekali untuk memperbarui peta.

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

Dua skrip menguji pemasangan dari luar. Keduanya **mengubah data dan sengaja memicu pemblokiran**, jadi jalankan hanya di pemasangan percobaan yang diisi `seed-demo`, jangan pernah di server sungguhan. Jalankan tanpa `compose.prod.yaml`: kosongkan `COMPOSE_FILE`, karena skrip perlu mengaku sebagai banyak alamat lewat `TRUSTED_PROXIES`. Untuk pemasangan server, pakai `scripts/uji-server.mjs`.

```sh
docker compose down -v                      # hanya di pemasangan percobaan: menghapus semua data
TRUSTED_PROXIES=172.16.0.0/12,192.168.0.0/16 docker compose up -d --wait
docker compose exec app node dist/cli.js seed-demo
node scripts/uji-beban.mjs http://localhost:3000 60 40 10
node scripts/uji-keamanan.mjs http://localhost:3000
```

- `uji-beban.mjs` membuat posko, gudang, dan akun uji, menjalankan semuanya bersamaan, mengirim sebagian catatan dua kali seperti saat sinyal putus, lalu memeriksa bahwa stok, kiriman, dan jejak audit tetap benar.
- Dengan `--notifikasi`, `uji-beban.mjs` juga mendaftarkan HP berlangganan dengan kunci asli, sebagian sengaja sibuk (503) atau hilang (410). Notifikasi dikirim ke layanan push palsu di `scripts/uji-push/` yang menyamar sebagai `fcm.googleapis.com` hanya di jaringan Docker uji, membuka enkripsinya, dan mencatatnya. Di akhir uji, setiap notifikasi dicocokkan dengan jejak audit: tidak boleh ada yang hilang, ganda, atau salah alamat. Jalankan aplikasinya dengan `COMPOSE_FILE=compose.yaml:scripts/uji-push/compose.yaml` ditambah `TRUSTED_PROXIES` seperti di atas, lalu `node scripts/uji-beban.mjs http://localhost:3000 60 40 10 --notifikasi`.
- `uji-keamanan.mjs` mencoba sekitar 60 cara serangan yang umum, di antaranya masuk tanpa akun, menebak kata sandi, injeksi SQL, mengakses lokasi lain, permintaan dari situs lain, rumus Excel jahat, dan membaca berkas server.

`TRUSTED_PROXIES` di sini membuat alamat palsu dari skrip dipercaya, supaya setiap pengguna uji punya alamatnya sendiri. Jangan pakai rentang selebar itu di server sungguhan.
