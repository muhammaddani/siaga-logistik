#!/bin/sh
# Unduh peta OpenStreetMap satu wilayah dan siapkan untuk layanan jarak (OSRM).
#
#   scripts/siapkan-peta.sh <wilayah> [folder]
#
# <wilayah> adalah jalur di download.geofabrik.de tanpa akhiran, misalnya:
#   asia/indonesia/sumatra    asia/indonesia/java       asia/indonesia/sulawesi
#   asia/indonesia/kalimantan asia/indonesia/nusa-tenggara asia/indonesia/maluku
#   asia/indonesia/papua      asia/indonesia            (seluruh Indonesia, butuh RAM besar)
# [folder] bawaannya ./peta. Jalankan ulang sesekali untuk memperbarui jalan baru atau yang putus
# lama; setelahnya jalankan ulang layanan osrm.
#
# Kebutuhan kasar: Sumatra sekitar 4 GB RAM dan 3 GB disk selama persiapan; seluruh Indonesia
# beberapa kali lipat. Persiapan butuh puluhan menit dan hanya dilakukan sekali.
set -eu
cd "$(dirname "$0")/.."
region="${1:?Sebutkan wilayah, misalnya asia/indonesia/sumatra}"
echo "$region" | grep -Eq '^[a-z0-9/_-]+$' || { echo "Wilayah \"$region\" tidak valid." >&2; exit 1; }
folder="${2:-peta}"
image="ghcr.io/project-osrm/osrm-backend:v6.0.0"
mkdir -p "$folder"
folder="$(cd "$folder" && pwd)"

url="https://download.geofabrik.de/$region-latest.osm.pbf"
echo "Mengunduh $url …"
curl -fL --retry 3 -o "$folder/peta.osm.pbf.tmp" "$url"
# Geofabrik menerbitkan MD5 untuk setiap berkas: pastikan unduhan utuh sebelum diproses.
expected="$(curl -fsL "$url.md5" | cut -d' ' -f1)"
actual="$( (md5sum "$folder/peta.osm.pbf.tmp" 2>/dev/null || md5 -r "$folder/peta.osm.pbf.tmp") | cut -d' ' -f1)"
[ "$expected" = "$actual" ] || { echo "Unduhan rusak (MD5 berbeda). Coba lagi." >&2; exit 1; }
mv "$folder/peta.osm.pbf.tmp" "$folder/peta.osm.pbf"

run() { docker run --rm -v "$folder:/data" "$image" "$@"; }
echo "Menyiapkan peta untuk kendaraan roda empat…"
run osrm-extract -p /opt/car.lua /data/peta.osm.pbf
run osrm-partition /data/peta.osrm
run osrm-customize /data/peta.osrm
echo "Peta siap di $folder. Tambahkan compose.peta.yaml ke COMPOSE_FILE, lalu: docker compose up -d"
