# app/services/outages.py -- OUTAGES_V1 (29.12.2026): trajna evidencija prekida, osnova za izvestaje
# Prekide upisuje baza (track_outage() u schema.sql), na svaku promenu statusa. Ovde je samo ono sto baza ne moze da vidi:
# kratak nestanak struje iz dnevnika UPS-a i vreme kad sam nadzor nije radio.
import logging
from datetime import datetime

from app.database import execute, fetchrow

logger = logging.getLogger(__name__)
GAP_MIN = 3          # obican restart ne pravi rupu u nadzoru


async def add_gap(kind: str, since: datetime, until: datetime):
    try:
        await execute("INSERT INTO monitor_gaps (kind, started_at, ended_at) VALUES ($1,$2,$3)", kind, since, until)
    except Exception as e:
        logger.warning(f"Rupa u nadzoru nije upisana: {e}")


async def add_blip(ups: dict, since: datetime | None, until: datetime | None, seconds: int | None):
    """Prekid napajanja koji je prosao izmedju dve provere. Kad izvor nema vreme, uzima se sadasnje."""
    try:
        await execute("""INSERT INTO outages (tenant_id, kind, resource_id, name, state, started_at, ended_at)
                         SELECT $1, 'ups', $2, $3, 'battery', COALESCE($4, NOW() - make_interval(secs => $6)), GREATEST(COALESCE($5, NOW()), $4)""",
                      ups["tenant_id"], ups["id"], ups["name"], since, until, seconds or 0)
    except Exception as e:
        logger.warning(f"Kratak prekid napajanja nije upisan ({ups.get('name')}): {e}")


async def beat():
    await execute("INSERT INTO monitor_heartbeat (id, at) VALUES (1, NOW()) ON CONFLICT (id) DO UPDATE SET at=NOW()")


async def start():
    """Pri pokretanju: koliko aplikacija nije radila; zatim otkucaj svakog minuta."""
    from app.services.monitor import scheduler
    row = await fetchrow("SELECT at, NOW() AS now FROM monitor_heartbeat WHERE id=1")
    if row and (row["now"] - row["at"]).total_seconds() >= GAP_MIN * 60:
        await add_gap("app", row["at"], row["now"])
        logger.info(f"Nadzor nije radio od {row['at']}")
    await beat()
    scheduler.add_job(beat, "interval", seconds=60, id="monitor_heartbeat", max_instances=1, coalesce=True, replace_existing=True)
