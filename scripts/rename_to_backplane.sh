#!/usr/bin/env bash
# scripts/rename_to_backplane.sh -- RENAME_V1 (22.12.2026)
# Instalaciju napravljenu pod imenom "servermanager" prebacuje na "backplane": folderi u /opt, /etc i /var, baza i njena
# uloga, sistemski korisnik i grupa, PM2 proces, Nginx, sudoers i logrotate. Pokrece se jednom, iz repoa sa novim kodom:
#     sudo bash scripts/rename_to_backplane.sh
# Dok aplikacija radi: provere, build interfejsa i kopija baze. Tek onda je gasi, preimenuje i pali. Na bilo koju gresku
# sam vraca staro stanje. Rucni povratak kasnije: sudo bash /root/backplane-rename-<vreme>/vrati.sh
# Ne menja: podatke u bazi, kljuc za sifrovanje, lozinke, CA sertifikat, postojece backup fajlove.
set -Eeuo pipefail
O=servermanager; N=backplane
REPO="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
TS=$(date +%Y%m%d_%H%M%S); W=/root/backplane-rename-$TS
DIRS=(/opt /etc /var/lib /var/log /var/backups)
STARTED=0
say() { echo "$(date +%H:%M:%S) $*"; }
die() { echo "PREKID: $*  (nista nije menjano)"; exit 1; }

# ── provere ──────────────────────────────────────────────────────────────────
[[ $EUID -eq 0 ]] || die "pokreni sa sudo"
cd /
if [[ -d /opt/$N && ! -d /opt/$O ]]; then echo "Vec je preimenovano (/opt/$N postoji) -- nema sta da se radi."; exit 0; fi
for d in "${DIRS[@]}"; do
    [[ -d $d/$O && ! -L $d/$O ]] || die "nema foldera $d/$O"
    [[ ! -e $d/$N ]] || die "$d/$N vec postoji"
done
ENVF=/etc/$O/.env
getenv() { grep -E "^$1=" "$ENVF" | tail -1 | cut -d= -f2-; }
[[ "$(getenv DB_NAME)" == "$O" && "$(getenv DB_USER)" == "$O" ]] || die "baza ili uloga u .env nisu '$O'"
AU=$(getenv PM2_USER); AU=${AU:-$O}; id "$AU" &>/dev/null || die "ne postoji korisnik $AU (PM2_USER)"
AG=$(id -gn "$AU"); PORT=$(getenv APP_PORT); PORT=${PORT:-3000}
[[ $AU == "$O" ]] && NU=$N || NU=$AU            # korisnik pod kojim aplikacija radi posle
[[ $AG == "$O" ]] && NG=$N || NG=$AG
getent passwd $O >/dev/null && getent group $O >/dev/null || die "ne postoji sistemski korisnik ili grupa $O"
! getent passwd $N >/dev/null && ! getent group $N >/dev/null || die "korisnik ili grupa $N vec postoji"
[[ $AU == "$O" ]] || ! pgrep -u $O >/dev/null || die "neki proces radi kao korisnik $O: $(pgrep -a -u $O | head -2)"
q() { sudo -u postgres psql -v ON_ERROR_STOP=1 -Atq "$@"; }
[[ "$(q -c "SELECT count(*) FROM pg_database WHERE datname='$O'")" == 1 ]] || die "nema baze $O"
[[ "$(q -c "SELECT (SELECT count(*) FROM pg_database WHERE datname='$N')+(SELECT count(*) FROM pg_roles WHERE rolname='$N')")" == 0 ]] || die "baza ili uloga $N vec postoji"
[[ "$(q -c "SELECT left(rolpassword,3) FROM pg_authid WHERE rolname='$O'")" == SCR ]] || die "lozinka uloge $O nije SCRAM (md5 lozinka se gubi pri preimenovanju)"
grep -q 'APP_NAME = "Backplane"' "$REPO/backend/app/version.py" && grep -q "/etc/$N/.env" "$REPO/backend/app/config.py" || die "repo $REPO nema novi kod"
BUSY=$(q -d $O -c "SELECT (SELECT count(*) FROM patch_runs WHERE status IN ('checking','running','rebooting'))+(SELECT count(*) FROM executions WHERE status='running' AND started_at > now()-interval '2 hours')") || die "ne mogu da proverim da li je nesto u toku"
[[ "$BUSY" == 0 ]] || die "u toku je patching ili izvrsavanje skripte ($BUSY) -- sacekaj da se zavrsi"
pm2u() { local u=$1; shift; (cd / && sudo -u "$u" -H pm2 "$@"); }
pm2u "$AU" describe $O >/dev/null 2>&1 || die "PM2 korisnika $AU nema proces $O"
curl -fs "http://127.0.0.1:$PORT/health" | grep -q '"ok"' || die "aplikacija se sada ne javlja na /health"
nginx -t 2>/dev/null || die "Nginx konfiguracija ni sada nije ispravna"
NEED=$(( $(q -c "SELECT pg_database_size('$O')/1024") + 1048576 )); FREE=$(df --output=avail / | tail -1)
(( FREE > NEED )) || die "malo prostora na disku (treba $((NEED/1024)) MB)"
say "1/6 Provere OK (aplikacija radi kao $AU, repo $REPO)"

# ── priprema dok aplikacija radi ─────────────────────────────────────────────
RO=$(stat -c %U "$REPO")
(cd "$REPO/frontend" && { [[ -d node_modules ]] || sudo -u "$RO" -H npm install --no-audit --no-fund --silent; } \
    && sudo -u "$RO" -H npm run build --silent >/tmp/backplane-build.log 2>&1) || die "build interfejsa nije uspeo (/tmp/backplane-build.log)"
grep -q '<title>Backplane</title>' "$REPO/frontend/dist/index.html" || die "interfejs nije izgradjen"
say "2/6 Interfejs izgradjen"
mkdir -p "$W/etc"; chmod 700 "$W"
sudo -u postgres pg_dump -Fc -d $O > "$W/baza.dump"
cp -a /opt/$O/backend "$W/backend"; cp -a /opt/$O/scripts "$W/scripts"; cp -a /opt/$O/frontend/dist "$W/dist"
say "3/6 Kopija baze i koda: $W ($(du -sh "$W" | cut -f1))"

# ── povratak: komande se upisuju PRE svakog koraka, a izvrsavaju obrnutim redom ─
UNDO=$W/povratak; : > "$UNDO"
undo() { printf '%s\n' "$1" >> "$UNDO"; }
cat > "$W/vrati.sh" <<V
#!/usr/bin/env bash
# Vraca instalaciju na staro ime ($O). Moze i posle uspesnog preimenovanja; podaci u bazi ostaju.
[[ \$EUID -eq 0 ]] || { echo "Pokreni sa sudo"; exit 1; }
[[ ! -e "$W/vraceno" ]] || { echo "Vec je vraceno na staro ime."; exit 0; }
cd /; BAD=0
while IFS= read -r c; do bash -c "\$c" >>"$W/povratak.log" 2>&1 || { BAD=1; echo "nije uspelo: \$c"; }; done < <(tac "$UNDO")
for i in \$(seq 40); do sleep 1; if curl -fs http://127.0.0.1:$PORT/health | grep -q '"ok"'; then
  touch "$W/vraceno"; [[ \$BAD == 0 ]] && echo "Vraceno: aplikacija radi pod starim imenom." || echo "Aplikacija radi, ali neki koraci povratka nisu uspeli (vidi iznad)."
  exit \$BAD; fi; done
echo "Aplikacija se ne javlja posle povratka. Log: $W/povratak.log"; exit 1
V
fail() {
    trap - ERR INT TERM HUP; set +e
    echo "GRESKA u redu $1: ${2:-}"; echo "Vracam staro stanje..."
    [[ $STARTED == 1 ]] && bash "$W/vrati.sh"
    exit 1
}
trap 'fail $LINENO "$BASH_COMMAND"' ERR
trap 'fail "prekinuto"' INT TERM HUP
STARTED=1

# ── 4: gasenje i preimenovanje ───────────────────────────────────────────────
UNIT=/etc/systemd/system/pm2-$O.service          # postoji samo kad aplikacija radi kao korisnik servermanager
undo "sudo -u $AU -H pm2 delete $O; sudo -u $AU -H pm2 start /opt/$O/ecosystem.config.js && sudo -u $AU -H pm2 save --force"
pm2u "$AU" delete $O >/dev/null
if [[ $AU == "$O" ]]; then
    pm2u "$AU" save --force >/dev/null; pm2u "$AU" kill >/dev/null 2>&1; sleep 1
    pkill -u $O || true; sleep 1
fi
for _ in $(seq 20); do fuser -s "$PORT/tcp" 2>/dev/null || break; sleep 1; done
if fuser -s "$PORT/tcp" 2>/dev/null; then echo "Port $PORT je i dalje zauzet"; false; fi
say "4/6 Aplikacija ugasena, preimenujem"

# baza i uloga (lozinka je SCRAM i ostaje ista; dozvole i vlasnistvo prate ulogu)
drop_conn() { q -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname='$1'" >/dev/null; }
undo "cd /tmp; sudo -u postgres psql -Atqc \"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$N'\"; [ \"\$(sudo -u postgres psql -Atqc \"SELECT 1 FROM pg_database WHERE datname='$N'\")\" != 1 ] || sudo -u postgres psql -c 'ALTER DATABASE $N RENAME TO $O'"
undo "cd /tmp; [ \"\$(sudo -u postgres psql -Atqc \"SELECT 1 FROM pg_roles WHERE rolname='$N'\")\" != 1 ] || sudo -u postgres psql -c 'ALTER ROLE $N RENAME TO $O'"
drop_conn $O; q -c "ALTER DATABASE $O RENAME TO $N"; q -c "ALTER ROLE $O RENAME TO $N"
for HBA in /etc/postgresql/*/main/pg_hba.conf; do
    grep -q "$O" "$HBA" || continue
    B="$W/etc/$(echo "$HBA" | tr / _)"; cp -a "$HBA" "$B"
    undo "cat $B > $HBA; sudo -u postgres psql -c 'SELECT pg_reload_conf()'"
    sed -i "s/$O/$N/g" "$HBA"
done
q -c "SELECT pg_reload_conf()" >/dev/null

# Nginx se pri povratku osvezava tek kad su i folderi vraceni (sertifikat web proxy-ja je u /etc)
undo "nginx -t && { systemctl reload nginx || nginx -s reload; }"

# korisnik i grupa (isti uid/gid, pa vlasnistvo nad fajlovima ostaje)
undo "! getent group $N || groupmod -n $O $N"
undo "! getent passwd $N || usermod -l $O -d /opt/$O $N"
usermod -l $N -d /opt/$N $O; groupmod -n $N $O

# folderi
for d in "${DIRS[@]}"; do undo "[ ! -d $d/$N ] || mv $d/$N $d/$O"; mv "$d/$O" "$d/$N"; done

# putanje u fajlovima ($1), sa kopijom za povratak ($2 = putanja pre preimenovanja foldera)
swap() { local b="$W/etc/$(echo "$1" | tr / _)"; cp -a "$1" "$b"; undo "cp -a $b $1"
    sed -Ei "/^[A-Z_]*(PASS|SECRET|KEY)=/!s/$O/$N/g" "$1"; }      # vrednosti lozinki i kljuceva se ne diraju
swap /etc/$N/.env
chown "root:$NG" /etc/$N/.env; chmod 640 /etc/$N/.env      # u njemu su kljuc i lozinka baze: cita ga samo aplikacija
swap /opt/$N/ecosystem.config.js
swap /opt/$N/venv/pyvenv.cfg
while IFS= read -r f; do swap "$f"; done < <(grep -lI "/opt/$O" /opt/$N/venv/bin/* 2>/dev/null)

# konfiguracije koje i same nose ime: novi fajl, stari se sklanja
move_conf() { local s=$1 t=$2 b="$W/etc/$(echo "$1" | tr / _)"; [[ -e $s ]] || return 0
    cp -a "$s" "$b"; undo "rm -f $t; cp -a $b $s"; cp -a "$s" "$t"; sed -i "s/$O/$N/g" "$t"; rm -f "$s"; }
move_conf /etc/logrotate.d/$O /etc/logrotate.d/$N
move_conf /etc/sudoers.d/$O-backup /etc/sudoers.d/$N-backup
[[ ! -e /etc/sudoers.d/$N-backup ]] || visudo -c -q -f /etc/sudoers.d/$N-backup
for s in $O $O-webproxy; do
    [[ -e /etc/nginx/sites-available/$s ]] || continue
    t=${s/$O/$N}; move_conf /etc/nginx/sites-available/$s /etc/nginx/sites-available/$t
    if [[ -L /etc/nginx/sites-enabled/$s ]]; then
        undo "rm -f /etc/nginx/sites-enabled/$t; ln -sfn /etc/nginx/sites-available/$s /etc/nginx/sites-enabled/$s"
        rm -f "/etc/nginx/sites-enabled/$s"; ln -sfn "/etc/nginx/sites-available/$t" "/etc/nginx/sites-enabled/$t"
    fi
done
mkdir -p "$W/etc/nginx-bak"
for f in /etc/nginx/sites-available/$O*.bak*; do [[ -e $f ]] || continue; undo "mv $W/etc/nginx-bak/$(basename "$f") $f"; mv "$f" "$W/etc/nginx-bak/"; done
if [[ -e $UNIT ]]; then
    undo "systemctl daemon-reload; systemctl enable pm2-$O"
    systemctl disable "pm2-$O" >/dev/null 2>&1 || true
    move_conf "$UNIT" "/etc/systemd/system/pm2-$N.service"
    if [[ -d $UNIT.d ]]; then undo "mv /etc/systemd/system/pm2-$N.service.d $UNIT.d"; mv "$UNIT.d" "/etc/systemd/system/pm2-$N.service.d"; fi
    systemctl daemon-reload; systemctl enable "pm2-$N" >/dev/null 2>&1
fi

# novi kod (vlasnistvo i prava kao do sada)
undo "rm -rf /opt/$N/backend; cp -a $W/backend /opt/$N/backend"
undo "rm -rf /opt/$N/scripts; cp -a $W/scripts /opt/$N/scripts"
undo "rm -rf /opt/$N/frontend/dist; cp -a $W/dist /opt/$N/frontend/dist"
BO=$(stat -c %U:%G /opt/$N/backend); FO=$(stat -c %U:%G /opt/$N/frontend/dist)
(cd "$REPO/backend" && tar --exclude=__pycache__ --exclude=.pytest_cache -cf - .) | tar -C /opt/$N/backend --no-same-owner --no-same-permissions -xf -
chown -R "$BO" /opt/$N/backend
cp -r "$REPO/frontend/dist/." /opt/$N/frontend/dist/; chown -R "$FO" /opt/$N/frontend/dist
for s in backup_db.sh restore_db.sh; do install -m 700 -o root -g root "$REPO/scripts/$s" "/opt/$N/scripts/$s"; done
q -d $N < "$REPO/backend/schema.sql" >/dev/null 2>"$W/schema.log"

# ── 5: pokretanje i provera ──────────────────────────────────────────────────
nginx -t 2>/dev/null; systemctl reload nginx 2>/dev/null || nginx -s reload
undo "sudo -u $NU -H pm2 delete $N; sudo -u $NU -H pm2 save --force; [ $NU = $AU ] || { sudo -u $NU -H pm2 kill; pkill -u $NU; sleep 1; true; }"
pm2u "$NU" start /opt/$N/ecosystem.config.js >/dev/null; pm2u "$NU" save --force >/dev/null
OK=0
for _ in $(seq 60); do sleep 1; if curl -fs "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q '"ok"'; then OK=1; break; fi; done
[[ $OK == 1 ]] || { tail -n 25 /var/log/$N/error.log || true; }
[[ $OK == 1 ]]
curl -fs http://127.0.0.1/ | grep -q '<title>Backplane</title>'
[[ "$(q -c "SELECT count(*) FROM pg_stat_activity WHERE datname='$N' AND usename='$N'")" -ge 1 ]]
sudo -u "$NU" sudo -n -l /opt/$N/scripts/backup_db.sh >/dev/null
trap - ERR INT TERM HUP; set +e
say "5/6 Aplikacija radi pod novim imenom (baza, Nginx i dozvola za backup provereni)"

# ── 6: sporedno -- greska ovde ne vraca nista ────────────────────────────────
[[ -e /etc/nginx/sites-available/$N-webproxy ]] && { bash "$REPO/scripts/webproxy-nginx.sh" "/etc/$N/.env" "$PORT" >"$W/webproxy.log" 2>&1 || echo "UPOZORENJE: web proxy nije osvezen ($W/webproxy.log)"; }
python3 "$REPO/itventar/build.py" --publish "/opt/$N/itventar" >"$W/itventar.log" 2>&1 || echo "UPOZORENJE: paket ITventara nije napravljen ($W/itventar.log)"
[[ ! -d $REPO/itventar/release ]] || chown -R "$RO:" "$REPO/itventar/release"
if [[ "$(basename "$REPO")" == server-manager && ! -e "$(dirname "$REPO")/$N" ]]; then
    undo "[ ! -d $(dirname "$REPO")/$N ] || mv $(dirname "$REPO")/$N $REPO"
    mv "$REPO" "$(dirname "$REPO")/$N" && REPO="$(dirname "$REPO")/$N"
fi
LEFT=$(grep -rlIi "$O" /etc /opt/$N/ecosystem.config.js /opt/$N/venv/bin /opt/$N/venv/pyvenv.cfg 2>/dev/null | grep -vE '^/etc/(passwd|group|shadow|gshadow|subuid|subgid)-$')
[[ -z $LEFT ]] || { echo "Staro ime je ostalo u:"; echo "$LEFT"; }
say "6/6 GOTOVO. Repo: $REPO"
echo "Povratak na staro, ako zatreba: sudo bash $W/vrati.sh"
