# app/services/inventory_firms.py -- INVENTORY_FIRMS_V1 (18.12.2026): prenos iz firme u firmu iste instalacije
# U staroj firmi ostaje zapis (uredjaj: status 'moved'; licenca: moved_out) sa istorijom, dokumentima i racunom, i vise se ne menja.
# U novoj nastaje nov zapis sa istim podacima. Vracanje u firmu u kojoj takav zapis vec postoji ozivljava njega, pa je istorija celovita.
# moved_firm/moved_on: kod starog zapisa kome je prenet, kod novog od koga je stigao. moved_peer = zapis na drugoj strani.
from datetime import date

from app.services import inventory as inv, inventory_parts as parts
from app.services.inventory import InvError

MAX = 200
SAME = ("asset_id", "kind", "manufacturer", "model", "serial_number", "cpu", "ram", "disk", "os", "screen_size", "resolution", "print_tech", "color", "paper",
        "toner", "scan_type", "power", "battery_type", "battery_on", "bays", "extension", "imei", "plan", "contract_on", "entered_on", "notes")
LIC = ("name", "manufacturer", "vendor", "key_enc", "seats", "purchased_on", "expires_on", "renewal", "notes")


async def move(conn, tid: str, to: str, body: dict, username: str | None) -> dict:
    """body: devices [id], licenses [id], parts [{id, quantity}]. Sve ili nista. Brave: uvek istim redom, da dva prenosa u suprotnim
    smerovima ne cekaju jedan drugog."""
    tid, to = str(tid).lower(), str(to).lower()
    if tid == to:
        raise InvError("Izaberi drugu firmu")
    for x in sorted((tid, to)):
        await inv.lock(conn, x)
    names = {str(r["id"]): r["name"] for r in await conn.fetch("SELECT id, name FROM tenants WHERE id = ANY($1::uuid[]) AND active", [tid, to])}
    if len(names) != 2:
        raise InvError("Firma nije pronadjena")
    devices, licenses = list(dict.fromkeys(map(str, body.get("devices") or []))), list(dict.fromkeys(map(str, body.get("licenses") or [])))
    some = body.get("parts") or []
    if not 0 < len(devices) + len(licenses) + len(some) <= MAX:
        raise InvError("Izaberi sta se prenosi" if not (devices or licenses or some) else "Previse stavki odjednom")
    out = {"to": names[to], "from": names[tid], "items": [], "renamed": [], "released": 0}
    for did in sorted(devices):
        await _device(conn, tid, to, did, names, out)
    for lid in sorted(licenses):
        await _license(conn, tid, to, lid, names, out)
    for p in some:
        await _part(conn, tid, to, p, names, username, out)
    return out


async def _device(conn, tid, to, did, names, out):
    d = await inv.get(conn, tid, did, lock=True)
    if not d:
        raise InvError("Uredjaj nije pronadjen")
    label = d["assetId"] or " ".join(x for x in (d["manufacturer"], d["model"]) if x) or "bez ID-a"
    if d["status"] == "moved":
        raise InvError(inv.MOVED)
    if d["holder"] or d["status"] not in ("free", "service"):
        raise InvError(f"Uredjaj {label} nije slobodan -- prvo ga razduzi")
    out["released"] += len(await conn.fetch("UPDATE inv_license_assignments SET released_on=GREATEST(CURRENT_DATE, assigned_on), updated_at=NOW() WHERE device_id=$1 AND released_on IS NULL RETURNING 1", did))
    back = await conn.fetchrow(
        """SELECT id FROM inv_devices WHERE tenant_id=$1 AND status='moved' AND deleted_at IS NULL
             AND (moved_peer=$2 OR (lower(asset_id)=lower($3) AND serial_number IS NOT DISTINCT FROM $4)) ORDER BY moved_peer=$2 DESC NULLS LAST LIMIT 1 FOR UPDATE""",
        to, did, d["assetId"], d["serialNumber"])
    asset = d["assetId"]
    if asset and await conn.fetchval("SELECT 1 FROM inv_devices WHERE tenant_id=$1 AND lower(asset_id)=lower($2) AND deleted_at IS NULL AND id IS DISTINCT FROM $3", to, asset, back and back["id"]):
        asset = await inv.next_asset_id(conn, to, d["kind"], inv.asset_date(asset) or date.today())
        out["renamed"].append({"from": label, "to": asset})
    src = dict(await conn.fetchrow(f"SELECT {', '.join(SAME)} FROM inv_devices WHERE id=$1", did)) | {"asset_id": asset}
    vals = [src[c] for c in SAME]
    if back:
        new = back["id"]
        await conn.execute(f"""UPDATE inv_devices SET {', '.join(f'{c}=${i}' for i, c in enumerate(SAME, 6))}, status=$2, holder_id=NULL, location_id=NULL, department_id=NULL,
                               moved_firm=$3, moved_on=CURRENT_DATE, moved_peer=$4, updated_at=NOW() WHERE id=$1 AND tenant_id=$5""", new, d["status"], names[tid], did, to, *vals)
    else:
        new = await conn.fetchval(f"""INSERT INTO inv_devices (tenant_id, status, moved_firm, moved_on, moved_peer, {', '.join(SAME)})
                                      VALUES ($1,$2,$3,CURRENT_DATE,$4,{', '.join(f'${i}' for i in range(5, 5 + len(SAME)))}) RETURNING id""", to, d["status"], names[tid], did, *vals)
    await conn.execute("UPDATE inv_devices SET status='moved', moved_firm=$2, moved_on=CURRENT_DATE, moved_peer=$3, location_id=NULL, department_id=NULL, updated_at=NOW() WHERE id=$1", did, names[to], new)
    out["items"].append(label)


async def _license(conn, tid, to, lid, names, out):
    s = await conn.fetchrow("SELECT * FROM inv_licenses WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE", tid, lid)
    if not s:
        raise InvError("Licenca nije pronadjena")
    if s["moved_out"]:
        raise InvError("Licenca je preneta u drugu firmu i vise se ne menja")
    if await conn.fetchval("SELECT 1 FROM inv_license_assignments WHERE license_id=$1 AND released_on IS NULL", lid):
        raise InvError(f"Licenca {s['name']} ima zauzeta mesta -- prvo ih oslobodi")
    back = await conn.fetchval("SELECT id FROM inv_licenses WHERE tenant_id=$1 AND moved_out AND moved_peer=$2 AND deleted_at IS NULL FOR UPDATE", to, lid)
    vals = [s[c] for c in LIC]
    if back:
        new = back
        await conn.execute(f"""UPDATE inv_licenses SET {', '.join(f'{c}=${i}' for i, c in enumerate(LIC, 5))}, moved_out=FALSE, moved_firm=$2, moved_on=CURRENT_DATE, moved_peer=$3, updated_at=NOW()
                               WHERE id=$1 AND tenant_id=$4""", new, names[tid], lid, to, *vals)
    else:
        new = await conn.fetchval(f"""INSERT INTO inv_licenses (tenant_id, moved_firm, moved_on, moved_peer, {', '.join(LIC)})
                                      VALUES ($1,$2,CURRENT_DATE,$3,{', '.join(f'${i}' for i in range(4, 4 + len(LIC)))}) RETURNING id""", to, names[tid], lid, *vals)
    await conn.execute("UPDATE inv_licenses SET moved_out=TRUE, key_enc=NULL, moved_firm=$2, moved_on=CURRENT_DATE, moved_peer=$3, updated_at=NOW() WHERE id=$1", lid, names[to], new)
    out["items"].append(s["name"])


async def _part(conn, tid, to, p, names, username, out):
    if not isinstance(p, dict):
        raise InvError("Deo nije pronadjen")
    note = lambda k, v: f"{k}: {v}"[:200]
    old, delta = await parts.move(conn, tid, str(p.get("id")), {"kind": "out", "quantity": p.get("quantity"), "note": note("Preneto u firmu", names[to])}, username)
    pid = await conn.fetchval(
        """SELECT id FROM inv_parts WHERE tenant_id=$1 AND deleted_at IS NULL AND lower(name)=lower($2) AND lower(coalesce(manufacturer,''))=lower($3)
             AND lower(coalesce(part_number,''))=lower($4) AND lower(coalesce(serial_number,''))=lower($5) ORDER BY created_at LIMIT 1""",
        to, old["name"], old["manufacturer"] or "", old["partNumber"] or "", old["serialNumber"] or "")
    if not pid:
        new, _ = await parts.save(conn, to, {k: old[k] for k in ("name", "category", "manufacturer", "partNumber", "serialNumber", "notes")}, username=username)
        pid = new["id"]
    await parts.move(conn, to, str(pid), {"kind": "in", "quantity": -delta, "note": note("Preneto iz firme", names[tid])}, username)
    out["items"].append(f"{old['name']} × {-delta}")
