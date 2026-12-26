-- Coba ulang hanya ke perangkat yang belum menerima. NULL berarti semua perangkat penggunanya.
-- Tanpa ini, satu HP yang sibuk membuat HP lain milik orang yang sama menerima notifikasi ganda.
ALTER TABLE notifications ADD COLUMN pending_devices integer[];
