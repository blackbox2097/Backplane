#!/usr/bin/env bash
# scripts/backup_db.sh — pravi backup baze
# Poziva ga aplikacija preko sudo (sudoers: samo ovaj skript i restore_db.sh).
# Argument: $1 = putanja izlaznog fajla
# ROOT_SCRIPTS_V1 (28.12.2026): instalira se u /usr/local/lib/backplane (vlasnik root), pa aplikacioni korisnik ne moze da ga izmeni.
#   Fajl koji je aplikacija zadala upisuje se SA PRAVIMA aplikacionog korisnika, nikad kao root.
set -euo pipefail
cd /

OUT="${1:?Nedostaje putanja izlaznog fajla}"
ENV_FILE="/etc/backplane/.env"
getenv() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- || true; }
DB_NAME=$(getenv DB_NAME); DB_NAME=${DB_NAME:-backplane}
APP_USER=$(getenv PM2_USER); APP_USER=${APP_USER:-backplane}      # iz .env, ne iz argumenta

trap 'sudo -u "$APP_USER" rm -f -- "$OUT"' ERR
sudo -u postgres pg_dump -Fc -d "$DB_NAME" | sudo -u "$APP_USER" sh -c 'umask 027; cat > "$1"' _ "$OUT"
echo "OK"
