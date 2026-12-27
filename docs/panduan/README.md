# Panduan pengguna Siaga Logistik

Siaga Logistik mencatat perjalanan bantuan dari gudang sampai ke tangan pengungsi: permintaan dari posko, pembagian oleh koordinator, pengiriman oleh gudang, serah terima di posko, dan pembagian ke pengungsi.

## Pilih panduan sesuai tugas Anda

| Anda bertugas sebagai                                | Baca                                      |
| ---------------------------------------------------- | ----------------------------------------- |
| Petugas posko pengungsian                            | [Panduan petugas posko](posko.md)         |
| Petugas gudang bantuan                               | [Panduan petugas gudang](gudang.md)       |
| Koordinator logistik di pusat                        | [Panduan koordinator](koordinator.md)     |
| Admin (mengelola akun petugas)                       | [Panduan admin](admin.md)                 |
| Pemasang dan perawat server                          | [Panduan pemasangan](pemasangan.md)       |
| Siapa saja yang menemui pesan penolakan atau masalah | [Pemecahan masalah](pemecahan-masalah.md) |
| Tim yang menguji coba sebelum bencana                | [Uji coba satu hari](uji-coba.md)         |

Setiap panduan peran dibuka dengan ringkasan satu halaman yang bisa dicetak dan ditempel di posko atau gudang.

## Alur bantuan

```mermaid
flowchart LR
  A[Posko meminta] --> B[Sistem mengusulkan pembagian]
  B --> C[Koordinator menyetujui<br/>stok dikunci]
  C --> D[Gudang memberangkatkan<br/>stok keluar]
  D --> E[Posko menghitung dan menerima<br/>stok masuk]
  E -->|barang kurang| B
  E --> F[Posko membagikan ke pengungsi]
```

1. **Posko meminta** barang yang dibutuhkan, dengan tingkat urgensi.
2. **Sistem mengusulkan** gudang mana mengirim berapa ke posko mana. Usulan ini hanya saran.
3. **Koordinator menyetujui.** Sejak itu barangnya dikunci untuk posko tersebut dan tidak bisa dijanjikan ke tempat lain.
4. **Gudang memberangkatkan** barang dan mencatat sopir serta kendaraannya.
5. **Posko menghitung** barang yang benar-benar sampai. Kalau ada yang kurang, kekurangannya otomatis kembali menjadi kebutuhan yang belum terpenuhi.
6. **Posko membagikan** barang ke pengungsi dan mencatatnya.

## Peran dan hak akses

| Yang bisa dilakukan                      | Posko | Gudang | Koordinator | Admin |
| ---------------------------------------- | :---: | :----: | :---------: | :---: |
| Mengajukan dan membatalkan permintaan    |   ✓   |        |      ✓      |   ✓   |
| Memperbarui jumlah pengungsi             |   ✓   |        |             |       |
| Mencatat bantuan masuk ke gudang         |       |   ✓    |      ✓      |   ✓   |
| Menyetujui alokasi                       |       |        |      ✓      |   ✓   |
| Memberangkatkan pengiriman               |       |   ✓    |      ✓      |   ✓   |
| Membatalkan pengiriman sebelum berangkat |       |        |      ✓      |   ✓   |
| Mengonfirmasi barang diterima            |   ✓   |        |      ✓      |   ✓   |
| Menambah foto bukti serah terima         |   ✓   |        |      ✓      |   ✓   |
| Mencatat pembagian ke pengungsi          |   ✓   |        |             |       |
| Hitung fisik dan pemusnahan              |   ✓   |   ✓    |      ✓      |   ✓   |
| Laporan dan unduhan CSV                  |  ✓¹   |   ✓¹   |      ✓      |   ✓   |
| Mengelola lokasi dan barang              |       |        |      ✓      |   ✓   |
| Jejak audit                              |       |        |      ✓      |   ✓   |
| Mengelola akun pengguna                  |       |        |             |   ✓   |

¹ Petugas posko dan gudang hanya mendapat unduhan CSV berisi data lokasinya sendiri. Ringkasan laporan seluruh lokasi hanya untuk koordinator dan admin.

Petugas posko dan gudang terikat pada satu lokasi. Mereka hanya melihat dan mengubah data lokasinya sendiri.

## Mulai memakai

### Masuk

<img src="gambar/masuk.png" alt="Halaman masuk dengan kolom nama pengguna, kata sandi, dan tombol Masuk" width="300">

1. Buka alamat aplikasi yang diberikan koordinator di browser HP atau komputer.
2. Isi **Nama pengguna** dan **Kata sandi**, lalu tekan **Masuk**.
3. Kalau akun Anda baru dibuat atau kata sandinya baru direset admin, hanya halaman **Akun** yang terbuka. Ganti kata sandi dulu (minimal 10 karakter), baru menu lain muncul.

Setelah masuk, Anda tetap masuk selama 7 hari di perangkat itu, kecuali Anda keluar sendiri atau admin mereset kata sandi Anda.

### Pasang di layar utama HP

Aplikasi ini bisa dipasang seperti aplikasi biasa, tanpa toko aplikasi. Di Chrome Android, buka menu ⋮ lalu pilih **Tambahkan ke layar utama** atau **Instal aplikasi**. Di Safari iPhone, tekan tombol Bagikan lalu **Tambahkan ke Layar Utama**.

Setelah dipasang, aplikasi tetap bisa dibuka saat tidak ada sinyal.

### Notifikasi di HP

Aplikasi bisa memberi tahu lewat notifikasi HP, bahkan saat aplikasinya tertutup:

| Peran              | Kabar yang diterima                                      |
| ------------------ | -------------------------------------------------------- |
| Petugas posko      | Kiriman yang berangkat menuju posko                      |
| Petugas gudang     | Kiriman baru yang harus disiapkan                        |
| Koordinator, admin | Permintaan kritis baru, kiriman yang tiba dengan selisih |

Cara mengaktifkan:

1. Buka **Akun**, bagian **Notifikasi di HP ini**.
2. Tekan **Aktifkan notifikasi**, lalu pilih **Izinkan** saat browser bertanya.
3. Tekan **Kirim notifikasi uji**. Notifikasi harus muncul dalam beberapa detik.

Kalau banyak kabar sejenis datang bersamaan, HP tidak dibanjiri: kabar pertama langsung dikirim, lalu yang menyusul dalam 2 menit digabung menjadi satu ringkasan, misalnya **"4 permintaan kritis baru"** untuk koordinator, **"5 kiriman baru untuk disiapkan"** untuk gudang, atau **"2 kiriman menuju posko"** untuk posko. Ringkasan menyebut nomor kirimannya, sampai tiga, lalu jumlah sisanya. Di HP hanya tampil satu kartu per jenis kabar, yang diperbarui. Daftar lengkapnya selalu ada di **Perlu tindakan**, **Alokasi**, dan **Pengiriman**.

Aktifkan di setiap HP yang Anda pakai. Di iPhone, pasang aplikasi di layar utama dulu, lalu buka dari sana, karena Safari baru menyediakan notifikasi untuk aplikasi yang dipasang. Notifikasi butuh sinyal. Kabar yang belum sampai tetap dikirim begitu HP tersambung, selama tidak lewat sehari.

Kalau server memakai kabar WhatsApp atau SMS, di **Akun** muncul bagian **Kabar lewat WhatsApp** atau **Kabar lewat SMS**. Isi nomor HP Anda di sana. Kabar penting dikirim ke nomor itu hanya selama HP Anda belum menerima notifikasi aplikasi, misalnya HP lama atau iPhone yang belum memasang aplikasinya.

Saat Anda menekan **Keluar**, HP itu otomatis berhenti menerima notifikasi untuk akun Anda. Begitu juga saat admin mereset kata sandi atau menonaktifkan akun Anda.

### Bagian layar

- **Menu atas** berisi halaman yang boleh Anda buka. Isinya berbeda untuk tiap peran.
- **Nama Anda dan lokasi tugas** tampil di pojok kanan atas. Periksa ini kalau ragu sedang memakai akun siapa.
- **Spanduk kuning** di bawah menu memberi tahu kalau tidak ada sinyal atau ada catatan yang menunggu dikirim.
- **Spanduk merah** berarti ada catatan yang ditolak server. Baca [catatan yang ditolak](pemecahan-masalah.md#catatan-ditolak-server).

## Bekerja tanpa sinyal

Data terakhir yang pernah dibuka tetap tersimpan di perangkat sampai 7 hari, jadi daftar stok, permintaan, dan pengiriman tetap bisa dilihat saat sinyal hilang.

Pekerjaan lapangan berikut tetap bisa dicatat tanpa sinyal:

- mengajukan permintaan bantuan,
- memperbarui jumlah pengungsi,
- mencatat bantuan masuk ke gudang,
- memberangkatkan pengiriman,
- mengonfirmasi barang diterima,
- menambah foto bukti serah terima,
- mencatat pembagian ke pengungsi.

Setelah Anda menekan tombol simpan, muncul tulisan **"Tersimpan di perangkat. Akan dikirim otomatis saat ada sinyal."** Catatan itu masuk antrean dan dikirim sendiri, berurutan, begitu sinyal kembali. Aplikasi mencoba lagi setiap 15 detik. Setiap catatan hanya dihitung sekali, walaupun pengirimannya terputus dan diulang.

Yang perlu Anda jaga:

- **Jangan hapus data browser** atau data aplikasi selama masih ada catatan menunggu dikirim. Antrean tersimpan di perangkat itu saja.
- **Pakai satu perangkat untuk satu pekerjaan.** Catatan di antrean HP A tidak terlihat di HP B sebelum terkirim.
- **Data yang tampil bisa sudah lama.** Selama spanduk "Tidak ada sinyal" tampil, angka stok adalah angka terakhir yang tersimpan, bukan angka saat ini.

Pekerjaan yang perlu sinyal: menyetujui alokasi, membatalkan permintaan atau pengiriman, hitung fisik, pemusnahan, mengelola data induk dan akun, mengunduh laporan, serta keluar dari akun.

## Istilah

| Istilah                | Artinya                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| Di tangan              | Jumlah barang yang tercatat ada di lokasi itu                                                            |
| Dikunci                | Bagian dari stok gudang yang sudah dijanjikan untuk pengiriman yang disetujui, tetapi belum berangkat    |
| Akan tiba              | Barang yang sedang dalam perjalanan ke posko                                                             |
| Ketahanan stok         | Berapa hari stok di tangan cukup untuk jumlah pengungsi saat ini. Kiriman yang belum tiba tidak dihitung |
| Genting, Menipis, Aman | Ketahanan stok kurang dari 1 hari, kurang dari 3 hari, dan 3 hari atau lebih                             |
| Segera salurkan        | Barang akan kedaluwarsa dalam 30 hari                                                                    |
| Kedaluwarsa            | Tanggal kedaluwarsanya hari ini atau sudah lewat. Barang ini tidak bisa dikirim atau dibagikan           |
| Selisih                | Barang yang dikirim tetapi tidak sampai, atau rusak saat tiba                                            |
| Surat jalan            | Dokumen yang dibawa sopir. Setelah barang diterima, dokumen yang sama menjadi berita acara serah terima  |

## Aturan yang dijaga sistem

Aturan ini berlaku untuk semua orang, termasuk admin, karena dijaga langsung oleh database:

- Stok tidak bisa minus, dan barang yang sama tidak bisa dijanjikan ke dua posko.
- Barang yang lebih dulu kedaluwarsa dikirim dan dibagikan lebih dulu.
- Barang kedaluwarsa tidak bisa diterima masuk gudang, dikirim, atau dibagikan.
- Orang yang memberangkatkan pengiriman tidak boleh mengonfirmasi penerimaannya.
- Riwayat stok tidak bisa diubah atau dihapus. Kesalahan dibetulkan dengan catatan baru, misalnya lewat hitung fisik.

## Tentang gambar di panduan

Semua gambar memakai data contoh fiktif. Gambar dibuat ulang dengan `node scripts/gambar-panduan.mjs` terhadap aplikasi yang baru diisi `seed-demo`. Skrip itu mengubah data, jadi jangan dijalankan terhadap data sungguhan.
