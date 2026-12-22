# app/services/reminders.py -- REMINDERS_V1 (21.12.2026)
# Podsetnici za rucne stavke kalendara: jednom u minutu trazi podsetnike kojima je stiglo vreme, upisuje ih u calendar_alerts
# (zvonce u aplikaciji) i salje mejl. Ide autoru i korisnicima iz remind_users, ali samo onima koji stavku i dalje vide.
# - zavrsen ili preskocen termin nema podsetnik
# - podsetnik cije je vreme proslo pre nego sto je stavka sacuvana se ne salje (npr. "dan ranije" za stavku koja je za sat)
# - ako aplikacija nije radila: zakasneli podsetnik stize dok termin ne pocne, a najvise sat vremena posle toga
# - vise zakasnelih za isti termin = jedan podsetnik
import logging
from datetime import datetime, time, timedelta
from html import escape

from app.database import execute, fetch
from app.services import planner
from app.services import schedules as core
from app.services.bgtasks import create_bg_task
from app.version import APP_NAME

logger = logging.getLogger(__name__)

ALLOWED = (0, 10, 30, 60, 120, 1440, 2880, 10080)
ALLOWED_DAY = (0, 1440, 2880, 10080)          # stavka za ceo dan
DAY_HOUR = 8
LATE_MIN = 60
KEEP_DAYS = 30


def base(it: dict, occ, start: datetime) -> datetime:
    return datetime.combine(occ, time(DAY_HOUR), core.tz()) if it["start_time"] is None else start


async def recipients(tenant_id: str | None, author, extra: list) -> list[dict]:
    """Aktivni korisnici koji stavku vide: licnu samo autor, a ostale superadmin i operateri sa pristupom tenantu."""
    ids = [author] if tenant_id is None else [author, *extra]
    return [dict(r) for r in await fetch(
        """SELECT u.id, u.username, u.email, u.language FROM users u
            WHERE u.active AND u.id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR u.role = 'superadmin'
                  OR EXISTS (SELECT 1 FROM operator_tenants o WHERE o.operator_id = u.id AND o.tenant_id = $2 AND o.perm_view))""",
        [i for i in ids if i], tenant_id)]


async def tick():
    now = core.now_local()
    items = [dict(r) for r in await fetch(
        """SELECT i.*, t.name AS tenant_name FROM calendar_items i LEFT JOIN tenants t ON t.id = i.tenant_id
            WHERE i.reminders <> '{}' AND (i.tenant_id IS NULL OR t.active)""")]
    if not items:
        return
    marks = await planner.dates([i["id"] for i in items])
    for it in items:
        try:
            await _item(it, marks, now)
        except Exception:
            logger.exception(f"Podsetnik za stavku {it['id']}")


async def _item(it: dict, marks: dict, now: datetime):
    late = timedelta(minutes=LATE_MIN)
    ahead = timedelta(minutes=max(it["reminders"]), days=1)
    for occ, start, end in planner.terms(it, marks, now - late, now + ahead):
        m = marks.get((it["id"], occ))
        b = base(it, occ, start)
        if (m and m["done_at"]) or b + late < now:
            continue
        due = [x for x in it["reminders"] if it["updated_at"] <= b - timedelta(minutes=x) + timedelta(seconds=59) and b - timedelta(minutes=x) <= now]
        if not due:
            continue
        for u in await recipients(it["tenant_id"], it["created_by"], it["remind_users"]):
            new = [r["minutes"] for r in await fetch(
                """INSERT INTO calendar_alerts (item_id, user_id, occ, minutes, starts_at)
                   SELECT $1, $2, $3, x, $5 FROM unnest($4::int[]) x ON CONFLICT DO NOTHING RETURNING minutes""",
                it["id"], u["id"], occ, due, start)]
            if not new:
                continue
            # zakasneli zajedno: vazi samo najskoriji, a ostali se upisuju kao procitani (da se ne posalju kasnije)
            await execute("""UPDATE calendar_alerts SET read_at=NOW() WHERE item_id=$1 AND user_id=$2 AND occ=$3 AND read_at IS NULL
                               AND minutes > $4""", it["id"], u["id"], occ, min(due))
            if min(due) not in new:
                continue
            if u["email"]:
                create_bg_task(_mail(it, u, occ, start, end))
            logger.info(f"Podsetnik: {it['id']} ({occ}) -> {u['username']}")


async def _mail(it: dict, u: dict, occ, start: datetime, end: datetime):
    from app.services.notify import send_email
    en = u["language"] != "sr"
    tz = core.tz()
    d = lambda x: f"{x:%d.%m.%Y}"   # noqa: E731
    if it["start_time"] is None:
        last = occ + timedelta(days=it["days"] - 1)
        when = d(occ) + (f" – {d(last)}" if last != occ else "")
    else:
        a, b = start.astimezone(tz), end.astimezone(tz)
        when = f"{d(a)} {a:%H:%M}–{b:%H:%M}"
    who = it["tenant_name"] or ("Only me" if en else "Samo za mene")
    notes = f'<p style="font-size:14px;color:#555;white-space:pre-wrap;">{escape(it["notes"])}</p>' if it["notes"] else ""
    foot = f"{APP_NAME} — reminder from the calendar" if en else f"{APP_NAME} — podsetnik iz kalendara"
    title = it["title"].replace("\r", " ").replace("\n", " ")
    await send_email([u["email"]], f"[{APP_NAME}] {'Reminder' if en else 'Podsetnik'}: {title} — {when}", f"""
    <div style="font-family:-apple-system,sans-serif;max-width:600px;">
      <h2 style="color:#374151;">{escape(it['title'])}</h2>
      <p style="font-size:15px;"><strong>{when}</strong><br><span style="color:#555;">{escape(who)}</span></p>
      {notes}
      <p style="color:#888;font-size:12px;margin-top:20px;">{foot}</p>
    </div>""")


async def cleanup():
    await execute(f"DELETE FROM calendar_alerts WHERE starts_at < NOW() - INTERVAL '{KEEP_DAYS} days'")


def start():
    from app.services.monitor import scheduler
    scheduler.add_job(tick, "interval", minutes=1, id="calendar_reminders", max_instances=1, coalesce=True)
    scheduler.add_job(cleanup, "interval", hours=24, id="calendar_alerts_cleanup", max_instances=1, coalesce=True)
