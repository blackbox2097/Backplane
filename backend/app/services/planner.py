# app/services/planner.py -- PLANNER_V1 (21.12.2026)
# Zadaci u kalendaru (calendar_items; u kodu "item" i "entry", u interfejsu "Zadatak"): ponavljanje, prava i termini u opsegu. Aplikacija ih ne izvrsava, to je plan za ljude.
# Stavku sa tenantom vide svi sa pristupom tom tenantu, a licnu (bez tenanta) samo autor, ni superadmin.
# Menja je autor ili superadmin; "zavrseno" oznacava svako ko je vidi.
import calendar as _cal
from datetime import date, datetime, timedelta

from app.database import fetch
from app.services import schedules as core

MAX_DAYS = 60


def occurrences(it: dict, first: date, last: date) -> list[date]:
    """Prvi dani termina u [first, last]. Mesecno i godisnje: dan koji u mesecu ne postoji = poslednji dan tog meseca."""
    s, unit, every = it["start_date"], it["rec_unit"], max(it["rec_every"] or 1, 1)
    if it["rec_until"]:
        last = min(last, it["rec_until"])
    if not unit:
        return [s] if first <= s <= last else []
    out = []
    if unit in ("day", "week"):
        step = every * (7 if unit == "week" else 1)
        d = s + timedelta(days=max(0, -(-(first - s).days // step)) * step)
        while d <= last:
            out.append(d)
            d += timedelta(days=step)
        return out
    step = every * (12 if unit == "year" else 1)
    n = max(0, ((first.year - s.year) * 12 + first.month - s.month) // step - 1)
    while True:
        y, m = divmod(s.year * 12 + s.month - 1 + n * step, 12)
        if y > 9998:
            return out
        d = date(y, m + 1, min(s.day, _cal.monthrange(y, m + 1)[1]))
        if d > last:
            return out
        if d >= first:
            out.append(d)
        n += 1


def span(it: dict, occ: date) -> tuple[datetime, datetime]:
    tz = core.tz()
    if it["start_time"] is None:
        return datetime(occ.year, occ.month, occ.day, tzinfo=tz), datetime.combine(occ + timedelta(days=it["days"]), datetime.min.time(), tz)
    at = datetime.combine(occ, it["start_time"], tz)
    return at, at + timedelta(minutes=it["duration_min"])


async def visible(user: dict, tids: list[str] | None) -> list[dict]:
    """tids None = superadmin (svi aktivni tenanti)."""
    return [dict(r) for r in await fetch(
        """SELECT i.* FROM calendar_items i LEFT JOIN tenants t ON t.id = i.tenant_id
            WHERE (i.tenant_id IS NULL AND i.created_by = $1)
               OR (t.active AND ($2::uuid[] IS NULL OR i.tenant_id = ANY($2::uuid[])))""", user["id"], tids)]


def can_edit(it: dict, user: dict) -> bool:
    return str(it["created_by"]) == str(user["id"]) or (it["tenant_id"] is not None and user["role"] == "superadmin")


async def dates(ids: list) -> dict:
    return {(r["item_id"], r["occ"]): r for r in await fetch(
        "SELECT * FROM calendar_item_dates WHERE item_id = ANY($1::uuid[])", ids)}


def terms(it: dict, marks: dict, start: datetime, end: datetime) -> list[tuple[date, datetime, datetime]]:
    """Termini koji dodiruju [start, end), bez preskocenih."""
    tz = core.tz()
    first = start.astimezone(tz).date() - timedelta(days=MAX_DAYS if it["start_time"] is None else 1)
    out = []
    for occ in occurrences(it, first, end.astimezone(tz).date()):
        m = marks.get((it["id"], occ))
        if m and m["skipped"]:
            continue
        a, b = span(it, occ)
        if a < end and b > start:
            out.append((occ, a, b))
    return out


def due(it: dict, marks: dict) -> list[tuple[date, datetime, datetime, bool]]:
    """DASH_V3: sta od zadatka jos ceka -- [(dan, pocetak, kraj, propusten)]. Najvise dva: poslednji prosli termin ako
    nije zavrsen, i prvi naredni (ili onaj u toku) koji nije zavrsen. Raniji propusteni termini se ne nizu."""
    now, s = core.now_local(), it["start_date"]
    if it["rec_unit"]:
        # dovoljno za vise uzastopnih preskocenih ili unapred zavrsenih termina
        days = {"day": 1, "week": 7, "month": 31, "year": 366}[it["rec_unit"]] * max(it["rec_every"] or 1, 1) * 6 + MAX_DAYS
        today = now.date()
        first = max(s, today - timedelta(days=min(days, (today - date.min).days)))
        last = today + timedelta(days=min(days, (date.max - today).days - 1))
    else:
        first = last = s
    past, following = None, None
    for occ in occurrences(it, first, last):
        m = marks.get((it["id"], occ))
        done = m is not None and (m["skipped"] or m["done_at"] is not None)      # obrisan termin vise ne ceka nikoga
        a, b = span(it, occ)
        if b < now:
            past = None if done else (occ, a, b, True)
        elif not done:
            following = (occ, a, b, False)
            break
    return [x for x in (past, following) if x]


def out(it: dict, occ: date, a: datetime, b: datetime, mark, user: dict) -> dict:
    done = mark is not None and mark["done_at"] is not None
    return {"itemId": str(it["id"]), "occ": occ.isoformat(), "category": "entry", "tenantId": str(it["tenant_id"]) if it["tenant_id"] else None,
            "name": it["title"], "notes": it["notes"], "at": a.isoformat(), "endsAt": b.isoformat(), "allDay": it["start_time"] is None,
            "state": "done" if done else "overdue" if b < core.now_local() else "planned",
            "doneBy": mark["done_by_name"] if done else None, "doneAt": mark["done_at"].isoformat() if done else None,
            "author": it["created_by_name"], "authorId": str(it["created_by"]) if it["created_by"] else None, "canEdit": can_edit(it, user),
            "item": {"title": it["title"], "notes": it["notes"], "tenantId": str(it["tenant_id"]) if it["tenant_id"] else None,
                     "date": occ.isoformat(), "time": it["start_time"].strftime("%H:%M") if it["start_time"] else None,
                     "durationMin": it["duration_min"], "days": it["days"], "reminders": it["reminders"], "remindUsers": [str(x) for x in it["remind_users"]],
                     "recUnit": it["rec_unit"], "recEvery": it["rec_every"],
                     "recUntil": it["rec_until"].isoformat() if it["rec_until"] else None}}
