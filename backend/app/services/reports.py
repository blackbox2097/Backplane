# app/services/reports.py -- REPORTS_V1 (29.12.2026): podaci za mesecni izvestaj klijentu (crtanje je u report_pdf.py)
# Sta je planirano odlucuje planned.py. Izvor je trajna evidencija prekida (OUTAGES_V1). Dostupnost = vreme bez neplaniranog prekida / vreme kad je nadzor radio. Planirani radovi je ne spustaju,
# kao ni prekid veze za koji uptime kaze da je oprema radila (running()).
import math
from datetime import date, datetime, timedelta

from app.config import get_settings
from app.database import fetch, fetchrow
from app.services import planned, teamviewer, zammad

KINDS = ("server", "network_device", "nas", "ups", "service")
SAME = timedelta(minutes=5)            # uredjaji koji padnu u ovom razmaku su jedan incident (nestanak struje, prekid linka)
AGAIN = timedelta(minutes=10)          # isti uredjaj koji ponovo padne ubrzo posle povratka: isti incident
WEEKS = "2w"                            # REPORT_2W_V1: umesto meseca, poslednje dve nedelje do trenutka zahteva
TWO = timedelta(days=14)
CALM = timedelta(hours=12)             # REPORT_MERGE_V1: ista lokacija i isti razlog, sa manjom pauzom: jedan red za klijenta
WORK = timedelta(minutes=30)           # planirani radovi jedan za drugim
DISK, POOL = 85, 80                    # popunjenost od koje se predlaze prosirenje
BATTERY_YEARS, DOMAIN_DAYS = 4, 60
LONG, VERY_LONG, MANY = 900, 8 * 3600, 5   # znacajan prekid: duzi od 15 min na serveru, NAS-u ili servisu, ili na 5 uredjaja, ili bilo koji od 8 h
POWER = timedelta(minutes=10)          # UPS na bateriji i pad opreme u ovom razmaku: nestanak struje
MAIN_DISK = ("/", "C:", "C:\\")

L = {
    "sr": {"disk": ("{name}: disk {disk} je popunjen {pct} %.", "Predlažemo proširenje ili čišćenje."),
           "grow": "Pri sadašnjem rastu biće pun za oko {n}. Predlažemo proširenje.",
           "pool": ("{name}: prostor {disk} je popunjen {pct} %.", "Predlažemo proširenje ili čišćenje."),
           "replace": ("{name}: bateriju treba zameniti.", "UPS javlja da je baterija oslabila i da pri nestanku struje možda neće izdržati."),
           "old": ("{name}: baterija je stara {n}.", "Predlažemo zamenu pre nego što oslabi."),
           "domain": ("Domen {name} ističe {on}.", "Potrebno je produžiti registraciju."), "gone": ("Domen {name} je istekao {on}.", "Potrebno je odmah produžiti registraciju."),
           "work": "Planirani radovi", "patch": "Ažuriranje i restart", "more": "{names} i još {n}",
           "power": "Nestanak struje", "nopower": "Oprema je bila bez napajanja", "off1": "Uređaj je bio isključen ili restartovan", "off": "Uređaji su bili isključeni ili restartovani",
           "away1": "Uređaj nije bio dostupan", "away": "Uređaji nisu bili dostupni", "svc1": "Servis nije bio dostupan", "svc": "Servisi nisu bili dostupni"},
    "en": {"disk": ("{name}: disk {disk} is {pct}% full.", "We recommend expanding or cleaning it up."),
           "grow": "At the current rate it will be full in about {n}. We recommend expanding it.",
           "pool": ("{name}: storage {disk} is {pct}% full.", "We recommend expanding or cleaning it up."),
           "replace": ("{name}: the battery needs replacing.", "The UPS reports a weak battery that may not hold during a power failure."),
           "old": ("{name}: the battery is {n} old.", "We recommend replacing it before it weakens."),
           "domain": ("Domain {name} expires on {on}.", "The registration needs to be renewed."), "gone": ("Domain {name} expired on {on}.", "The registration needs to be renewed immediately."),
           "work": "Planned work", "patch": "Updates and restart", "more": "{names} and {n} more",
           "power": "Power failure", "nopower": "The equipment had no power", "off1": "The device was off or restarted", "off": "The devices were off or restarted",
           "away1": "The device was not available", "away": "The devices were not available", "svc1": "The service was not available", "svc": "The services were not available"},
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


def join(gs: list[dict]) -> list[dict]:
    """REPORT_JOIN_V1: ista lokacija, jedan pao dok je drugi jos bio nedostupan, a vratili su se zajedno (do 10 min): isti dogadjaj i kad nisu pali zajedno."""
    def place(g):
        locs = {" ".join((r["location"] or "").lower().split()) for r in g["rows"]}
        return locs.pop() if len(locs) == 1 else ""
    back = lambda g: max(r["ended_at"] for r in g["rows"])
    out: list[dict] = []
    for g in gs:
        a, loc = g["rows"][0]["a"], place(g)
        old = None if not loc or any(r["open"] for r in g["rows"]) else next((
            x for x in out if place(x) == loc and not any(r["open"] for r in x["rows"]) and a < back(x) and abs(back(x) - back(g)) <= AGAIN), None)
        if old:
            old["rows"] = sorted(old["rows"] + g["rows"], key=lambda r: r["a"])
            old["end"] = max(old["end"], g["end"])
        else:
            out.append(g)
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


def blind(rows: list[dict], total: int) -> list[dict]:
    """BLIND_V1: nadzor nije radio. Odjednom nestane bar 80 % uredjaja (najmanje 5), a po uptime-u je od proverenih (bar 3) 80 % radilo sve vreme.
    Tada se ne zna ni za ostale: uredjaj koji se usput pokrenuo mogao je da stoji i samo minut. Vraca {rows, end}; end = kad se vecina vratila."""
    out = []
    for g in group(rows, SAME):
        gone = _by_device({"rows": [r for r in g["rows"] if r["kind"] != "service"]})
        sure = [r["ran"] for k in gone.values() for r in k[:1] if r["ran"] is not None]
        if len(gone) >= 5 and len(gone) >= 0.8 * total and len(sure) >= 3 and sum(sure) >= 0.8 * len(sure):
            back = sorted(k[0]["ended_at"] for k in gone.values())
            out.append({"rows": g["rows"], "end": back[math.ceil(0.8 * len(back)) - 1]})
    return out


def places(rows: list[dict]) -> list[str]:
    """Lokacije iz prekida, prvo one sa najvise uredjaja. "Uprava server soba" je deo lokacije "Uprava"."""
    by: dict = {}
    for r in {r["resource_id"]: r for r in rows}.values():
        if loc := " ".join((r["location"] or "").split()):
            by[loc] = by.get(loc, 0) + 1
    keep: dict = {}
    for loc in sorted(by, key=len):
        root = next((k for k in keep if f"{loc.lower()} ".startswith(f"{k.lower()} ")), loc)
        keep[root] = keep.get(root, 0) + by[loc]
    return sorted(keep, key=lambda k: -keep[k])


def notes(rows: list[dict]) -> str:
    """Upisani razlozi, bez ponavljanja: razlog koji je deo duzeg se izostavlja."""
    all_ = list(dict.fromkeys(r["note"] for r in rows if r["note"]))
    return "; ".join(n for n in all_ if not any(n != m and n.lower() in m.lower() for m in all_))


def _by_device(g: dict) -> dict:
    out: dict = {}
    for r in g["rows"]:
        out.setdefault(r["resource_id"], []).append(r)
    return out


def major(g: dict) -> dict | None:
    """REPORT_EVENTS_V1: znacajan prekid ide klijentu po imenu, ostali samo kao broj. Vraca prekid samo sa uredjajima kojih nije bilo duze od 15 min
    (ko je usput nestao na minut-dva ne sme da izgleda kao da je stajao sve vreme), ili None kad nije znacajan."""
    long = {i: s for i, k in _by_device(g).items() if (s := secs(merge([(r["a"], r["b"]) for r in k]))) > LONG}
    rows = [r for r in g["rows"] if r["resource_id"] in long]
    if len(long) < MANY and not any(r["kind"] in ("server", "nas", "service") or long[r["resource_id"]] >= VERY_LONG for r in rows):
        return None
    return {"rows": rows, "end": max(r["b"] for r in rows)}


def describe(g: dict, batt: list[dict], lang: str) -> str:
    """Opis kad korisnik nije upisao razlog: samo ono sto se vidi iz podataka, bez nagadjanja. Presudjuje lokacija sa najvise uredjaja u prekidu."""
    t, place = L[lang], lambda r: " ".join((r["location"] or "").lower().split())
    same = lambda x, y: bool(x and y) and (f"{x} ".startswith(f"{y} ") or f"{y} ".startswith(f"{x} "))      # "Uprava server soba" je u "Uprava"
    gone = lambda rows: secs(merge([(r["a"], r["b"]) for r in rows]))
    # ugasen = bar pola vremena se zna da je bio ugasen; kratak restart posle duzeg nepoznatog prekida ne objasnjava ceo prekid
    devs = [k[0] | {"off": 2 * gone([r for r in k if r["ran"] is False]) >= gone(k) > 0, "long": gone(k) > LONG} for k in _by_device(g).values()]
    by: dict = {}
    for d in devs:
        by.setdefault(place(d), []).append(d)
    if len(by) == 2 and "" in by:                      # serveri nemaju lokaciju: pripadaju jedinoj koja se zna
        loc = next(x for x in by if x)
        by = {loc: by[loc] + by[""]}
    loc, here = max(by.items(), key=lambda x: len(x[1]))
    most = 2 * len(here) > len(devs)
    # lokacija ima UPS koji je bas tada radio na bateriji
    if loc and most and any(d["kind"] != "service" for d in here) and any(same(place(b), loc) and b["a"] <= d["a"] + POWER and b["b"] >= d["a"] - POWER for b in batt for d in here):
        return t["power"]
    fell = sorted(d["a"] for d in here if d["off"] and d["long"])
    if loc and most and any(y - x <= SAME for x, y in zip(fell, fell[2:])):         # bar tri ugasena u isto vreme
        return t["nopower"]
    one = len(devs) == 1
    if all(d["kind"] == "service" for d in devs):
        return t["svc1" if one else "svc"]
    return t[("off" if 2 * sum(d["off"] for d in devs) > len(devs) else "away") + ("1" if one else "")]


def bounds(month: date) -> tuple[datetime, datetime]:
    """Mesec po vremenu servera (i letnje racunanje), kao i svi datumi u aplikaciji."""
    nxt = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    return datetime(month.year, month.month, 1).astimezone(), datetime(nxt.year, nxt.month, 1).astimezone()


def _split(a: datetime, b: datetime) -> list[tuple[datetime, datetime]]:
    out = []
    while a < b:
        n = datetime.combine(a.astimezone().date() + timedelta(days=1), datetime.min.time()).astimezone()
        out.append((a, min(n, b)))
        a = n
    return out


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


def year_bounds(y: int) -> tuple[datetime, datetime]:
    return datetime(y, 1, 1).astimezone(), datetime(y + 1, 1, 1).astimezone()


def _by_month(days, daily, incidents) -> list[dict]:
    """REPORT_YEAR_V1: isti racun kao za dane, sabran po mesecima."""
    out: dict = {}
    for (a, _), x in zip(days, daily):
        m = out.setdefault(a.date().replace(day=1), [0.0, 0.0, 0])
        m[0] += x[0]
        m[1] += x[1]
    for i in incidents:
        if i["major"]:
            out[i["start"].astimezone().date().replace(day=1)][2] += 1
    return [{"month": m, "availability": percent(bad, known), "majors": n} for m, (bad, known, n) in out.items()]


async def modules(tid: str) -> dict:
    """REPORT_MODULE_V1: spoljni izvori u izvestaju tenanta. None = nije podeseno, inace da li je ukljuceno."""
    return dict(await fetchrow("SELECT (SELECT enabled FROM report_tv WHERE tenant_id=$1) AS teamviewer, (SELECT enabled FROM report_zm WHERE tenant_id=$1) AS zammad", tid))


async def interventions(tid: str, a: date, b: date) -> list[dict]:
    """REPORT_WORK_V1: upisane intervencije od a do b, ukljucujuci i b."""
    return [dict(r) for r in await fetch("SELECT id, day, remote, text FROM report_interventions WHERE tenant_id=$1 AND day BETWEEN $2 AND $3 ORDER BY day, id", tid, a, b)]


async def _devices(tid: str) -> list[dict]:
    """Ono sto je sada pod nadzorom i bar jednom se javilo."""
    q = " UNION ALL ".join(f"SELECT id, '{k}' AS kind, created_at FROM {t} WHERE tenant_id=$1 AND active AND last_seen_at IS NOT NULL{x}" for k, t, x in (
        ("server", "servers", ""), ("network_device", "network_devices", " AND monitored"), ("nas", "nas_devices", ""), ("ups", "ups_devices", ""), ("service", "service_checks", "")))
    return [dict(r) for r in await fetch(q, tid)]


async def core(tid: str, want: datetime, end: datetime, first: datetime, lang: str) -> dict:
    """Period [want, end); first = od kada podaci postoje."""
    now = datetime.now().astimezone()
    start, cut = max(want, first), min(end, now)
    span = [(start, cut)]
    gaps = await fetch("SELECT kind, started_at, ended_at FROM monitor_gaps WHERE ended_at > $1 AND started_at < $2", start, cut)
    off = {k: merge([(g["started_at"], g["ended_at"]) for g in gaps if g["kind"] == "app" or (k == "service" and g["kind"] == "internet")]) for k in KINDS}
    rows = [dict(r) for r in await fetch(
        """SELECT o.id, o.kind, o.resource_id, o.name, COALESCE(o.location, u.location) AS location, o.state, o.started_at, COALESCE(o.ended_at, $3) AS ended_at, o.ended_at IS NULL AS open, o.booted_at, o.planned, o.planned_until, o.planned_by, o.note, o.ran, o.counts
             FROM outages o LEFT JOIN ups_devices u ON o.kind = 'ups' AND u.id = o.resource_id     -- kratak prekid iz dnevnika UPS-a nema lokaciju
            WHERE o.tenant_id=$1 AND o.started_at < $3 AND COALESCE(o.ended_at, $3) > $2 ORDER BY o.started_at, o.id""", tid, start, cut)]
    down, work, batt, link, told = [], [], [], [], []
    devs = await _devices(tid)
    # a i b su ovde ceo prekid, zbog group(); posle se seku na period
    dark = blind([{**r, "a": r["started_at"], "b": r["ended_at"]} for r in rows if r["state"] == "offline"], sum(d["kind"] != "service" for d in devs))
    where = {r["id"]: ev for ev in dark for r in ev["rows"]}
    for ev in dark:
        ev["rows"] = []
    up = running([r for r in rows if r["state"] == "offline"])
    known = await planned.load(tid, start, cut)
    for r in rows:
        # OUTAGE_BOOT_V1: ugasen uredjaj ne radi do pokretanja, a ne do povratka veze. Rucno ukljucen prekid racuna se ceo.
        till = min(r["booted_at"], r["ended_at"]) if r["ran"] is False and r["counts"] is None and r["booted_at"] else r["ended_at"]
        a, b = max(r["started_at"], start), min(till, cut)
        r["open"] = r["open"] and now - cut < timedelta(minutes=1)
        if r["state"] == "battery":
            batt.append({**r, "a": a, "b": b})
            continue
        # PLANNED_PROOF_V1: planirano je samo uz dokaz. Pukla veza ka serveru koji je radio nije posledica azuriranja.
        p = planned.check(r, known)
        if p and p["by"] == "patch" and r["id"] in up:
            p = None
        ev = where.get(r["id"])
        if ev and not p and r["counts"] is None:           # dok nadzor nije radio ne racuna se nista; ko je i posle toga nedostupan, racuna se od tada
            full = min(r["ended_at"], cut)
            stays = r["ended_at"] > ev["end"] + AGAIN
            if stays:
                full = min(full, ev["end"])
            if full > a:
                ev["rows"].append({**r, "a": a, "b": full})
            if not stays:
                continue
            a = max(a, ev["end"])
        until = max(a, p["until"]) if p else a
        if p and min(b, until) > a:
            work.append({**r, "a": a, "b": min(b, until), "by": p["by"], "title": p["title"]})
        if b > max(a, until):
            # prekid veze ne spusta dostupnost, ali kad mu je upisan razlog klijent treba da ga vidi (told)
            (down if r["id"] not in up else told if r["note"] and r["counts"] is None else link).append({**r, "a": max(a, until), "b": b})

    kinds, known_all, bad_all = [], 0.0, 0.0
    days = _split(start, cut)                  # REPORT_DAYS_V1: dostupnost po danu, za boju u traci
    daily = [[0.0, 0.0] for _ in days]
    inc = join(group(down + told, SAME, AGAIN))
    dark = [{"rows": ev["rows"], "end": max(r["b"] for r in ev["rows"])} for ev in dark if ev["rows"]]
    seen = [g for g in dark if notes(g["rows"])]                   # objasnjen: jedan red za klijenta
    inc = sorted(inc + seen, key=lambda g: g["rows"][0]["a"])
    for k in KINDS:
        mine = [d for d in devs if d["kind"] == k]
        known = bad = 0.0
        for d in mine:
            on = minus([(max(start, d["created_at"]), cut)] if d["created_at"] < cut else [], off[k])
            known += secs(on)
            lost = both(merge([(r["a"], r["b"]) for r in down if r["resource_id"] == d["id"]]), on)
            bad += secs(lost)
            for x, day in zip(daily, days):
                x[0] += secs(both(lost, [day])) if lost else 0
                x[1] += secs(both(on, [day]))
        n = sum(any(r["kind"] == k for r in g["rows"]) for g in inc)
        if mine or n:
            kinds.append({"kind": k, "devices": len(mine), "incidents": n, "availability": percent(bad, known)})
        known_all += known
        bad_all += bad

    t = L[lang]

    def what(g):
        names = list(dict.fromkeys(r["name"] for r in g["rows"]))
        locs = places(g["rows"])
        bare = any(not (r["location"] or "").strip() for r in g["rows"])                  # serveri i servisi nemaju lokaciju
        one = locs[0] if len(locs) == 1 and not bare else None
        if len(names) > 3 and len(locs) > 1:
            one = ", ".join(locs) if len(locs) <= 6 else t["more"].format(names=", ".join(locs[:4]), n=len(locs) - 4)
        text = ", ".join(names) if len(names) <= 3 else t["more"].format(names=", ".join(names[:2]), n=len(names) - 2)
        return {"start": g["rows"][0]["a"], "end": g["end"], "ongoing": any(r["open"] for r in g["rows"]), "seconds": round(secs(merge([(r["a"], r["b"]) for r in g["rows"]]))),
                "what": text, "location": one if len(names) > 1 else None, "devices": len(names), "names": names,
                "reason": notes(g["rows"]), "ids": [r["id"] for r in g["rows"]], "spans": merge([(r["a"], r["b"]) for r in g["rows"]])}
    incidents, works = [], [what(g) for g in group(work, WORK, chain=True)]
    for g in inc:
        m = major(g)
        i = what(m or g)
        incidents.append({**i, "major": bool(m), "auto": describe(m or g, batt, lang), "brief": len(_by_device(g)) - len(_by_device(m)) if m else 0,
                          "note": i["reason"], "ids": [r["id"] for r in g["rows"]]})          # REPORT_NOTE_V1: razlog se upisuje celoj grupi, i onima koji su pali nakratko
    for w, g in zip(works, group(work, WORK, chain=True)):
        by = {r["by"] for r in g["rows"]}
        # naziv zadatka je interni, pa ide samo na stranicu (title), a klijentu opsti opis
        w["by"], w["title"] = sorted(by), "; ".join(dict.fromkeys(r["title"] for r in g["rows"] if r["title"]))
        w["note"] = w["reason"]                         # upisan razlog, za olovku na stranici
        w["reason"] = w["reason"] or t["patch" if by == {"patch"} else "work"]
    # REPORT_UPDATES_V1: samo azuriranje i restart, bez upisanog razloga. Ne spusta dostupnost, ali ga klijent ne vidi medju radovima: bilo bi ih previse
    updates = [w for w in works if w["by"] == ["patch"] and not w["note"]]
    works = fold([w for w in works if w not in updates])
    for w in works:                                    # posao traje od pocetka do kraja, i kad je struja usput dolazila
        if w["times"] > 1:
            w["seconds"] = round((w["end"] - w["start"]).total_seconds())
    incidents = sorted(fold([i for i in incidents if i["major"]]) + [i for i in incidents if not i["major"]], key=lambda i: i["start"])
    plain = lambda xs: [{k: v for k, v in x.items() if k != "spans"} for x in xs]
    incidents, updates = plain(incidents), plain(updates)
    return {"start": start, "end": cut, "full": end <= now, "late": start > want, "availability": percent(bad_all, known_all), "devices": len(devs), "kinds": kinds,
            "incidents": incidents, "works": works, "updates": updates, "links": plain([{**(i := what(g)), "note": i["reason"]} for g in group(link, SAME, AGAIN)]),
            "blind": plain([{**(i := what(g)), "note": i["reason"], "restarted": list(dict.fromkeys(r["name"] for r in g["rows"] if r["ran"] is False))} for g in dark]), "seconds": sum(i["seconds"] for i in incidents), "longest": max((i["seconds"] for i in incidents), default=0),
            "days": [{"day": a.day, "date": a.date(), "availability": percent(*x)} for (a, _), x in zip(days, daily)],
            "byMonth": _by_month(days, daily, incidents),
            "workSeconds": sum(w["seconds"] for w in works)}


def fold(xs: list[dict]) -> list[dict]:
    """REPORT_MERGE_V1: uzastopni dogadjaji na istom mestu (ili istim uredjajima, kad lokacije nema) sa istim upisanim razlogom su jedan red; times = koliko ih je.
    Bez upisanog razloga spajaju se medjusobno, a opis daje najduzi. Dostupnost se racuna pre ovoga, pa je spajanje ne menja."""
    out: list[dict] = []
    for i in sorted(xs, key=lambda x: x["start"]):
        key = (i["location"] or i["what"], i["note"])
        o = next((o for o in reversed(out) if o["key"] == key and i["start"] - o["end"] <= CALM), None)
        if not o:
            out.append({**i, "key": key, "times": 1, "top": i["seconds"]})
            continue
        names = list(dict.fromkeys(o["names"] + i["names"]))
        if i["seconds"] > o["top"]:                        # opis i spisak uredjaja po najduzem
            o.update({k: i[k] for k in ("reason", "auto", "what") if k in i}, top=i["seconds"])
        for k in ("by", "title"):
            if k in i:
                o[k] = sorted({*o[k], *i[k]}) if k == "by" else "; ".join(dict.fromkeys(x for x in (o[k], i[k]) if x))
        spans = merge(o["spans"] + i["spans"])
        o.update(end=max(o["end"], i["end"]), ongoing=o["ongoing"] or i["ongoing"], spans=spans, seconds=round(secs(spans)), names=names, devices=len(names), ids=o["ids"] + i["ids"], times=o["times"] + 1)
        if "brief" in i:
            o["brief"] = max(o["brief"], i["brief"])
    return [{k: v for k, v in o.items() if k not in ("key", "top", "spans")} for o in out]


def percent(bad: float, known: float) -> float | None:
    """Zaokruzeno nanize: 100,00 samo kad prekida stvarno nije bilo."""
    return None if known <= 0 else math.floor((1 - bad / known) * 10000 + 1e-7) / 100


async def _patching(tid: str, start: datetime, end: datetime) -> dict:
    rows = await fetch("SELECT packages, selected FROM patch_runs WHERE tenant_id=$1 AND status='completed' AND completed_at >= $2 AND completed_at < $3", tid, start, end)
    n = sec = 0
    for r in rows:
        pk = [p for p in (r["packages"] or []) if isinstance(p, dict) and (r["selected"] is None or p.get("name") in r["selected"] or p.get("id") in r["selected"])]
        n += len(pk)
        sec += sum(1 for p in pk if p.get("security"))
    return {"updates": n, "security": sec}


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


async def monthly(tid: str, month: date | int | str | None, lang: str) -> dict | None:
    """Sve za jedan mesec, za kalendarsku godinu (broj, REPORT_YEAR_V1) ili za poslednje dve nedelje (WEEKS). None = za taj mesec nema podataka."""
    m = await months(tid)
    month = month or m["best"]
    if month == WEEKS:
        end = datetime.now().astimezone()
        span, prev, past = (end - TWO, end), WEEKS, (end - 2 * TWO, end - TWO)
    elif isinstance(month, int):
        if month not in {x.year for x in m["months"]}:
            return None
        prev = month - 1
        span, past = year_bounds(month), year_bounds(prev)
    elif month in m["months"]:
        prev = before(month)
        span, past = bounds(month), bounds(prev)
    else:
        return None
    r = await core(tid, *span, m["since"], lang)
    old = await core(tid, *past, m["since"], lang) if past[0] >= m["since"] else None
    # upisane intervencije ne zavise od toga od kada postoji evidencija prekida, pa se gleda ceo trazeni period
    a, b = span[0].date(), (min(span[1], datetime.now().astimezone()) - timedelta(seconds=1)).date()
    return {**r, "month": month, "months": m["months"], "years": sorted({x.year for x in m["months"]}, reverse=True), "from": a, "to": b, "interventions": await interventions(tid, a, b), "support": await teamviewer.support(tid, *span), "tickets": await zammad.tickets(tid, *span), "modules": await modules(tid), "since": m["since"], "patching": await _patching(tid, r["start"], r["end"]),
            "previous": {"month": prev, "availability": old["availability"], "incidents": len(old["incidents"]), "majors": sum(i["major"] for i in old["incidents"])} if old and old["availability"] is not None else None}
