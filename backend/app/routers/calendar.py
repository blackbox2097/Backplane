# app/routers/calendar.py -- GLOBAL_CAL_V1, PLANNER_V1 (21.12.2026)
# Kalendar svih tenanata kojima korisnik ima pristup (superadmin = svi aktivni): zakazivanja i rucne stavke.
# Zakazivanja se menjaju u routers/schedules.py, a rucne stavke ovde (pravila su u services/planner.py).
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import execute, fetch, fetchrow
from app.services import collisions, planner, reminders   # REMINDERS_V1
from app.services import schedules as core
from app.services.audit import log_event
from app.services.auth import get_current_user
from app.routers.dashboard import _accessible_tenant_ids
from app.routers.schedules import calendar_range, server_names, tenant_jobs, tenant_occurrences

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


@router.get("")
async def calendar(start: datetime, end: datetime, user=Depends(get_current_user)):
    start, end = calendar_range(start, end)
    tids = await _accessible_tenant_ids(user)      # None = superadmin
    rows = await fetch(
        """SELECT id FROM tenants t WHERE active AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))
              AND (EXISTS (SELECT 1 FROM schedules s WHERE s.tenant_id = t.id)
                   OR EXISTS (SELECT 1 FROM schedule_runs r WHERE r.tenant_id = t.id AND r.occurrence >= $2 AND r.occurrence < $3))
            ORDER BY name""", tids, start, end)
    schedules, items, hits = {}, [], {}
    for t in rows:
        tid = str(t["id"])
        d = await tenant_occurrences(tid, start, end)
        schedules.update(d["schedules"])
        hits.update(d["entryHits"])
        items += [{**x, "tenantId": tid} for x in d["items"]]
    zone = core.now_local().tzinfo                 # DOMAINS_V1: istek registracije, ceo dan
    for d in await fetch(
            """SELECT id, tenant_id, name, COALESCE(expires_on, expires_manual) AS day FROM domains
                WHERE active AND tenant_id = ANY($1::uuid[]) AND COALESCE(expires_on, expires_manual) BETWEEN $2 AND $3""",
            [t["id"] for t in await fetch("SELECT id FROM tenants WHERE active AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))", tids)],
            start.astimezone(zone).date(), end.astimezone(zone).date()):
        at = datetime.combine(d["day"], time(), zone)
        items.append({"category": "domain", "domainId": str(d["id"]), "tenantId": str(d["tenant_id"]), "name": d["name"], "allDay": True, "state": "planned",
                      "at": at.isoformat(), "endsAt": datetime.combine(d["day"] + timedelta(days=1), time(), zone).isoformat()})
    mine = await planner.visible(user, tids)
    marks = await planner.dates([i["id"] for i in mine])
    for it in mine:
        for occ, a, b in planner.terms(it, marks, start, end):
            items.append({**planner.out(it, occ, a, b, marks.get((it["id"], occ)), user), "conflicts": hits.get((str(it["id"]), a), [])})
    return {"schedules": schedules, "items": items, "now": core.now_local().isoformat()}


class ItemIn(BaseModel):
    title: str = ""
    notes: str | None = None
    tenantId: str | None = None      # None = licna
    date: date
    time: str | None = None          # "HH:MM"; None = ceo dan
    durationMin: int = 60
    days: int = 1
    recUnit: str | None = None
    recEvery: int = 1
    recUntil: date | None = None
    reminders: list[int] = []        # minuta pre pocetka (reminders.ALLOWED)
    remindUsers: list[str] = []      # uz autora; samo za stavku sa tenantom


def _row(body: ItemIn, need_title: bool = True) -> dict:
    title = (body.title or "").strip()[:200]
    if need_title and not title:
        raise HTTPException(400, "Naziv je obavezan")
    try:
        at = time.fromisoformat(body.time) if body.time else None
    except ValueError:
        raise HTTPException(400, "Neispravno vreme")
    if body.recUnit not in (None, "day", "week", "month", "year"):
        raise HTTPException(400, "Nepoznato ponavljanje")
    if not 2000 <= body.date.year <= 2200:
        raise HTTPException(400, "Neispravan datum")
    if at and not 1 <= body.durationMin <= 1440:
        raise HTTPException(400, "Zadatak sa vremenom moze da traje najvise 24 sata")
    if not at and not 1 <= body.days <= planner.MAX_DAYS:
        raise HTTPException(400, f"Zadatak moze da traje najvise {planner.MAX_DAYS} dana")
    if body.recUnit and not 1 <= body.recEvery <= 99:
        raise HTTPException(400, "Ponavljanje: na svakih 1 do 99")
    if body.recUnit and body.recUntil and body.recUntil < body.date:
        raise HTTPException(400, "Kraj ponavljanja je pre pocetka")
    if any(m not in (reminders.ALLOWED if at else reminders.ALLOWED_DAY) for m in body.reminders):
        raise HTTPException(400, "Nepoznat podsetnik")
    return {"reminders": sorted(set(body.reminders)), "tenant_id": body.tenantId, "title": title, "notes": (body.notes or "").strip()[:5000] or None, "start_date": body.date,
            "start_time": at, "duration_min": body.durationMin if at else 60, "days": 1 if at else body.days,
            "rec_unit": body.recUnit, "rec_every": body.recEvery if body.recUnit else 1, "rec_until": body.recUntil if body.recUnit else None}


async def _check_tenant(tid: str | None, user: dict):
    if not tid:
        return
    tids = await _accessible_tenant_ids(user)
    if tids is not None and tid not in tids:
        raise HTTPException(403, "Nemate pristup ovom tenantu")
    try:
        ok = await fetchrow("SELECT 1 FROM tenants WHERE id=$1 AND active", tid)
    except Exception:
        ok = None
    if not ok:
        raise HTTPException(404, "Tenant nije pronadjen")


async def _remind_users(body: ItemIn, author) -> list[str]:
    """Primaoci uz autora: samo oni koji stavku zaista vide."""
    if not body.tenantId or not body.reminders or not body.remindUsers:
        return []
    known = {str(u["id"]) for u in await _users(body.tenantId)}
    return [u for u in dict.fromkeys(body.remindUsers) if u in known and u != str(author)]


async def _users(tid: str) -> list[dict]:
    return [dict(r) for r in await fetch(
        """SELECT u.id, u.username, u.email FROM users u WHERE u.active AND (u.role = 'superadmin'
              OR EXISTS (SELECT 1 FROM operator_tenants o WHERE o.operator_id = u.id AND o.tenant_id = $1 AND o.perm_view))
            ORDER BY u.username""", tid)]


@router.get("/recipients")
async def remind_recipients(tenantId: str, user=Depends(get_current_user)):
    """Kome podsetnik moze da ide: korisnici koji vide stavke ovog tenanta. Adresa se ne otkriva, samo da li postoji."""
    await _check_tenant(tenantId, user)
    return [{"id": str(u["id"]), "username": u["username"], "hasEmail": bool(u["email"])} for u in await _users(tenantId)]


@router.get("/alerts")
async def alerts(user=Depends(get_current_user)):
    """Zvonce: jedan red po terminu (najskoriji podsetnik). Zavrsen termin se ne racuna kao neprocitan."""
    tids = await _accessible_tenant_ids(user)
    rows = await fetch(
        """SELECT DISTINCT ON (a.item_id, a.occ) a.id, a.item_id, a.occ, a.starts_at, a.created_at, a.read_at, i.title, i.start_time, t.name AS tenant,
                  t.color, d.done_at IS NOT NULL AS done
             FROM calendar_alerts a JOIN calendar_items i ON i.id = a.item_id LEFT JOIN tenants t ON t.id = i.tenant_id
             LEFT JOIN calendar_item_dates d ON d.item_id = a.item_id AND d.occ = a.occ
            WHERE a.user_id = $1 AND NOT COALESCE(d.skipped, false)
              AND (i.tenant_id IS NULL AND i.created_by = $1 OR t.active AND ($2::uuid[] IS NULL OR i.tenant_id = ANY($2::uuid[])))
            ORDER BY a.item_id, a.occ, a.minutes""", user["id"], tids)
    out = sorted(({"id": str(r["id"]), "itemId": str(r["item_id"]), "occ": r["occ"].isoformat(), "title": r["title"], "at": r["starts_at"].isoformat(),
                   "allDay": r["start_time"] is None, "createdAt": r["created_at"].isoformat(), "tenant": r["tenant"], "color": r["color"],
                   "done": r["done"], "unread": r["read_at"] is None and not r["done"]} for r in rows), key=lambda x: x["createdAt"], reverse=True)
    return {"unread": sum(x["unread"] for x in out), "items": out[:30]}


class ReadIn(BaseModel):
    id: str | None = None            # None = sve


@router.post("/alerts/read")
async def alerts_read(body: ReadIn, user=Depends(get_current_user)):
    await execute("""UPDATE calendar_alerts a SET read_at=NOW() WHERE a.user_id=$1 AND a.read_at IS NULL AND ($2::uuid IS NULL OR EXISTS (
                         SELECT 1 FROM calendar_alerts x WHERE x.id=$2 AND x.user_id=$1 AND x.item_id=a.item_id AND x.occ=a.occ))""", user["id"], body.id)
    return {"ok": True}


async def _get(iid: str, user: dict, edit: bool = False) -> dict:
    """Stavka koju korisnik vidi; tudju licnu ne otkrivamo ni superadminu."""
    it = next((i for i in await planner.visible(user, await _accessible_tenant_ids(user)) if str(i["id"]) == iid), None)
    if not it:
        raise HTTPException(404, "Zadatak nije pronadjen")
    if edit and not planner.can_edit(it, user):
        raise HTTPException(403, "Zadatak menja onaj ko ga je napravio ili superadmin")
    return it


async def _log(action: str, it: dict, user: dict, req: Request, **extra):
    if it["tenant_id"]:          # licne stavke ne idu u logove
        await log_event(f"calendar.{action}", user_id=user["id"], username=user.get("username"), tenant_id=str(it["tenant_id"]),
                        ip_address=req.client.host if req.client else None, resource_type="calendar_item", resource_id=str(it.get("id") or ""),
                        details={"name": it["title"], **extra})


async def _insert(row: dict, user: dict, author=None, author_name=None) -> str:
    cols = list(row) + ["created_by", "created_by_name"]
    r = await fetchrow(f"INSERT INTO calendar_items ({', '.join(cols)}) VALUES ({', '.join(f'${i + 1}' for i in range(len(cols)))}) RETURNING id",
                       *row.values(), author or user["id"], author_name or user.get("username"))
    return str(r["id"])


async def _mark(iid: str, occ: date, **vals):
    cols = list(vals)
    await execute(f"""INSERT INTO calendar_item_dates (item_id, occ, {', '.join(cols)}) VALUES ($1, $2, {', '.join(f'${i + 3}' for i in range(len(cols)))})
                      ON CONFLICT (item_id, occ) DO UPDATE SET {', '.join(f'{c}=EXCLUDED.{c}' for c in cols)}""", iid, occ, *vals.values())


def _has(it: dict, occ: date):
    if not planner.occurrences(it, occ, occ):
        raise HTTPException(404, "Taj termin vise ne postoji -- osvezi stranicu")


@router.post("/items", status_code=201)
async def create_item(body: ItemIn, req: Request, user=Depends(get_current_user)):
    row = _row(body)
    await _check_tenant(body.tenantId, user)
    row["remind_users"] = await _remind_users(body, user["id"])
    iid = await _insert(row, user)
    await _log("item_create", {**row, "id": iid}, user, req)
    return {"id": iid}


@router.put("/items/{iid}")
async def update_item(iid: str, body: ItemIn, req: Request, occ: date, scope: str = "all", user=Depends(get_current_user)):
    """occ = termin koji je korisnik otvorio. scope 'one': taj termin postaje posebna stavka; 'all': menja se cela stavka,
    a pomeraj datuma se primenjuje na sve termine."""
    it = await _get(iid, user, edit=True)
    row = _row(body)
    _has(it, occ)
    await _check_tenant(body.tenantId, user)
    if body.tenantId is None and str(it["created_by"]) != str(user["id"]):
        raise HTTPException(400, "Tudji zadatak ne moze da postane lican")
    row["remind_users"] = await _remind_users(body, it["created_by"])
    if scope == "one" and it["rec_unit"]:
        row.update(rec_unit=None, rec_every=1, rec_until=None)
        old = await fetchrow("SELECT done_at, done_by_name FROM calendar_item_dates WHERE item_id=$1 AND occ=$2", iid, occ)
        new = await _insert(row, user, it["created_by"], it["created_by_name"])
        if old and old["done_at"]:
            await _mark(new, row["start_date"], done_at=old["done_at"], done_by_name=old["done_by_name"])
        await _mark(iid, occ, skipped=True)
        await _log("item_update", {**row, "id": new}, user, req)
        return {"id": new}
    shift = (row["start_date"] - occ).days
    if it["rec_unit"] and not row["rec_unit"]:
        shift = 0                    # ponavljanje je ukinuto: ostaje samo termin koji je otvoren
    else:
        row["start_date"] = it["start_date"] + timedelta(days=shift)
    if row["rec_until"] and row["rec_until"] < row["start_date"]:
        raise HTTPException(400, "Kraj ponavljanja je pre pocetka")
    cols = list(row)
    await execute(f"UPDATE calendar_items SET {', '.join(f'{c}=${i + 2}' for i, c in enumerate(cols))} WHERE id=$1", iid, *row.values())
    if shift:        # jednim izrazom bi se susedni datumi sudarili na kljucu
        old = await fetch("DELETE FROM calendar_item_dates WHERE item_id=$1 RETURNING *", iid)
        for r in old:
            await _mark(iid, r["occ"] + timedelta(days=shift), skipped=r["skipped"], done_at=r["done_at"], done_by_name=r["done_by_name"])
    await _log("item_update", {**row, "id": iid}, user, req)
    return {"id": iid}


@router.delete("/items/{iid}")
async def delete_item(iid: str, req: Request, occ: date, scope: str = "all", user=Depends(get_current_user)):
    it = await _get(iid, user, edit=True)
    if scope == "one" and it["rec_unit"]:
        _has(it, occ)
        await _mark(iid, occ, skipped=True)
        await _log("item_delete", it, user, req, date=occ.isoformat())
    else:
        await execute("DELETE FROM calendar_items WHERE id=$1", iid)
        await _log("item_delete", it, user, req)
    return {"ok": True}


class DoneIn(BaseModel):
    occ: date
    done: bool = True


@router.post("/items/{iid}/done")
async def item_done(iid: str, body: DoneIn, req: Request, user=Depends(get_current_user)):
    it = await _get(iid, user)
    _has(it, body.occ)
    await _mark(iid, body.occ, done_at=core.now_local() if body.done else None, done_by_name=user.get("username") if body.done else None)
    await _log("item_done" if body.done else "item_undone", it, user, req, date=body.occ.isoformat())
    return {"ok": True}


@router.post("/items/collisions")
async def item_collisions(body: ItemIn, user=Depends(get_current_user)):
    """Sa kojim skriptama i instaliranjem bi se stavka iz forme poklopila (prvih 35 dana od njenog pocetka)."""
    row = _row(body, need_title=False)
    if not row["tenant_id"] or not row["start_time"]:
        return []
    await _check_tenant(body.tenantId, user)
    start = max(core.now_local(), planner.span(row, row["start_date"])[0] - timedelta(days=1))
    end = start + timedelta(days=35)
    me = collisions.entry({**row, "id": "nov"}, planner.terms({**row, "id": None}, {}, start, end))
    _, jobs = await tenant_jobs(body.tenantId, start, end)
    found = collisions.find([me] + list(jobs.values()))
    return collisions.public([c for (sid, _), cs in found.items() if sid == me["id"] for c in cs], await server_names(body.tenantId))
