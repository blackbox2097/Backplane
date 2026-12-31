# app/services/teamviewer.py -- TV_REPORT_V1 (31.12.2026): TeamViewer konekcije za izvestaj klijentu
# Konekcije se preuzimaju na sat i cuvaju kod nas, pa izvestaj ne zavisi od toga koliko ih dugo cuva TeamViewer. Iz TeamViewer-a se samo cita.
# Sta ulazi u izvestaj bira se po tenantu (report_tv): korisnici i grupe. Konekcije bez grupe se ne racunaju.
import asyncio
import logging
import re
import unicodedata
from datetime import datetime, timedelta, timezone

import httpx

from app.config import get_settings
from app.database import execute, fetch, fetchrow, get_pool
from app.services.crypto import decrypt

logger = logging.getLogger(__name__)
EVERY = 60                             # minuta izmedju preuzimanja
BACK = timedelta(days=2)               # ponovo se cita malo unazad: konekcija se upise ili zavrsi tek posle prethodnog citanja
OPEN = timedelta(days=30)              # toliko dugo se ceka kraj konekcije koja ga jos nema
KEEP = "3 years"
PAGES = 500                            # po 1000 konekcija; samo da petlja ne moze da bude beskonacna
_lock = asyncio.Lock()


class TVError(Exception):
    pass


async def _page(client: httpx.AsyncClient, q: dict) -> dict:
    try:
        r = await client.get(get_settings().teamviewer_api + "reports/connections", params=q)
    except httpx.TimeoutException:
        raise TVError("TeamViewer nije odgovorio na vreme")
    except httpx.HTTPError as e:
        raise TVError(f"Konekcija sa TeamViewer-om neuspesna: {type(e).__name__}")
    if r.status_code == 401:
        raise TVError("TeamViewer je odbio token")
    if r.status_code == 403:
        raise TVError("Token nema pravo da cita konekcije")
    if r.status_code != 200:
        raise TVError(f"TeamViewer je vratio gresku {r.status_code}")
    try:
        d = r.json()
    except ValueError:
        d = None
    if not isinstance(d, dict):
        raise TVError("TeamViewer je vratio neocekivan odgovor")
    return d


def _client(token: str) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=60, headers={"Authorization": f"Bearer {token}"})


def _z(d: datetime) -> str:
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _time(v) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _list(v) -> list[str]:
    return [str(x) for x in (v if isinstance(v, list) else [v]) if x]


def _groups(r: dict) -> list[dict]:
    """Stara grupa i managed grupe su u TeamViewer-u razlicita polja. Kljuc je id, jer naziv moze da se promeni."""
    out = []
    if r.get("groupid") or r.get("groupname"):
        out.append({"key": f"old:{r.get('groupid') or r['groupname']}", "name": r.get("groupname") or r["groupid"], "managed": False})
    ids, names = _list(r.get("managedGroupIds")), _list(r.get("managedGroupNames"))
    for i in range(max(len(ids), len(names))):
        k, n = ids[i] if i < len(ids) else None, names[i] if i < len(names) else None
        out.append({"key": f"managed:{k or n}", "name": n or k, "managed": True})
    return out


async def check(token: str):
    now = datetime.now(timezone.utc)
    async with _client(token) as c:
        await _page(c, {"from_date": _z(now - timedelta(days=1)), "to_date": _z(now)})


async def _save(rows: list[dict]):
    vals = []
    for r in rows:
        a = _time(r.get("start_date"))
        if not r.get("id") or not a:
            continue
        gs = _groups(r)
        vals.append((str(r["id"]), str(r.get("userid") or r.get("username") or ""), r.get("username") or "", str(r.get("deviceid") or ""), r.get("devicename") or "", [g["key"] for g in gs], gs, a, _time(r.get("end_date"))))
    if vals:
        async with (await get_pool()).acquire() as c:
            # sto je vec poznato ne brise se praznim odgovorom: API ponekad izostavi naziv ili grupu
            await c.executemany(
                """INSERT INTO tv_connections (id, user_id, user_name, device_id, device_name, group_keys, groups, started_at, ended_at) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
                   ON CONFLICT (id) DO UPDATE SET user_name=COALESCE(NULLIF(EXCLUDED.user_name, ''), tv_connections.user_name), device_name=COALESCE(NULLIF(EXCLUDED.device_name, ''), tv_connections.device_name),
                       group_keys=CASE WHEN EXCLUDED.group_keys = '{}' THEN tv_connections.group_keys ELSE EXCLUDED.group_keys END,
                       groups=CASE WHEN EXCLUDED.group_keys = '{}' THEN tv_connections.groups ELSE EXCLUDED.groups END,
                       ended_at=COALESCE(EXCLUDED.ended_at, tv_connections.ended_at)""", vals)


async def read() -> str | None:
    """Preuzima nove konekcije. Vraca gresku ili None."""
    async with _lock:
        s = await fetchrow("SELECT tv_token_enc, tv_read_to FROM report_settings WHERE id=1")
        if not s or not s["tv_token_enc"]:
            return None
        now = datetime.now(timezone.utc)
        if s["tv_read_to"]:
            start = s["tv_read_to"] - BACK
            o = await fetchrow("SELECT min(started_at) AS a FROM tv_connections WHERE ended_at IS NULL AND started_at > $1", now - OPEN)
            if o["a"]:
                start = min(start, o["a"] - timedelta(minutes=1))
        else:                                              # prvi put: od pocetka prosle godine, ili koliko TeamViewer ima
            start = datetime(now.year - 1, 1, 1, tzinfo=timezone.utc)
        err = None
        try:
            try:
                token = decrypt(s["tv_token_enc"])
            except Exception:
                raise TVError("Sacuvani token ne moze da se desifruje, unesi ga ponovo")
            q, last = {"from_date": _z(start), "to_date": _z(now)}, None
            async with _client(token) as c:
                for _ in range(PAGES):
                    d = await _page(c, q)
                    await _save(d.get("records") or [])
                    nxt = d.get("next_offset")
                    if not d.get("records_remaining") or not nxt or nxt == last:
                        break
                    q["offset_id"] = last = nxt
            await execute("UPDATE report_settings SET tv_read_to=$1 WHERE id=1", now)
            await execute(f"DELETE FROM tv_connections WHERE started_at < NOW() - interval '{KEEP}'")
        except TVError as e:
            err = str(e)
            logger.warning(f"TeamViewer: {err}")
        except Exception:
            err = "Preuzimanje iz TeamViewer-a nije uspelo"
            logger.exception("TeamViewer: preuzimanje nije uspelo")
        await execute("UPDATE report_settings SET tv_error=$1 WHERE id=1", err)
        return err


def reading() -> bool:
    return _lock.locked()


async def status() -> dict:
    r = await fetchrow("""SELECT tv_token_enc IS NOT NULL AS "hasToken", tv_read_to AS "readAt", tv_error AS error, (SELECT min(started_at) FROM tv_connections) AS since FROM report_settings WHERE id=1""")
    return {**(dict(r) if r else {"hasToken": False, "readAt": None, "error": None, "since": None}), "reading": reading()}


def norm(s: str) -> str:
    """Karin Komerc MD = Karin komerc md d.o.o."""
    s = unicodedata.normalize("NFKD", s.replace("đ", "dj").replace("Đ", "dj")).encode("ascii", "ignore").decode().lower().replace(".", "")
    return " ".join(w for w in re.split(r"[^a-z0-9]+", s) if w and w not in ("doo", "ad"))


def same(group: str, tenant: str) -> bool:
    a, b = norm(group), norm(tenant)
    return bool(a and b) and (a == b or min(len(a), len(b)) >= 4 and (f"{a} ".startswith(f"{b} ") or f"{b} ".startswith(f"{a} ")))


async def choices(tid: str, tenant: str) -> dict:
    """Sta moze da se izabere za tenanta. Dok nista nije sacuvano, predlazu se grupe po nazivu i korisnici izabrani kod drugog tenanta (nasi ljudi su svuda isti)."""
    users = await fetch("SELECT user_id AS id, (array_agg(user_name ORDER BY started_at DESC))[1] AS name, count(*)::int AS n FROM tv_connections WHERE user_id <> '' GROUP BY 1 ORDER BY 3 DESC")
    groups = await fetch("""SELECT g->>'key' AS key, (array_agg(g->>'name' ORDER BY started_at DESC))[1] AS name, bool_or((g->>'managed')::boolean) AS managed, count(*)::int AS n
                              FROM tv_connections, jsonb_array_elements(groups) g GROUP BY 1 ORDER BY 2""")
    rows = await fetch("SELECT r.tenant_id, r.users, r.groups, t.name FROM report_tv r JOIN tenants t ON t.id=r.tenant_id ORDER BY r.updated_at DESC")
    mine = next((r for r in rows if str(r["tenant_id"]) == str(tid)), None)
    rest = [r for r in rows if r is not mine]
    return {"saved": bool(mine), "users": [dict(u) for u in users],
            "groups": [{**dict(g), "also": [r["name"] for r in rest if g["key"] in r["groups"]]} for g in groups],
            "chosen": {"users": mine["users"], "groups": mine["groups"]} if mine else {"users": rest[0]["users"] if rest else [], "groups": [g["key"] for g in groups if same(g["name"], tenant)]}}


async def support(tid: str, a: datetime, b: datetime) -> dict | None:
    """Konekcije tenanta koje su pocele u [a, b). None = za tenanta nije podeseno ili je iskljuceno. Svaka se broji jednom, i kad je racunar u vise izabranih grupa."""
    s = await fetchrow("SELECT users, groups FROM report_tv WHERE tenant_id=$1 AND enabled", tid)
    if not s or not s["users"] or not s["groups"]:
        return None
    rows = await fetch("""SELECT device_name AS device, user_name AS "user", started_at AS start, ended_at AS stop FROM tv_connections
                           WHERE started_at >= $1 AND started_at < $2 AND user_id = ANY($3) AND group_keys && $4 ORDER BY started_at, id""", a, b, s["users"], s["groups"])
    out, by = [], {}
    for r in rows:
        sec = max(0, round((r["stop"] - r["start"]).total_seconds())) if r["stop"] else None          # None: jos traje, ili TeamViewer nije zabelezio kraj
        out.append({"device": r["device"], "user": r["user"], "start": r["start"], "seconds": sec})
        m = by.setdefault(r["start"].astimezone().date().replace(day=1), {"count": 0, "seconds": 0})
        m["count"] += 1
        m["seconds"] += sec or 0
    return {"count": len(out), "seconds": sum(x["seconds"] or 0 for x in out), "open": sum(x["seconds"] is None for x in out), "list": out, "byMonth": [{"month": m, **v} for m, v in by.items()]}


def start():
    from app.services.monitor import scheduler
    scheduler.add_job(read, "interval", minutes=EVERY, id="teamviewer_read", max_instances=1, coalesce=True, next_run_time=datetime.now(timezone.utc) + timedelta(seconds=90))
