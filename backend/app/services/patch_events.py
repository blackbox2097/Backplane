# app/services/patch_events.py -- AUTO_EVENTS_V5 (16.12.2026), faza 5 automatizacije
# Dogadjaji "Ima novih azuriranja" (patch.updates_available) i "Potreban restart servera"
# (patch.reboot_needed). Javljaju se JEDNOM, ne pri svakoj proveri (kao problemi NAS-a):
#   - azuriranja: kad provera nadje bar jedno koje nije bilo u prethodnoj poznatoj proveri
#   - restart: kad server prvi put prijavi da mu treba restart; ponovo tek posle restarta servera
# announce() se zove kad je posao ZAVRSEN (provera, primena ili ceo zakazani patching), pa se ne javlja
# azuriranje koje ce ista politika odmah da primeni, ni restart koji sledi sam.
# Sta je vec javljeno: tabela patch_notices (red po serveru).
import logging

from app.database import fetchrow, execute
from app.services import events
from app.services.events import register_event

logger = logging.getLogger(__name__)

UPDATES, REBOOT = "patch.updates_available", "patch.reboot_needed"
register_event(UPDATES, "server", "Ima novih ažuriranja", audit=False)
register_event(REBOOT, "server", "Potreban restart servera", audit=False)


def _keys(pkgs: list) -> list[str]:
    return sorted({str(p.get("id") or f"{p.get('name')} {p.get('new')}") for p in pkgs})


async def _rebooted_since(sid: str, when) -> bool:
    """Server se restartovao posle `when` (mimo patchinga) -- po uptime-u iz poslednjeg merenja."""
    r = await fetchrow("""SELECT collected_at - make_interval(secs => uptime_seconds) AS boot FROM metrics
                           WHERE server_id=$1 AND uptime_seconds IS NOT NULL ORDER BY collected_at DESC LIMIT 1""", sid)
    return bool(r and r["boot"] > when)


async def announce(rid: str):
    """Posle zavrsene provere/primene. Nikad ne baca izuzetak."""
    try:
        run = await fetchrow("""SELECT r.*, s.name AS server_name FROM patch_runs r
                                  JOIN servers s ON s.id = r.server_id WHERE r.id=$1""", rid)
        if not run:
            return
        sid, tid = str(run["server_id"]), str(run["tenant_id"])
        await execute("INSERT INTO patch_notices (server_id) VALUES ($1) ON CONFLICT DO NOTHING", sid)
        known = await fetchrow("SELECT updates, reboot_at FROM patch_notices WHERE server_id=$1", sid)

        def emit(etype, data):
            events.emit(etype, tid, "server", sid, run["server_name"], data)

        if run["status"] in ("available", "up_to_date"):
            pkgs = run["packages"] or []
            keys, old = _keys(pkgs), set(known["updates"] or [])
            await execute("UPDATE patch_notices SET updates=$2::jsonb WHERE server_id=$1", sid, keys)
            fresh = [k for k in keys if k not in old]
            if fresh:
                emit(UPDATES, {"updates": len(pkgs), "new": len(fresh),
                               "security": sum(1 for p in pkgs if p.get("security"))})

        if run["reboot_required"] is False:
            await execute("UPDATE patch_notices SET reboot_at=NULL WHERE server_id=$1", sid)
        elif run["reboot_required"] and not run["reboot_status"]:    # restart vec trazen/pokrenut -> ne javljaj
            if known["reboot_at"] is None or await _rebooted_since(sid, known["reboot_at"]):
                await execute("UPDATE patch_notices SET reboot_at=NOW() WHERE server_id=$1", sid)
                names = [str(x) for x in run["reboot_packages"] or []]
                emit(REBOOT, {"eventText": ", ".join(names[:5]) + (", …" if len(names) > 5 else "")} if names else {})
    except Exception as e:
        logger.warning(f"Dogadjaji patchinga za {rid} nisu prijavljeni: {e}")
