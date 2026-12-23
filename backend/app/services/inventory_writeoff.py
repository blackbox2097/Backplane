# app/services/inventory_writeoff.py -- INVENTORY_WRITEOFF_V1 (23.12.2026): otpis u dva koraka
#   slobodan / na servisu bez korisnika -> writeoff (za otpis) -> retired (otpisan)
#   nazad: writeoff -> free, a pogresno otpisan samo u writeoff
# Uredjaj mora prvo da se razduzi. Konacan otpis oslobadja mesta licenci. Datume upisuje inventory.save().
from datetime import date

from app.services import inventory as inv
from app.services.inventory import InvError

MAX = 500
FROM = {"writeoff": ("free", "service", "retired"), "retired": ("writeoff",), "free": ("writeoff",)}


async def change(conn, tid: str, body: dict) -> dict:
    """body: ids, to (writeoff | retired | free), note?, day? (samo za retired). Sve ili nista."""
    to = body.get("to")
    if to not in FROM:
        raise InvError("Nepoznat status uredjaja")
    ids = list(dict.fromkeys(map(str, body.get("ids") or [])))
    if not 0 < len(ids) <= MAX:
        raise InvError("Izaberi bar jedan uredjaj" if not ids else "Previse stavki odjednom")
    note = (str(body.get("note") or "").strip() or None)
    if note and len(note) > 1000:
        raise InvError("Tekst je predugacak")
    day = (inv.normalize({"enteredOn": body.get("day")})["enteredOn"] if to == "retired" else None) or date.today()
    if day > date.today():
        raise InvError("Datum ne moze biti u buducnosti")
    out = {"items": [], "released": 0}
    for did in sorted(ids):
        d = await inv.get(conn, tid, did, lock=True)
        if not d:
            raise InvError("Uredjaj nije pronadjen")
        label = d["assetId"] or " ".join(x for x in (d["manufacturer"], d["model"]) if x) or "bez ID-a"
        if d["status"] == "moved":
            raise InvError(inv.MOVED)
        if d["holder"]:
            raise InvError(f"Uredjaj {label} je zaduzen -- prvo ga razduzi")
        if d["status"] not in FROM[to]:
            raise InvError(f"Uredjaj {label} je u medjuvremenu promenio status -- osvezi listu")
        if to == "retired" and d["writeoffOn"] and day < d["writeoffOn"]:
            raise InvError(f"Datum otpisa je pre nego sto je uredjaj {label} stavljen za otpis")
        await inv.save(conn, tid, {"status": to}, did, on=day, writeoff=True)
        if note and to != "free":
            await conn.execute("UPDATE inv_devices SET writeoff_note=$2 WHERE id=$1", did, note)
        if to == "retired":
            out["released"] += len(await conn.fetch(
                """UPDATE inv_license_assignments SET released_on=GREATEST(CURRENT_DATE, assigned_on), updated_at=NOW()
                   WHERE device_id=$1 AND released_on IS NULL RETURNING 1""", did))
        out["items"].append(label)
    return out
