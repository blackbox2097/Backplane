# app/services/inventory_purchases.py -- INVENTORY_PURCHASES_V1 (17.12.2026): nabavke i racun u PDF-u
# Nabavka je poseban zapis na koji se vezuju stavke (purchase_id na uredjaju, licenci i ulazu rezervnog dela), pa se
# racun cuva jednom bez obzira na broj stavki. Fajl je u bazi, u posebnoj tabeli: ulazi u backup, a ne opterecuje liste.
import hashlib
from datetime import date, timedelta

from app.services import inventory as inv
from app.services.inventory import InvError, clean

MAX_FILE = 5 * 1024 * 1024
TEXTS = {"vendor": "vendor", "number": "number", "notes": "notes"}
FIELDS = (*TEXTS, "purchasedOn")
SELECT = """
    SELECT p.id, p.vendor, p.number, p.purchased_on AS "purchasedOn", p.notes, p.updated_at AS "updatedAt", p.rev,
           f.name AS "fileName", f.size AS "fileSize",
           (SELECT COUNT(*) FROM inv_devices d WHERE d.purchase_id = p.id AND d.deleted_at IS NULL)
           + (SELECT COUNT(*) FROM inv_licenses s WHERE s.purchase_id = p.id AND s.deleted_at IS NULL)
           + (SELECT COUNT(*) FROM inv_part_moves m WHERE m.purchase_id = p.id) AS items
    FROM inv_purchases p LEFT JOIN inv_purchase_files f ON f.purchase_id = p.id AND f.data IS NOT NULL
    WHERE p.tenant_id = $1 AND p.deleted_at IS NULL"""
# $2 = nabavka ili NULL (stavke koje jos nisu vezane)
ITEMS = """
    SELECT 'device' AS type, d.id, d.kind, d.asset_id AS "assetId", NULLIF(concat_ws(' ', d.manufacturer, d.model), '') AS title,
           d.serial_number AS info, d.entered_on AS day, NULL::int AS quantity, d.created_at AS c
    FROM inv_devices d WHERE d.tenant_id=$1 AND d.purchase_id IS NOT DISTINCT FROM $2 AND d.deleted_at IS NULL
    UNION ALL
    SELECT 'license', s.id, NULL, NULL, s.name, s.vendor, s.purchased_on, s.seats, s.created_at
    FROM inv_licenses s WHERE s.tenant_id=$1 AND s.purchase_id IS NOT DISTINCT FROM $2 AND s.deleted_at IS NULL
    UNION ALL
    SELECT 'part', m.id, NULL, NULL, p.name, p.part_number, m.moved_on, m.delta, m.created_at
    FROM inv_part_moves m JOIN inv_parts p ON p.id = m.part_id
    WHERE m.tenant_id=$1 AND m.purchase_id IS NOT DISTINCT FROM $2 AND m.kind = 'in' AND (m.purchase_id IS NOT NULL OR p.deleted_at IS NULL)
    ORDER BY c DESC"""
TABLES = {"device": ("inv_devices", "AND deleted_at IS NULL"), "license": ("inv_licenses", "AND deleted_at IS NULL"), "part": ("inv_part_moves", "AND kind = 'in'")}


async def get(conn, tid: str, pid: str) -> dict:
    r = await conn.fetchrow(SELECT + " AND p.id = $2 FOR UPDATE OF p", tid, pid)
    if not r:
        raise InvError("Nabavka nije pronadjena")
    return dict(r)


def label(p: dict) -> str:
    return " · ".join(x for x in (p["vendor"], p["number"]) if x)


async def save(conn, tid: str, data: dict, pid: str | None = None, *, base_rev: int | None = None) -> tuple[dict, list[dict]]:
    old = await get(conn, tid, pid) if pid else None
    if old and base_rev is not None and old["rev"] != base_rev:
        raise inv.Conflict("Nabavka je u medjuvremenu promenjena -- otvori je ponovo")
    new = {k: (old or {}).get(k) for k in FIELDS}
    for k in FIELDS:
        if k not in data:
            continue
        v = data[k]
        v = inv.normalize({"enteredOn": v})["enteredOn"] if k == "purchasedOn" else (str(v or "").strip() or None) if k == "notes" else clean(v)
        if isinstance(v, str) and len(v) > (4000 if k == "notes" else 200):
            raise InvError("Tekst je predugacak")
        new[k] = v
    if not new["vendor"]:
        raise InvError("Dobavljac je obavezan")
    new["purchasedOn"] = new["purchasedOn"] or date.today()
    if new["purchasedOn"] > date.today() + timedelta(days=1):
        raise InvError("Datum ne moze biti u buducnosti")
    if new["number"] and await conn.fetchval(
            """SELECT 1 FROM inv_purchases WHERE tenant_id=$1 AND lower(vendor)=lower($2) AND lower(number)=lower($3) AND deleted_at IS NULL
               AND extract(year FROM purchased_on)=extract(year FROM $4::date) AND id IS DISTINCT FROM $5""", tid, new["vendor"], new["number"], new["purchasedOn"], pid):
        raise InvError("Nabavka sa tim dobavljacem i brojem racuna vec postoji")
    changes = [{"field": k, "old": str(old[k]) if old[k] else None, "new": str(new[k]) if new[k] else None} for k in FIELDS if old and old[k] != new[k]]
    if old and not changes:
        return old, []
    vals = [*(new[k] for k in TEXTS), new["purchasedOn"]]
    if old:
        await conn.execute("UPDATE inv_purchases SET vendor=$3, number=$4, notes=$5, purchased_on=$6, updated_at=NOW() WHERE tenant_id=$1 AND id=$2", tid, pid, *vals)
    else:
        pid = str(await conn.fetchval("INSERT INTO inv_purchases (tenant_id, vendor, number, notes, purchased_on) VALUES ($1,$2,$3,$4,$5) RETURNING id", tid, *vals))
    return await get(conn, tid, pid), changes


async def set_items(conn, tid: str, pid: str, items: list, link: bool) -> tuple[dict, int]:
    """items: [{type, id}]. Vezuje samo stavke koje jos nisu vezane, odvezuje samo stavke ove nabavke."""
    p = await get(conn, tid, pid)
    if not isinstance(items, list) or not 1 <= len(items) <= 500:
        raise InvError("Izaberi bar jednu stavku" if not items else "Previse stavki odjednom")
    by = {}
    for i in items:
        if not isinstance(i, dict) or i.get("type") not in TABLES:
            raise InvError("Stavka nije pronadjena")
        by.setdefault(i["type"], set()).add(str(i.get("id")))
    n = 0
    for typ, ids in by.items():
        table, extra = TABLES[typ]
        stamp = "" if typ == "part" else ", updated_at=NOW()"
        rows = await conn.fetch(
            f"UPDATE {table} SET purchase_id={'$3' if link else 'NULL'}{stamp} WHERE tenant_id=$1 AND id = ANY($2::uuid[]) AND purchase_id {'IS NULL AND $3::uuid IS NOT NULL' if link else '= $3'} {extra if link else ''} RETURNING id",
            tid, list(ids), pid)
        if link and len(rows) != len(ids):
            raise InvError("Neka stavka je u medjuvremenu obrisana ili vezana za drugu nabavku")
        n += len(rows)
    return p, n


async def set_file(conn, tid: str, pid: str, name: str, data: bytes) -> dict:
    p = await get(conn, tid, pid)
    if len(data) > MAX_FILE:
        raise InvError("Fajl je prevelik (najvise 5 MB)")
    if b"%PDF-" not in data[:1024]:
        raise InvError("Fajl mora biti PDF")
    digest = hashlib.sha256(data).hexdigest()
    other = await conn.fetchrow("""SELECT q.vendor, q.number FROM inv_purchase_files f JOIN inv_purchases q ON q.id = f.purchase_id
                                   WHERE f.tenant_id=$1 AND f.sha256=$2 AND f.data IS NOT NULL AND f.purchase_id<>$3""", tid, digest, pid)
    if other:
        raise InvError(f"Isti fajl je vec sacuvan uz nabavku {label(dict(other))}")
    name = (clean(name) or "racun.pdf")[-150:]
    await conn.execute("""INSERT INTO inv_purchase_files (purchase_id, tenant_id, name, size, sha256, data) VALUES ($1,$2,$3,$4,$5,$6)
                          ON CONFLICT (purchase_id) DO UPDATE SET name=$3, size=$4, sha256=$5, data=$6, updated_at=NOW()""", pid, tid, name, len(data), digest, data)
    await conn.execute("UPDATE inv_purchases SET updated_at=NOW() WHERE id=$1", pid)
    return p


async def drop_file(conn, tid: str, pid: str) -> dict:
    """Sadrzaj se brise, a red ostaje (sinhronizacija mora da sazna za brisanje)."""
    p = await get(conn, tid, pid)
    await conn.execute("UPDATE inv_purchase_files SET data=NULL, size=0, updated_at=NOW() WHERE purchase_id=$1", pid)
    await conn.execute("UPDATE inv_purchases SET updated_at=NOW() WHERE id=$1", pid)
    return p


async def delete(conn, tid: str, pid: str) -> dict:
    p = await drop_file(conn, tid, pid)
    for table, _ in TABLES.values():
        await conn.execute(f"UPDATE {table} SET purchase_id=NULL WHERE tenant_id=$1 AND purchase_id=$2", tid, pid)
    await conn.execute("UPDATE inv_purchases SET deleted_at=NOW(), updated_at=NOW() WHERE id=$1", pid)
    return p
