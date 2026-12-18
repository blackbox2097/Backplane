# app/services/inventory_parts.py -- INVENTORY_PARTS_V1 (17.12.2026): rezervni delovi po kolicini
# Stanje se menja samo kroz move() (ulaz, izlaz, popis), pa je zbir promena uvek jednak kolicini. Promene se ne brisu:
# greska se ispravlja suprotnom promenom ili popisom. minQty = None: bez upozorenja (podrazumevano).
from datetime import date, timedelta

from app.services import inventory as inv, inventory_purchases as buy
from app.services.inventory import InvError, clean

MAX_QTY = 1_000_000
TEXTS = {"name": "name", "category": "category", "manufacturer": "manufacturer", "partNumber": "part_number",
         "serialNumber": "serial_number", "notes": "notes"}
FIELDS = (*TEXTS, "location", "minQty")
SELECT = """
    SELECT p.id, p.name, p.category, p.manufacturer, p.part_number AS "partNumber", p.serial_number AS "serialNumber",
           l.name AS location, p.quantity, p.min_qty AS "minQty", p.notes, p.updated_at AS "updatedAt", p.rev
    FROM inv_parts p LEFT JOIN inv_refs l ON l.id = p.location_id
    WHERE p.tenant_id = $1 AND p.deleted_at IS NULL"""


def _int(v, low=0):
    """Ceo broj ili None za prazno; sve ostalo je greska."""
    if v is None or str(v).strip() == "":
        return None
    if isinstance(v, (bool, float)) or not str(v).strip().isascii() or not str(v).strip().isdigit() or not low <= int(v) <= MAX_QTY:
        raise InvError("Kolicina mora biti ceo broj")
    return int(v)


def _day(v) -> date:
    day = inv.normalize({"enteredOn": v})["enteredOn"] or date.today()
    if day > date.today() + timedelta(days=1):
        raise InvError("Datum ne moze biti u buducnosti")
    return day


async def get(conn, tid: str, pid: str) -> dict:
    r = await conn.fetchrow(SELECT + " AND p.id = $2 FOR UPDATE OF p", tid, pid)
    if not r:
        raise InvError("Deo nije pronadjen")
    return dict(r)


async def save(conn, tid: str, data: dict, pid: str | None = None, *, username=None, base_rev: int | None = None) -> tuple[dict, list[dict]]:
    """Dodaje ili menja deo. Kolicina se cita samo pri dodavanju (pocetno stanje)."""
    old = await get(conn, tid, pid) if pid else None
    if old and base_rev is not None and old["rev"] != base_rev:
        raise inv.Conflict("Deo je u medjuvremenu promenjen -- otvori ga ponovo")
    new = {k: (old or {}).get(k) for k in FIELDS}
    for k in FIELDS:
        if k not in data:
            continue
        v = data[k]
        v = _int(v) if k == "minQty" else (str(v or "").strip() or None) if k == "notes" else clean(v)
        if isinstance(v, str) and len(v) > (4000 if k == "notes" else 200):
            raise InvError("Tekst je predugacak")
        new[k] = v
    if not new["name"]:
        raise InvError("Naziv je obavezan")
    new["minQty"] = new["minQty"] or None   # 0 = nema sta da se prati
    changes = [{"field": k, "old": old[k], "new": new[k]} for k in FIELDS if old and old[k] != new[k]]
    if old and not changes:
        return old, []
    vals = [*(new[k] for k in TEXTS), await inv.ref_id(conn, tid, "location", new["location"]), new["minQty"]]
    cols = [*TEXTS.values(), "location_id", "min_qty"]
    if old:
        sets = ", ".join(f"{c}=${i}" for i, c in enumerate(cols, 3))
        await conn.execute(f"UPDATE inv_parts SET {sets}, updated_at=NOW() WHERE tenant_id=$1 AND id=$2", tid, pid, *vals)
    else:
        qty = _int(data.get("quantity"))
        marks = ", ".join(f"${i}" for i in range(2, len(cols) + 2))
        pid = str(await conn.fetchval(f"INSERT INTO inv_parts (tenant_id, {', '.join(cols)}) VALUES ($1, {marks}) RETURNING id", tid, *vals))
        if qty:
            await move(conn, tid, pid, {"kind": "in", "quantity": qty, "purchaseId": data.get("purchaseId")}, username)
    return await get(conn, tid, pid), changes


async def move(conn, tid: str, pid: str, body: dict, username: str | None) -> tuple[dict, int]:
    """body: kind in|out|count, quantity, day?, deviceId? (samo izlaz), purchaseId? (samo ulaz), note?. count = prebrojano stanje."""
    kind = body.get("kind")
    if kind not in ("in", "out", "count"):
        raise InvError("Nepoznata vrsta promene")
    qty = _int(body.get("quantity"), 0 if kind == "count" else 1)
    if qty is None:
        raise InvError("Kolicina mora biti ceo broj")
    p = await get(conn, tid, pid)
    delta = {"in": qty, "out": -qty, "count": qty - p["quantity"]}[kind]
    after = p["quantity"] + delta
    if after < 0:
        raise InvError(f"Na stanju je samo {p['quantity']}")
    if after > MAX_QTY:
        raise InvError("Kolicina mora biti ceo broj")
    note = clean(body.get("note"))
    if note and len(note) > 200:
        raise InvError("Tekst je predugacak")
    did = body.get("deviceId") or None if kind == "out" else None
    if did:
        d = await inv.get(conn, tid, did)
        if not d or d["status"] == "moved":
            raise InvError(inv.MOVED if d else "Uredjaj nije pronadjen")
    bid = body.get("purchaseId") or None if kind == "in" else None
    if bid:
        await buy.get(conn, tid, bid)
    await conn.execute(
        """INSERT INTO inv_part_moves (tenant_id, part_id, kind, delta, quantity_after, moved_on, device_id, purchase_id, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)""", tid, pid, kind, delta, after, _day(body.get("day")), did, bid, note, username)
    await conn.execute("UPDATE inv_parts SET quantity=$2, updated_at=NOW() WHERE id=$1", pid, after)
    return await get(conn, tid, pid), delta


def _key(d: dict) -> tuple:
    return tuple((clean(d.get(k)) or "").lower() for k in ("name", "manufacturer", "partNumber", "serialNumber", "location"))


async def run_import(conn, tid: str, rows: list[dict], username: str | None) -> list[dict]:
    """INVENTORY_EXCEL_V2: uvoz iz lista Rezervni delovi; red = {row, uid?, baseRev?, ...FIELDS, quantity?}. Trazi se po uid (kolona
    Oznaka), pa po nazivu, proizvodjacu, oznakama i mestu. Kolicina novog dela je pocetno stanje (ulaz), a drugacija kolicina
    postojeceg se upisuje kao popis. Prazna kolicina = ne menja se. Uvek upisuje: za pregled pozivalac ponistava transakciju."""
    have = [dict(r) for r in await conn.fetch(SELECT, tid)]
    by_uid, by_key = {str(p["id"]): p for p in have}, {_key(p): p for p in reversed(have)}
    seen, new_keys, out = set(), set(), []
    for raw in rows:
        res = {"row": raw.get("row"), "part": True, "warnings": [], "changes": [], "error": None, "rev": None, "action": "error",
               **{k: clean(raw.get(k)) for k in ("name", "manufacturer", "partNumber")}}
        out.append(res)
        try:
            old = by_uid.get(str(raw.get("uid") or "")) or by_key.get(_key(raw))
            if "baseRev" in raw and raw["baseRev"] != (old["rev"] if old else None):
                raise InvError("Deo je promenjen posle pregleda")
            if (old["id"] in seen) if old else (_key(raw) in new_keys):
                raise InvError("Isti deo postoji vise puta u fajlu")
            try:
                qty = _int(raw.get("quantity"))
                _int(raw.get("minQty"))
            except InvError:
                raise InvError("Kolicina i minimum moraju biti celi brojevi, nula ili vise")
            data = {k: raw[k] for k in FIELDS if k in raw}
            if old:
                seen.add(old["id"])
                res["rev"] = old["rev"]
                if (clean(data.get("location")) or "").lower() == (old["location"] or "").lower():
                    data.pop("location", None)   # ista stavka spiska
                p, res["changes"] = await save(conn, tid, data, str(old["id"]))
                if qty is not None and qty != old["quantity"]:
                    await move(conn, tid, str(old["id"]), {"kind": "count", "quantity": qty, "note": "Excel"}, username)
                    res["changes"].append({"field": "quantity", "old": old["quantity"], "new": qty})
                res.update({k: p[k] for k in ("name", "manufacturer", "partNumber")}, quantity=old["quantity"] if qty is None else qty,
                           action="update" if res["changes"] else "same")
            else:
                new_keys.add(_key(raw))
                p, _ = await save(conn, tid, {**data, "quantity": qty}, username=username)
                res.update(quantity=p["quantity"], action="new")
        except InvError as e:
            res["error"] = str(e)
    return out
