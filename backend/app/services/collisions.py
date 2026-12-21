# app/services/collisions.py -- COLLISIONS_V1 (21.12.2026)
# Jedino mesto koje racuna kolizije zakazanih poslova na istom serveru. Koriste ga kalendar (routers/calendar.py) i
# forma za zakazivanje (POST /schedules/collisions). Samo upozorava; sta se u radu desava pise uz vrstu:
#   script_script  dve skripte rade istovremeno
#   script_patch   patching koji instalira i skripta: ko krene prvi radi, drugi ceka (skripta najvise 30 min)
#   starve         skripta se pokrece toliko cesto da primena azuriranja nikad ne dodje na red (SCRIPT_LOOKAHEAD_MIN)
#   patch_patch    dva patchinga: idu jedan za drugim, pa je ovo samo napomena (u kalendaru nema crvenog okvira)
#   entry          rucna stavka (services/planner.py) i skripta ili instaliranje u istom tenantu -- samo napomena
# Nije kolizija: "Samo provera" i skripta (provera nista ne menja).
# Trajanje se procenjuje iz poslednjih izvrsavanja, jer se unapred ne zna.
from datetime import datetime, timedelta

from app.database import fetch
from app.services import schedules as core
from app.services.patch_schedule import NO_NEW_APPLY_MIN, SCRIPT_LOOKAHEAD_MIN

FREQUENT = 12            # vise pokretanja dnevno = cest raspored: ne prijavljuje se za svako poklapanje, samo "starve"
SCRIPT_GUESS_MIN = 10    # skripta bez istorije
PATCH_GUESS_MIN = 60     # patching bez istorije (najvise koliko mu je trajanje)
CHECK_GUESS_MIN = 10     # "Samo provera" bez istorije
PATCH_MIN = 30           # provera bez azuriranja prodje brzo, pa istorija ume da potceni pravu primenu


async def durations(tid: str) -> dict[str, float]:
    """Najduze od poslednjih 10 izvrsavanja, u minutima, po rasporedu."""
    rows = await fetch(
        """SELECT schedule_id, max(extract(epoch FROM finished_at - started_at)) / 60 AS m FROM (
               SELECT schedule_id, started_at, finished_at,
                      row_number() OVER (PARTITION BY schedule_id ORDER BY occurrence DESC) AS rn
                 FROM schedule_runs WHERE tenant_id=$1 AND schedule_id IS NOT NULL AND status IN ('done', 'failed')
                      AND started_at IS NOT NULL AND finished_at IS NOT NULL) x
            WHERE rn <= 10 GROUP BY schedule_id""", tid)
    return {str(r["schedule_id"]): float(r["m"]) for r in rows}


def job(sid: str, name: str, category: str, servers: list, times: list[datetime], action: str | None = None,
        window_min: int = 0, history_min: float | None = None) -> dict:
    """Opis rasporeda za find(). times = svi termini u opsegu, bez sazimanja."""
    if category == "patch" and action == "check_only":
        est = max(history_min, 1) if history_min is not None else CHECK_GUESS_MIN
    elif category == "patch":
        est = min(window_min, max(history_min, PATCH_MIN) if history_min is not None else PATCH_GUESS_MIN)
    else:
        est = max(history_min, 1) if history_min is not None else SCRIPT_GUESS_MIN
    per_day: dict = {}
    for t in times:
        d = t.astimezone(core.tz()).date()
        per_day[d] = per_day.get(d, 0) + 1
    return {"id": sid, "name": name, "category": category, "servers": set(servers), "times": times,
            "installs": category == "patch" and action != "check_only", "window": window_min,
            "est": timedelta(minutes=est), "frequent": max(per_day.values(), default=0) > FREQUENT}


def entry(it: dict, terms: list[tuple]) -> dict:
    """Rucna stavka sa vremenom (ceo dan se ne poredi). Nema servere: tice se celog tenanta."""
    return {"id": f"entry:{it['id']}", "name": it["title"], "category": "entry", "servers": None, "times": [t[1] for t in terms],
            "installs": False, "window": 0, "est": timedelta(minutes=it["duration_min"]), "frequent": False}


def _pair(a: dict, b: dict) -> tuple[str, set] | None:
    if a["servers"] is None or b["servers"] is None:
        j = b if a["servers"] is None else a
        plain = j["servers"] is not None and not j["frequent"] and (j["installs"] or j["category"] == "script")
        return ("entry", j["servers"]) if plain and j["servers"] else None
    common = a["servers"] & b["servers"]
    if not common or a["frequent"] or b["frequent"]:
        return None
    if a["category"] == "script" and b["category"] == "script":
        return "script_script", common
    if a["category"] == b["category"]:
        return "patch_patch", common
    if a["category"] != b["category"] and (a["installs"] or b["installs"]):
        return "script_patch", common
    return None


def _starves(at: datetime, window_min: int, times: list[datetime]) -> bool:
    """Da li je do poslednjeg trenutka za primenu uvek neka skripta zakazana u narednih 30 min."""
    look = timedelta(minutes=SCRIPT_LOOKAHEAD_MIN)
    reach, last_start = at, at + timedelta(minutes=window_min - NO_NEW_APPLY_MIN)
    for t in times:                       # times su poredjani
        if t < at:
            continue
        if t - reach > look:
            return False
        reach = t
        if reach >= last_start:
            return True
    return False


def find(jobs: list[dict]) -> dict[tuple[str, datetime], list[dict]]:
    """(raspored, termin) -> [{id, name, category, kind, at, servers}]; upisuje se na obe strane."""
    out: dict = {}

    def add(a, ta, b, tb, kind, servers):
        for x, tx, y, ty in ((a, ta, b, tb), (b, tb, a, ta)):
            out.setdefault((x["id"], tx), []).append(
                {"id": y["id"], "name": y["name"], "category": y["category"], "kind": kind, "at": ty, "servers": servers})

    pairs = {}
    for i, a in enumerate(jobs):
        for b in jobs[i + 1:]:
            p = _pair(a, b)
            if p:
                pairs[(a["id"], b["id"])] = pairs[(b["id"], a["id"])] = p
    involved = {k[0] for k in pairs}
    events = sorted(((t, t + j["est"], j) for j in jobs if j["id"] in involved for t in j["times"]), key=lambda e: e[0])
    active: list = []
    for t, end, j in events:
        active = [e for e in active if e[1] > t]
        for t2, _, k in active:
            p = pairs.get((j["id"], k["id"]))
            if p:
                add(j, t, k, t2, *p)
        active.append((t, end, j))

    for p in (x for x in jobs if x["installs"]):
        for s in (x for x in jobs if x["category"] == "script" and x["frequent"] and x["servers"] & p["servers"]):
            for t in p["times"]:
                if _starves(t, p["window"], s["times"]):
                    first = next((x for x in s["times"] if x >= t), t)
                    add(p, t, s, first, "starve", p["servers"] & s["servers"])
    return out


def public(items: list[dict], names: dict) -> list[dict]:
    """Za API: nazivi servera umesto id-jeva; vise poklapanja sa istim rasporedom = jedna stavka sa brojem."""
    by: dict = {}
    for c in sorted(items, key=lambda c: c["at"]):
        k = (c["id"], c["kind"])
        if k in by:
            by[k]["count"] += 1
        else:
            by[k] = {"name": c["name"], "category": c["category"], "kind": c["kind"], "at": c["at"].isoformat(), "count": 1,
                     "servers": sorted(names.get(s, "?") for s in c["servers"])}
    return list(by.values())
