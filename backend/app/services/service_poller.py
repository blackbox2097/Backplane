# app/services/service_poller.py -- SERVICES_V1 (22.12.2026)
# Sajtovi i servisi (service_checks): periodicna provera, stanje, istorija i obavestenja, po obrascu nas_poller.py.
#
# Pravila (Ivan, 22.12.2026):
#   - offline tek posle FAILS_TO_OFFLINE neuspelih provera zaredom
#   - upozorenje kad server ne salje medjusertifikat (u pregledacima radi, u drugim programima ne mora)
#   - upozorenje kad SSL sertifikat istice za manje od cert_warn_days dana (NULL = globalno, 0 = ne prati)
#   - kad sam Backplane server ostane bez interneta, javne adrese zadrzavaju stanje i ne racunaju se u dostupnost;
#     kad se veza vrati, stize jedan mejl za ceo prekid (notify_internet_back)
#   - dok traje patching ili restart servera na kom servis radi (server_ids), promene idu samo u Logove, a merenja se ne
#     racunaju u dostupnost; ako servis ne radi i kad utisavanje istekne, mejl stize tada (PATCH_MUTE_V2, 24.12.2026)
import asyncio
import json
import logging
import time
from datetime import datetime, timezone

from app.config import get_settings
from app.database import execute, fetch, fetchrow
from app.services import mute
from app.services import service_check as sc
from app.services.bgtasks import create_bg_task
from app.services.monitor import scheduler
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)

POLL_TICK_SEC     = 5
MAX_PARALLEL      = 10
FAILS_TO_OFFLINE  = 3
NET_FRESH_SEC     = 20      # toliko vazi poslednja proba interneta
MAIL_MIN_SEC      = 120     # kraci prekid interneta se samo upisuje u Logove
NO_INTERNET       = "Server aplikacije nema internet, provera je pauzirana"

_last_polled: dict[str, float] = {}
_fails: dict[str, int] = {}
_in_flight: set[str] = set()
_sem: asyncio.Semaphore | None = None


class _Net:
    """Internet Backplane servera. works = proba je bar jednom uspela (inace je mozda blokira firewall, pa joj se ne veruje)."""
    works = False
    ok_at = 0.0                      # poslednji dokaz da internet radi (proba ili javni sajt)
    bad_at = 0.0
    down_since: datetime | None = None
    paused: dict[str, str] = {}      # id servisa -> tenant
    lock = asyncio.Lock()


async def _internet_ok() -> bool:
    now = time.monotonic()
    if now - _Net.ok_at < NET_FRESH_SEC:
        return True
    async with _Net.lock:
        now = time.monotonic()
        if now - _Net.ok_at < NET_FRESH_SEC:
            return True
        if _Net.down_since and now - _Net.bad_at < NET_FRESH_SEC:
            return False
        if await sc.probe_internet():
            _internet_seen()
            return True
        if not _Net.works:
            return True
        _Net.bad_at = time.monotonic()
        if _Net.down_since is None:
            _Net.down_since = datetime.now(timezone.utc)
            logger.warning("Servisi: server aplikacije nema internet -- javne provere su pauzirane")
        return False


def _internet_seen():
    _Net.works, _Net.ok_at = True, time.monotonic()
    if _Net.down_since:
        since, paused = _Net.down_since, dict(_Net.paused)
        _Net.down_since = None
        _Net.paused.clear()
        logger.info(f"Servisi: internet se vratio, pauzirano je bilo {len(paused)} provera")
        if paused:
            create_bg_task(_internet_back(since, paused))


async def _internet_back(since: datetime, paused: dict[str, str]):
    from app.services.audit import log_event
    from app.services.notify import notify_internet_back
    until = datetime.now(timezone.utc)
    await log_event("service.internet_back", resource_type="service",
                    details={"since": since.isoformat(), "until": until.isoformat(), "count": len(paused)})
    from app.services.outages import add_gap   # OUTAGES_V1
    await add_gap("internet", since, until)
    if (until - since).total_seconds() >= MAIL_MIN_SEC:      # krace od toga ne bi ni dovelo do offline
        await notify_internet_back(since, until, paused)


def cert_limit(svc: dict) -> int:
    v = svc.get("cert_warn_days")
    return get_settings().service_cert_warn_days if v is None else int(v)


def cert_warning(svc: dict, expires: datetime | None) -> str | None:
    limit, days = cert_limit(svc), sc.cert_days(expires)
    if not limit or days is None or days >= limit:
        return None
    if days < 0:                     # provera sertifikata je iskljucena, pa servis inace radi
        return "SSL sertifikat je istekao"
    return f"SSL sertifikat istice {expires.astimezone().strftime('%d.%m.%Y')}"


def warnings(svc: dict, r: dict) -> str | None:
    """Servis radi, ali nesto treba popraviti."""
    miss = r.get("chain_missing")
    return "; ".join(x for x in (f"Server ne salje medjusertifikat ({miss})" if miss else None, cert_warning(svc, r.get("cert_expires_at"))) if x) or None


async def _audit(svc: dict, action: str, details: dict, success: bool = True, err: str | None = None):
    from app.services.audit import log_event
    create_bg_task(log_event(action, tenant_id=str(svc["tenant_id"]), resource_type="service", resource_id=str(svc["id"]),
                             details={"name": svc["name"], **details}, success=success, error_message=err))


async def _mute_state(svc: dict) -> tuple[bool, str | None]:
    """(da li je neki od servera servisa utisan, mute_from) -- iz baze, jer je patching mogao da krene posle pocetka provere."""
    row = await fetchrow(
        """SELECT sc.mute_from, EXISTS (SELECT 1 FROM servers s WHERE s.id = ANY(sc.server_ids) AND s.patch_mute_until > NOW()) AS muted
             FROM service_checks sc WHERE sc.id=$1""", svc["id"])
    return (row["muted"], row["mute_from"]) if row else (False, None)


async def _transition(svc: dict, old: str, new: str, reason: str | None, muted: bool, before: str | None, notify: bool = True):
    from app.services.notify import notify_service_status
    keep, mail_from, silent = mute.settle(old, new, before, muted, notify)
    if keep != before:
        await execute("UPDATE service_checks SET mute_from=$2 WHERE id=$1", svc["id"], keep)
    recovery = new == "online" and old in ("warning", "offline")
    await _audit(svc, "service.recovery" if recovery else f"service.status_{new}", {"from": old, "to": new, "reason": reason, **({"patching": True} if silent else {})},
                 success=new != "offline", err=reason if new != "online" else None)
    if mail_from:
        create_bg_task(notify_service_status({**svc, "last_error": reason}, mail_from, new))


async def _after_mute(svc: dict, status: str, reason: str | None, muted: bool, before: str | None):
    """Utisavanje je isteklo, a stanje se u ovoj proveri nije promenilo."""
    if not before or muted:
        return
    if before == status:
        await execute("UPDATE service_checks SET mute_from=NULL WHERE id=$1", svc["id"])
    else:
        await _transition(svc, before, status, reason, muted, before)


async def _broadcast(svc: dict, status: str, error: str | None):
    await ws_manager.broadcast("service_status", {"serviceId": str(svc["id"]), "tenantId": str(svc["tenant_id"]), "status": status, "error": error},
                               tenant_id=str(svc["tenant_id"]))


async def _poll_and_save(svc: dict):
    sid, old = str(svc["id"]), svc["status"] or "unknown"
    try:
        r = await sc.run(svc)
    except Exception as e:
        if not isinstance(e, sc.CheckFail):
            logger.exception(f"Servisi: neocekivana greska provere za {svc['name']}")
        msg = str(e)[:300] if isinstance(e, sc.CheckFail) else "Provera nije uspela"
        ip = getattr(e, "ip", None)
        if not sc.is_private(ip) and not await _internet_ok():
            _Net.paused[sid] = str(svc["tenant_id"])
            await execute("UPDATE service_checks SET last_error=$1, last_checked_at=NOW() WHERE id=$2", NO_INTERNET, svc["id"])
            await _broadcast(svc, old, NO_INTERNET)
            return
        _fails[sid] = _fails.get(sid, 0) + 1
        # prva provera novog servisa odmah pokazuje stanje; posle toga tek treca neuspela zaredom
        new = "offline" if old in ("unknown", "offline") or _fails[sid] >= FAILS_TO_OFFLINE else old
        row = await fetchrow("UPDATE service_checks SET status=$1, last_error=$2, response_ms=NULL, last_checked_at=NOW() WHERE id=$3 RETURNING id",
                             new, msg, svc["id"])
        if not row:                # obrisan u medjuvremenu
            return
        muted, before = await _mute_state(svc)
        if not muted:
            await execute("INSERT INTO service_metrics (service_id, ok) VALUES ($1, false)", svc["id"])
        await _broadcast(svc, new, msg)
        if new != old:
            # nov ili izmenjen servis koji ne radi: samo zapis ("od kada", sakrivanje na Dashboard-u), bez mejla -- korisnik upravo gleda formu
            await _transition(svc, old, new, msg, muted, before, notify=old != "unknown")
        elif new == "offline":
            await _after_mute(svc, new, msg, muted, before)
        return

    _fails.pop(sid, None)
    if r.get("ip") and not sc.is_private(r["ip"]):
        _internet_seen()
    reason = warnings(svc, r)
    new = "warning" if reason else "online"
    info = {k: r.get(k) for k in ("ip", "http_status", "final_url", "answers") if r.get(k) is not None}
    row = await fetchrow(
        """UPDATE service_checks SET status=$1, last_error=$2, response_ms=$3, cert_expires_at=$4, cert_issuer=$5,
                  info=$6::text::jsonb, last_checked_at=NOW(), last_seen_at=NOW() WHERE id=$7 RETURNING id""",
        new, reason, r["ms"], r.get("cert_expires_at"), r.get("cert_issuer"), json.dumps(info), svc["id"])
    if not row:
        return
    muted, before = await _mute_state(svc)
    if not muted:
        await execute("INSERT INTO service_metrics (service_id, ok, response_ms) VALUES ($1, true, $2)", svc["id"], r["ms"])
    await _broadcast(svc, new, reason)
    if new != old and not (old == "unknown" and new == "online"):
        await _transition(svc, old, new, reason, muted, before)
    elif new == old:
        await _after_mute(svc, new, reason, muted, before)


async def _guarded(svc: dict):
    global _sem
    sid = str(svc["id"])
    if _sem is None:
        _sem = asyncio.Semaphore(MAX_PARALLEL)
    try:
        async with _sem:
            await asyncio.wait_for(_poll_and_save(svc), 110)
    except Exception:
        logger.exception(f"Servisi: provera nije zavrsena za {svc.get('name')}")
    finally:
        _in_flight.discard(sid)


async def poll_all():
    """Neblokirajuci tik: dospele provere idu kao taskovi, pa spor sajt ne zadrzava ostale."""
    try:
        rows = await fetch("SELECT s.* FROM service_checks s JOIN tenants t ON t.id = s.tenant_id WHERE t.active ORDER BY s.id")
    except Exception as e:
        logger.error(f"Servisi: greska dohvatanja: {e}")
        return
    ids, now = {str(r["id"]) for r in rows}, time.time()
    for cache in (_last_polled, _fails, _Net.paused):
        for k in [k for k in cache if k not in ids]:
            cache.pop(k, None)
    for r in rows:
        sid = str(r["id"])
        if sid not in _in_flight and now - _last_polled.get(sid, 0) >= r["poll_interval_sec"]:
            _in_flight.add(sid)
            _last_polled[sid] = now
            create_bg_task(_guarded(dict(r)))


async def poll_single(sid: str):
    for _ in range(60):                 # provera u toku: sacekaj je, da dve ne upisuju istovremeno
        if sid not in _in_flight:
            break
        await asyncio.sleep(0.5)
    row = await fetchrow("SELECT * FROM service_checks WHERE id=$1", sid)
    if not row:
        return
    _in_flight.add(sid)
    _last_polled[sid] = time.time()
    await _guarded(dict(row))


def forget(sid: str):
    """Posle izmene: brojac neuspelih i pocetak intervala krecu ispocetka."""
    _fails.pop(sid, None)
    _last_polled.pop(sid, None)


async def _first_probe():
    if await sc.probe_internet():
        _internet_seen()


def start():
    create_bg_task(_first_probe())
    scheduler.add_job(poll_all, "interval", seconds=POLL_TICK_SEC, id="service_poll")
    logger.info(f"Nadzor sajtova i servisa pokrenut (tick: {POLL_TICK_SEC}s)")
