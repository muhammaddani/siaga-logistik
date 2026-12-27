# Panduan admin

Admin punya semua kemampuan koordinator (lihat [panduan koordinator](koordinator.md)), ditambah mengelola akun pengguna. Biasanya cukup satu atau dua admin untuk satu operasi.

## Ringkasan satu halaman

> **Menyiapkan operasi baru**
>
> 1. Masuk dengan akun admin pertama, lalu ganti kata sandinya.
> 2. **Data induk:** tambah semua gudang dan posko (dengan koordinat), lalu semua barang.
> 3. Tambah akun: koordinator, petugas gudang per gudang, petugas posko per posko.
> 4. Sampaikan nama pengguna dan kata sandi awal **langsung** kepada orangnya.
> 5. Catat stok awal setiap gudang lewat **Stok → Catat bantuan masuk**.
>
> **Setiap hari:** lihat kartu **Ruang penyimpanan server** di halaman pertama, dan cetak **kode penutup** di **Audit**.
>
> **Saat petugas lupa kata sandi:** **Data induk → Pengguna → Reset sandi.**
> **Saat petugas berhenti bertugas atau HP-nya hilang:** **Nonaktifkan** akunnya.

## Menyiapkan operasi baru

Urutan ini penting karena akun petugas harus terikat ke lokasi yang sudah ada.

Untuk puluhan posko atau ratusan petugas, pakai **Data induk → Impor dari Excel** untuk langkah 2 sampai 5. Lihat [impor dari Excel](koordinator.md#impor-dari-excel).

1. **Admin pertama** dibuat oleh pemasang server (lihat [panduan pemasangan](pemasangan.md#3-membuat-admin-pertama)). Masuk, lalu ganti kata sandinya di **Akun**.
2. **Lokasi.** Di **Data induk**, tambah semua gudang dan posko lengkap dengan koordinat. Lihat [cara menambah lokasi](koordinator.md#menambah-lokasi).
3. **Barang.** Tambah semua jenis barang, tentukan satuannya, kebutuhan per orang per hari untuk kebutuhan harian, dan apakah punya tanggal kedaluwarsa. Lihat [cara menambah barang](koordinator.md#menambah-dan-mengubah-barang). Pikirkan satuan baik-baik, karena tidak bisa diubah setelah barang dipakai.
4. **Akun pengguna.** Lihat bagian berikut.
5. **Stok awal.** Untuk setiap gudang, catat barang yang sudah ada lewat **Stok → Catat bantuan masuk**, dengan asal bantuan misalnya "Stok awal operasi".
6. **Uji alur sekali** dengan satu permintaan kecil dari satu posko sampai diterima, supaya semua petugas paham langkahnya sebelum bantuan besar datang.

Jangan pernah memakai data contoh (`seed-demo`) pada pemasangan sungguhan.

## Menambah pengguna

1. Buka **Data induk**, bagian **Tambah pengguna**.
2. Isi **Nama** lengkap dan **Nama pengguna**. Nama pengguna dipakai untuk masuk: 3–50 karakter berupa huruf, angka, titik, garis bawah, atau strip, tanpa spasi. Huruf besar otomatis dijadikan huruf kecil. Pakai pola yang mudah diingat, misalnya `posko.melati` atau `gudang.padang`.
3. Isi **Kata sandi awal**, minimal 10 karakter. Pengguna wajib menggantinya saat pertama masuk.
4. Pilih **Peran**:

   | Peran          | Untuk                                | Lokasi tugas  |
   | -------------- | ------------------------------------ | ------------- |
   | Admin          | Pengelola sistem dan akun            | Tidak ada     |
   | Koordinator    | Pengambil keputusan alokasi di pusat | Tidak ada     |
   | Petugas gudang | Petugas di satu gudang               | Wajib, gudang |
   | Petugas posko  | Petugas di satu posko                | Wajib, posko  |

5. Untuk petugas gudang dan posko, pilih **Lokasi tugas**.
6. Isi **Nomor HP** bila server memakai kabar WhatsApp atau SMS (tidak wajib). Nomor ini juga bisa diubah nanti lewat tombol **Nomor HP** di daftar pengguna, atau oleh petugasnya sendiri di **Akun**.
7. Tekan **Tambah pengguna**.

Sampaikan kata sandi awal secara langsung atau lewat telepon, jangan di grup pesan yang ramai.

**Banyak pengguna sekaligus:** di **Impor dari Excel**, pilih **Pengguna**. Kolomnya `nama_pengguna`, `nama`, `peran`, `lokasi` (nama lokasi persis seperti di Data induk), dan `nomor_hp` (tidak wajib). Setiap akun mendapat kata sandi awal acak. Setelah tersimpan, tekan **Unduh kata sandi awal**: daftar itu hanya muncul sekali dan tidak disimpan di server. Bagikan kata sandinya langsung kepada setiap orang, lalu hapus berkasnya.

Buat satu akun untuk setiap orang, bukan satu akun untuk satu posko yang dipakai bergantian. Dengan begitu jejak audit menunjukkan siapa melakukan apa, dan aturan "yang memberangkatkan tidak boleh menerima" benar-benar berarti.

Lokasi tugas tidak bisa dipindah dari layar. Kalau petugas pindah posko, nonaktifkan akun lamanya dan buat akun baru dengan nama pengguna berbeda.

## Reset kata sandi

Untuk petugas yang lupa kata sandi:

1. Buka **Data induk**, bagian **Pengguna**.
2. Tekan **Reset sandi** di baris orang itu.
3. Isi **Kata sandi sementara** (minimal 10 karakter), lalu tekan **Buat kata sandi baru**.
4. Sampaikan langsung kepada orangnya.

Setelah direset, semua perangkat yang memakai akun itu otomatis dikeluarkan. Saat masuk dengan kata sandi sementara, pengguna hanya bisa membuka halaman **Akun** sampai ia menggantinya.

Kata sandi Anda sendiri diganti lewat halaman **Akun**, bukan lewat reset.

## Menonaktifkan dan mengaktifkan akun

Tekan **Nonaktifkan** di baris pengguna untuk:

- petugas yang sudah selesai bertugas,
- akun yang HP-nya hilang atau dicuri,
- akun yang diduga dipakai orang lain.

Akun nonaktif langsung dikeluarkan dari semua perangkat dan tidak bisa masuk. Riwayat dan jejak auditnya tetap utuh. Tekan **Aktifkan** untuk memulihkannya.

Anda tidak bisa menonaktifkan akun sendiri. Pastikan selalu ada paling tidak dua admin aktif, supaya akses tidak terkunci kalau satu admin berhalangan.

## Kebiasaan aman

- Tinjau daftar **Pengguna** setiap minggu. Nonaktifkan akun yang tidak dipakai lagi.
- Pakai akun admin hanya untuk pekerjaan admin. Untuk pekerjaan sehari-hari, pakai akun koordinator terpisah.
- Jalankan **Audit → Periksa keutuhan** setiap hari, lalu cetak atau catat **kode penutup** dan simpan di luar sistem. Lihat [kode penutup](koordinator.md#kode-penutup).
- Perhatikan kartu **Ruang penyimpanan server**. Lihat bagian berikut.
- Pastikan pemasang server menjalankan cadangan database terjadwal dan pernah menguji pemulihannya.
- Kalau mendapat laporan celah keamanan, ikuti jalur di [SECURITY.md](../../SECURITY.md).

## Ruang penyimpanan server

Foto bukti paling cepat menghabiskan disk server. Halaman pertama admin menampilkan kartu **Ruang penyimpanan server**:

- **Database:** besar seluruh data.
- **Foto bukti:** jumlah dan besarnya, serta pertambahan rata-rata per hari selama seminggu terakhir.
- **Sisa disk:** ruang kosong di disk tempat database berada, dan perkiraan cukup untuk berapa hari lagi pada laju sekarang.

Tandanya:

- **Aman:** tidak perlu tindakan.
- **Perlu diperhatikan:** sisa disk di bawah 15%, atau diperkirakan habis dalam 30 hari. Muncul juga di **Perlu tindakan**.
- **Genting:** sisa disk di bawah 5%, atau diperkirakan habis dalam 7 hari.

Kalau tandanya tidak **Aman**, minta pemasang server menambah disk atau memindahkan cadangan lama ke tempat lain. Bila disk penuh, catatan baru dan foto bukti tidak bisa disimpan. Lihat [panduan pemasangan](pemasangan.md#ruang-disk).
