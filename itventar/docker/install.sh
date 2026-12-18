#!/usr/bin/env bash
# ITventar za vise klijenata na jednom Docker serveru. Pokrece se iz raspakovanog paketa:
#     sudo ./docker/install.sh [--domain itventar.rs] [--port 26000] [--npm IP_ADRESA_NPM-a]
# Sledece verzije salje Server Manager (itventar-ctl install); ponovo rucno samo kad to on javi. Klijenti ostaju na staroj verziji do: sudo itventar-ctl upgrade --all
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
die() { printf '\nGRESKA: %s\n' "$*" >&2; exit 1; }
BASE=${ITVENTAR_HOME:-/opt/itventar}
[ "$(id -u)" = 0 ] || die "pokreni sa sudo"
[ ! -f /etc/itventar/itventar.env ] || die "na ovoj masini je obicna instalacija ITventara; Docker varijanta ide na drugu"
docker compose version >/dev/null 2>&1 || die "potreban je Docker sa compose dodatkom"
VER=$(sed -n 's/^__version__ *= *"\(.*\)"/\1/p' backend/app/version.py)
[ -n "$VER" ] && [ -f frontend/index.html ] && [ -f docker/itventar-ctl ] || die "paket nije potpun -- raspakuj ga ponovo"

echo "1/4 Slike (prvi put traje nekoliko minuta)"
B=${ITVENTAR_BUILD_ARGS:---pull}
docker build -q $B -t "itventar:$VER" -f docker/Dockerfile . >/dev/null
docker build -q $B -t "itventar-proxy:$VER" docker/proxy >/dev/null
docker image inspect postgres:16 >/dev/null 2>&1 || docker pull -q postgres:16

echo "2/4 Skripta"
install -d -m 755 "$BASE"; install -d -m 755 "$BASE/docker"
install -m 644 docker/compose.yml "$BASE/docker/compose.yml"
install -m 644 docker/Dockerfile "$BASE/docker/Dockerfile"     # po njemu itventar-ctl install pravi sledece verzije
echo "$VER" > "$BASE/docker/VERSION"
install -m 755 docker/itventar-ctl /usr/local/sbin/itventar-ctl

echo "3/4 Interni proxy"
itventar-ctl setup "$@"

echo "4/4 Nocni backup"
if [ -d /run/systemd/system ]; then
  cat > /etc/systemd/system/itventar-backup.service <<'U'
[Unit]
Description=ITventar: backup svih klijenata
Requires=docker.service
After=docker.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/itventar-ctl backup --all
U
  cat > /etc/systemd/system/itventar-backup.timer <<'U'
[Unit]
Description=ITventar: backup svih klijenata svake noci
[Timer]
OnCalendar=*-*-* 03:10:00 Europe/Belgrade
Persistent=true
[Install]
WantedBy=timers.target
U
  systemctl daemon-reload; systemctl enable --now itventar-backup.timer >/dev/null 2>&1
fi
echo
itventar-ctl list
echo "INSTALL OK"
