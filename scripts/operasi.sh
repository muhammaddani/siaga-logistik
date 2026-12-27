#!/bin/sh
# Beberapa operasi tanggap darurat di satu server. Setiap operasi punya aplikasi, database,
# cadangan, dan domainnya sendiri; satu gerbang HTTPS bersama meneruskan setiap domain.
#
#   scripts/operasi.sh tambah <nama> <domain>     buat dan nyalakan operasi baru
#   scripts/operasi.sh admin <nama> <pengguna> "<Nama Lengkap>"
#                                                  buat admin pertama (sandi dari ADMIN_PASSWORD)
#   scripts/operasi.sh daftar                      semua operasi dan keadaannya
#   scripts/operasi.sh jalankan <nama> <perintah…> jalankan perintah untuk satu operasi, misalnya
#                                                  docker compose logs app, scripts/cadangkan.sh
#   scripts/operasi.sh perbarui                    bangun ulang dan nyalakan ulang semua operasi
#   scripts/operasi.sh hentikan <nama>             matikan sementara; data tetap
#   scripts/operasi.sh nyalakan <nama>             nyalakan lagi
#   scripts/operasi.sh hapus <nama>                cadangkan terakhir, lalu hapus seluruh datanya
#
# Data operasi ada di folder operasi/<nama>/ (berisi .env rahasia dan cadangan) dan volume
# Docker proyek siaga-<nama>. Lihat docs/panduan/pemasangan.md, bagian beberapa operasi.
set -eu
# Git Bash di Windows mengubah /etc/... menjadi jalur Windows; matikan. Tidak berpengaruh di Linux.
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

die() {
  echo "$*" >&2
  exit 1
}

# Folder milik satu operasi. Nama dibatasi agar aman dipakai sebagai nama proyek Docker.
check_name() {
  echo "$1" | grep -Eq '^[a-z0-9][a-z0-9-]{1,29}$' ||
    die "Nama operasi \"$1\": 2–30 huruf kecil, angka, atau strip, misalnya banjir-padang-2026."
}

# Semua perintah docker compose untuk operasi ini memakai proyek, berkas, dan .env-nya sendiri,
# termasuk scripts/cadangkan.sh dan scripts/pulihkan.sh.
use() {
  check_name "$1"
  [ -f "operasi/$1/.env" ] || die "Operasi $1 belum ada. Lihat: scripts/operasi.sh daftar"
  export COMPOSE_PROJECT_NAME="siaga-$1"
  export COMPOSE_PATH_SEPARATOR=":" # Docker di Windows memakai ";" bila tidak disebut.
  export COMPOSE_FILE="compose.yaml:compose.operasi.yaml"
  # Relatif terhadap akar repositori (skrip selalu berjalan dari sana), juga aman di Git Bash Windows.
  export COMPOSE_ENV_FILES="operasi/$1/.env"
  # Jarak lewat jalan: PETA=ya dan PETA_DIR di .env operasi (lihat scripts/siapkan-peta.sh).
  if grep -q '^PETA=ya' "operasi/$1/.env"; then
    export COMPOSE_FILE="$COMPOSE_FILE:compose.peta.yaml"
  fi
  # Variabel dari lingkungan pemanggil tidak boleh menimpa milik operasi ini.
  unset DOMAIN POSTGRES_PASSWORD BACKUP_DIR APP_ORIGIN TRUSTED_PROXIES 2>/dev/null || true
}

# Proyek gerbang disebut tegas: setelah `use`, COMPOSE_PROJECT_NAME menunjuk ke operasi.
gerbang_compose() {
  COMPOSE_ENV_FILES='' docker compose -p siaga-gerbang -f compose.gerbang.yaml "$@"
}

gerbang() {
  mkdir -p operasi/gerbang
  gerbang_compose up -d --wait
}

reload_gerbang() {
  gerbang_compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
}

random() {
  # 24 karakter huruf dan angka dari sumber acak sistem.
  LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24
}

command="${1:-}"
[ $# -gt 0 ] && shift

case "$command" in
tambah)
  name="${1:?Sebutkan nama operasi}"
  domain="${2:?Sebutkan domain operasi, misalnya banjir.lembaga-anda.or.id}"
  check_name "$name"
  echo "$domain" | grep -Eq '^[a-z0-9.-]+$' || die "Domain \"$domain\" tidak valid."
  [ -e "operasi/$name/.env" ] && die "Operasi $name sudah ada."
  grep -rqsx "$domain {" operasi/gerbang/ && die "Domain $domain sudah dipakai operasi lain."
  mkdir -p "operasi/$name/cadangan"
  umask 077
  cat >"operasi/$name/.env" <<EOF
# Operasi $name. Berkas ini rahasia: jangan dibagikan atau dimasukkan ke Git.
DOMAIN=$domain
POSTGRES_PASSWORD=$(random)
BACKUP_DIR=./operasi/$name/cadangan
APP_TIMEZONE=Asia/Jakarta
EOF
  umask 022
  gerbang
  use "$name"
  docker compose up -d --build --wait
  cat >"operasi/gerbang/$name.caddy" <<EOF
$domain {
	reverse_proxy siaga-$name-app-1:3000
}
EOF
  reload_gerbang
  echo "Operasi $name menyala di https://$domain"
  echo "Buat admin pertama: ADMIN_PASSWORD='…' scripts/operasi.sh admin $name <pengguna> \"<Nama>\""
  ;;
admin)
  name="${1:?Sebutkan nama operasi}"
  use "$name"
  [ -n "${ADMIN_PASSWORD:-}" ] || die "Isi ADMIN_PASSWORD dengan kata sandi admin pertama."
  docker compose exec -T -e ADMIN_PASSWORD app node dist/cli.js create-admin "${2:?Sebutkan nama pengguna}" "${3:?Sebutkan nama lengkap}"
  ;;
daftar)
  found=0
  for env in operasi/*/.env; do
    [ -f "$env" ] || continue
    found=1
    name="$(basename "$(dirname "$env")")"
    domain="$(sed -n 's/^DOMAIN=//p' "$env")"
    state="$(docker ps --filter "name=^siaga-$name-app-1$" --format '{{.Status}}')"
    printf '%-30s https://%-40s %s\n' "$name" "$domain" "${state:-mati}"
  done
  [ "$found" = 1 ] || echo "Belum ada operasi. Buat dengan: scripts/operasi.sh tambah <nama> <domain>"
  ;;
jalankan)
  name="${1:?Sebutkan nama operasi}"
  shift
  [ $# -gt 0 ] || die "Sebutkan perintahnya, misalnya: docker compose ps"
  use "$name"
  exec "$@"
  ;;
perbarui)
  gerbang
  for env in operasi/*/.env; do
    [ -f "$env" ] || continue
    name="$(basename "$(dirname "$env")")"
    echo "Memperbarui $name…"
    (use "$name" && scripts/cadangkan.sh "operasi/$name/cadangan" >/dev/null && docker compose up -d --build --wait)
  done
  reload_gerbang
  ;;
hentikan)
  use "${1:?Sebutkan nama operasi}"
  docker compose stop
  ;;
nyalakan)
  use "${1:?Sebutkan nama operasi}"
  docker compose up -d --wait
  ;;
hapus)
  name="${1:?Sebutkan nama operasi}"
  use "$name"
  printf 'SELURUH data operasi %s akan dihapus. Ketik nama operasinya untuk lanjut: ' "$name"
  read -r answer
  [ "$answer" = "$name" ] || die "Dibatalkan."
  last="$(scripts/cadangkan.sh "operasi/$name/cadangan")"
  rm -f "operasi/gerbang/$name.caddy"
  reload_gerbang || true
  docker compose down -v
  # Tidak muncul lagi di daftar dan tidak bisa dinyalakan tanpa sengaja; isinya tetap untuk arsip.
  mv "operasi/$name/.env" "operasi/$name/.env.dihapus"
  echo "Operasi $name dihapus. Cadangan terakhir: $last"
  echo "Folder operasi/$name/ masih berisi cadangan dan .env.dihapus; simpan di luar server, lalu hapus."
  ;;
*)
  sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
  ;;
esac
