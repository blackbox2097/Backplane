# app/services/inventory_licenses.py -- INVENTORY_LICENSES_V1 (17.12.2026): evidencija licenci za softver
# Samo evidencija, bez upozorenja na istek (planiran je poseban modul u Server Manageru, vezan za ove tabele).
# Kljuc je sifrovan (services/crypto.py); lista vraca samo hasKey, a sam kljuc posebna ruta uz dozvolu za izmene.
# Jedna dodela = jedno zauzeto mesto, na uredjaj, osobu/mesto ili oboje. Oslobodjena dodela ostaje kao istorija.
# Vise dodela nego mesta je dozvoljeno (evidencija prati stvarno stanje); interfejs to obelezava.
from datetime import date

from app.services import inventory as inv
from app.services.crypto import decrypt, encrypt
from app.services.inventory import InvError, clean

TEXTS = {"name": "name", "manufacturer": "manufacturer", "vendor": "vendor", "notes": "notes"}
DATES = {"purchasedOn": "purchased_on", "expiresOn": "expires_on"}
RENEWAL = ("none", "month", "year")
FIELDS = (*TEXTS, *DATES, "seats", "renewal")
MOVED = "Licenca je preneta u drugu firmu i vise se ne menja"
# LICENSE_RENEWAL_V1: kod automatskog obnavljanja je expires_on bilo koji datum obnavljanja, a nextOn se racuna pri citanju
# (od pocetnog datuma, pa 31. ostaje 31. i posle februara). Licenca koja se sama obnavlja nikad ne istice: buduca
# upozorenja smeju da gledaju samo renewal = 'none'.
NEXT = """CASE WHEN s.renewal = 'none' OR s.expires_on >= CURRENT_DATE THEN s.expires_on ELSE
           (SELECT x.d FROM (SELECT (s.expires_on + n * CASE s.renewal WHEN 'year' THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END)::date AS d
                             FROM generate_series(1, 1200) n) x WHERE x.d >= CURRENT_DATE ORDER BY x.d LIMIT 1) END"""
SELECT = f"""
    SELECT s.id, s.name, s.manufacturer, s.vendor, s.seats, s.purchased_on AS "purchasedOn", s.expires_on AS "expiresOn", s.renewal,
           {NEXT} AS "nextOn", s.notes,
           s.key_enc IS NOT NULL AS "hasKey", s.updated_at AS "updatedAt", s.rev,
           s.purchase_id AS "purchaseId", concat_ws(' · ', b.vendor, b.number) AS purchase,
           s.moved_out AS "movedOut", s.moved_firm AS "movedFirm", s.moved_on AS "movedOn",
           (SELECT COUNT(*) FROM inv_license_assignments a WHERE a.license_id = s.id AND a.released_on IS NULL) AS used
    FROM inv_licenses s LEFT JOIN inv_purchases b ON b.id = s.purchase_id WHERE s.tenant_id = $1 AND s.deleted_at IS NULL"""
ASSIGNED = """
    SELECT a.id, a.license_id AS "licenseId", s.name AS license, a.assigned_on AS "assignedOn", a.released_on AS "releasedOn", a.created_by AS "createdBy",
           a.device_id AS "deviceId", d.asset_id AS "assetId", d.status AS "deviceStatus",
           NULLIF(concat_ws(' ', d.manufacturer, d.model), '') AS device, h.name AS holder, h.kind AS "holderKind"
    FROM inv_license_assignments a JOIN inv_licenses s ON s.id = a.license_id
    LEFT JOIN inv_devices d ON d.id = a.device_id LEFT JOIN inv_refs h ON h.id = a.holder_id
    WHERE a.tenant_id = $1"""


def _date(v) -> date | None:
    return inv.normalize({"enteredOn": v})["enteredOn"]


async def get(conn, tid: str, lid: str) -> dict:
    r = await conn.fetchrow(SELECT + " AND s.id = $2 FOR UPDATE OF s", tid, lid)
    if not r:
        raise InvError("Licenca nije pronadjena")
    return dict(r)


async def save(conn, tid: str, data: dict, lid: str | None = None, *, base_rev: int | None = None) -> tuple[dict, list[dict]]:
    """key: ne postoji = ostaje kakav jeste; prazan = brise se. Vrednost kljuca nikad ne ide u izmene (dnevnik)."""
    old = await get(conn, tid, lid) if lid else None
    if old and base_rev is not None and old["rev"] != base_rev:
        raise inv.Conflict("Licenca je u medjuvremenu promenjena -- otvori je ponovo")
    if old and old["movedOut"]:
        raise InvError(MOVED)
    new = {k: (old or {}).get(k) for k in FIELDS}
    for k in FIELDS:
        if k not in data:
            continue
        v = data[k]
        if k in DATES:
            v = _date(v)
        elif k == "renewal":
            v = v or "none"
            if v not in RENEWAL:
                raise InvError("Nepoznat nacin obnavljanja")
        elif k == "seats":
            s = str(v if v is not None else "").strip()
            if s and not (s.isascii() and s.isdigit() and 1 <= int(s) <= 1_000_000):
                raise InvError("Broj mesta mora biti ceo broj, veci od nule")
            v = int(s) if s else None
        else:
            v = (str(v or "").strip() or None) if k == "notes" else clean(v)
            if v and len(v) > (4000 if k == "notes" else 200):
                raise InvError("Tekst je predugacak")
        new[k] = v
    new["renewal"] = new["renewal"] or "none"
    if not new["name"]:
        raise InvError("Naziv je obavezan")
    changes = [{"field": k, "old": str(old[k]) if old[k] is not None else None, "new": str(new[k]) if new[k] is not None else None}
               for k in FIELDS if old and old[k] != new[k]]
    vals = {c: new[k] for k, c in (*TEXTS.items(), *DATES.items(), ("seats", "seats"), ("renewal", "renewal"))}
    if "key" in data:
        key = str(data["key"] or "").strip()
        if len(key) > 2000:
            raise InvError("Tekst je predugacak")
        was = await conn.fetchval("SELECT key_enc FROM inv_licenses WHERE id=$1", lid) if lid else None
        if key or was:
            vals["key_enc"] = encrypt(key)
            changes.append({"field": "licenseKey", "old": "•••" if was else None, "new": "•••" if key else None})
    if old and not changes:
        return old, []
    if old:
        sets = ", ".join(f"{c}=${i}" for i, c in enumerate(vals, 3))
        await conn.execute(f"UPDATE inv_licenses SET {sets}, updated_at=NOW() WHERE tenant_id=$1 AND id=$2", tid, lid, *vals.values())
    else:
        marks = ", ".join(f"${i}" for i in range(2, len(vals) + 2))
        lid = str(await conn.fetchval(f"INSERT INTO inv_licenses (tenant_id, {', '.join(vals)}) VALUES ($1, {marks}) RETURNING id", tid, *vals.values()))
    return await get(conn, tid, lid), changes


async def key_of(conn, tid: str, lid: str) -> tuple[str, str | None]:
    r = await conn.fetchrow("SELECT name, key_enc FROM inv_licenses WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL", tid, lid)
    if not r:
        raise InvError("Licenca nije pronadjena")
    try:
        return r["name"], decrypt(r["key_enc"])
    except Exception:
        raise InvError("Kljuc ne moze da se procita: sifrovan je na drugoj instalaciji (drugi ENCRYPTION_KEY)")


async def assign(conn, tid: str, lid: str, body: dict, username: str | None) -> dict:
    """body: deviceId? i/ili holder + holderKind, day?"""
    s = await get(conn, tid, lid)
    did = body.get("deviceId") or None
    d = await inv.get(conn, tid, did) if did else None
    if did and not d:
        raise InvError("Uredjaj nije pronadjen")
    if s["movedOut"] or (d and d["status"] == "moved"):
        raise InvError(MOVED if s["movedOut"] else inv.MOVED)
    h = inv.normalize({k: body.get(k) for k in ("holder", "holderKind")})
    if not did and not h["holder"]:
        raise InvError("Izaberi uredjaj, osobu ili mesto")
    holder = await inv.ref_id(conn, tid, h["holderKind"], h["holder"])
    if await conn.fetchval("""SELECT 1 FROM inv_license_assignments WHERE license_id=$1 AND released_on IS NULL
                              AND device_id IS NOT DISTINCT FROM $2 AND holder_id IS NOT DISTINCT FROM $3""", lid, did, holder):
        raise InvError("Licenca je vec dodeljena tom uredjaju ili osobi")
    await conn.execute("INSERT INTO inv_license_assignments (tenant_id, license_id, device_id, holder_id, assigned_on, created_by) VALUES ($1,$2,$3,$4,$5,$6)",
                       tid, lid, did, holder, _date(body.get("day")) or date.today(), username)
    return {"name": s["name"], "to": " · ".join(x for x in ((d["assetId"] or d["model"]) if d else None, h["holder"]) if x)}


async def release(conn, tid: str, lid: str, aid: str) -> dict:
    s = await get(conn, tid, lid)
    r = await conn.fetchrow(ASSIGNED + " AND a.license_id=$2 AND a.id=$3 AND a.released_on IS NULL", tid, lid, aid)
    if not r:
        raise InvError("Dodela nije pronadjena")
    await conn.execute("UPDATE inv_license_assignments SET released_on=GREATEST(CURRENT_DATE, assigned_on), updated_at=NOW() WHERE id=$1", aid)
    return {"name": s["name"], "to": " · ".join(x for x in (r["assetId"] or r["device"], r["holder"]) if x)}


async def all_keys(conn, tid: str, ids: list[str]) -> list[dict]:
    """INVENTORY_EXCEL_V2: kljucevi za izvoz. Kljuc koji ne moze da se desifruje vraca se kao None."""
    out = []
    for r in await conn.fetch("SELECT id, key_enc FROM inv_licenses WHERE tenant_id=$1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL AND key_enc IS NOT NULL", tid, ids):
        try:
            key = decrypt(r["key_enc"])
        except Exception:
            key = None
        out.append({"id": str(r["id"]), "key": key})
    return out
