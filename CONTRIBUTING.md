# Berkontribusi

Terima kasih sudah mau membantu. Masukan dari orang yang pernah bekerja di posko atau gudang bantuan sama berharganya dengan kode.

1. Untuk perubahan besar, buka issue dulu dan ceritakan masalah lapangannya.
2. Siapkan lingkungan sesuai bagian Pengembangan di [README](README.md).
3. Sebelum membuka pull request, jalankan `pnpm lint && pnpm typecheck && pnpm test`.

Beberapa aturan:

- Perubahan stok harus lewat `changeStock`, dan setiap perintah tulis harus mencatat audit di akhir transaksi.
- Migrasi yang sudah dirilis tidak diubah. Tambahkan berkas baru.
- Perubahan rumus prioritas perlu alasan atau rujukan, karena memengaruhi siapa yang mendapat bantuan lebih dulu.
- Jangan pernah memasukkan data korban, petugas, atau lokasi sungguhan ke kode, tes, maupun issue.
