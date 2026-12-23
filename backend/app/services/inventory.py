# app/services/inventory.py -- INVENTORY_V1 (16.12.2026)
# Pravila inventara (bez HTTP-a): spiskovi, cuvanje uredjaja, istorija zaduzenja, sledeci ID, uvoz.
# Samostalan modul -- ne uvozi nista iz nadzora, da moze da se izdvoji u posebnu aplikaciju.
#
# Uredjaj je recnik sa kljucevima iz FIELDS; kljuc koji ne postoji = polje se ne menja.
#   holder + holderKind (person|place), location i department su NAZIVI: traze se u inv_refs (bez
#   razlike malih i velikih slova), a ako ne postoje, dodaju se.
# Status: assigned trazi korisnika; free ga nema (zaduzenje se zatvara u istoriji); service moze i sa korisnikom i bez njega.
# Otpis (OFF): writeoff = za otpis, retired = otpisan. Bez korisnika, a u njih i iz njih se ide samo kroz inventory_writeoff.py
# i razduzenje (save(..., writeoff=True)); forma i uvoz ne mogu da preskoce korak.
import re
from datetime import date

# INVENTORY_KINDS_V1 (17.12.2026): polja koja ima svaka vrsta, pored zajednickih. Oznaka vrste u bazi je stalna;
# oznaka u ID-u moze da se promeni po tenantu (inv_company.codes). Isti spisak je u frontend/src/utils/inventoryKinds.js.
_PC, _PRINT = ("cpu", "ram", "disk", "os"), ("printTech", "color", "paper", "toner")
SPECS = {"LT": _PC, "DT": _PC, "SR": _PC, "MN": ("screenSize", "resolution"), "PR": _PRINT, "SC": ("scanType", "paper"),
         "MF": _PRINT, "UP": ("power", "batteryType", "batteryOn"), "NS": ("bays", "disk"),
         "IP": ("extension",), "MO": ("imei",), "BR": ("plan", "contractOn"),   # INVENTORY_PHONES_V1; BR = broj telefona: model je broj,
         # manufacturer operater, serialNumber broj SIM kartice (isti stub, drugi natpis), pa liste, dokumenti i pretraga rade bez izuzetaka
         **dict.fromkeys(("SW", "RT", "FW", "AP", "NT"), ())}   # INVENTORY_NET_V1: mrezni uredjaji, samo zajednicka polja
KINDS = tuple(SPECS)
SPEC_FIELDS = tuple(dict.fromkeys(f for s in SPECS.values() for f in s))
DATES = {"enteredOn": "entered_on", "batteryOn": "battery_on", "contractOn": "contract_on"}
STATUSES = ("assigned", "free", "service", "writeoff", "retired")
OFF = ("writeoff", "retired")   # INVENTORY_WRITEOFF_V1
REF_KINDS = ("person", "place", "location", "department")
TEXTS = {"assetId": "asset_id", "manufacturer": "manufacturer", "model": "model", "serialNumber": "serial_number",
         "cpu": "cpu", "ram": "ram", "disk": "disk", "os": "os", "screenSize": "screen_size", "resolution": "resolution",
         "printTech": "print_tech", "color": "color", "paper": "paper", "toner": "toner", "scanType": "scan_type",
         "power": "power", "batteryType": "battery_type", "bays": "bays", "extension": "extension", "imei": "imei", "plan": "plan", "notes": "notes",
         "writeoffNote": "writeoff_note"}   # razlog otpisa: postoji samo dok je uredjaj u otpisu (OFF)
FIELDS = (*TEXTS, "kind", "status", "holder", "holderKind", "location", "department", *DATES)
ASSET_RE = re.compile(r"^(\d{6})([A-Z]{1,6})-(\d{3,})$", re.I)
MAX_ROWS = 5000

MOVED = "Uredjaj je prenet u drugu firmu i vise se ne menja"     # status 'moved' daje samo services/inventory_firms.py

SELECT = """
    SELECT d.id, d.asset_id AS "assetId", d.kind, d.status, h.name AS holder, h.kind AS "holderKind",
           l.name AS location, p.name AS department, d.manufacturer, d.model,
           d.serial_number AS "serialNumber", d.cpu, d.ram, d.disk, d.os,
           d.screen_size AS "screenSize", d.resolution, d.print_tech AS "printTech", d.color, d.paper, d.toner,
           d.scan_type AS "scanType", d.power, d.battery_type AS "batteryType", d.battery_on AS "batteryOn", d.bays, d.extension, d.imei, d.plan, d.contract_on AS "contractOn",
           d.purchase_id AS "purchaseId", concat_ws(' · ', b.vendor, b.number) AS purchase,
           d.entered_on AS "enteredOn", d.notes, d.created_at AS "createdAt", d.updated_at AS "updatedAt", d.rev,
           d.moved_firm AS "movedFirm", d.moved_on AS "movedOn",
           d.writeoff_on AS "writeoffOn", d.writeoff_note AS "writeoffNote", d.retired_on AS "retiredOn"
    FROM inv_devices d
    LEFT JOIN inv_refs h ON h.id = d.holder_id
    LEFT JOIN inv_refs l ON l.id = d.location_id
    LEFT JOIN inv_refs p ON p.id = d.department_id
    LEFT JOIN inv_purchases b ON b.id = d.purchase_id
    WHERE d.tenant_id = $1 AND d.deleted_at IS NULL"""


class InvError(ValueError):
    """Poruka za korisnika (srpski, prevodi je i18n)."""


class Conflict(InvError):
    """Zapis je promenjen posle ucitavanja (INVENTORY_REV_V1)."""


async def lock(conn, tid: str):
    """Prvi korak svakog upisa: isti kljuc kao u okidacu inv_set_rev(). Uzima se pre zakljucavanja redova, da nema deadlock-a."""
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext('inventory:' || $1))", str(tid).lower())


def clean(v):
    v = re.sub(r"\s+", " ", str(v)).strip() if v is not None else ""
    return v or None


def asset_date(asset_id) -> date | None:
    m = ASSET_RE.match(asset_id or "")
    if not m:
        return None
    s = m.group(1)
    try:
        return date(2000 + int(s[:2]), int(s[2:4]), int(s[4:]))
    except ValueError:
        return None


def normalize(data: dict) -> dict:
    """Sredjuje tipove i prazne vrednosti; vraca samo poznata polja koja su poslata."""
    out = {}
    for k in FIELDS:
        if k not in data:
            continue
        v = data[k]
        if k == "notes":
            v = (str(v).strip() or None) if v is not None else None
        elif k in TEXTS or k in ("holder", "location", "department"):
            v = clean(v)
        elif k == "kind":
            v = (clean(v) or "").upper() or None
            if v not in KINDS:
                raise InvError("Nepoznata vrsta uredjaja")
        elif k == "status":
            v = clean(v)
            if v not in STATUSES:
                raise InvError("Nepoznat status uredjaja")
        elif k == "holderKind":
            v = v if v in ("person", "place") else "person"
        elif k in DATES and not isinstance(v, date):
            try:
                v = date.fromisoformat(str(v)[:10]) if v else None
            except ValueError:
                raise InvError("Neispravan datum")
        if isinstance(v, str) and len(v) > {"notes": 4000, "writeoffNote": 1000}.get(k, 200):
            raise InvError("Tekst je predugacak")
        out[k] = v
    return out


def resolve(old: dict | None, data: dict) -> dict:
    """Spaja izmenu sa postojecim zapisom i uskladjuje status sa korisnikom."""
    new = {**{k: None for k in FIELDS}, "kind": "DT", "status": None, **(old or {}), **data}
    for k in SPEC_FIELDS:
        if k not in SPECS[new["kind"]]:
            new[k] = None   # promena vrste: ostaju samo polja koja nova vrsta ima
    if new["kind"] == "BR" and not new["model"]:
        raise InvError("Upisi broj telefona")
    if not new["holder"]:
        new["holderKind"] = None
    if not new["status"]:
        new["status"] = "assigned" if new["holder"] else "free"
    if new["status"] == "free" or new["status"] in OFF:
        new["holder"] = new["holderKind"] = None
    if new["status"] not in OFF:
        new["writeoffNote"] = None
    if new["status"] == "assigned" and not new["holder"]:
        raise InvError("Zaduzen uredjaj mora da ima osobu ili mesto")
    return {k: new[k] for k in FIELDS}


def check_off(old: dict | None, new: dict, imported: bool):
    """INVENTORY_WRITEOFF_V1: forma i uvoz ne menjaju otpis. Nov red iz Excela sme da bude vec otpisan (stari popisi)."""
    a, b = (old or {}).get("status"), new["status"]
    if a != b and (a in OFF or b in OFF) and not (imported and not old):
        raise InvError("Otpis se menja samo u tabu Otpis")


async def ref_id(conn, tid: str, kind: str, name: str | None):
    if not name:
        return None
    q = "SELECT id FROM inv_refs WHERE tenant_id=$1 AND kind=$2 AND lower(name)=lower($3) AND deleted_at IS NULL"
    rid = await conn.fetchval(q, tid, kind, name)
    if rid:
        return rid
    rid = await conn.fetchval(
        """INSERT INTO inv_refs (tenant_id, kind, name) VALUES ($1,$2,$3)
           ON CONFLICT (tenant_id, kind, lower(name)) WHERE deleted_at IS NULL DO NOTHING RETURNING id""", tid, kind, name)
    return rid or await conn.fetchval(q, tid, kind, name)


async def get(conn, tid: str, did: str, lock=False) -> dict | None:
    r = await conn.fetchrow(SELECT + " AND d.id = $2" + (" FOR UPDATE OF d" if lock else ""), tid, did)
    return dict(r) if r else None


def diff(old: dict | None, new: dict) -> list[dict]:
    """Promenjena polja (za audit i pregled uvoza)."""
    out = []
    for k in FIELDS:
        a, b = (old or {}).get(k), new.get(k)
        if k == "holderKind" and (old or {}).get("holder") != new.get("holder"):
            continue   # promena se vec vidi kroz korisnika
        if k in ("holder", "location", "department") and (a or "").lower() == (b or "").lower():
            continue   # ista stavka spiska
        if (a or None) != (b or None):
            out.append({"field": k, "old": str(a) if isinstance(a, date) else a, "new": str(b) if isinstance(b, date) else b})
    return out


async def save(conn, tid: str, data: dict, did: str | None = None, *, imported=False, former: str | None = None,
               former_kind: str = "person", on: date | None = None, base_rev: int | None = None, writeoff=False) -> tuple[str, list[dict]]:
    """Dodaje (did=None) ili menja uredjaj i vodi istoriju. Poziva se u transakciji. Vraca (id, izmene).
    on = dan od kog vazi promena zaduzenja (dokument; podrazumevano danas).
    base_rev = rev koji je korisnik video; ako je zapis u medjuvremenu promenjen -> Conflict.
    writeoff = dozvoljen ulazak u otpis i izlazak iz njega (vidi OFF)."""
    old = await get(conn, tid, did, lock=True) if did else None
    if did and not old:
        raise InvError("Uredjaj nije pronadjen")
    if old and old["status"] == "moved":
        raise InvError(MOVED)
    if old and base_rev is not None and old["rev"] != base_rev:
        raise Conflict("Uredjaj je u medjuvremenu promenjen")
    new = resolve(old, normalize(data))
    if not writeoff:
        check_off(old, new, imported)
    changes = diff(old, new)
    if did and not changes:
        return did, []
    holder = await ref_id(conn, tid, new["holderKind"] or "person", new["holder"])
    loc = await ref_id(conn, tid, "location", new["location"])
    dep = await ref_id(conn, tid, "department", new["department"])
    vals = [*(new[k] for k in TEXTS), new["kind"], new["status"], holder, loc, dep, *(new[k] for k in DATES)]
    cols = [*TEXTS.values(), "kind", "status", "holder_id", "location_id", "department_id", *DATES.values()]
    if did:
        sets = ", ".join(f"{c}=${i}" for i, c in enumerate(cols, 3))
        await conn.execute(f"UPDATE inv_devices SET {sets}, updated_at=NOW() WHERE tenant_id=$1 AND id=$2", tid, did, *vals)
    else:
        marks = ", ".join(f"${i}" for i in range(2, len(cols) + 2))
        did = str(await conn.fetchval(
            f"INSERT INTO inv_devices (tenant_id, {', '.join(cols)}) VALUES ($1, {marks}) RETURNING id", tid, *vals))
    if new["status"] != (old or {}).get("status") and (new["status"] in OFF or old):
        day = on or date.today()
        # povratak iz otpisanih cuva datum prvog koraka; uvezen „otpisan“ nema datum, jer se ne zna
        await conn.execute(
            """UPDATE inv_devices SET writeoff_on = CASE WHEN $2 = 'writeoff' THEN COALESCE(writeoff_on, $3::date) WHEN $2 = 'retired' THEN writeoff_on END,
                   retired_on = CASE WHEN $2 = 'retired' AND $4 THEN $3::date END WHERE id=$1""", did, new["status"], day, old is not None)
    today = None if imported and not old else (on or date.today())   # kod prvog uvoza se ne zna od kada je zaduzen
    if former and not holder:
        await conn.execute(
            """INSERT INTO inv_assignments (tenant_id, device_id, holder_id, location_id, department_id, open)
               VALUES ($1,$2,$3,$4,$5,false)""", tid, did, await ref_id(conn, tid, former_kind, clean(former)), loc, dep)
    cur = await conn.fetchrow("SELECT id, holder_id FROM inv_assignments WHERE device_id=$1 AND open", did)
    if cur and cur["holder_id"] != holder:
        await conn.execute("UPDATE inv_assignments SET open=false, to_on=$2, updated_at=NOW() WHERE id=$1", cur["id"], on or date.today())
        cur = None
    if cur:
        await conn.execute("UPDATE inv_assignments SET location_id=$2, department_id=$3, updated_at=NOW() WHERE id=$1",
                           cur["id"], loc, dep)
    elif holder:
        await conn.execute(
            """INSERT INTO inv_assignments (tenant_id, device_id, holder_id, location_id, department_id, from_on)
               VALUES ($1,$2,$3,$4,$5,$6)""", tid, did, holder, loc, dep, today)
    return did, changes


async def codes(conn, tid: str) -> dict:
    """Oznaka svake vrste u ID-u; firma moze da ima svoje."""
    own = await conn.fetchval("SELECT codes FROM inv_company WHERE tenant_id=$1", tid) or {}
    return {k: own.get(k) or k for k in KINDS}


async def save_codes(conn, tid: str, data: dict) -> dict:
    """Vazi za nove ID-jeve; postojeci ostaju kakvi jesu."""
    new = {k: (clean(data.get(k)) or k).upper() for k in KINDS}
    if not all(re.fullmatch(r"[A-Z]{1,6}", v) for v in new.values()):
        raise InvError("Oznaka moze imati samo slova A-Z, najvise 6")
    if len(set(new.values())) != len(new):
        raise InvError("Dve vrste ne mogu imati istu oznaku")
    await conn.execute(
        """INSERT INTO inv_company (tenant_id, codes) VALUES ($1,$2)
           ON CONFLICT (tenant_id) DO UPDATE SET codes=$2, updated_at=NOW()""", tid, {k: v for k, v in new.items() if v != k})
    return new


async def next_asset_id(conn, tid: str, kind: str, day: date) -> str:
    if kind not in KINDS:
        raise InvError("Nepoznata vrsta uredjaja")
    pre = f"{day:%y%m%d}{(await codes(conn, tid))[kind]}-"
    rows = await conn.fetch("SELECT asset_id FROM inv_devices WHERE tenant_id=$1 AND upper(asset_id) LIKE $2", tid, pre + "%")
    used = [int(m.group(3)) for r in rows if (m := ASSET_RE.match(r["asset_id"]))]
    return f"{pre}{max(used, default=0) + 1:03d}"


def _key(d: dict) -> tuple:
    return tuple((d.get(k) or "").lower() for k in ("holder", "model", "cpu", "department"))


async def run_import(conn, tid: str, rows: list[dict], apply: bool) -> list[dict]:
    """Uvoz: red = {row, uid?, baseRev? (rev iz pregleda), former?, formerKind?, warnings?, ...FIELDS}. Trazi se po uid (kolona Oznaka iz
    izvoza), pa po ID-u; uredjaj bez ID-a po korisniku, modelu i procesoru. Ne brise nista. apply=False samo proverava."""
    have = [dict(r) for r in await conn.fetch(SELECT, tid)]
    by_uid = {str(d["id"]): d for d in have}
    by_asset = {d["assetId"].lower(): d for d in have if d["assetId"]}
    by_key = {_key(d): d for d in have if not d["assetId"]}
    seen_dev, seen_asset, out = set(), {}, []
    for raw in rows:
        res = {"row": raw.get("row"), "warnings": list(raw.get("warnings") or []), "changes": [], "error": None, "rev": None}
        out.append(res)
        try:
            data = normalize(raw)
            base = raw.get("baseRev")
            asset = data.get("assetId")
            old = by_uid.get(str(raw.get("uid") or "")) or (by_asset.get(asset.lower()) if asset else by_key.get(_key(data)))
            if asset:
                if asset.lower() in seen_asset:
                    raise InvError("Isti ID postoji vise puta u fajlu")
                seen_asset[asset.lower()] = 1
                other = by_asset.get(asset.lower())
                if other and old and other["id"] != old["id"]:
                    raise InvError("ID vec ima drugi uredjaj")
            if "baseRev" in raw and base != (old["rev"] if old else None):
                raise InvError("Uredjaj je promenjen posle pregleda")
            if old:
                res["rev"] = old["rev"]
                if old["status"] == "moved":
                    raise InvError(MOVED)
                if old["id"] in seen_dev:
                    raise InvError("Isti uredjaj postoji vise puta u fajlu")
                seen_dev.add(old["id"])
            former, former_kind = raw.get("former"), raw.get("formerKind") or "person"
            if not old and not former and data.get("status") in ("free", *OFF):
                former, former_kind = data.get("holder"), data.get("holderKind") or "person"   # ime uz slobodan = ranije zaduzen
            if data.get("holder") and data.get("status") == "free":
                if old and (old["holder"] or "").lower() != data["holder"].lower():
                    data["status"] = "assigned"   # upisano novo ime, a status ostao „Slobodan“
            new = resolve(old, data)
            check_off(old, new, True)
            if not new["assetId"]:
                res["warnings"].append("noAssetId")
            elif not asset_date(new["assetId"]):
                res["warnings"].append("oddAssetId")
            res.update(assetId=new["assetId"], holder=new["holder"], model=clean(f"{new['manufacturer'] or ''} {new['model'] or ''}"),
                       status=new["status"], changes=diff(old, new) if old else [],
                       action="new" if not old else "same")
            if old and res["changes"]:
                res["action"] = "update"
            if apply and res["action"] != "same":
                await save(conn, tid, data, str(old["id"]) if old else None, imported=True,
                           former=former, former_kind=former_kind)
        except InvError as e:
            res.update(error=str(e), action="error", assetId=clean(raw.get("assetId")), holder=clean(raw.get("holder")))
    return out
