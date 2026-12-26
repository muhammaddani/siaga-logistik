# Pemecahan masalah

Pesan yang mungkin muncul, artinya, dan apa yang perlu dilakukan. Pesan dikelompokkan menurut kegiatan.

## Masuk dan akun

| Pesan                                         | Artinya dan yang dilakukan                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nama pengguna atau kata sandi salah           | Periksa ejaan dan huruf besar kecil pada kata sandi. Kalau lupa, minta admin mereset kata sandi. Akun yang dinonaktifkan juga menampilkan pesan ini                                                                                                                                                                                                                                                        |
| Terlalu banyak percobaan. Coba lagi sebentar. | Lebih dari 10 kali mencoba masuk dalam semenit dari perangkat yang sama, atau lebih dari 30 kali dalam 15 menit dari perangkat mana pun. Tunggu sebentar, lalu coba lagi dengan hati-hati. Kalau Anda tidak mencoba sebanyak itu, mungkin ada orang lain yang mencoba menebak kata sandi Anda: beri tahu admin. Pesan ini juga muncul bila satu perangkat mengirim lebih dari 600 permintaan dalam semenit |
| Kata sandi Anda dibuatkan admin…              | Akun baru atau baru direset. Ganti kata sandi di halaman **Akun**, lalu menu lain akan muncul                                                                                                                                                                                                                                                                                                              |
| Ganti kata sandi awal Anda lebih dulu         | Sama seperti di atas                                                                                                                                                                                                                                                                                                                                                                                       |
| Kata sandi saat ini salah                     | Saat mengganti kata sandi, kolom pertama harus berisi kata sandi yang sedang dipakai                                                                                                                                                                                                                                                                                                                       |
| Kata sandi baru harus berbeda                 | Pilih kata sandi yang berbeda dari yang sekarang                                                                                                                                                                                                                                                                                                                                                           |
| Tiba-tiba kembali ke halaman masuk            | Sesi berakhir: sudah 7 hari, kata sandi diganti atau direset, atau akun dinonaktifkan. Masuk lagi. Catatan di antrean tidak hilang                                                                                                                                                                                                                                                                         |

## Tanpa sinyal

### Spanduk "Tidak ada sinyal"

Aplikasi tidak bisa menjangkau server. Angka yang tampil adalah data terakhir yang tersimpan di perangkat. Pekerjaan lapangan tetap bisa dicatat dan akan dikirim otomatis. Lihat [bekerja tanpa sinyal](README.md#bekerja-tanpa-sinyal).

Kalau sinyal ada tetapi spanduk tetap tampil, buka alamat aplikasi di tab baru. Kalau tetap tidak bisa, kemungkinan servernya mati. Hubungi koordinator.

### "… catatan menunggu dikirim" tidak berkurang

- Pastikan sinyal benar-benar ada, misalnya dengan membuka situs lain.
- Biarkan aplikasi terbuka. Pengiriman dicoba setiap 15 detik dan setiap kali sinyal kembali.
- Catatan dikirim berurutan. Kalau ada catatan yang ditolak, catatan berikutnya tetap dikirim.
- Jangan keluar dari akun atau menghapus data browser sebelum antrean kosong.

### Catatan ditolak server

Spanduk merah berisi nama catatan, waktunya, dan alasan penolakan. Ini terjadi kalau keadaan sudah berubah selama Anda tanpa sinyal, misalnya kiriman yang Anda terima ternyata sudah dikonfirmasi orang lain, atau stok sudah terpakai.

1. Baca alasannya. Cari pesannya di halaman ini.
2. Periksa keadaan terbaru, misalnya di halaman **Pengiriman** atau **Stok**.
3. Kalau pekerjaannya masih perlu dicatat, catat ulang dengan data yang benar.
4. Tekan **Hapus dari antrean** pada spanduk merah itu.

Catatan yang ditolak tidak mengubah apa pun di server.

### "Perlu sinyal untuk keluar"

Keluar dari akun harus menghubungi server. Tunggu sampai ada sinyal.

## Permintaan dan alokasi

| Pesan                                                            | Artinya dan yang dilakukan                                                                         |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Barang yang sama tidak boleh ditulis dua kali                    | Satukan jumlahnya dalam satu baris. Pengecualian: bantuan masuk dengan tanggal kedaluwarsa berbeda |
| Permintaan hanya bisa dibuat untuk posko yang masih aktif        | Posko sudah ditutup. Minta koordinator membukanya lagi di **Data induk** bila masih beroperasi     |
| Permintaan ini sudah selesai                                     | Permintaan sudah terpenuhi atau dibatalkan. Muat ulang halaman                                     |
| Masih ada pengiriman berjalan untuk permintaan ini               | Permintaan tidak bisa dibatalkan selama ada kiriman yang disiapkan atau di jalan                   |
| Ada permintaan yang sudah tidak terbuka. Muat ulang usulan.      | Tekan **Hitung ulang** di halaman Alokasi, periksa lagi, lalu setujui                              |
| Alokasi melebihi sisa kebutuhan permintaan #… Muat ulang usulan. | Sama seperti di atas. Bisa juga karena jumlah yang Anda ubah lebih besar dari sisa kebutuhan       |
| Stok … yang layak di … tidak cukup (tersedia …)                  | Stok gudang sudah terpakai atau dikunci untuk kiriman lain. Tekan **Hitung ulang**                 |
| Tidak ada yang bisa dialokasikan                                 | Semua permintaan sudah diproses, atau stok semua gudang habis. Lihat pesan "Masih kurang"          |

## Stok

| Pesan                                           | Artinya dan yang dilakukan                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| … wajib diisi tanggal kedaluwarsanya            | Barang ini punya tanggal kedaluwarsa. Isi tanggal dari kemasan                                                                     |
| … tidak memakai tanggal kedaluwarsa             | Barang ini tidak dicatat per tanggal. Kosongkan tanggalnya                                                                         |
| … sudah kedaluwarsa dan tidak boleh diterima    | Barang dengan tanggal hari ini atau sebelumnya tidak bisa masuk gudang. Pisahkan dan musnahkan di luar sistem                      |
| Lokasi harus berupa gudang yang masih aktif     | Gudang sudah ditutup. Pilih gudang lain atau minta koordinator membukanya lagi                                                     |
| Lokasi ini sudah ditutup                        | Lokasi sudah ditutup koordinator, jadi tidak bisa diubah stoknya                                                                   |
| Hasil hitung sama dengan saldo tercatat         | Tidak ada selisih, jadi tidak ada yang perlu dicatat                                                                               |
| Hanya … yang bisa dimusnahkan…                  | Sebagian barang dikunci untuk kiriman yang belum berangkat. Minta koordinator membatalkan kiriman itu dulu                         |
| Stok … yang layak di … tidak cukup (tersedia …) | Saat membagikan: stok yang belum kedaluwarsa tidak cukup. Saat hitung fisik atau pemusnahan: sebagian barang dikunci untuk kiriman |

### Angka stok di sistem berbeda dengan di rak

Hitung ulang dengan teliti, lalu pakai **Stok → Samakan dengan hitung fisik** per tanggal kedaluwarsa. Tulis alasan yang jelas. Kalau selisihnya besar atau berulang, laporkan ke koordinator.

Penyebab yang sering terjadi:

- Pembagian ke pengungsi lupa dicatat.
- Bantuan masuk dicatat dua kali dari dua HP.
- Barang yang dibagikan bukan yang paling dekat tanggal kedaluwarsanya, sehingga rincian per tanggal berbeda walaupun totalnya sama.

## Pengiriman

| Pesan                                                                | Artinya dan yang dilakukan                                                                                                        |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Pengiriman #… sudah berstatus …                                      | Orang lain sudah memberangkatkan, menerima, atau membatalkannya. Muat ulang halaman                                               |
| Ada barang yang sudah kedaluwarsa. Minta koordinator membatalkannya. | Barang di kiriman ini lewat tanggal sejak disetujui. Koordinator membatalkan, gudang memusnahkan, lalu alokasi ulang              |
| Yang memberangkatkan barang tidak boleh mengonfirmasi penerimaannya  | Disengaja, supaya serah terima disaksikan dua orang. Penerimaan dikonfirmasi oleh petugas posko atau koordinator lain             |
| Jelaskan selisih barang di catatan                                   | Ada barang yang diterima kurang dari yang dikirim. Tulis alasannya di Catatan                                                     |
| Jumlah diterima tidak boleh melebihi yang dikirim                    | Hitung ulang. Kalau benar-benar lebih, terima sesuai yang dikirim, lalu catat kelebihannya lewat hitung fisik dengan alasan jelas |
| Isi jumlah diterima untuk setiap barang yang dikirim                 | Setiap barang harus diisi, termasuk yang tidak sampai (isi 0)                                                                     |
| Lokasi ini bukan tanggung jawab Anda                                 | Kiriman ini milik gudang atau posko lain. Periksa nama lokasi di pojok kanan atas                                                 |

### Foto bukti

| Pesan                                                                      | Artinya dan yang dilakukan                                                                                                         |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Foto ini tidak bisa dibaca. Coba ambil ulang dengan kamera.                | Jenis berkasnya tidak dikenali browser, misalnya foto HEIC dari galeri. Ambil foto langsung lewat tombol **Ambil atau pilih foto** |
| Foto terlalu besar meski sudah dikecilkan. Coba foto lain.                 | Jarang terjadi. Ambil ulang dengan resolusi kamera lebih rendah                                                                    |
| Paling banyak 5 foto saat berangkat (atau saat tiba) untuk satu pengiriman | Tahap itu sudah punya 5 foto. Foto tidak bisa dihapus, jadi pilih foto yang paling penting                                         |
| Foto bukti hanya bisa ditambahkan setelah barang berangkat                 | Kiriman masih **Disiapkan**. Posko menambahkan foto saat menerima                                                                  |
| Foto saat berangkat hanya bisa ditambahkan sebelum barang diterima         | Kiriman sudah diterima posko. Foto saat berangkat harus diambil sebelum itu                                                        |
| Foto saat berangkat diambil petugas gudang                                 | Petugas posko hanya menambahkan foto saat tiba                                                                                     |
| Foto saat tiba diambil petugas posko                                       | Petugas gudang hanya menambahkan foto saat berangkat                                                                               |
| Berkas harus berupa foto JPEG, PNG, atau WebP                              | Yang dikirim bukan foto                                                                                                            |
| Gambar kecil foto tidak muncul                                             | Melihat foto perlu sinyal. Foto yang masih di antrean baru tampil setelah terkirim                                                 |

### Kiriman tidak sampai sama sekali

- **Belum berangkat:** koordinator membatalkan kiriman. Stoknya kembali ke gudang.
- **Sudah berangkat dan truk kembali:** posko mengonfirmasi penerimaan dengan jumlah 0 dan menulis alasannya. Gudang mencatat barangnya sebagai bantuan masuk dengan catatan "kembali dari pengiriman #…".
- **Sudah berangkat dan barang hilang:** posko mengonfirmasi dengan jumlah 0 dan menulis apa yang diketahui. Kekurangannya kembali menjadi kebutuhan, dan selisihnya tercatat di laporan.

## Data induk dan akun

| Pesan                                                               | Artinya dan yang dilakukan                                                 |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Masih ada stok tercatat di lokasi ini                               | Lokasi belum bisa ditutup. Pindahkan, bagikan, atau musnahkan stoknya dulu |
| Masih ada permintaan terbuka dari lokasi ini                        | Selesaikan atau batalkan permintaannya dulu                                |
| Masih ada pengiriman berjalan di lokasi ini                         | Tunggu kirimannya diterima, atau batalkan yang belum berangkat             |
| Satuan dan pencatatan kedaluwarsa tidak bisa diubah setelah dipakai | Buat barang baru dengan satuan yang benar                                  |
| Kelompok rentan tidak boleh melebihi jumlah pengungsi               | Periksa kedua angka                                                        |
| Petugas gudang dan posko wajib punya lokasi; peran lain tidak       | Pilih lokasi tugas untuk petugas, dan tidak untuk admin atau koordinator   |
| Jenis lokasi tidak sesuai peran                                     | Petugas gudang harus di gudang, petugas posko harus di posko               |
| Gunakan 3–50 huruf kecil, angka, titik, atau strip                  | Nama pengguna tidak boleh berisi spasi atau tanda lain                     |
| Anda tidak bisa menonaktifkan akun sendiri                          | Minta admin lain                                                           |
| Ganti kata sandi sendiri lewat halaman Akun                         | Reset sandi hanya untuk akun orang lain                                    |

## Notifikasi

| Pesan atau keadaan                                 | Artinya dan yang dilakukan                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Browser ini tidak mendukung notifikasi             | Pakai Chrome atau Edge terbaru, atau pasang aplikasi di layar utama                                                                 |
| Di iPhone, pasang aplikasi ini di layar utama dulu | Safari baru menyediakan notifikasi untuk aplikasi yang dipasang. Tekan Bagikan, lalu Tambahkan ke Layar Utama, dan buka dari sana   |
| Notifikasi diblokir untuk situs ini                | Izin pernah ditolak. Buka pengaturan situs di browser, izinkan notifikasi, lalu muat ulang                                          |
| Izin notifikasi ditolak                            | Sama seperti di atas                                                                                                                |
| Belum ada perangkat dengan notifikasi aktif        | Tekan **Aktifkan notifikasi** dulu di HP ini                                                                                        |
| Alamat notifikasi tidak dikenal                    | Browser ini memakai layanan push yang tidak dikenal. Pakai Chrome, Edge, Firefox, atau Safari                                       |
| Notifikasi uji tidak muncul                        | Periksa pengaturan notifikasi HP untuk browser atau aplikasi ini, mode hemat baterai, dan mode jangan diganggu. Pastikan ada sinyal |
| Tiba-tiba tidak menerima notifikasi lagi           | Kata sandi direset admin atau Anda keluar dari akun. Masuk lagi lalu aktifkan ulang                                                 |

## Pesan umum

| Pesan                              | Artinya dan yang dilakukan                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Anda tidak berwenang melakukan ini | Peran Anda tidak boleh melakukan pekerjaan ini. Lihat [peran dan hak akses](README.md#peran-dan-hak-akses)                                  |
| … tidak ditemukan                  | Data sudah tidak ada atau nomornya salah. Muat ulang halaman                                                                                |
| Angka terlalu besar                | Periksa apakah ada angka nol yang berlebih                                                                                                  |
| Origin tidak diizinkan             | Aplikasi dibuka dari alamat yang berbeda dengan pengaturan server. Buka dari alamat resmi. Kalau Anda pemasang server, periksa `APP_ORIGIN` |

## Masalah lain

Catat apa yang Anda lakukan, pesan yang muncul, jam kejadiannya, dan nama akun Anda, lalu sampaikan ke koordinator. Koordinator bisa menelusuri setiap perubahan di halaman **Audit**.

Pemasang server bisa melihat log dengan `docker compose logs app`. Lihat [panduan pemasangan](pemasangan.md#memantau).
