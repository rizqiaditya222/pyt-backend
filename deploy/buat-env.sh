#!/usr/bin/env bash
# Dijalankan SEKALI oleh pemilik proyek di pyt-server untuk membuat /srv/pyt/app/.env.
# Rahasia dibangkitkan acak di server dan tidak pernah dicetak.
#   ssh pyt-server 'bash -s' < deploy/buat-env.sh
set -euo pipefail
FOLDER=/srv/pyt/app
mkdir -p "$FOLDER"
if [ -e "$FOLDER/.env" ]; then
  echo "$FOLDER/.env sudah ada, tidak diubah."
  exit 0
fi
umask 077
{
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
  echo "JWT_SECRET=$(openssl rand -hex 32)"
  echo "JWT_REFRESH_SECRET=$(openssl rand -hex 32)"
  echo "# Web Client ID Google (bukan rahasia). Kosong = masuk Google belum aktif."
  echo "GOOGLE_CLIENT_ID="
} > "$FOLDER/.env"
echo "$FOLDER/.env dibuat (izin 600)."
