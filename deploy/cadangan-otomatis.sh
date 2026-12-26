#!/bin/sh
# Cadangkan database secara berkala ke /cadangan, pastikan setiap berkas bisa dibaca,
# lalu hapus cadangan yang lebih tua dari BACKUP_KEEP_DAYS hari.
# Dijalankan oleh layanan "backup" di compose.prod.yaml. Nama berkas memakai waktu UTC.
set -eu
every=$((${BACKUP_EVERY_HOURS:-6} * 3600))
keep=${BACKUP_KEEP_DAYS:-14}
umask 077

while true; do
  file="/cadangan/siaga-$(date -u +%Y%m%d-%H%M%S).dump"
  if pg_dump -Fc -f "$file.tmp" && pg_restore --list "$file.tmp" >/dev/null; then
    mv "$file.tmp" "$file"
    echo "$(date -u -Iseconds) cadangan dibuat: $file ($(du -h "$file" | cut -f1))"
    pause=$every
  else
    rm -f "$file.tmp"
    # Coba lagi tidak lama kemudian, jangan menunggu satu jadwal penuh.
    echo "$(date -u -Iseconds) CADANGAN GAGAL, dicoba lagi 5 menit lagi" >&2
    pause=300
  fi
  find /cadangan -name 'siaga-*.dump' -mtime +"$keep" -delete
  sleep "$pause"
done
