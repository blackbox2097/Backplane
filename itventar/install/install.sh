#!/usr/bin/env bash
# ITventar: instalacija i nadogradnja (Ubuntu Server 24.04). Pokrece se iz raspakovanog paketa:
#     sudo ./install.sh                         pita za naziv firme
#     sudo FIRMA="Naziv" PORT=80 ./install.sh   bez pitanja
# Ponovno pokretanje sa novijim paketom je nadogradnja: podaci i podesavanja ostaju.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

BASE=/opt/itventar; ETC=/etc/itventar; ENVF=$ETC/itventar.env; BCK=/var/backups/itventar
say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
die()  { printf '\n\033[31mGRESKA: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "pokreni sa sudo"
. /etc/os-release
[ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 24.04 ] || die "potreban je Ubuntu 24.04 (ovde je ${PRETTY_NAME:-nepoznat sistem})"
VER=$(sed -n 's/^__version__ *= *"\(.*\)"/\1/p' backend/app/version.py)
[ -n "$VER" ] && [ -f frontend/index.html ] || die "paket nije potpun -- raspakuj ga ponovo"

val() { sed -n "s/^$1=//p" "$ENVF"; }
db()  { PGPASSWORD=$(val DB_PASS) psql -XqAt -h "$(val DB_HOST)" -p "$(val DB_PORT)" -U "$(val DB_USER)" -d "$(val DB_NAME)" "$@"; }
# NEWDB=0: baza i podesavanja vec postoje. UPGRADE=1: postoje i korisnici -- inace je prva instalacija prekinuta, pa se nastavlja
NEWDB=1; [ -f "$ENVF" ] && NEWDB=0
UPGRADE=0
if [ $NEWDB = 0 ]; then
  systemctl start postgresql >/dev/null 2>&1 || true
  [ "$(db -c 'SELECT COUNT(*) > 0 FROM users' 2>/dev/null)" = t ] && UPGRADE=1
fi
[ $NEWDB = 0 ] && PORT=$(sed -n 's/^# PORT=//p' "$ENVF")
if [ $UPGRADE = 1 ]; then
  say "ITventar $VER -- nadogradnja"
else
  say "ITventar $VER -- instalacija"
  while [ -z "${FIRMA:-}" ]; do read -r -p "Naziv firme: " FIRMA || die "naziv firme nije unet (moze i: sudo FIRMA=\"Naziv\" ./install.sh)"; done
fi
PORT=${PORT:-80}
[[ "$PORT" =~ ^[0-9]+$ ]] || die "neispravan port: $PORT"

say "1/6 Sistemski paketi"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq python3.12-venv postgresql nginx-light curl openssl >/dev/null
systemctl enable --now postgresql >/dev/null 2>&1

say "2/6 Korisnik, folderi i baza"
id itventar >/dev/null 2>&1 || useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin itventar
install -d -m 755 "$BASE" "$BASE/releases"
install -d -m 750 -o root -g itventar "$ETC"
install -d -m 750 -o itventar -g itventar "$BCK"
pg() { (cd / && runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -qAt "$@"); }
if [ $NEWDB = 1 ]; then
  [ -z "$(pg -c "SELECT 1 FROM pg_database WHERE datname='itventar'")" ] || die "baza 'itventar' vec postoji, a $ENVF ne. Vrati taj fajl, ili ukloni staru bazu ako ti nije potrebna."
  DBPASS=$(openssl rand -hex 24)
  DBPORT=$(pg -c "SHOW port")
  (umask 027; cat > "$ENVF.new" <<CFG
# PORT=$PORT
DB_HOST=127.0.0.1
DB_PORT=$DBPORT
DB_NAME=itventar
DB_USER=itventar
DB_PASS=$DBPASS
JWT_SECRET=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -hex 32)
BACKUP_DIR=$BCK
FRONTEND_DIR=$BASE/current/frontend
CFG
  )
  chown root:itventar "$ENVF.new"; chmod 640 "$ENVF.new"
  if [ -z "$(pg -c "SELECT 1 FROM pg_roles WHERE rolname='itventar'")" ]; then pg -c "CREATE ROLE itventar LOGIN"; fi
  pg <<SQL
ALTER ROLE itventar PASSWORD '$DBPASS';
CREATE DATABASE itventar OWNER itventar ENCODING 'UTF8' TEMPLATE template0;
SQL
  mv "$ENVF.new" "$ENVF"
fi
# od 0.3.0: kljuc za sifrovanje licenci; postojeci se nikad ne menja
if ! grep -q '^ENCRYPTION_KEY=' "$ENVF"; then
  if [ -n "$(tail -c1 "$ENVF")" ]; then echo >> "$ENVF"; fi
  echo "ENCRYPTION_KEY=$(openssl rand -hex 32)" >> "$ENVF"
fi
pg -c "REVOKE ALL ON DATABASE itventar FROM PUBLIC"
export PGPASSWORD; PGPASSWORD=$(val DB_PASS)
DB=(-h "$(val DB_HOST)" -p "$(val DB_PORT)" -U "$(val DB_USER)")

if [ $UPGRADE = 1 ]; then
  F="$BCK/pre-nadogradnje_$(date +%Y%m%d_%H%M%S).dump"
  (umask 027; pg_dump -Fc --no-owner --no-privileges "${DB[@]}" -d "$(val DB_NAME)" -f "$F"); chown itventar:itventar "$F"
  echo "Backup pre nadogradnje: $F"
fi

say "3/6 Program"
REL="$BASE/releases/$VER-$(date +%Y%m%d%H%M%S)"
OLD=$(readlink -f "$BASE/current" 2>/dev/null || true)
install -d -m 755 "$REL"
cp -r backend frontend "$REL/"
/usr/bin/python3.12 -m venv "$REL/venv"
"$REL/venv/bin/pip" install -q --disable-pip-version-check --no-input --no-deps --only-binary=:all: -r "$REL/backend/requirements.txt"
"$REL/venv/bin/python" -m compileall -q "$REL/backend/app"
chown -R root:root "$REL"; chmod -R u=rwX,go=rX "$REL"

say "4/6 Sema baze"
psql -X -q -v ON_ERROR_STOP=1 -1 "${DB[@]}" -d "$(val DB_NAME)" -f "$REL/backend/schema.sql" 2> >(grep -v 'NOTICE' >&2)

say "5/6 Servis i web server"
cat > /etc/systemd/system/itventar.service <<'UNIT'
[Unit]
Description=ITventar
After=network.target postgresql.service
Wants=postgresql.service

[Service]
User=itventar
Group=itventar
WorkingDirectory=/opt/itventar/current/backend
ExecStart=/opt/itventar/current/venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 3100 --proxy-headers --forwarded-allow-ips 127.0.0.1 --no-access-log
Restart=always
RestartSec=3
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=/var/backups/itventar

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/nginx/sites-available/itventar <<CONF
server {
    listen $PORT default_server;
    server_name _;
    server_tokens off;
    client_max_body_size 25m;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy same-origin always;
    gzip on;
    gzip_types text/css application/javascript text/javascript application/json image/svg+xml;

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 600s;
    }
    location /ws {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_read_timeout 3600s;
        access_log off;
    }
}
CONF
ln -sfn ../sites-available/itventar /etc/nginx/sites-enabled/itventar
# podrazumevana strana nginx-a zauzima port 80
if [ "$PORT" = 80 ] && [ -L /etc/nginx/sites-enabled/default ]; then rm /etc/nginx/sites-enabled/default; fi
nginx -t 2>/dev/null || { nginx -t || true; die "nginx podesavanja nisu ispravna (da li je port $PORT vec zauzet drugim sajtom?)"; }
install -m 755 itventar-restore itventar-password /usr/local/sbin/

up() {   # prebaci na izdanje $1 i sacekaj da se javi
  ln -sfn "$1" "$BASE/current.new"; mv -T "$BASE/current.new" "$BASE/current"
  systemctl restart itventar
  for _ in $(seq 30); do curl -fsS -m 3 http://127.0.0.1:3100/health >/dev/null 2>&1 && return 0; sleep 1; done
  return 1
}
systemctl daemon-reload; systemctl enable itventar >/dev/null 2>&1
if ! up "$REL"; then
  journalctl -u itventar -n 30 --no-pager || true
  if [ -n "$OLD" ] && [ -d "$OLD" ]; then up "$OLD" && die "nova verzija se nije pokrenula -- vracena je prethodna"; fi
  die "ITventar se nije pokrenuo (poruke su iznad)"
fi
PW=""
if [ $UPGRADE = 0 ]; then PW=$(cd "$BASE/current/backend" && runuser -u itventar -- ../venv/bin/python -m app.cli init --firm "$FIRMA" 2>/dev/null); fi
systemctl enable nginx >/dev/null 2>&1; systemctl reload-or-restart nginx

say "6/6 Provera"
# posle reload-a nginx jos koji trenutak odgovara po starim podesavanjima
WEB=0
for _ in $(seq 20); do curl -fsS -m 5 "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q '"app":"itventar"' && { WEB=1; break; }; sleep 1; done
# cuvaju se samo tekuce i prethodno izdanje
for d in "$BASE"/releases/*/; do d=${d%/}; [ "$d" = "$REL" ] || [ "$d" = "$OLD" ] || rm -r -- "$d"; done

IP=$(hostname -I | awk '{print $1}'); P=""; [ "$PORT" = 80 ] || P=":$PORT"
if [ $WEB = 1 ]; then say "ITventar $VER je spreman: http://$IP$P"; else say "ITventar radi, ali se ne vidi kroz nginx na portu $PORT"; fi
if [ -n "$PW" ]; then
  echo "  korisnicko ime: admin"
  echo "  lozinka:        $PW"
  echo "  Lozinka se prikazuje samo sada. Promeni je posle prve prijave (meni dole levo)."
fi
[ $WEB = 1 ] || die "pogledaj: sudo nginx -T | grep -A3 listen"
echo "INSTALL OK"
