# Panduan koordinator

Untuk koordinator logistik di pusat. Anda melihat semua gudang dan posko, memutuskan pembagian bantuan, memantau pengiriman, dan membuat laporan. Admin punya semua kemampuan koordinator, ditambah mengelola akun (lihat [panduan admin](admin.md)).

## Ringkasan satu halaman

> **Pagi, siang, dan sore**
>
> 1. **Ringkasan → Perlu tindakan.** Kerjakan dari atas.
> 2. **Ketahanan stok:** posko paling genting ada di urutan teratas.
> 3. **Alokasi → Hitung ulang.** Periksa usulan, ubah bila perlu → **Setujui dan kunci stok.**
> 4. **Pengiriman:** kejar yang **Terlambat** (belum berangkat lebih dari 24 jam, atau belum tiba lebih dari 48 jam).
>
> **Aktifkan notifikasi** di **Akun** agar HP memberi tahu saat ada permintaan kritis atau kiriman tiba dengan selisih. Kalau banyak yang datang bersamaan, kabarnya digabung menjadi satu ringkasan paling sering tiap 2 menit.
>
> **Bila ada masalah di lapangan**
>
> - Barang di kiriman ternyata kedaluwarsa atau tidak ada di rak → **batalkan kiriman** sebelum berangkat, lalu alokasikan ulang.
> - Kiriman tiba dengan selisih → kekurangannya otomatis kembali ke kebutuhan. Alokasikan lagi, dan telusuri selisihnya.
>
> **Setiap akhir hari:** **Laporan** → unduh CSV. **Audit → Periksa keutuhan** → cetak atau catat **kode penutup**.
>
> **Jalan putus atau harus memutar?** **Alokasi → Kondisi jalan**, lalu **Hitung ulang**.

## Ringkasan

Halaman pertama setelah masuk, berjudul **Ringkasan seluruh lokasi**.

![Ringkasan seluruh lokasi: angka permintaan dan kiriman, daftar Perlu tindakan, dan tabel ketahanan stok per posko](gambar/koordinator-ringkasan.png)

**Angka ringkas:** permintaan terbuka, kiriman menunggu berangkat, kiriman di jalan, dan kiriman yang tiba dengan selisih.

**Perlu tindakan** untuk koordinator:

| Tanda               | Artinya                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Kritis / Alokasikan | Ada permintaan yang belum sepenuhnya dialokasikan. **Kritis** bila ada yang berurgensi kritis                                 |
| Terlambat           | Kiriman belum berangkat lebih dari 24 jam setelah disetujui, atau belum dikonfirmasi tiba lebih dari 48 jam setelah berangkat |
| Kedaluwarsa         | Ada stok kedaluwarsa di suatu lokasi yang harus dipisahkan dan dimusnahkan                                                    |
| Segera salurkan     | Ada stok yang kedaluwarsa dalam 30 hari. Prioritaskan untuk dikirim                                                           |

Daftar menampilkan 8 baris teratas. Sisanya ditulis sebagai "dan … lainnya".

**Ketahanan stok** menunjukkan, untuk setiap posko, berapa hari stok di tangan cukup untuk pengungsinya, per barang kebutuhan harian. Posko paling genting ada di atas. Kiriman yang belum tiba dan barang kedaluwarsa tidak dihitung.

| Tanda   | Ketahanan          |
| ------- | ------------------ |
| Genting | kurang dari 1 hari |
| Menipis | 1 sampai 3 hari    |
| Aman    | 3 hari atau lebih  |

Ketahanan stok hanya dihitung untuk barang yang punya angka **kebutuhan per orang per hari** di data induk, dan untuk posko yang jumlah pengungsinya sudah diisi.

## Alokasi

Halaman **Alokasi** mengusulkan pembagian stok gudang untuk semua permintaan yang belum terpenuhi.

### Cara membaca usulan

![Tabel usulan alokasi dengan tujuan, barang, gudang asal dan jaraknya, skor prioritas beserta rinciannya, dan jumlah yang bisa diubah](gambar/koordinator-alokasi.png)

Setiap baris berarti: kirim **Jumlah** barang dari gudang **Dari** ke posko **Tujuan** untuk permintaan tertentu.

Kolom **Prioritas** menunjukkan skor 5 sampai 100 dan rinciannya:

| Bagian  | Nilai     | Dihitung dari                                                                                                                |
| ------- | --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| urgensi | 5, 20, 40 | Urgensi permintaan: rendah, sedang, kritis                                                                                   |
| kurang  | 0 – 40    | Seberapa jauh ketahanan stok posko di bawah 3 hari. Stok kosong mendapat 40. Barang tanpa angka kebutuhan harian mendapat 20 |
| rentan  | 0 – 20    | Porsi kelompok rentan dari jumlah pengungsi posko                                                                            |

Kalau stok gudang tidak cukup untuk semua, stok dibagi sebanding dengan sisa kebutuhan dikali skor prioritas. Posko yang paling mendesak mendapat bagian lebih besar, tetapi posko lain tidak dikosongkan sama sekali. Barang diambil dari gudang terdekat lebih dulu. Kalau server memakai peta jalan, jaraknya jarak lewat jalan dari peta; tanpa peta, garis lurus. Jarak tempuh yang Anda catat di **Kondisi jalan** selalu menang atas keduanya. Kalau peta sedang tidak terjangkau, muncul peringatan dan jarak yang belum pernah dihitung memakai garis lurus. Kolom **Dari** menulis mana yang dipakai. Gudang yang jalannya ditandai putus tidak dipakai untuk posko itu, dan bagiannya diambil dari gudang lain yang masih terjangkau.

Di bawah tabel, sistem menulis barang apa yang **masih kurang** karena stok semua gudang tidak cukup. Itu tanda untuk mencari bantuan tambahan.

### Menyetujui

1. Tekan **Hitung ulang** supaya usulan memakai data terbaru. Usulan tidak berubah sendiri selama Anda menimbang.
2. Periksa setiap baris. Ubah **Jumlah** kalau Anda tahu keadaan yang tidak terbaca data, misalnya posko lain sudah mendapat bantuan langsung dari donatur. Kalau jalannya putus, tandai di **Kondisi jalan** daripada mengubah angka satu per satu.
3. Isi **0** untuk melewati baris.
4. Tekan **Setujui dan kunci stok**. Usulan yang panjang disetujui bertahap, 500 baris sekali kirim, dan tombolnya menunjukkan kemajuannya. Kalau satu tahap gagal, tahap sebelumnya tetap tersimpan dan pesannya menyebut berapa baris yang sudah disetujui. Tekan **Hitung ulang**, lalu setujui sisanya.

Setelah disetujui:

- Stok di gudang asal **dikunci** untuk posko tujuan dan tidak bisa dijanjikan ke tempat lain.
- Satu kiriman dibuat untuk setiap pasangan gudang dan permintaan, dan langsung muncul di halaman **Pengiriman** petugas gudang.
- Sistem memilih stok yang lebih dulu kedaluwarsa.

Kalau muncul pesan **"Muat ulang usulan"**, berarti datanya berubah sejak usulan dihitung (misalnya permintaan dibatalkan atau koordinator lain baru menyetujui). Tekan **Hitung ulang** dan periksa lagi.

Bobot prioritas adalah titik awal yang masuk akal, belum divalidasi ahli kebencanaan. Keputusan akhir tetap di tangan Anda.

### Kondisi jalan

Di bawah usulan ada bagian **Kondisi jalan**. Tandai rute dari gudang ke posko yang berubah:

1. Pilih **Dari gudang** dan **Ke posko**.
2. Pilih kondisinya:
   - **Putus, tidak bisa dilewati:** usulan tidak akan mengambil dari gudang itu untuk posko itu.
   - **Bisa dilewati, tetapi jaraknya berbeda:** isi **Jarak tempuh** dalam km, misalnya karena harus memutar. Jarak ini menggantikan garis lurus saat memilih gudang terdekat.
3. Isi **Catatan** dengan penyebab dan sumber kabarnya, misalnya "jembatan Batang Anai putus, sumber BPBD 14.00".
4. Tekan **Simpan kondisi jalan**, lalu **Hitung ulang** usulan.

Tekan **Sudah normal** saat jalan bisa dilewati lagi. Setiap perubahan tercatat di jejak audit. Kalau usulan lama disetujui setelah jalannya ditandai putus, sistem menolaknya dan meminta Anda menghitung ulang.

## Permintaan

Halaman **Permintaan** menampilkan permintaan dari semua posko. Gunakan kotak pencarian untuk menyaring berdasarkan nama posko, barang, urgensi, atau status.

Anda juga bisa mengajukan permintaan atas nama posko, misalnya saat petugas posko melapor lewat telepon atau radio: pilih **Posko** di formulir, lalu isi seperti biasa. Nama Anda tercatat sebagai pembuatnya.

Permintaan bisa dibatalkan selama belum ada barang yang diproses. Kalau sebagian sudah dikirim, permintaan tidak bisa dibatalkan sampai kirimannya selesai.

## Pengiriman

Halaman **Pengiriman** menampilkan semua kiriman. Yang masih berjalan di atas, yang selesai di bawah judul **Selesai**.

| Status     | Artinya                                                       |
| ---------- | ------------------------------------------------------------- |
| Disiapkan  | Sudah disetujui, stok dikunci, menunggu diberangkatkan gudang |
| Di jalan   | Sudah berangkat, stok sudah keluar dari gudang                |
| Diterima   | Posko sudah menghitung dan mengonfirmasi                      |
| Dibatalkan | Dibatalkan sebelum berangkat, stok yang dikunci sudah dilepas |

### Membatalkan kiriman

Hanya bisa saat statusnya **Disiapkan**. Tekan **Batalkan pengiriman** lalu konfirmasi. Stok yang dikunci dilepas kembali ke gudang, dan jumlahnya kembali menjadi kebutuhan permintaan, jadi bisa dialokasikan ulang.

Batalkan kiriman kalau barangnya ternyata kedaluwarsa, rusak, atau tidak ada di rak, atau kalau rute ke posko tertutup.

Kiriman yang sudah berangkat tidak bisa dibatalkan. Kalau truk kembali tanpa menurunkan barang, minta posko mengonfirmasi penerimaan dengan jumlah 0 dan catatan alasannya. Setelah truk kembali, minta gudang mencatat barangnya sebagai bantuan masuk dengan catatan "kembali dari pengiriman #…".

### Memberangkatkan dan menerima atas nama petugas

Koordinator bisa memberangkatkan dan mengonfirmasi penerimaan, misalnya saat petugas lapangan tidak punya HP. Tetap berlaku: orang yang memberangkatkan tidak boleh mengonfirmasi penerimaan kiriman yang sama.

### Selisih

Kiriman yang tiba kurang ditandai **selisih** dengan jumlahnya, dan catatan dari posko tampil di kartunya. Kekurangannya otomatis kembali menjadi kebutuhan permintaan. Telusuri penyebabnya dengan petugas gudang dan sopir.

### Foto bukti

Foto bukti diambil dua kali: oleh gudang **saat berangkat** dan oleh posko **saat tiba**. Keduanya tampil sebagai gambar kecil di kartu kiriman, dikelompokkan per tahap, dan sebagai lampiran di berita acara serah terima yang bisa dicetak. Saat menelusuri selisih, bandingkan foto muatan saat berangkat dengan foto barang saat tiba. Kolom **Foto berangkat** dan **Foto tiba** di CSV pengiriman menunjukkan jumlahnya, sehingga kiriman tanpa bukti mudah dicari.

Koordinator juga bisa menambahkan foto untuk kedua tahap, paling banyak 5 per tahap. Foto tidak bisa dihapus atau diganti, dan sidik jari setiap foto (SHA-256) tercatat di **Audit**, sehingga penggantian isi foto langsung di database akan ketahuan.

## Stok

Halaman **Stok** menampilkan saldo semua lokasi. Ketik nama lokasi atau barang di kotak pencarian untuk menyaring.

- **Di tangan:** jumlah yang tercatat ada.
- **Dikunci:** bagian stok gudang yang sudah dijanjikan untuk kiriman yang belum berangkat.
- **Akan tiba:** barang dalam perjalanan ke posko.

Koordinator bisa mencatat bantuan masuk ke gudang mana pun, hitung fisik, dan pemusnahan di lokasi mana pun dengan memilih **Lokasi** atau **Gudang** di formulirnya. Caranya sama seperti di [panduan petugas gudang](gudang.md#mencatat-bantuan-masuk). Pembagian ke pengungsi hanya dicatat oleh petugas posko.

## Laporan

1. Buka **Laporan** dan pilih **Dari tanggal** dan **Sampai tanggal** (paling lama satu tahun). Bawaannya 30 hari terakhir.
2. Ringkasan untuk periode itu tampil di bawah:

   ![Halaman Laporan dengan rentang tanggal, tombol unduh CSV, angka permintaan, dan tabel arus barang](gambar/koordinator-laporan.png)
   - **Permintaan masuk** dan **Sudah terpenuhi**.
   - **Permintaan sampai tiba (median):** waktu tengah dari permintaan dibuat sampai barang diterima.
   - **Perjalanan (median):** waktu tengah dari berangkat sampai diterima.
   - **Arus barang** per barang: masuk gudang, dikirim, tiba, selisih di jalan, dibagikan, dimusnahkan, dan penyesuaian. Angka selisih di jalan yang lebih dari 0 ditandai merah.
3. Tekan **Unduh pergerakan stok** atau **Unduh pengiriman** untuk berkas CSV. Berkas ini bisa langsung dibuka di Excel dengan pemisah dan angka desimal gaya Indonesia.

Pergantian hari mengikuti zona waktu yang diatur saat pemasangan (WIB, WITA, atau WIT).

## Data induk

Halaman **Data induk** dipakai untuk mengelola lokasi dan barang.

![Daftar lokasi dengan jenis, jumlah pengungsi, status Aktif, dan tombol Ubah](gambar/koordinator-data-induk.png)

### Impor dari Excel

Untuk banyak data sekaligus, misalnya di hari pertama operasi:

1. Di **Data induk**, bagian **Impor dari Excel**, pilih **Jenis data**. Urutannya: lokasi, barang, stok awal, lalu pengguna (pengguna hanya untuk admin).
2. Tekan **Unduh berkas contoh**, buka di Excel atau Google Sheets, lalu isi satu baris untuk setiap data. Buka **Kolom yang dibutuhkan** untuk penjelasan setiap kolom. Urutan kolom bebas; judulnya yang harus sama.
3. Simpan sebagai CSV. Di Excel: **File → Save As → CSV UTF-8**. Di Google Sheets: **File → Download → CSV**.
4. Pilih berkasnya di **Berkas CSV**. Semua baris langsung diperiksa.
5. Kalau semua benar, muncul pratinjau dan tombol **Simpan … baris**. Tekan untuk menyimpan semuanya sekaligus.
6. Kalau ada yang salah, tidak ada yang disimpan dan setiap kesalahan disebut nomor barisnya, sama seperti nomor baris di Excel. Perbaiki di Excel, simpan lagi, lalu pilih ulang berkasnya.

Angka boleh ditulis gaya Indonesia (`1.000`, `-0,9471`) maupun gaya Inggris (`1000`, `-0.9471`). Tanggal boleh `31/12/2027` atau `2027-12-31`. Kolom `kedaluwarsa` diisi `ya` atau `tidak`. Stok awal yang diimpor tercatat sebagai bantuan masuk dengan catatan "impor".

### Menambah lokasi

1. Di **Tambah lokasi**, pilih **Jenis**: posko atau gudang.
2. Isi **Nama** dan **Alamat**.
3. Isi **Lintang** dan **Bujur**. Cara mendapatkannya: buka Google Maps, tekan lama titik lokasinya, lalu salin dua angka yang muncul. Angka pertama lintang, angka kedua bujur. Hampir seluruh Indonesia di selatan khatulistiwa, jadi lintangnya biasanya negatif, misalnya `-0.9471`.
4. Untuk posko, isi jumlah **Pengungsi** dan **Kelompok rentan** awal. Setelah itu petugas posko yang memperbaruinya.
5. Tekan **Tambah lokasi**.

Koordinat dipakai untuk memilih gudang terdekat. Koordinat yang salah membuat usulan alokasi mengambil dari gudang yang jauh.

### Mengubah dan menutup lokasi

Tekan **Ubah** di baris lokasi. Anda bisa mengubah nama, alamat, dan koordinat.

Untuk menutup lokasi (posko dibubarkan, gudang dikosongkan), hapus centang **Lokasi masih aktif**. Lokasi hanya bisa ditutup kalau tidak ada lagi stok tercatat, permintaan terbuka, maupun kiriman berjalan. Lokasi yang ditutup tidak muncul lagi di pilihan formulir, tetapi riwayatnya tetap tersimpan dan bisa dibuka lagi kapan saja.

### Menambah dan mengubah barang

1. Di **Tambah barang**, isi:
   - **Kode:** singkatan unik, misalnya `BRS-5KG`.
   - **Nama**, misalnya "Beras".
   - **Satuan**, misalnya kg, liter, lembar, paket. Semua jumlah barang ini dihitung dalam satuan ini.
   - **Kebutuhan per orang per hari**, dalam satuan tadi. Isi untuk kebutuhan harian seperti beras atau air minum, berdasarkan standar yang dipakai lembaga Anda. Kosongkan untuk barang tahan lama seperti tenda atau selimut.
   - **Punya tanggal kedaluwarsa:** centang untuk makanan, minuman, obat, dan barang lain yang punya batas pakai.
   - **Kode batang kemasan** (tidak wajib): tekan **Pindai untuk menambah kode** dan arahkan kamera ke kemasan, atau ketik angkanya. Satu barang boleh punya beberapa kode, misalnya beras dari dua merek. Setelah terdaftar, petugas gudang dan posko bisa memilih barang ini dengan memindai kemasannya.
2. Tekan **Tambah barang**.

Tekan **Ubah** di daftar barang untuk mengubahnya. **Satuan** dan **Punya tanggal kedaluwarsa** tidak bisa diubah lagi setelah barang pernah dipakai, karena akan mengacaukan angka yang sudah tercatat. Kalau keliru, buat barang baru.

## Audit

Halaman **Audit** mencatat setiap perubahan di sistem: siapa, kapan, apa, dan rinciannya (tekan **Lihat**). Tekan **Muat yang lebih lama** untuk catatan sebelumnya.

Setiap catatan mengunci catatan sebelumnya dengan kode hash. Tekan **Periksa keutuhan** untuk memeriksa seluruh rantai:

![Halaman Jejak audit setelah Periksa keutuhan: kode penutup untuk dicetak, formulir mencocokkan kode lama, pesan Utuh, lalu daftar kejadian](gambar/koordinator-audit.png)

- **Utuh:** tidak ada catatan yang diubah atau dihapus di tengah. Di atasnya muncul **Kode penutup jejak audit**, misalnya `1234-ab12 cd34 ef56 7890`.
- **Rantai rusak pada catatan #…:** ada yang mengubah database langsung. Jangan ubah apa pun, beri tahu penanggung jawab server, dan selidiki.

### Kode penutup

Pemeriksaan keutuhan tidak bisa menangkap dua hal: catatan paling akhir yang dihapus, atau seluruh rantai yang ditulis ulang oleh orang yang memegang akses database. Untuk itu ada kode penutup.

1. Setiap hari, tekan **Periksa keutuhan**.
2. Tekan **Cetak kode penutup**, lalu simpan kertasnya bersama arsip. Atau tulis kodenya di buku harian, atau kirim ke pimpinan lewat pesan. Yang penting kodenya disimpan di luar aplikasi dan di luar server.
3. Kelak, buka **Cocokkan kode penutup lama**, ketik kode dari kertas, lalu tekan **Cocokkan**.

Hasilnya:

- **Cocok:** catatan itu dan semua catatan sebelumnya tidak berubah sejak kodenya dicatat.
- **Catatan sudah tidak ada:** jejak audit dipotong.
- **Catatan berbeda:** jejak audit sampai catatan itu ditulis ulang.

Dua hasil terakhir berarti ada yang mengubah database di luar aplikasi. Jangan ubah apa pun, dan beri tahu penanggung jawab server.
