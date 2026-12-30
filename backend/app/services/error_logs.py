# app/services/error_logs.py -- ERRORLOG_V1 (30.12.2026): Logovi gresaka
# Sa Linux i Windows servera cita samo greske, upozorenja i neuspele prijave, na READ_SEC, postojecom SSH vezom (rezerva WinRM). Ceo log ostaje na serveru.
# Iste poruke su jedan red (error_logs) sa brojem ponavljanja. Kategoriju i hitnost daje error_rules.py, a korisnicka odluka (error_log_rules) ima prednost;
# konacnu hitnost racuna pogled error_log_view, pa promena pravila vazi odmah i za ranije zapise.
# Cita se po vremenu servera: (dokle je stigao, sada - LAG]. Granica se pomera u istoj transakciji sa upisom, pa se nista ne upise dvaput niti preskoci.
import asyncio
import hashlib
import json
import logging
import random
import re
import time
from collections import Counter
from datetime import datetime, timedelta, timezone

from app.database import execute, fetch, fetchrow, get_pool
from app.services.bgtasks import create_bg_task
from app.services.crypto import decrypt
from app.services.error_rules import base, clean, judge
from app.services.monitor import scheduler

logger = logging.getLogger(__name__)

READ_SEC, TICK_SEC, MAX_PARALLEL, TIMEOUT_SEC = 300, 20, 5, 180
FIRST_H = 24                       # prvo citanje, i najvise toliko unazad kad server dugo nije citan
LINES = 2000                       # najvise unosa po citanju; visak se samo prebroji (skipped)
SAMPLES, KEEP_DAYS, QUIET_DAYS = 5, 90, 7
MAX_KINDS = 500                    # razlicitih poruka po serveru; preko toga jedan red po izvoru
CONTEXT_MIN, CONTEXT_LINES = 2, 300
TYPES = ("linux", "windows", "hyperv")
WIN = ("windows", "hyperv")

# awk: poslednjih LINES redova i ukupan broj
_TAIL = f"""awk '{{a[NR%{LINES}]=$0}} END{{s=NR>{LINES}?NR-{LINES}:0; print "@@total " NR; for(i=s+1;i<=NR;i++) print a[i%{LINES}]}}'"""
# reci koje znace gresku u logu kontejnera; samo velika slova ili oznaka nivoa, da "0 errors" i /error iz adrese ne udju
_DOCKER_RX = r'(^|[^A-Za-z/_])(ERROR|FATAL|PANIC|CRITICAL)([^A-Za-z/_]|$)|\[(error|crit|alert|emerg)\]|level"?[=:] ?"?(error|fatal|panic)|Traceback \(most recent|Unhandled'


def linux_script(since: int | None) -> str:
    """since = epoch u sekundama; None = prvo citanje."""
    return f"""N=$(( $(date +%s) - 5 )); S={since or 0}; M=$(( N - {FIRST_H * 3600} )); [ $S -lt $M ] && S=$M; [ $S -gt $N ] && S=$N
echo "@@now $N"; echo "@@from $S"; echo "@@host $(hostname)"; echo "@@boot $(awk '/btime/{{print $2}}' /proc/stat)"
command -v journalctl >/dev/null || {{ echo "@@fail journal"; exit 0; }}
[ "$(id -u)" = 0 ] || id -nG | grep -qwE 'adm|systemd-journal' || echo "@@limited 1"
J="journalctl --no-pager -q -o json --output-fields=MESSAGE,PRIORITY,SYSLOG_IDENTIFIER,_SYSTEMD_UNIT --since @$S --until @$((N+1))"
echo "@@part log"; $J -p warning 2>/dev/null | {_TAIL}
echo "@@part login"; $J -t sshd -t sshd-session -t sudo -t su -t login 2>/dev/null | grep -aE 'Failed password|Invalid user|authentication failure' | {_TAIL}
if [ "{{docker}}" = 1 ] && command -v docker >/dev/null; then
  for c in $(docker ps --format '{{{{.Names}}}}' 2>/dev/null); do
    echo "@@part docker $c"; docker logs --timestamps --since $S --until $((N+1)) --tail 5000 "$c" 2>&1 | sed 's/\x1b\\[[0-9;]*m//g' | grep -aE '{_DOCKER_RX}' | cut -c1-2000 | {_TAIL}
  done
fi
echo "@@end"
"""


def windows_script(since: int | None) -> str:
    """Mora da stane u WinRM (~3000 znakova), jer ide i kroz rezervnu vezu."""
    return f"""$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$z=[datetime]'1970-01-01'
$n=[int64][math]::Floor(((Get-Date).ToUniversalTime()-$z).TotalSeconds)-10
$s=[int64]{since or 0};if($s -lt $n-{FIRST_H * 3600}){{$s=$n-{FIRST_H * 3600}}};if($s -gt $n){{$s=$n}}
"@@now $n";"@@from $s";"@@host $env:COMPUTERNAME"
$a=$z.AddSeconds($s).ToLocalTime();$b=$z.AddSeconds($n+1).ToLocalTime()
function T($e){{[int64](($e.TimeCreated.ToUniversalTime()-$z).TotalMilliseconds)}}
function O($x){{foreach($e in $x){{$m="$($e.Message)" -replace '\\s+',' '
if($m.Trim() -match '^(%?\\d*)$'){{$m=(@($e.Properties|%{{"$($_.Value)"}})|?{{$_}}) -join ' | '}}
if($m.Length -gt 600){{$m=$m.Substring(0,600)}}
@{{t=(T $e);p=[int]$e.Level;s="$($e.ProviderName) $($e.Id)";m=$m}}|ConvertTo-Json -Compress}}}}
$l=@([Diagnostics.EventLog]::GetEventLogs()|%{{$_.Log}}|?{{$_ -notin 'Security','Windows PowerShell'}})
"@@part log"
foreach($g in $l){{$x=@(Get-WinEvent -FilterHashtable @{{LogName=$g;Level=1,2,3;StartTime=$a;EndTime=$b}} -MaxEvents 5000|?{{$_.Id -ne 10016}});"@@total $($x.Count)";O ($x|select -First {LINES})}}
"@@part login"
$x=@(Get-WinEvent -FilterHashtable @{{LogName='Security';Id=4625,4740,1102;StartTime=$a;EndTime=$b}} -MaxEvents {LINES})
"@@total $($x.Count)"
foreach($e in $x){{$u='';$i='';if($e.Id -eq 4625){{$u=$e.Properties[5].Value;$i=$e.Properties[19].Value}}elseif($e.Id -eq 4740){{$u=$e.Properties[0].Value;$i=$e.Properties[1].Value}}
@{{t=(T $e);p=3;s="Security $($e.Id)";m="$u $i".Trim()}}|ConvertTo-Json -Compress}}
"@@part boot"
Get-WinEvent -FilterHashtable @{{LogName='System';ProviderName='EventLog';Id=6005,6006,6008;StartTime=$a.AddMinutes(-15);EndTime=$b}}|%{{"$(T $_)"}}
"@@end"
"""


# ── razbor izlaza ─────────────────────────────────────────────────────────────
def parse(out: str, windows: bool) -> dict:
    """{now, from, host, limited, fail, total, done, entries: [{ts(s), source, msg, quiet}]}"""
    r = {"now": None, "from": 0, "host": "", "limited": False, "fail": None, "total": 0, "done": False, "entries": []}
    part, boots, last, ends = "", [], {}, {}
    for line in out.replace("\r", "").split("\n"):
        line = line.lstrip("\ufeff")
        if line.startswith("@@"):
            k, _, v = line[2:].partition(" ")
            v = v.strip()
            if k == "part":
                part = v
            elif k == "total":
                r["total"] += int(v or 0)
            elif k in ("now", "from"):
                r[k] = int(v)
            elif k == "boot" and v.isdigit():
                boots.append(float(v))
            elif k == "end":
                r["done"] = True
            elif k in ("host", "fail"):
                r[k] = v
            elif k == "limited":
                r["limited"] = True
            continue
        if not line.strip():
            continue
        if part == "boot":
            if line.strip().isdigit():
                boots.append(int(line) / 1000)
            continue
        if part.startswith("docker "):
            t, _, m = line.partition(" ")
            try:
                ts = datetime.fromisoformat(re.sub(r"(\.\d{6})\d*", r"\1", t).replace("Z", "+00:00")).timestamp()
            except ValueError:
                continue
            r["entries"].append({"ts": ts, "source": f"docker:{part[7:]}", "msg": m, "quiet": False})
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if windows:
            r["entries"].append({"ts": e["t"] / 1000, "source": e.get("s") or "?", "msg": e.get("m") or "", "quiet": False})
            continue
        m = e.get("MESSAGE")
        m = bytes(m).decode("utf-8", "replace") if isinstance(m, list) else str(m or "")
        ts, up, boot = int(e.get("__REALTIME_TIMESTAMP", 0)) / 1e6, int(e.get("__MONOTONIC_TIMESTAMP", 0)) / 1e6, e.get("_BOOT_ID")
        if boot:
            last[boot] = max(last.get(boot, 0), ts)
            ends[boot] = ts - up
        r["entries"].append({"ts": ts, "source": e.get("SYSLOG_IDENTIFIER") or e.get("_SYSTEMD_UNIT") or "?", "msg": m, "quiet": False})
    # oko gasenja i podizanja skoro svaki servis nesto prijavi: takvi unosi ne prave problem (quiet)
    boots += list(ends.values())
    stops = [t for b, t in last.items() if any(o > t for o in boots)]
    r["entries"] = [e for e in r["entries"] if r["now"] is not None and r["from"] < e["ts"] <= r["now"]]
    for e in r["entries"]:
        e["quiet"] = any(-300 <= e["ts"] - b <= 600 for b in boots) or any(-120 <= e["ts"] - s <= 0 for s in stops)
    return r


def problems(entries: list[dict], own: tuple = ()) -> dict:
    """Unosi -> problemi po kljucu."""
    out: dict = {}
    for e in sorted(entries, key=lambda e: e["ts"]):
        msg = clean(e["msg"])
        rule = judge(e["source"], msg)
        if rule.level == "skip":
            continue
        text = f"rule:{rule.id}" if rule.one else base(msg, own)
        source = rule.id if rule.one else e["source"][:120]
        key = hashlib.md5(f"{source}|{text}".encode()).hexdigest()
        p = out.setdefault(key, {"source": e["source"][:120], "base": text, "rule": rule, "count": 0, "quiet": 0, "first": e["ts"], "samples": [], "days": Counter(), "last": 0.0, "live": 0.0})
        quiet = e["quiet"] and rule.level != "critical"
        p["count"] += 1
        p["quiet"] += quiet
        p["last"] = e["ts"]
        if not quiet:
            p["live"] = e["ts"]
            p["days"][datetime.fromtimestamp(e["ts"]).date()] += 1
        p["samples"] = (p["samples"] + [{"at": round(e["ts"], 3), "text": msg, "source": e["source"][:120]}])[-SAMPLES:]
    return out


# ── upis ──────────────────────────────────────────────────────────────────────
async def store(srv: dict, r: dict):
    ts = lambda x: datetime.fromtimestamp(x, timezone.utc)
    sid, tid = srv["id"], srv["tenant_id"]
    found = problems(r["entries"], tuple({srv["name"], srv.get("hostname") or "", r["host"], r["host"].split(".")[0]}))
    async with (await get_pool()).acquire() as c, c.transaction():
        # server je u medjuvremenu obrisan ili iskljucen: ne upisuje se nista
        if not await c.fetchval("SELECT 1 FROM servers WHERE id=$1 AND active AND error_logs FOR SHARE", sid):
            return
        known = {x["key"] for x in await c.fetch("SELECT key FROM error_logs WHERE server_id=$1", sid)}
        extra: dict = {}
        for key, p in list(found.items()):
            if key not in known and len(known) >= MAX_KINDS:          # program koji svaki put pise drugaciju poruku ne sme da zatrpa bazu
                del found[key]
                k = hashlib.md5(f"{p['source']}|*".encode()).hexdigest()
                o = extra.get(k)
                if not o:
                    extra[k] = {**p, "base": "*", "days": Counter(p["days"])}
                else:
                    o["count"] += p["count"]; o["quiet"] += p["quiet"]; o["days"] += p["days"]
                    o["last"], o["live"], o["samples"] = max(o["last"], p["last"]), max(o["live"], p["live"]), (o["samples"] + p["samples"])[-SAMPLES:]
            else:
                known.add(key)
        for key, p in {**found, **extra}.items():
            row = await c.fetchrow(
                """INSERT INTO error_logs AS e (tenant_id, server_id, key, source, msg, rule, category, auto_level, many, count, quiet, first_at, last_at, samples)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
                   ON CONFLICT (server_id, key) DO UPDATE SET count=e.count+EXCLUDED.count, quiet=e.quiet+EXCLUDED.quiet, last_at=GREATEST(e.last_at, EXCLUDED.last_at),
                       rule=EXCLUDED.rule, category=EXCLUDED.category, auto_level=EXCLUDED.auto_level, many=EXCLUDED.many, source=EXCLUDED.source,
                       samples=(SELECT jsonb_agg(x ORDER BY n) FROM (SELECT x, n FROM jsonb_array_elements(e.samples || EXCLUDED.samples) WITH ORDINALITY t(x, n) ORDER BY n DESC LIMIT $15) q),
                       reopened=e.reopened OR (e.state='resolved' AND $16), resolved_at=CASE WHEN $16 THEN NULL ELSE e.resolved_at END,
                       state=CASE WHEN e.state='resolved' AND $16 THEN 'new' ELSE e.state END
                   RETURNING id""", tid, sid, key, p["source"], p["base"], p["rule"].id, p["rule"].category, p["rule"].level, p["rule"].many, p["count"], p["quiet"],
                ts(p["first"]), ts(p["last"]), p["samples"], SAMPLES, p["live"] > 0)
            for day, n in p["days"].items():
                await c.execute("INSERT INTO error_log_days (problem_id, day, n) VALUES ($1,$2,$3) ON CONFLICT (problem_id, day) DO UPDATE SET n=error_log_days.n+EXCLUDED.n", row["id"], day, n)
        await c.execute("""INSERT INTO error_log_reads (server_id, read_to, read_at, error, limited, skipped) VALUES ($1,$2,NOW(),NULL,$3,$4)
                           ON CONFLICT (server_id) DO UPDATE SET read_to=EXCLUDED.read_to, read_at=NOW(), error=NULL, limited=EXCLUDED.limited, skipped=EXCLUDED.skipped""",
                        sid, r["now"], r["limited"], max(0, r["total"] - len(r["entries"])) if r["total"] > LINES else 0)


async def with_secrets(sid) -> dict | None:
    row = await fetchrow("SELECT s.*, sk.private_key_enc FROM servers s LEFT JOIN ssh_keys sk ON sk.id=s.ssh_key_id WHERE s.id=$1 AND s.active", sid)
    if not row:
        return None
    srv = dict(row)
    for a, b in (("private_key_enc", "_private_key"), ("ssh_password", "_ssh_password"), ("sudo_password", "_sudo_password"), ("winrm_password", "_winrm_password")):
        if srv.get(a):
            srv[b] = decrypt(srv[a])
    return srv


BAD_SUDO = "Sudo lozinka upisana za ovaj server nije ispravna"
_bad_sudo: dict = {}               # server -> odbijena (sifrovana) lozinka; dok se ne promeni ne pokusava se sam, da se nalog ne zakljuca


async def _run(srv: dict, script: str) -> str:
    from app.services.conn_dispatch import execute_script
    # on_chunk: izlaz se cita u komadima, inace veliki odgovor moze da zaglavi vezu
    r = await asyncio.wait_for(execute_script(srv, script, on_chunk=lambda *_: None), TIMEOUT_SEC)
    if r["exitCode"] == -1 and not r["stdout"]:
        raise RuntimeError(r["stderr"] or "bez odgovora")
    if r["exitCode"] and not r["stdout"].strip():
        if "incorrect password" in r["stderr"] or "Sorry, try again" in r["stderr"]:
            _bad_sudo[srv["id"]] = srv["sudo_password"]
            raise RuntimeError(BAD_SUDO)
        raise RuntimeError(f"Skripta je prekinuta: {r['stderr'].strip()[-200:] or r['exitCode']}")
    return r["stdout"]


async def read(sid) -> None:
    """Jedno citanje. Greska se pamti uz server i ne dira njegov status."""
    try:
        srv = await with_secrets(sid)
        if not srv or not srv["error_logs"] or srv["os_type"] not in TYPES:
            return
        if _bad_sudo.get(sid, "") == srv["sudo_password"]:
            return
        _bad_sudo.pop(sid, None)
        since = await fetchrow("SELECT read_to FROM error_log_reads WHERE server_id=$1", sid)
        since = since and since["read_to"]
        win = srv["os_type"] in WIN
        script = windows_script(since) if win else linux_script(since).replace("{docker}", "1" if srv["is_docker_host"] else "0")
        r = parse(await _run(srv, script), win)
        if r["fail"] == "journal":
            raise RuntimeError("Server nema systemd journal")
        if r["now"] is None or not r["done"]:
            raise RuntimeError("Citanje loga nije zavrseno")
        await store(srv, r)
    except Exception as e:
        text = "Isteklo vreme" if isinstance(e, asyncio.TimeoutError) else str(e) or type(e).__name__
        logger.info(f"Logovi gresaka {sid}: {text[:200]}")
        try:
            await execute("""INSERT INTO error_log_reads (server_id, error, error_at) SELECT id, $2, NOW() FROM servers WHERE id=$1
                             ON CONFLICT (server_id) DO UPDATE SET error=EXCLUDED.error, error_at=NOW()""", sid, text[:300])
        except Exception:
            logger.exception("Logovi gresaka: greska citanja nije upisana")


# ── ciklus ────────────────────────────────────────────────────────────────────
_next: dict = {}                   # server -> kad je na redu; prvi put rasporedjeno, da ne krenu svi odjednom
_busy: set = set()
_sem: asyncio.Semaphore | None = None


async def _guarded(sid):
    global _sem
    _sem = _sem or asyncio.Semaphore(MAX_PARALLEL)
    try:
        async with _sem:
            await read(sid)
    finally:
        _busy.discard(sid)


async def tick():
    rows = await fetch("SELECT s.id FROM servers s JOIN tenants t ON t.id=s.tenant_id WHERE s.active AND t.active AND s.error_logs AND s.status IN ('online', 'warning') AND s.os_type = ANY($1::text[])", list(TYPES))
    now, ids = time.monotonic(), {r["id"] for r in rows}
    for k in [k for k in _next if k not in ids]:
        _next.pop(k)
    for sid in ids:
        if sid not in _next:
            _next[sid] = now + random.uniform(0, READ_SEC / 2)
        elif now >= _next[sid] and sid not in _busy:
            _next[sid] = now + READ_SEC
            _busy.add(sid)
            create_bg_task(_guarded(sid))


def hurry(sids) -> int:
    """"Procitaj sada". Vraca koliko ih stvarno krece."""
    n = 0
    for sid in sids:
        if sid not in _busy:
            _bad_sudo.pop(sid, None)
            _next[sid] = time.monotonic() + READ_SEC
            _busy.add(sid)
            create_bg_task(_guarded(sid))
            n += 1
    return n


def busy(sids) -> bool:
    return any(s in _busy for s in sids)


async def cleanup():
    await execute("UPDATE error_logs SET state='resolved', resolved_at=NOW() WHERE state<>'resolved' AND last_at < NOW() - make_interval(days => $1)", QUIET_DAYS)
    await execute("DELETE FROM error_logs WHERE last_at < NOW() - make_interval(days => $1)", KEEP_DAYS)
    await execute("DELETE FROM error_log_days WHERE day < CURRENT_DATE - $1::int", KEEP_DAYS)


async def recheck():
    """Pravila su se promenila sa novom verzijom: raniji zapisi dobijaju novu ocenu. Zbirni redovi ostaju, njihov kljuc zavisi od pravila."""
    for r in await fetch("SELECT id, source, msg, rule, category, auto_level, many, samples FROM error_logs"):
        if r["msg"].startswith("rule:") or not r["samples"]:
            continue
        x = judge(r["source"], r["samples"][-1]["text"])
        if x.level == "skip" or x.one:
            await execute("DELETE FROM error_logs WHERE id=$1", r["id"])
        elif (x.id, x.category, x.level, x.many) != (r["rule"], r["category"], r["auto_level"], r["many"]):
            await execute("UPDATE error_logs SET rule=$2, category=$3, auto_level=$4, many=$5 WHERE id=$1", r["id"], x.id, x.category, x.level, x.many)


# ── log oko trenutka ──────────────────────────────────────────────────────────
async def context(sid, source: str, at: float) -> list[dict]:
    """Ceo log (svi nivoi) nekoliko minuta oko unosa, procitan sa servera na zahtev. Ne cuva se."""
    srv = await with_secrets(sid)
    a, b = int(at) - CONTEXT_MIN * 60, int(at) + CONTEXT_MIN * 60
    if srv["os_type"] in WIN:
        log = "'Security'" if source.startswith("Security ") else "@([Diagnostics.EventLog]::GetEventLogs()|%{$_.Log}|?{$_ -notin 'Security','Windows PowerShell'})"
        script = f"""$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;$z=[datetime]'1970-01-01'
$a=$z.AddSeconds({a}).ToLocalTime();$b=$z.AddSeconds({b}).ToLocalTime()
$x=foreach($g in {log}){{Get-WinEvent -FilterHashtable @{{LogName=$g;StartTime=$a;EndTime=$b}} -MaxEvents {CONTEXT_LINES}}}
$x|sort TimeCreated|select -First {CONTEXT_LINES}|%{{$m="$($_.Message)" -replace '\\s+',' ';if($m.Length -gt 600){{$m=$m.Substring(0,600)}}
@{{t=[int64](($_.TimeCreated.ToUniversalTime()-$z).TotalMilliseconds);s="$($_.ProviderName) $($_.Id)";m=$m}}|ConvertTo-Json -Compress}}"""
    elif source.startswith("docker:"):
        name = source[7:]
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", name):
            return []
        script = f"docker logs --timestamps --since {a} --until {b} '{name}' 2>&1 | cut -c1-2000 | head -n {CONTEXT_LINES}"
    else:
        script = f"journalctl --no-pager -q -o json --output-fields=MESSAGE,SYSLOG_IDENTIFIER --since @{a} --until @{b} 2>/dev/null | head -n {CONTEXT_LINES}"
    out = []
    for line in (await _run(srv, script)).replace("\r", "").split("\n"):
        line = line.lstrip("\ufeff")
        if source.startswith("docker:"):
            t, _, m = line.partition(" ")
            if re.match(r"\d{4}-", t):
                out.append({"at": t, "source": source[7:], "text": clean(m)})
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        ms = e["t"] if "t" in e else int(e.get("__REALTIME_TIMESTAMP", 0)) / 1000
        m = e.get("m", e.get("MESSAGE"))
        m = bytes(m).decode("utf-8", "replace") if isinstance(m, list) else str(m or "")
        out.append({"at": datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(), "source": e.get("s") or e.get("SYSLOG_IDENTIFIER") or "?", "text": clean(m)})
    return out


async def start():
    await recheck()
    scheduler.add_job(tick, "interval", seconds=TICK_SEC, id="error_logs", max_instances=1, coalesce=True)
    scheduler.add_job(cleanup, "interval", hours=6, id="error_logs_cleanup", next_run_time=datetime.now(scheduler.timezone) + timedelta(minutes=3))
