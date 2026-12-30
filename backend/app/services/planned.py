# app/services/planned.py -- PLANNED_PROOF_V1 (30.12.2026): da li je prekid bio planiran i do kada, za mesecni izvestaj
# Planirano je samo ono sto se vidi iz podataka: azuriranje ili restart tog servera, zakazana skripta koja ga restartuje, ili zadatak u Kalendaru tog tenanta.
# Rucna odluka u Prekidima ima prednost. Bez dokaza prekid nije planiran.
import re
from datetime import datetime, timedelta

from app.database import fetch
from app.services import planner

EARLY = timedelta(minutes=5)            # prekid se belezi od poslednje uspesne provere, dakle malo pre stvarnog pada
CAL_EARLY = timedelta(minutes=15)       # radovi krenu malo pre zakazanog
AFTER_PATCH, AFTER_BOOT, AFTER_SCRIPT = timedelta(minutes=10), timedelta(minutes=5), timedelta(minutes=15)
MARK = timedelta(minutes=30)            # pad iz Logova sa oznakom patchinga, a bez zapisa o azuriranju: najvise toliko
RESTARTS = re.compile(r"\b(reboot|shutdown|restart-computer|init 6)\b", re.I)


async def load(tid: str, start: datetime, end: datetime) -> dict:
    """Sve sto moze da objasni prekide u [start, end)."""
    a, b = start - timedelta(days=1), end
    servers: dict = {}

    def add(sid, x, y):
        servers.setdefault(sid, []).append((x - EARLY, y))
    for r in await fetch("""SELECT server_id, started_at, completed_at, reboot_started_at, reboot_done_at FROM patch_runs WHERE tenant_id=$1
                               AND (started_at BETWEEN $2 AND $3 OR reboot_started_at BETWEEN $2 AND $3)""", tid, a, b):
        if r["started_at"]:
            add(r["server_id"], r["started_at"], r["completed_at"] + AFTER_PATCH if r["completed_at"] else end)
        if r["reboot_started_at"]:
            add(r["server_id"], r["reboot_started_at"], r["reboot_done_at"] + AFTER_BOOT if r["reboot_done_at"] else end)
    for r in await fetch("""SELECT s.server_ids, c.content, r.started_at, r.finished_at FROM schedule_runs r JOIN schedules s ON s.id=r.schedule_id JOIN scripts c ON c.id=s.script_id
                             WHERE r.tenant_id=$1 AND r.category='script' AND r.started_at BETWEEN $2 AND $3""", tid, a, b):
        if RESTARTS.search(r["content"]):
            for sid in r["server_ids"]:
                add(sid, r["started_at"], (r["finished_at"] or r["started_at"]) + AFTER_SCRIPT)
    services = {r["id"]: r["server_ids"] for r in await fetch("SELECT id, server_ids FROM service_checks WHERE tenant_id=$1", tid)}
    items = [dict(r) for r in await fetch("SELECT * FROM calendar_items WHERE tenant_id=$1", tid)]
    marks = await planner.dates([i["id"] for i in items]) if items else {}
    tasks = [(i, x, y) for i in items for _, x, y in planner.terms(i, marks, a, b)]
    return {"servers": servers, "services": services, "tasks": tasks}


def _about(it: dict, r: dict) -> bool:
    """Zadatak za ceo dan bi pokrio svaki pad tog dana, pa vazi samo kad pominje uredjaj ili lokaciju."""
    text = f"{it['title']} {it['notes'] or ''}".lower()
    return any(re.search(rf"(?<!\w){re.escape(w.strip().lower())}(?!\w)", text) for w in (r["name"], r["location"]) if w and len(w.strip()) >= 3)


def check(r: dict, known: dict) -> dict | None:
    """r = red iz outages. Vraca {until, by, title} ili None. by: manual | patch | calendar."""
    at = r["started_at"]
    if r["planned_by"] == "manual":
        return {"until": r["ended_at"], "by": "manual", "title": None} if r["planned"] else None
    sids = [r["resource_id"]] if r["kind"] == "server" else known["services"].get(r["resource_id"], []) if r["kind"] == "service" else []
    out = None
    ends = [y for s in sids for x, y in known["servers"].get(s, []) if x <= at <= y]
    while ends:                                     # azuriranje pa restart: nastavljaju se jedno na drugo
        last = max(ends)
        ends = [y for s in sids for x, y in known["servers"].get(s, []) if x <= last < y]
        out = {"until": last, "by": "patch", "title": None}
    if not out and r["planned"]:                    # pao je dok je Backplane azurirao ili restartovao server (npr. restart iz Automatizacije)
        out = {"until": r["planned_until"] or at + MARK, "by": "patch", "title": None}
    task = max(((y, i["title"]) for i, x, y in known["tasks"] if x - CAL_EARLY <= at < y and (i["start_time"] is not None or _about(i, r))), default=None)
    if task and (not out or task[0] > out["until"]):
        out = {"until": task[0], "by": out["by"] if out else "calendar", "title": task[1]}
    return out
