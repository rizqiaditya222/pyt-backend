#!/usr/bin/env bash
# Deploy API Pyt ke pyt-server (/srv/pyt/app) dengan Docker Compose.
# Yang dikirim adalah isi commit (HEAD), bukan berkas yang belum di-commit:
#   - repo backend (folder ini)
#   - data/spec, data/generated, dan data/kamus dari repo pyt-android (folder induk)
# Prasyarat sekali jalan: /srv/pyt/app/.env sudah dibuat dengan deploy/buat-env.sh.
#
# Pemakaian (dari backend/): scripts/deploy.sh
set -euo pipefail

SERVER=${PYT_SERVER:-pyt-server}
FOLDER=/srv/pyt/app
SSH=(ssh -o BatchMode=yes "$SERVER")

backend=$(cd "$(dirname "$0")/.." && pwd)
root=$(cd "$backend/.." && pwd)

for repo in "$backend" "$root"; do
  if [ -n "$(git -C "$repo" status --porcelain --untracked-files=no)" ]; then
    echo "Ada perubahan yang belum di-commit di $repo. Yang di-deploy tetap isi HEAD." >&2
  fi
done

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/sumber"
git -C "$backend" archive HEAD | tar -x -C "$tmp/sumber"
git -C "$root" archive HEAD data/spec data/generated data/kamus | tar -x -C "$tmp/sumber"
cp "$backend/deploy/compose.yml" "$tmp/compose.yml"

echo "Versi: backend $(git -C "$backend" rev-parse --short HEAD), data $(git -C "$root" rev-parse --short HEAD)"
"${SSH[@]}" "test -f $FOLDER/.env" || { echo "$FOLDER/.env belum ada. Jalankan deploy/buat-env.sh dulu." >&2; exit 1; }

# Kirim: folder sumber diganti utuh, .env tidak disentuh.
tar -C "$tmp" -czf - sumber compose.yml | "${SSH[@]}" "set -e; cd $FOLDER; rm -rf sumber.baru; mkdir sumber.baru; tar -xzf - -C sumber.baru; rm -rf sumber; mv sumber.baru/sumber sumber; mv sumber.baru/compose.yml compose.yml; rmdir sumber.baru"

"${SSH[@]}" "set -e; cd $FOLDER
docker compose build api
docker compose up -d --wait db
docker compose run --rm --no-deps api node src/db/cli.js seed
docker compose up -d api
for i in \$(seq 1 20); do
  if curl -fsS http://127.0.0.1:3000/kesehatan >/dev/null; then echo 'API sehat.'; exit 0; fi
  sleep 1
done
echo 'API tidak menjawab /kesehatan.' >&2
docker compose logs --tail 50 api >&2
exit 1"
