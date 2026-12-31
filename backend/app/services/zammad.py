# app/services/zammad.py -- ZM_REPORT_V1 (31.12.2026): Zammad tiketi za izvestaj klijentu
# Preuzimaju se na sat i cuvaju kod nas, kao i TeamViewer konekcije. Iz Zammad-a se samo cita. Klijent = organizacija; koje ulaze bira se po tenantu (report_zm).
# Imena korisnika se ne cuvaju, jer u izvestaj ne idu.
import asyncio
import logging
from datetime import date, datetime, timedelta, timezone

import httpx

from app.database import execute, fetch, fetchrow, get_pool
from app.services.crypto import decrypt
from app.services.teamviewer import same

logger = logging.getLogger(__name__)
EVERY = 60                             # minuta izmedju preuzimanja
BACK = timedelta(days=2)               # pretraga u Zammad-u kasni za izmenom, pa se cita i malo unazad
KEEP = "3 years"
PAGE = 100
CLOSED, GONE = "closed", ("merged", "removed")         # spojen tiket se ne broji: isti problem je vec u drugom
_lock = asyncio.Lock()


class ZMError(Exception):
    pass


def _client(url: str, token: str) -> httpx.AsyncClient:
    return httpx.AsyncClient(base_url=f"{url}/api/v1/", timeout=60, headers={"Authorization": f"Token token={token}"})


async def _get(client: httpx.AsyncClient, path: str, **q):
    try:
        r = await client.get(path, params=q)
    except httpx.TimeoutException:
        raise ZMError("Zammad nije odgovorio na vreme")
    except (httpx.HTTPError, httpx.InvalidURL) as e:
        raise ZMError(f"Konekcija sa Zammad-om neuspesna: {type(e).__name__}")
    if r.status_code == 401:
        raise ZMError("Zammad je odbio token")
    if r.status_code == 403:
        raise ZMError("Token nema pravo da cita tikete")
    if r.status_code != 200:
        raise ZMError(f"Zammad je vratio gresku {r.status_code}")
    try:
        return r.json()
    except ValueError:
        raise ZMError("Zammad je vratio neocekivan odgovor")


async def _search(client, a: date, b: date | None) -> list[dict]:
    """Tiketi menjani od a do b (oba dana ukljucena). Kad straniceanje ne donosi nove, a strana je puna, period se deli."""
    found: dict = {}
    for page in range(1, 1000):
        d = await _get(client, "tickets/search", query=f"updated_at:[{a} TO {b or '*'}]", expand="true", limit=PAGE, per_page=PAGE, page=page)
        if not isinstance(d, list):
            raise ZMError("Zammad je vratio neocekivan odgovor")
        new = [r for r in d if r.get("id") not in found]
        found.update({r["id"]: r for r in new if r.get("id")})
        if len(d) < PAGE:
            return list(found.values())
        if not new:
            break
    end = b or date.today() + timedelta(days=1)
    if a >= end:
        raise ZMError("Zammad ne vraca sve tikete")
    mid = a + (end - a) // 2
    return await _search(client, a, mid) + await _search(client, mid + timedelta(days=1), b)


async def check(url: str, token: str):
    async with _client(url, token) as c:
        await _search(c, date.today(), None)


def _time(v) -> datetime | None:
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00")) if v else None
    except ValueError:
        return None
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


async def _kinds(client) -> dict:
    """Stanja mogu da se preimenuju, pa se gleda njihova vrsta. Bez prava na taj spisak ostaju nazivi."""
    try:
        d = await _get(client, "ticket_states", expand="true")
        return {s["id"]: str(s.get("state_type") or s.get("name") or "").lower() for s in d if isinstance(s, dict) and "id" in s}
    except (ZMError, TypeError):
        return {}


async def _save(rows: list[dict], kinds: dict):
    vals = []
    for r in rows:
        a = _time(r.get("created_at"))
        if not a:
            continue
        kind = kinds.get(r.get("state_id")) or str(r.get("state") or "").lower()
        # zatvoren pa ponovo otvoren: vazi poslednje zatvaranje, da se ne broji dvaput
        done = _time(r.get("last_close_at")) or _time(r.get("close_at")) or _time(r.get("updated_at")) if kind == CLOSED else None
        vals.append((int(r["id"]), str(r.get("number") or r["id"]), " ".join(str(r.get("title") or "").split())[:500], str(r["organization_id"]) if r.get("organization_id") else None, r.get("organization") or "", kind, a, done))
    if vals:
        async with (await get_pool()).acquire() as c:
            await c.executemany("""INSERT INTO zm_tickets (id, number, title, org_id, org_name, state, opened_at, closed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                                   ON CONFLICT (id) DO UPDATE SET number=EXCLUDED.number, title=EXCLUDED.title, org_id=EXCLUDED.org_id, org_name=EXCLUDED.org_name, state=EXCLUDED.state, opened_at=EXCLUDED.opened_at, closed_at=EXCLUDED.closed_at""", vals)


async def read() -> str | None:
    """Preuzima nove i izmenjene tikete. Vraca gresku ili None."""
    async with _lock:
        s = await fetchrow("SELECT zm_url, zm_token_enc, zm_read_to FROM report_settings WHERE id=1")
        if not s or not s["zm_token_enc"] or not s["zm_url"]:
            return None
        now, err = datetime.now(timezone.utc), None
        try:
            try:
                token = decrypt(s["zm_token_enc"])
            except Exception:
                raise ZMError("Sacuvani token ne moze da se desifruje, unesi ga ponovo")
            async with _client(s["zm_url"], token) as c:
                kinds = await _kinds(c)
                if s["zm_read_to"]:
                    await _save(await _search(c, (s["zm_read_to"] - BACK).date(), None), kinds)
                else:                                      # prvi put: od pocetka prosle godine, mesec po mesec
                    a = date(now.year - 1, 1, 1)
                    while a <= now.date():
                        nxt = (a.replace(day=28) + timedelta(days=4)).replace(day=1)
                        await _save(await _search(c, a, nxt if nxt <= now.date() else None), kinds)
                        a = nxt
                try:                                       # i organizacije koje jos nemaju tiket mogu da se izaberu
                    d = await _get(c, "organizations", page=1, per_page=1000)
                    orgs = [{"id": str(o["id"]), "name": o.get("name") or ""} for o in d if isinstance(o, dict) and o.get("id") and o.get("active", True)]
                    await execute("UPDATE report_settings SET zm_orgs=$1::jsonb WHERE id=1", orgs)
                except (ZMError, TypeError):
                    pass
            await execute("UPDATE report_settings SET zm_read_to=$1 WHERE id=1", now)
            await execute(f"DELETE FROM zm_tickets WHERE COALESCE(closed_at, NOW()) < NOW() - interval '{KEEP}'")
        except ZMError as e:
            err = str(e)
            logger.warning(f"Zammad: {err}")
        except Exception:
            err = "Preuzimanje iz Zammad-a nije uspelo"
            logger.exception("Zammad: preuzimanje nije uspelo")
        await execute("UPDATE report_settings SET zm_error=$1 WHERE id=1", err)
        return err


def reading() -> bool:
    return _lock.locked()


async def status() -> dict:
    r = await fetchrow("""SELECT zm_token_enc IS NOT NULL AS "hasToken", zm_url AS url, zm_read_to AS "readAt", zm_error AS error, (SELECT min(opened_at) FROM zm_tickets) AS since FROM report_settings WHERE id=1""")
    return {**(dict(r) if r else {"hasToken": False, "url": None, "readAt": None, "error": None, "since": None}), "reading": reading()}


async def choices(tid: str, tenant: str) -> dict:
    """Organizacije za izbor. Dok nista nije sacuvano, predlazu se one koje se zovu kao tenant."""
    s = await fetchrow("SELECT zm_orgs FROM report_settings WHERE id=1")
    orgs = {o["id"]: {"key": o["id"], "name": o["name"], "n": 0} for o in (s["zm_orgs"] if s else None) or []}
    for o in await fetch("SELECT org_id AS id, (array_agg(org_name ORDER BY opened_at DESC))[1] AS name, count(*)::int AS n FROM zm_tickets WHERE org_id IS NOT NULL GROUP BY 1"):
        orgs[o["id"]] = {"key": o["id"], "name": orgs.get(o["id"], {}).get("name") or o["name"], "n": o["n"]}
    rows = await fetch("SELECT r.tenant_id, r.orgs, t.name FROM report_zm r JOIN tenants t ON t.id=r.tenant_id")
    mine = next((r for r in rows if str(r["tenant_id"]) == str(tid)), None)
    found = sorted(orgs.values(), key=lambda o: o["name"].lower())
    return {"saved": bool(mine), "groups": [{**o, "also": [r["name"] for r in rows if r is not mine and o["key"] in r["orgs"]]} for o in found],
            "chosen": {"groups": mine["orgs"] if mine else [o["key"] for o in found if same(o["name"], tenant)]}}


async def tickets(tid: str, a: datetime, b: datetime) -> dict | None:
    """Tiketi primljeni ili reseni u [a, b). None = za tenanta nije podeseno ili je iskljuceno. Izbacen tiket (hidden) ne ulazi ni u brojeve ni u spisak."""
    s = await fetchrow("SELECT orgs FROM report_zm WHERE tenant_id=$1 AND enabled", tid)
    if not s or not s["orgs"]:
        return None
    rows = await fetch("""SELECT id, number, title, state, opened_at AS opened, closed_at AS closed, hidden FROM zm_tickets
                           WHERE org_id = ANY($1) AND state <> ALL($4) AND (opened_at >= $2 AND opened_at < $3 OR closed_at >= $2 AND closed_at < $3) ORDER BY opened_at, id""", s["orgs"], a, b, list(GONE))
    by: dict = {}
    for r in rows:
        if not r["hidden"]:
            for k, d in (("received", r["opened"]), ("resolved", r["closed"])):
                if d and a <= d < b:
                    by.setdefault(d.astimezone().date().replace(day=1), {"received": 0, "resolved": 0})[k] += 1
    return {"received": sum(m["received"] for m in by.values()), "resolved": sum(m["resolved"] for m in by.values()), "list": [dict(r) for r in rows], "byMonth": [{"month": m, **v} for m, v in sorted(by.items())]}


async def hide(tid: str, ticket: int, hidden: bool):
    return await fetchrow("UPDATE zm_tickets SET hidden=$3 WHERE id=$2 AND org_id = ANY((SELECT orgs FROM report_zm WHERE tenant_id=$1)::text[]) RETURNING number", tid, ticket, hidden)


def start():
    from app.services.monitor import scheduler
    scheduler.add_job(read, "interval", minutes=EVERY, id="zammad_read", max_instances=1, coalesce=True, next_run_time=datetime.now(timezone.utc) + timedelta(seconds=120))
