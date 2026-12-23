# app/services/domains.py -- DOMAINS_V1 (23.12.2026)
# Nadzor domena: lista, periodicna provera, promene i obavestenja. Sama provera (bez baze) je u domain_check.py.
#
# Pravila (Ivan, 23.12.2026):
#   - lista se izvodi iz "Sajtova i servisa", da se podaci ne unose dvaput; rucno se dodaje samo domen bez servisa
#   - upozorenje na istek ide 30, 14, 7 i 1 dan ranije, i kad istekne
#   - promena NS, MX, SPF, DMARC i registrara javlja se sa starom i novom vrednoscu, tek kad je potvrdi i druga provera
#   - mejl upisan uz domen zamenjuje primaoce tenanta
# Mejl zapisi koji fale vide se samo u listi: ne menjaju status i ne salju mejl.
import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone

from app.database import execute, fetch, fetchrow
from app.services import domain_check as dc
from app.services.bgtasks import create_bg_task
from app.services.monitor import scheduler
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)

TICK_SEC      = 60
DNS_EVERY     = timedelta(hours=1)
DNS_CONFIRM   = timedelta(minutes=10)     # posle primecene promene ili neuspelog upita
WHOIS_EVERY   = timedelta(hours=24)
WHOIS_RETRY   = timedelta(hours=2)
WHOIS_GAP_SEC = 3                         # registri blokiraju ceste upite
WHOIS_MIN     = timedelta(minutes=5)      # toliko vazi poslednji odgovor kad korisnik klikne "Proveri odmah"
THRESHOLDS    = (30, 14, 7, 1)
TRACKED       = ("ns", "mx", "spf", "dmarc")

_locks: dict[str, asyncio.Lock] = {}
_whois_lock = asyncio.Lock()
_whois_at = 0.0                           # poslednji upit registru
_cache: dict[str, tuple[datetime, dict]] = {}     # isti domen kod vise tenanata = jedan upit


# ── lista ─────────────────────────────────────────────────────────────────────
async def sync(tid: str | None = None):
    """Uskladjuje listu sa servisima. Domen koji vise nema servis nestaje, osim ako je dodat rucno."""
    svcs = await fetch("SELECT tenant_id, kind, target FROM service_checks WHERE $1::uuid IS NULL OR tenant_id = $1::uuid", tid)
    want = {(str(s["tenant_id"]), d) for s in svcs if (d := dc.base_domain(s["kind"], s["target"]))}
    have = await fetch("SELECT id, tenant_id, name, manual FROM domains WHERE $1::uuid IS NULL OR tenant_id = $1::uuid", tid)
    new = want - {(str(r["tenant_id"]), r["name"]) for r in have}
    for t, name in sorted(new):
        await execute("INSERT INTO domains (tenant_id, name) VALUES ($1, $2) ON CONFLICT (tenant_id, name) DO NOTHING", t, name)
    gone = [r["id"] for r in have if not r["manual"] and (str(r["tenant_id"]), r["name"]) not in want]
    if gone:
        await execute("DELETE FROM domains WHERE id = ANY($1::uuid[]) AND NOT manual", gone)
    if new and tid:
        create_bg_task(run_due())


def expires(d) -> object:
    return d["expires_on"] or d["expires_manual"]


def verdict(d) -> tuple[str, str | None]:
    """(status, razlog) iz onoga sto je u bazi."""
    ns, exp = (d["records"] or {}).get("ns"), expires(d)
    days = dc.days_left(exp)
    if days is not None and days < 0:
        return "offline", f"Registracija je istekla {exp:%d.%m.%Y}"
    if ns == []:
        return "offline", "Domen nije registrovan" if d["registered"] is False else "Domen ne postoji u DNS-u"
    if days is not None and days <= THRESHOLDS[0]:
        return "warning", f"Registracija istice {exp:%d.%m.%Y}"
    if ns is None and days is None:
        return "unknown", None
    return "online", None


# ── provera ───────────────────────────────────────────────────────────────────
def _fmt(v) -> str:
    # "; " i ", " su znaci po kojima se tekst deli pri prevodu
    return " + ".join(x.replace("; ", ";") for x in v) if v else "nema"


def _diff(old: dict, new: dict, pending: dict) -> tuple[dict, dict, list[tuple[str, list, list]]]:
    """-> (zapisi koji vaze, promene koje cekaju potvrdu, potvrdjene promene)."""
    keep, wait, done = dict(new), {}, []
    for k in TRACKED:
        a, b = old.get(k), new.get(k)
        if b is None:
            keep[k] = a                           # upit nije uspeo: vazi poslednje poznato
            if k in pending:
                wait[k] = pending[k]
        elif a is not None and a != b:
            if pending.get(k) == b:
                done.append((k, a, b))
            else:
                keep[k], wait[k] = a, b
    if keep.get("spf") != new.get("spf"):
        keep["spf_lookups"] = old.get("spf_lookups")
    if new["dkim"]["failed"] and old.get("dkim"):
        keep["dkim"] = old["dkim"]
    return keep, wait, done


async def _audit(d: dict, action: str, success: bool = True, err: str | None = None, **details):
    from app.services.audit import log_event
    await log_event(action, tenant_id=str(d["tenant_id"]), resource_type="domain", resource_id=str(d["id"]),
                    details={"name": d["name"], **details}, success=success, error_message=err)


async def _check_dns(d: dict):
    old, sel = d["records"] or {}, [x for x in (d["dkim_selectors"] or "").split(",") if x]
    new = await dc.records(d["name"], sel)
    now = datetime.now(timezone.utc)
    if all(new[k] is None for k in TRACKED):
        await execute("UPDATE domains SET dns_error='DNS server ne odgovara', dns_next_at=$2 WHERE id=$1", d["id"], now + DNS_CONFIRM)
        return
    keep, wait, done = _diff(old, new, d["pending"] or {})
    row = await fetchrow("UPDATE domains SET records=$2::jsonb, pending=$3::jsonb, dns_error=NULL, dns_at=NOW(), dns_next_at=$4 WHERE id=$1 RETURNING id",
                         d["id"], keep, wait or None, now + (DNS_CONFIRM if wait or any(new[k] is None for k in TRACKED) else DNS_EVERY))
    if row and done and keep.get("ns") != [] and old.get("ns") != []:     # nestanak i povratak domena idu kao promena statusa
        await _changed(d, [(k.upper(), _fmt(a), _fmt(b)) for k, a, b in done])


async def _changed(d: dict, items: list[tuple[str, str, str]]):
    from app.services.notify import notify_domain
    await _audit(d, "domain.changed", changes=[{"what": w, "old": a, "new": b} for w, a, b in items])
    await notify_domain(d, "online", "domain_change", " | ".join(f"{w}: {a} -> {b}" for w, a, b in items))


async def _check_whois(d: dict):
    global _whois_at
    now = datetime.now(timezone.utc)
    async with _whois_lock:
        hit = _cache.get(d["name"])
        if hit and now - hit[0] < WHOIS_MIN:
            r = hit[1]
        else:
            await asyncio.sleep(max(0, _whois_at + WHOIS_GAP_SEC - time.monotonic()))
            try:
                r = await dc.registration(d["name"])
            except dc.LookupFail as e:
                # poslednji poznati datum i dalje vazi
                await execute("UPDATE domains SET whois_error=$2, whois_next_at=$3 WHERE id=$1", d["id"], str(e), now + WHOIS_RETRY)
                return
            finally:
                _whois_at = time.monotonic()
            if len(_cache) > 500:
                _cache.clear()
            _cache[d["name"]] = (datetime.now(timezone.utc), r)
    row = await fetchrow(
        """UPDATE domains SET registered=$2, registrar=COALESCE($3, registrar), registered_on=COALESCE($4, registered_on), expires_on=$5,
                  registry_status=$6::jsonb, whois_error=NULL, whois_at=NOW(), whois_next_at=$7 WHERE id=$1 RETURNING id""",
        d["id"], r["registered"], r["registrar"], r["created"], r["expires"] or (d["expires_on"] if not r["registered"] else None), r["status"], now + WHOIS_EVERY)
    if row and d["registrar"] and r["registrar"] and d["registrar"] != r["registrar"]:
        await _changed(d, [("Registrar", d["registrar"], r["registrar"])])


async def settle(did):
    """Status iz sacuvanih podataka, prelaz i obavestenje. Zove se posle svake provere i izmene."""
    from app.services.notify import notify_domain
    d = await fetchrow("SELECT * FROM domains WHERE id=$1", did)
    if not d or not d["active"]:
        return
    d, old = dict(d), d["status"]
    new, reason = verdict(d)
    days = dc.days_left(expires(d))
    # najmanji prag koji je prosao: posle duzeg zastoja ide jedan mejl, a ne po jedan za svaki prag
    step = None if days is None or days > THRESHOLDS[0] else -1 if days < 0 else min(t for t in THRESHOLDS if days <= t)
    if new == "unknown" and old != "unknown":     # npr. obrisan datum: ostaje bez statusa, bez mejla
        step = None
    await execute("UPDATE domains SET status=$2, last_error=$3, notified_days=$4 WHERE id=$1", did, new, reason, step)
    if new != old:
        if new == "online" and old in ("warning", "offline"):
            exp = expires(d)
            text = f"Registracija vazi do {exp:%d.%m.%Y}" if exp else None
            await _audit(d, "domain.recovery", **{"from": old, "to": new, "reason": text})
            await notify_domain(d, old, new, text)
        elif new in ("warning", "offline"):
            await _audit(d, f"domain.status_{new}", success=new != "offline", err=reason, **{"from": old, "to": new, "reason": reason})
            if old != "unknown" or days is not None:      # tek dodat domen kog nema: korisnik to vidi u listi
                await notify_domain(d, old, new, reason)
    elif new == "warning" and step is not None and (d["notified_days"] is None or step < d["notified_days"]):
        await notify_domain(d, old, new, reason)
    await ws_manager.broadcast("domain_status", {"domainId": str(did), "tenantId": str(d["tenant_id"]), "status": new, "error": reason}, tenant_id=str(d["tenant_id"]))


async def check(did: str, dns: bool = True, whois: bool = True):
    """Jedna provera domena. Dve za isti domen idu jedna za drugom, da ne racunaju istu promenu dvaput."""
    lock = _locks.setdefault(str(did), asyncio.Lock())
    async with lock:
        try:
            for on, fn in ((dns, _check_dns), (whois, _check_whois)):
                d = await fetchrow("SELECT * FROM domains WHERE id=$1 AND active", did) if on else None
                if d:
                    await fn(dict(d))
        except Exception:
            logger.exception(f"Domeni: provera nije zavrsena za {did}")
            # bez ovoga bi se neispravan odgovor proveravao svakog minuta
            await execute("""UPDATE domains SET dns_next_at=GREATEST(dns_next_at, NOW() + INTERVAL '10 minutes'),
                                    whois_next_at=GREATEST(whois_next_at, NOW() + INTERVAL '2 hours') WHERE id=$1""", did)
        await settle(did)


_running = asyncio.Lock()


async def run_due():
    if _running.locked():
        return
    async with _running:
        while rows := await fetch(
                """SELECT d.id, d.dns_next_at <= NOW() AS dns, d.whois_next_at <= NOW() AS whois FROM domains d JOIN tenants t ON t.id = d.tenant_id
                    WHERE d.active AND t.active AND (d.dns_next_at <= NOW() OR d.whois_next_at <= NOW()) ORDER BY d.dns_next_at LIMIT 10"""):
            await asyncio.gather(*(check(str(r["id"]), r["dns"], r["whois"]) for r in rows))


async def tick():
    try:
        await sync()
        create_bg_task(run_due())
    except Exception:
        logger.exception("Domeni: tik nije uspeo")


async def daily():
    """Dan pred istek i sam istek ne zavise od odgovora registra."""
    for r in await fetch("SELECT id FROM domains WHERE active"):
        async with _locks.setdefault(str(r["id"]), asyncio.Lock()):
            await settle(r["id"])


def start():
    scheduler.add_job(tick, "interval", seconds=TICK_SEC, id="domain_poll")
    scheduler.add_job(daily, "cron", hour=8, minute=0, id="domain_daily")
    logger.info(f"Nadzor domena pokrenut (tick: {TICK_SEC}s)")
