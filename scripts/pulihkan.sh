#!/bin/sh
# Ganti isi database dengan cadangan. Pemakaian: scripts/pulihkan.sh <berkas.dump>
set -eu
file="$(realpath "${1:?Sebutkan berkas cadangan}")"
cd "$(dirname "$0")/.."
printf 'Semua data saat ini akan DIGANTI dengan %s. Ketik "pulihkan" untuk lanjut: ' "$file"
read -r answer
[ "$answer" = "pulihkan" ] || { echo "Dibatalkan."; exit 1; }
docker compose stop app
# Satu transaksi: bila gagal di tengah, data lama tetap utuh.
docker compose exec -T db pg_restore -U siaga -d siaga --clean --if-exists --single-transaction < "$file"
docker compose start app
echo "Selesai. Buka halaman Audit dan tekan \"Periksa keutuhan\"."
