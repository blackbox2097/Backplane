# app/services/scheduler.py
# Izvrsilac kategorije "script" objedinjenog zakazivanja (SCHED_UNIFIED_V1, 3.12.2026).
# Registraciju, cron i "jednom" radi services/schedules.py; ovde je samo pokretanje skripte
# (isto ponasanje kao ranije "Zakazano"), upis u zajednicku istoriju (schedule_runs) i mejl
# po podesavanju rasporeda.
# COLLISIONS_V1 (21.12.2026): zakazana skripta ceka dok na nekom od njenih servera traje instalacija azuriranja ili restart
# posle nje, najvise WAIT_MAX_MIN. Potom radi na slobodnim serverima, a za zauzete se javlja. "Pokreni odmah" ne ceka.
import asyncio
import logging
from datetime import datetime, timedelta

import asyncpg

from app.database import fetch, fetchrow, execute
from app.services.bgtasks import create_bg_task
from app.services.executor import run as executor_run

logger = logging.getLogger(__name__)

WAIT_MAX_MIN = 30
WAIT_POLL_SEC = 30
_waiting: set[str] = set()      # rasporedi cija skripta upravo ceka patching


async def _patching(server_ids: list[str]) -> dict[str, str]:
    return {str(r["id"]): r["name"] for r in await fetch(
        """SELECT DISTINCT s.id, s.name FROM patch_runs pr JOIN servers s ON s.id = pr.server_id
           WHERE pr.server_id = ANY($1::uuid[]) AND (pr.status = 'running' OR pr.reboot_status = 'rebooting')""", server_ids)}


async def _on_complete(exec_id: str, run_id: str, tenant_id: str, notify_on_failure: bool, notify_always: bool, partial: bool):
    e = await fetchrow("SELECT status FROM executions WHERE id=$1", exec_id)
    st = e["status"] if e and e["status"] in ("done", "failed", "cancelled") else "done"
    if partial and st == "done":
        st = "failed"               # na nekom serveru nije ni pokrenuta (patching)
    await execute("UPDATE schedule_runs SET status=$2, finished_at=NOW() WHERE id=$1", run_id, st)
    from app.services.notify import notify_scheduled_execution
    await notify_scheduled_execution(exec_id, tenant_id, notify_on_failure, notify_always)


async def fire(row: dict, occ: datetime, manual: bool, user: dict | None = None) -> dict:
    """Pokrece skriptu rasporeda. manual=True = "Pokreni odmah" (pokrece korisnik)."""
    script = await fetchrow("SELECT name, content FROM scripts WHERE id=$1", row["script_id"])
    if not script:
        raise ValueError("Skripta rasporeda vise ne postoji")
    server_ids = [str(s) for s in (row["server_ids"] or [])]
    if not server_ids:
        raise ValueError("Raspored nema nijedan server")
    sid = str(row["id"])
    busy = {} if manual else await _patching(server_ids)
    if busy and sid in _waiting:
        logger.info(f"Zakazana skripta {row['name']} ({sid}): termin preskocen, prethodni jos ceka patching")
        return {}
    try:
        run = await fetchrow(
            """INSERT INTO schedule_runs (tenant_id, schedule_id, category, schedule_name, occurrence,
                                          manual, status, started_at)
               VALUES ($1, $2, 'script', $3, $4, $5, $6, CASE WHEN $6 = 'running' THEN NOW() END) RETURNING id""",
            row["tenant_id"], row["id"], row["name"], occ, manual, "queued" if busy else "running")
    except asyncpg.UniqueViolationError:
        raise ValueError("Raspored je upravo pokrenut -- pokusaj ponovo za minut")
    run_id = str(run["id"])
    if busy:
        _waiting.add(sid)
        create_bg_task(_wait_then_start(row, script, server_ids, run_id))
        return {"runId": run_id}
    return await _start(row, script, server_ids, run_id, manual, user)


async def _wait_then_start(row: dict, script: dict, server_ids: list[str], run_id: str):
    try:
        until = datetime.now() + timedelta(minutes=WAIT_MAX_MIN)
        busy = await _patching(server_ids)
        while busy and datetime.now() < until:
            await asyncio.sleep(WAIT_POLL_SEC)
            busy = await _patching(server_ids)
    finally:
        _waiting.discard(str(row["id"]))
    free = [s for s in server_ids if s not in busy]
    if busy:
        note = f"skripta nije pokrenuta — patching je trajao duže od {WAIT_MAX_MIN} min"
        await execute("UPDATE schedule_runs SET status=$2, finished_at=CASE WHEN $2 = 'skipped' THEN NOW() END, summary=$3 WHERE id=$1",
                      run_id, "queued" if free else "skipped",
                      [{"server": n, "result": "skipped", "note": note} for n in sorted(busy.values())])
        from app.services.notify import notify_script_blocked
        create_bg_task(notify_script_blocked(row, sorted(busy.values()), WAIT_MAX_MIN))
        logger.warning(f"Zakazana skripta {row['name']}: {note} ({', '.join(busy.values())})")
        if not free:
            return
    await execute("UPDATE schedule_runs SET status='running', started_at=NOW() WHERE id=$1", run_id)
    try:
        await _start(row, script, free, run_id, False, None, partial=bool(busy))
    except Exception:
        logger.exception(f"Raspored {row['name']} nije pokrenut posle cekanja")


async def _start(row: dict, script: dict, server_ids: list[str], run_id: str, manual: bool, user: dict | None,
                 partial: bool = False) -> dict:
    tenant_id = str(row["tenant_id"])

    if manual and user:
        started_by, started_by_name = user["id"], user.get("username")
        label = f"[Rucno pokrenuto] {script['name']}"
    else:
        creator = await fetchrow("SELECT username FROM users WHERE id=$1", row["created_by"]) if row["created_by"] else None
        started_by = str(row["created_by"]) if row["created_by"] else None
        started_by_name = creator["username"] if creator else None
        label = f"[Zakazano] {script['name']}"

    async def _done(exec_id: str):
        await _on_complete(exec_id, run_id, tenant_id, row["notify_on_failure"], row["notify_always"], partial)

    try:
        exec_id = await executor_run(
            tenant_id=tenant_id, server_ids=server_ids, content=script["content"],
            script_name=label, script_id=str(row["script_id"]),
            started_by=started_by, started_by_username=started_by_name,
            notify=False,               # zakazivanje ima sopstvenu notify logiku (_on_complete)
            on_complete=_done, trigger_source="manual" if manual else "scheduled",
        )
    except Exception as e:
        await execute("UPDATE schedule_runs SET status='failed', finished_at=NOW(), summary=$2 WHERE id=$1",
                      run_id, [{"server": "—", "result": "failed", "note": str(e)[:300]}])
        raise
    await execute("UPDATE schedule_runs SET execution_id=$2 WHERE id=$1", run_id, exec_id)
    await execute("UPDATE schedules SET last_run_at=NOW() WHERE id=$1", row["id"])
    logger.info(f"Zakazana skripta pokrenuta: {row['name']} ({row['id']}) -> execution {exec_id}")
    return {"executionId": exec_id, "runId": run_id}
