#!/bin/sh
# Cadangkan database dari docker compose. Pemakaian: scripts/cadangkan.sh [folder]
set -eu
cd "$(dirname "$0")/.."
folder="${1:-cadangan}"
mkdir -p "$folder"
umask 077
file="$folder/siaga-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$file.tmp"' EXIT
docker compose exec -T db pg_dump -U siaga -Fc siaga > "$file.tmp"
# Pastikan berkas bisa dibaca sebelum dianggap berhasil.
docker compose exec -T db pg_restore --list < "$file.tmp" > /dev/null
mv "$file.tmp" "$file"
echo "$file"
