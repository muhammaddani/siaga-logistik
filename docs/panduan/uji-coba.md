# Uji coba satu hari

Lembar ini untuk menguji Siaga Logistik bersama petugas sungguhan sebelum dipakai pada bencana. Satu hari kerja, lima sampai tujuh orang, satu alur bantuan lengkap dari gudang sampai ke pengungsi, termasuk saat sinyal hilang.

Cetak lembar ini untuk setiap peserta. Pengamat memegang [formulir catatan masalah](#formulir-catatan-masalah).

## Tujuan

Di akhir hari, tim bisa menjawab:

1. Apakah setiap peran bisa menyelesaikan tugasnya **tanpa dibantu**, hanya dengan panduan peran?
2. Apakah catatan yang dibuat tanpa sinyal terkirim benar saat sinyal kembali, tanpa hilang atau ganda?
3. Apakah notifikasi sampai ke HP yang tepat?
4. Apakah angka stok di aplikasi sama dengan hitungan fisik di akhir hari?
5. Bagian mana yang membingungkan, lambat, atau tidak sesuai kebiasaan di lapangan?

## Peserta

| Peran          | Jumlah | Contoh nama pengguna | Catatan                                             |
| -------------- | ------ | -------------------- | --------------------------------------------------- |
| Pengamat       | 1–2    | –                    | Tidak memegang aplikasi. Mencatat masalah dan waktu |
| Admin          | 1      | `admin`              | Boleh merangkap pengamat kedua                      |
| Koordinator    | 1      | `koordinator`        |                                                     |
| Petugas gudang | 1      | `gudang.a`           |                                                     |
| Petugas posko  | 2      | `posko.a`, `posko.b` | Satu di antaranya memakai **iPhone** bila ada       |

Pilih peserta yang nanti benar-benar akan memakai aplikasi, bukan tim IT. Yang paling berharga adalah kebingungan orang yang belum pernah melihatnya.

## Perlengkapan

- [ ] Server terpasang dengan HTTPS dan domain, sesuai [panduan pemasangan](pemasangan.md). Jangan memakai data contoh (`seed-demo`).
- [ ] HP setiap peserta dengan baterai penuh dan kuota data. Paling tidak satu Android dan satu iPhone.
- [ ] Satu laptop untuk koordinator dan admin, dan printer untuk surat jalan dan kode penutup.
- [ ] Barang sungguhan atau kemasan kosong dengan **kode batang**, misalnya 3 karung beras, 2 dus air minum, 2 dus mi instan, dan beberapa selimut. Barang yang punya tanggal kedaluwarsa di kemasan lebih baik.
- [ ] Tiga meja atau ruangan terpisah: "gudang", "posko A", dan "posko B".
- [ ] Lembar ini, panduan peran masing-masing, dan pulpen.

## Persiapan, H-3 sampai H-1

Dikerjakan admin, dengan pengamat.

1. Buat berkas CSV dari contoh di **Data induk → Impor dari Excel**, lalu impor berurutan:
   - **Lokasi:** 1 gudang dan 2 posko dengan koordinat sungguhan. Isi jumlah pengungsi dan kelompok rentan yang masuk akal.
   - **Barang:** barang yang dibawa ke uji coba, lengkap dengan **kode batang** di kemasannya.
   - **Pengguna:** satu akun per peserta. Unduh daftar kata sandi awal, lalu cetak satu potong per orang.
2. Jangan impor stok awal. Stok dicatat petugas gudang di babak 2.
3. Coba sekali sendiri: masuk dengan satu akun petugas, lalu keluar lagi.
4. Kirim alamat aplikasi ke peserta sehari sebelumnya, tanpa kata sandi.

## Jadwal

| Waktu         | Babak                                              |
| ------------- | -------------------------------------------------- |
| 08.00 – 08.30 | Pembukaan: tujuan, aturan main, bagikan kata sandi |
| 08.30 – 09.00 | 1. Masuk dan menyiapkan HP                         |
| 09.00 – 09.30 | 2. Bantuan masuk di gudang                         |
| 09.30 – 10.15 | 3. Permintaan dari posko, satu tanpa sinyal        |
| 10.15 – 10.45 | 4. Koordinator mengalokasikan, dengan jalan putus  |
| 10.45 – 11.30 | 5. Gudang memberangkatkan                          |
| 11.30 – 12.15 | 6. Posko menerima, satu dengan selisih             |
| 12.15 – 13.00 | Istirahat                                          |
| 13.00 – 13.30 | 7. Pembagian ke pengungsi dan hitung fisik         |
| 13.30 – 14.00 | 8. Laporan dan kode penutup audit                  |
| 14.00 – 14.20 | 9. Gangguan: HP hilang dan lupa kata sandi         |
| 14.20 – 15.00 | Diskusi penutup                                    |

**Aturan main untuk peserta:** kerjakan sendiri dengan panduan peran. Kalau bingung, katakan apa yang Anda pikirkan dengan keras, lalu coba dulu. Pengamat baru membantu setelah 3 menit macet, dan mencatatnya.

**Aturan main untuk pengamat:** jangan menunjuk layar atau memberi tahu tombolnya. Catat setiap kali peserta ragu, salah tekan, bertanya, atau menunggu aplikasi. Catat juga jamnya.

## Babak 1. Masuk dan menyiapkan HP

**Semua peserta**

1. Buka alamat aplikasi di HP, lalu masuk dengan nama pengguna dan kata sandi awal.
2. Ganti kata sandi saat diminta.
3. Pasang aplikasi di layar utama. Di iPhone: tombol **Bagikan → Tambahkan ke Layar Utama**, lalu buka dari ikon itu.
4. Buka **Akun → Aktifkan notifikasi**, izinkan, lalu tekan **Kirim notifikasi uji**.

**Yang diamati**

- [ ] Semua peserta berhasil masuk dan mengganti kata sandi tanpa dibantu.
- [ ] Notifikasi uji muncul di setiap HP, termasuk iPhone.
- [ ] Berapa menit sampai semua siap: ______

## Babak 2. Bantuan masuk di gudang

**Petugas gudang**

1. Buka **Stok → Catat bantuan masuk**. Isi **Asal bantuan**, misalnya "Uji coba".
2. Untuk setiap barang, tekan **Pindai kode batang** dan arahkan kamera ke kemasan. Isi jumlah dan tanggal kedaluwarsa dari kemasan.
3. Untuk satu barang, sengaja buat dua baris dengan dua tanggal kedaluwarsa berbeda.
4. Tekan **Simpan bantuan masuk**, lalu cocokkan angka di halaman **Stok** dengan barang di meja.

**Yang diamati**

- [ ] Kamera berhasil membaca kode batang. Berapa detik per barang: ______
- [ ] Kode yang belum terdaftar memberi pesan yang jelas.
- [ ] Angka di halaman **Stok** sama dengan barang di meja.

## Babak 3. Permintaan dari posko, satu tanpa sinyal

**Posko A** (dengan sinyal)

1. Buka **Permintaan**. Ajukan permintaan **Kritis** untuk dua barang. Pakai **Pindai kode batang** bila kemasannya ada.
2. Tekan **Kirim permintaan**.

**Posko B** (tanpa sinyal)

1. Nyalakan **mode pesawat** di HP.
2. Ajukan permintaan **Sedang** untuk dua barang, lalu tekan **Kirim permintaan**. Perhatikan pesan di layar.
3. Tunggu 5 menit, lalu matikan mode pesawat. Perhatikan apakah antrean terkirim sendiri.

**Koordinator**

1. Perhatikan notifikasi di HP. Seharusnya hanya permintaan kritis dari Posko A yang memberi tahu.
2. Buka **Ringkasan** dan pastikan kedua permintaan ada di **Perlu tindakan**.

**Yang diamati**

- [ ] Posko B melihat pesan bahwa catatan tersimpan dan akan dikirim saat ada sinyal.
- [ ] Setelah sinyal kembali, permintaan Posko B muncul **sekali**, tidak ganda.
- [ ] Koordinator menerima notifikasi permintaan kritis dalam waktu kurang dari 1 menit.

## Babak 4. Koordinator mengalokasikan, dengan jalan putus

**Koordinator**

1. Buka **Alokasi**. Baca usulannya dan minta koordinator menjelaskan dengan kata-katanya sendiri mengapa angkanya begitu.
2. Di **Kondisi jalan**, tandai jalan dari gudang ke **Posko B** sebagai **Putus**, dengan catatan "uji coba". Tekan **Hitung ulang**.
3. Perhatikan bahwa Posko B tidak lagi mendapat barang dari gudang itu.
4. Tekan **Sudah normal**, lalu **Hitung ulang** lagi.
5. Tekan **Setujui dan kunci stok**.

**Petugas gudang**

1. Perhatikan notifikasi kiriman baru yang harus disiapkan.

**Yang diamati**

- [ ] Koordinator bisa menjelaskan arti kolom **Prioritas**.
- [ ] Jalan putus langsung mengubah usulan setelah hitung ulang.
- [ ] Gudang menerima satu notifikasi ringkas, bukan banyak notifikasi.

## Babak 5. Gudang memberangkatkan

**Petugas gudang**

1. Buka **Pengiriman**. Untuk setiap kiriman, tekan **Surat jalan** dan cetak.
2. Siapkan barangnya sesuai surat jalan.
3. Isi nama sopir dan kendaraan. Di **Foto bukti**, foto muatan dan surat jalan.
4. Tekan **Berangkatkan**.
5. Antarkan barang ke meja posko masing-masing.

**Posko A dan B**

1. Perhatikan notifikasi bahwa kiriman sedang menuju posko.

**Yang diamati**

- [ ] Surat jalan tercetak rapi dan isinya cocok dengan barang yang disiapkan.
- [ ] Foto terunggah dalam waktu wajar. Berapa detik: ______
- [ ] Setiap posko menerima notifikasi untuk kirimannya sendiri saja.

## Babak 6. Posko menerima, satu dengan selisih

**Posko A**

1. Buka **Pengiriman**. Cocokkan nomor kiriman dengan surat jalan.
2. Hitung sendiri setiap barang, lalu isi jumlahnya. Isi nama penerima.
3. Foto barang yang tiba, lalu tekan **Konfirmasi diterima**.

**Posko B** (dengan selisih)

1. Pengamat diam-diam mengambil 2 satuan dari salah satu barang sebelum diserahkan.
2. Posko B menghitung, mengisi jumlah yang sebenarnya, menulis alasan di **Catatan**, lalu menekan **Konfirmasi diterima**.

**Koordinator**

1. Perhatikan notifikasi kiriman tiba dengan selisih.
2. Buka **Permintaan**. Sisa kebutuhan Posko B seharusnya bertambah sebanyak barang yang kurang.

**Yang diamati**

- [ ] Posko B **menghitung sendiri**, tidak sekadar menyalin angka yang dikirim.
- [ ] Selisih tidak bisa disimpan tanpa catatan.
- [ ] Koordinator menerima notifikasi selisih, dan sisa kebutuhan Posko B bertambah.
- [ ] **Surat jalan** berubah menjadi **Berita Acara Serah Terima** lengkap dengan foto.

## Babak 7. Pembagian ke pengungsi dan hitung fisik

**Posko A dan B**

1. Buka **Stok → Catat pembagian ke pengungsi**. Catat pembagian untuk satu sesi, misalnya "makan siang tenda A".
2. Hitung barang yang tersisa di meja.
3. Kalau berbeda dari aplikasi, pakai **Samakan dengan hitung fisik** dan tulis alasannya.

**Petugas gudang**

1. Hitung sisa barang di gudang, lalu bandingkan dengan halaman **Stok**.

**Yang diamati**

- [ ] Angka stok di aplikasi sama dengan hitungan fisik di setiap lokasi, atau selisihnya bisa dijelaskan.
- [ ] Peserta paham bedanya **pembagian** dan **hitung fisik**.

## Babak 8. Laporan dan kode penutup audit

**Koordinator**

1. Buka **Laporan** untuk hari ini, lalu unduh CSV dan buka di Excel.
2. Buka **Audit → Periksa keutuhan**, lalu **Cetak kode penutup**.
3. Ketik ulang kode dari kertas di **Cocokkan kode penutup lama**, lalu tekan **Cocokkan**.

**Yang diamati**

- [ ] Laporan menunjukkan barang masuk, dikirim, diterima, dan selisih 2 satuan dari babak 6.
- [ ] CSV terbuka rapi di Excel.
- [ ] Kode penutup tercetak dan hasil pencocokannya **Cocok**.

## Babak 9. Gangguan: HP hilang dan lupa kata sandi

**Admin**

1. Anggap HP Posko A hilang: di **Data induk → Pengguna**, tekan **Nonaktifkan** untuk akun Posko A.
2. Anggap Posko B lupa kata sandi: tekan **Reset sandi** dan sampaikan kata sandi sementara secara langsung.

**Posko A dan B**

1. Posko A: segarkan aplikasi. Seharusnya langsung keluar dan tidak bisa masuk lagi.
2. Posko B: masuk dengan kata sandi sementara, lalu ganti kata sandinya.

**Yang diamati**

- [ ] HP Posko A langsung kehilangan akses setelah dinonaktifkan.
- [ ] Posko B bisa kembali bekerja dalam waktu kurang dari 5 menit.

## Diskusi penutup

Tanyakan ke setiap peserta, dan catat jawabannya:

1. Dari 1 (sangat sulit) sampai 5 (sangat mudah), seberapa mudah aplikasi ini untuk tugas Anda? ______
2. Langkah mana yang paling membingungkan?
3. Ada yang biasa Anda lakukan di lapangan tetapi tidak bisa dicatat di aplikasi?
4. Ada kata atau istilah yang asing?
5. Apakah Anda mau memakai aplikasi ini pada bencana sungguhan? Kenapa?

## Formulir catatan masalah

Satu baris untuk setiap masalah. **Tingkat:** **H** = menghalangi, tugas tidak bisa selesai; **G** = mengganggu, selesai tetapi lambat atau perlu dibantu; **K** = kecil, misalnya salah ketik atau tampilan.

| No  | Jam | Babak | Peran | HP (merek, Android/iPhone) | Apa yang terjadi | Seharusnya | Tingkat (H/G/K) | Foto layar? |
| --- | --- | ----- | ----- | -------------------------- | ---------------- | ---------- | --------------- | ----------- |
| 1   |     |       |       |                            |                  |            |                 |             |
| 2   |     |       |       |                            |                  |            |                 |             |
| 3   |     |       |       |                            |                  |            |                 |             |
| 4   |     |       |       |                            |                  |            |                 |             |
| 5   |     |       |       |                            |                  |            |                 |             |
| 6   |     |       |       |                            |                  |            |                 |             |
| 7   |     |       |       |                            |                  |            |                 |             |
| 8   |     |       |       |                            |                  |            |                 |             |

## Setelah uji coba

1. Kumpulkan semua formulir, foto layar, dan jawaban diskusi pada hari yang sama.
2. Gabungkan masalah yang sama. Urutkan: semua **H** lebih dulu, lalu **G** yang dialami lebih dari satu orang.
3. Laporkan setiap masalah sebagai _issue_ di repositori, satu masalah satu _issue_, lengkap dengan langkah, HP, dan foto layar. Jangan sertakan kata sandi atau data pribadi pengungsi.
4. Perbaiki semua **H** sebelum aplikasi dipakai pada bencana, lalu ulangi babak yang terkena.
5. Untuk operasi sungguhan, buat pemasangan atau operasi baru dengan database kosong, agar data uji tidak tercampur. Akun tidak bisa dihapus, hanya dinonaktifkan.
