# app/services/reports.py -- REPORTS_V1 (29.12.2026): podaci za mesecni izvestaj klijentu (crtanje je u report_pdf.py)
# Izvor je trajna evidencija prekida (OUTAGES_V1). Dostupnost = vreme bez neplaniranog prekida / vreme kad je nadzor radio. Planirani radovi je ne spustaju,
# kao ni prekid veze za koji uptime kaze da je oprema radila (running()).
import math
from datetime import date, datetime, timedelta

from app.config import get_settings
from app.database import fetch, fetchrow

KINDS = ("server", "network_device", "nas", "ups", "service")
SAME = timedelta(minutes=5)            # uredjaji koji padnu u ovom razmaku su jedan incident (nestanak struje, prekid linka)
AGAIN = timedelta(minutes=10)          # isti uredjaj koji ponovo padne ubrzo posle povratka: isti incident
WORK = timedelta(minutes=30)           # planirani radovi jedan za drugim
DISK, POOL = 85, 80                    # popunjenost od koje se predlaze prosirenje
BATTERY_YEARS, DOMAIN_DAYS = 4, 60
MAIN_DISK = ("/", "C:", "C:\\")

L = {
    "sr": {"disk": ("{name}: disk {disk} je popunjen {pct} %.", "Predlažemo proširenje ili čišćenje."),
           "grow": "Pri sadašnjem rastu biće pun za oko {n}. Predlažemo proširenje.",
           "pool": ("{name}: prostor {disk} je popunjen {pct} %.", "Predlažemo proširenje ili čišćenje."),
           "replace": ("{name}: bateriju treba zameniti.", "UPS javlja da je baterija oslabila i da pri nestanku struje možda neće izdržati."),
           "old": ("{name}: baterija je stara {n}.", "Predlažemo zamenu pre nego što oslabi."),
           "domain": ("Domen {name} ističe {on}.", "Potrebno je produžiti registraciju."), "gone": ("Domen {name} je istekao {on}.", "Potrebno je odmah produžiti registraciju."),
           "work": "Planirani radovi", "patch": "Ažuriranje i restart", "more": "{names} i još {n}"},
    "en": {"disk": ("{name}: disk {disk} is {pct}% full.", "We recommend expanding or cleaning it up."),
           "grow": "At the current rate it will be full in about {n}. We recommend expanding it.",
           "pool": ("{name}: storage {disk} is {pct}% full.", "We recommend expanding or cleaning it up."),
           "replace": ("{name}: the battery needs replacing.", "The UPS reports a weak battery that may not hold during a power failure."),
           "old": ("{name}: the battery is {n} old.", "We recommend replacing it before it weakens."),
           "domain": ("Domain {name} expires on {on}.", "The registration needs to be renewed."), "gone": ("Domain {name} expired on {on}.", "The registration needs to be renewed immediately."),
           "work": "Planned work", "patch": "Updates and restart", "more": "{names} and {n} more"},
}


def count(n: int, unit: str, lang: str) -> str:
    """5 meseci, 4 godine. Oblici za 1, 2-4 i ostalo."""
    w = {"sr": {"month": ("mesec", "meseca", "meseci"), "year": ("godinu", "godine", "godina"), "week": ("nedelju", "nedelje", "nedelja")},
         "en": {"month": ("month", "months", "months"), "year": ("year", "years", "years"), "week": ("week", "weeks", "weeks")}}[lang][unit]
    if lang == "en":
        return f"{n} {w[0] if n == 1 else w[1]}"
    return f"{n} {w[0] if n % 10 == 1 and n % 100 != 11 else w[1] if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else w[2]}"


# ── vremenski razmaci: lista (od, do) ──
def merge(xs):
    out = []
    for a, b in sorted(x for x in xs if x[1] > x[0]):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def minus(xs, cut):
    for c, d in cut:
        xs = [p for a, b in xs for p in ((a, min(b, c)), (max(a, d), b)) if p[1] > p[0]]
    return xs


def both(xs, ys):
    return [(max(a, c), min(b, d)) for a, b in xs for c, d in ys if min(b, d) > max(a, c)]


def secs(xs) -> float:
    return sum((b - a).total_seconds() for a, b in xs)


def group(rows: list[dict], near: timedelta, again: timedelta = timedelta(0), chain: bool = False) -> list[dict]:
    """Spaja prekide u dogadjaje. near = razmak pocetaka; chain = racuna se od kraja prethodnog; again = isti uredjaj ponovo."""
    out: list[dict] = []
    for r in sorted(rows, key=lambda r: r["a"]):
        g = next((g for g in reversed(out) if r["a"] - (g["end"] if chain else g["last"]) <= near
                  or (r["resource_id"] in g["ends"] and r["a"] - g["ends"][r["resource_id"]] <= again)), None)
        if not g:
            g = {"rows": [], "end": r["b"], "ends": {}}
            out.append(g)
        g["rows"].append(r)
        g["last"] = r["a"]
        g["end"] = max(g["end"], r["b"])
        g["ends"][r["resource_id"]] = r["b"]
    return out


def running(rows: list[dict]) -> set[int]:
    """OUTAGE_UPTIME_V1: prekidi u kojima je oprema radila, a pukla je samo veza do nje. Ne ulaze ni u dostupnost ni u incidente.
    Presudjuje rucni izbor, pa uptime. Ko ga ne javlja (UPS) ili je posle toga restartovan, deli sudbinu onih koji su nestali i vratili se zajedno s njim."""
    ran = {r["id"]: r["ran"] if r["counts"] is None else not r["counts"] for r in rows}
    sure = [r for r in rows if r["ran"] is not None]
    for r in rows:
        if ran[r["id"]] is None and r["kind"] != "service" and not r["open"]:
            near = [x for x in sure if abs(x["started_at"] - r["started_at"]) <= SAME]
            up = [x for x in near if x["ran"]]
            ran[r["id"]] = len(near) >= 3 and len(up) >= 0.8 * len(near) and r["ended_at"] <= max(x["ended_at"] for x in up) + AGAIN
    return {i for i, v in ran.items() if v}


def bounds(month: date) -> tuple[datetime, datetime]:
    """Mesec po vremenu servera (i letnje racunanje), kao i svi datumi u aplikaciji."""
    nxt = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    return datetime(month.year, month.month, 1).astimezone(), datetime(nxt.year, nxt.month, 1).astimezone()


def before(month: date) -> date:
    return (month - timedelta(days=1)).replace(day=1)


async def since() -> datetime:
    """Od kada evidencija postoji: pri uvodjenju su preneti prekidi iz Logova."""
    r = await fetchrow("SELECT applied_at FROM schema_versions WHERE version=130")
    return (r["applied_at"] - timedelta(days=get_settings().log_retention_days)).astimezone()


async def months(tid: str) -> dict:
    """Meseci za koje ima podataka, noviji prvi. best = poslednji ceo mesec, ili tekuci dok ceo ne postoji."""
    first = max(await since(), (await fetchrow("SELECT created_at FROM tenants WHERE id=$1", tid))["created_at"].astimezone())
    m, out = date.today().replace(day=1), []
    while len(out) < 36 and bounds(m)[1] > first:
        out.append(m)
        m = before(m)
    last = before(out[0])
    return {"months": out, "best": last if last in out and bounds(last)[0] >= first else out[0], "since": first}


async def _devices(tid: str) -> list[dict]:
    """Ono sto je sada pod nadzorom i bar jednom se javilo."""
    q = " UNION ALL ".join(f"SELECT id, '{k}' AS kind, created_at FROM {t} WHERE tenant_id=$1 AND active AND last_seen_at IS NOT NULL{x}" for k, t, x in (
        ("server", "servers", ""), ("network_device", "network_devices", " AND monitored"), ("nas", "nas_devices", ""), ("ups", "ups_devices", ""), ("service", "service_checks", "")))
    return [dict(r) for r in await fetch(q, tid)]


async def core(tid: str, month: date, first: datetime, lang: str) -> dict:
    start, end = bounds(month)
    now = datetime.now().astimezone()
    start, cut = max(start, first), min(end, now)
    span = [(start, cut)]
    gaps = await fetch("SELECT kind, started_at, ended_at FROM monitor_gaps WHERE ended_at > $1 AND started_at < $2", start, cut)
    off = {k: merge([(g["started_at"], g["ended_at"]) for g in gaps if g["kind"] == "app" or (k == "service" and g["kind"] == "internet")]) for k in KINDS}
    rows = [dict(r) for r in await fetch(
        """SELECT id, kind, resource_id, name, location, state, started_at, COALESCE(ended_at, $3) AS ended_at, ended_at IS NULL AS open, planned, planned_until, note, ran, counts
             FROM outages WHERE tenant_id=$1 AND started_at < $3 AND COALESCE(ended_at, $3) > $2 ORDER BY started_at, id""", tid, start, cut)]
    down, work, batt, link = [], [], [], []
    up = running([r for r in rows if r["state"] == "offline"])
    for r in rows:
        a, b = max(r["started_at"], start), min(r["ended_at"], cut)
        until = (r["planned_until"] or b) if r["planned"] else a
        r["open"] = r["open"] and cut == now
        if r["state"] == "battery":
            batt.append({**r, "a": a, "b": b})
            continue
        if r["planned"] and min(b, until) > a:
            work.append({**r, "a": a, "b": min(b, until)})
        if b > max(a, until):
            (link if r["id"] in up else down).append({**r, "a": max(a, until), "b": b})

    devs = await _devices(tid)
    kinds, known_all, bad_all = [], 0.0, 0.0
    inc = group(down, SAME, AGAIN)
    for k in KINDS:
        mine = [d for d in devs if d["kind"] == k]
        known = bad = 0.0
        for d in mine:
            on = minus([(max(start, d["created_at"]), cut)] if d["created_at"] < cut else [], off[k])
            known += secs(on)
            bad += secs(both(merge([(r["a"], r["b"]) for r in down if r["resource_id"] == d["id"]]), on))
        n = sum(any(r["kind"] == k for r in g["rows"]) for g in inc)
        if mine or n:
            kinds.append({"kind": k, "devices": len(mine), "incidents": n, "availability": percent(bad, known)})
        known_all += known
        bad_all += bad

    t = L[lang]

    def what(g):
        names = list(dict.fromkeys(r["name"] for r in g["rows"]))
        locs = {r["location"] for r in g["rows"]}
        text = ", ".join(names) if len(names) <= 3 else t["more"].format(names=", ".join(names[:2]), n=len(names) - 2)
        return {"start": g["rows"][0]["a"], "end": g["end"], "ongoing": any(r["open"] for r in g["rows"]), "seconds": round(secs(merge([(r["a"], r["b"]) for r in g["rows"]]))),
                "what": text, "location": locs.pop() if len(locs) == 1 and len(names) > 1 else None, "devices": len(names),
                "reason": "; ".join(dict.fromkeys(r["note"] for r in g["rows"] if r["note"])), "ids": [r["id"] for r in g["rows"]]}
    incidents, works = [what(g) for g in inc], [what(g) for g in group(work, WORK, chain=True)]
    for w, g in zip(works, group(work, WORK, chain=True)):
        w["reason"] = w["reason"] or t["patch" if any(r["planned_until"] for r in g["rows"]) else "work"]
    power = [secs(merge([(r["a"], r["b"]) for r in g["rows"]])) for g in group(batt, SAME, AGAIN)]
    return {"start": start, "end": cut, "full": end <= now, "late": start > bounds(month)[0], "availability": percent(bad_all, known_all), "devices": len(devs), "kinds": kinds,
            "incidents": incidents, "works": works, "links": [what(g) for g in group(link, SAME, AGAIN)], "seconds": sum(i["seconds"] for i in incidents), "longest": max((i["seconds"] for i in incidents), default=0),
            "workSeconds": sum(w["seconds"] for w in works), "power": {"count": len(power), "longest": round(max(power, default=0))}}


def percent(bad: float, known: float) -> float | None:
    """Zaokruzeno nanize: 100,00 samo kad prekida stvarno nije bilo."""
    return None if known <= 0 else math.floor((1 - bad / known) * 10000 + 1e-7) / 100


async def _patching(tid: str, start: datetime, end: datetime) -> dict:
    rows = await fetch("SELECT server_id, packages, selected FROM patch_runs WHERE tenant_id=$1 AND status='completed' AND completed_at >= $2 AND completed_at < $3", tid, start, end)
    n = sec = 0
    for r in rows:
        pk = [p for p in (r["packages"] or []) if isinstance(p, dict) and (r["selected"] is None or p.get("name") in r["selected"] or p.get("id") in r["selected"])]
        n += len(pk)
        sec += sum(1 for p in pk if p.get("security"))
    total = await fetchrow("SELECT count(*) AS n FROM servers WHERE tenant_id=$1 AND active AND os_type IN ('linux', 'windows')", tid)
    done = len({r["server_id"] for r in rows})
    return {"servers": done, "of": max(total["n"], done), "updates": n, "security": sec}


async def _full_in(sid) -> int | None:
    """Za koliko dana ce glavni disk biti pun, po rastu iz poslednjih 60 dana. None = ne raste ili nema dovoljno merenja."""
    r = await fetchrow("""SELECT regr_slope(v, x) AS k, max(x) - min(x) AS span, regr_r2(v, x) AS fit, (array_agg(v ORDER BY x DESC))[1] AS last FROM (
                              SELECT (date_trunc('day', bucket_start)::date - CURRENT_DATE)::float8 AS x, avg(disk_avg)::float8 AS v FROM metrics_rollup
                               WHERE server_id=$1 AND bucket_start > NOW() - interval '60 days' AND disk_avg IS NOT NULL GROUP BY 1) q""", sid)
    if not r or not r["k"] or r["span"] < 21 or r["k"] <= 0 or (r["fit"] or 0) < 0.6:
        return None
    return round((100 - r["last"]) / r["k"])


async def advice(tid: str, lang: str) -> list[dict]:
    """Predlozi iz sadasnjeg stanja. Korisnik ih pregleda i menja pre pravljenja PDF-a."""
    t, out = L[lang], []
    d = lambda x: x.strftime("%d.%m.%Y")

    def add(key, text=None, **v):
        out.append({"title": t[key][0].format(**v), "text": text or t[key][1]})
    for s in await fetch("""SELECT s.id, s.name, m.disk_percent, m.disks FROM servers s JOIN LATERAL (SELECT disk_percent, disks FROM metrics WHERE server_id=s.id ORDER BY collected_at DESC LIMIT 1) m ON true
                             WHERE s.tenant_id=$1 AND s.active AND s.last_seen_at > NOW() - interval '7 days' ORDER BY s.name""", tid):
        for x in [x for x in (s["disks"] or []) if isinstance(x, dict)]:
            pct = float(x.get("percent") or 0)
            if pct >= DISK:
                days = await _full_in(s["id"]) if x.get("name") in MAIN_DISK else None
                grow = None if days is None or not 0 < days <= 365 else t["grow"].format(n=count(max(1, round(days / 7)), "week", lang) if days < 45 else count(round(days / 30), "month", lang))
                add("disk", grow, name=s["name"], disk=x.get("name") or "", pct=round(pct))
    for p in await fetch("""SELECT n.name, m.pool_name, m.capacity_pct FROM nas_devices n JOIN LATERAL (
                                SELECT DISTINCT ON (pool_name) pool_name, capacity_pct FROM nas_pool_metrics WHERE nas_id=n.id AND collected_at > NOW() - interval '2 days'
                                 ORDER BY pool_name, collected_at DESC) m ON true WHERE n.tenant_id=$1 AND n.active AND m.capacity_pct >= $2 ORDER BY n.name, m.pool_name""", tid, POOL):
        add("pool", name=p["name"], disk=p["pool_name"], pct=round(p["capacity_pct"]))
    for u in await fetch("SELECT name, replace_battery, battery_on FROM ups_devices WHERE tenant_id=$1 AND active ORDER BY name", tid):
        years = int((date.today() - u["battery_on"]).days / 365.25) if u["battery_on"] else 0
        if u["replace_battery"]:
            add("replace", name=u["name"])
        elif years >= BATTERY_YEARS:
            add("old", name=u["name"], n=count(years, "year", lang))
    for x in await fetch("""SELECT name, COALESCE(expires_on, expires_manual) AS on FROM domains WHERE tenant_id=$1 AND active
                               AND COALESCE(expires_on, expires_manual) <= CURRENT_DATE + $2::int ORDER BY 2, 1""", tid, DOMAIN_DAYS):
        add("gone" if x["on"] < date.today() else "domain", name=x["name"], on=d(x["on"]))
    return out


async def monthly(tid: str, month: date | None, lang: str) -> dict | None:
    """Sve za jedan mesec. None = za taj mesec nema podataka."""
    m = await months(tid)
    month = month or m["best"]
    if month not in m["months"]:
        return None
    r = await core(tid, month, m["since"], lang)
    prev = before(month)
    old = await core(tid, prev, m["since"], lang) if bounds(prev)[0] >= m["since"] else None
    return {**r, "month": month, "months": m["months"], "since": m["since"], "patching": await _patching(tid, r["start"], r["end"]),
            "previous": {"month": prev, "availability": old["availability"], "incidents": len(old["incidents"])} if old and old["availability"] is not None else None}
