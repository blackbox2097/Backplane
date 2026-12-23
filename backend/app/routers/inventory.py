# app/routers/inventory.py -- INVENTORY_V1 (16.12.2026): inventar opreme (pravila su u services/inventory.py)
import asyncio
import json
import uuid
from urllib.parse import quote, unquote
from datetime import date

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from app.database import get_pool, fetch
from app.services import inventory as inv, inventory_docs as docs, inventory_firms as firms, inventory_licenses as lic, inventory_parts as parts, inventory_purchases as buy, inventory_writeoff as off
from app.services.audit import log_event
from app.services.auth import central_only, check_tenant_perm, confirm_admin, get_current_user
from app.services.bgtasks import create_bg_task
from app.services.i18n import lang_of, translate
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/api/tenants/{tid}/inventory", tags=["inventory"])
PERM = "perm_inventory_manage"


class RefIn(BaseModel):
    kind: str
    name: str


class RefEdit(BaseModel):
    name: str | None = None
    mergeInto: str | None = None


class ImportIn(BaseModel):
    rows: list[dict] = []
    parts: list[dict] = []      # INVENTORY_EXCEL_V2: list Rezervni delovi
    apply: bool = False


async def _log(action, tid, req, user, rid=None, **details):
    await log_event(action, user_id=user["id"], username=user.get("username"), tenant_id=tid,
                    ip_address=req.client.host if req.client else None, resource_type="inventory",
                    resource_id=rid, details=details)
    # INVENTORY_LIVE_V1: posle svakog upisa (transakcija je vec potvrdjena) otvorene stranice osvezavaju listu
    create_bg_task(ws_manager.broadcast("inventory", {"tenantId": tid}, tenant_id=tid))


class _tx:
    """Transakcija; InvError -> 400, dupli ID i istovremena izmena -> 409, neispravan UUID -> 404.
    _tx(tid) = upis: prvo zakljucava inventar tenanta (INVENTORY_REV_V1); _tx() = citanje; dry = sve provere, bez upisa."""
    def __init__(self, tid: str | None = None, dry: bool = False):
        self.tid, self.dry = tid, dry

    async def __aenter__(self):
        self.pool = await get_pool()
        self.conn = await self.pool.acquire()
        self.tx = self.conn.transaction()
        await self.tx.start()
        if self.tid:
            await inv.lock(self.conn, self.tid)
        return self.conn

    async def __aexit__(self, typ, e, tb):
        try:
            await (self.tx.rollback() if typ or self.dry else self.tx.commit())
        finally:
            await self.pool.release(self.conn)
        if isinstance(e, inv.Conflict):
            raise HTTPException(409, str(e))
        if isinstance(e, inv.InvError):
            raise HTTPException(404 if "nije pronadjen" in str(e) else 400, str(e))
        if isinstance(e, asyncpg.UniqueViolationError):
            raise HTTPException(409, "ID vec ima drugi uredjaj" if "asset" in (e.constraint_name or "") else "Naziv vec postoji u spisku")
        if isinstance(e, asyncpg.DataError):
            raise HTTPException(404, "Uredjaj nije pronadjen")


def _title(d: dict) -> str:
    return d.get("assetId") or " ".join(x for x in (d.get("manufacturer"), d.get("model")) if x) or "—"


# ── uredjaji ─────────────────────────────────────────────────────────────────
@router.get("/devices")
async def list_devices(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(inv.SELECT + " ORDER BY h.name NULLS LAST, d.asset_id", tid)]


@router.get("/next-id")
async def next_id(tid: str, kind: str = "LT", day: date | None = None, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    async with _tx() as c:
        return {"assetId": await inv.next_asset_id(c, tid, kind, day or date.today())}


@router.get("/devices/{did}")
async def get_device(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    async with _tx() as c:
        d = await inv.get(c, tid, did)
        if not d:
            raise inv.InvError("Uredjaj nije pronadjen")
    return d


@router.get("/devices/{did}/history")
async def history(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    try:
        rows = await fetch(
            """SELECT a.id, h.name AS holder, h.kind AS "holderKind", l.name AS location, p.name AS department,
                      a.from_on AS "fromOn", a.to_on AS "toOn", a.open,
                      a.issue_doc_id AS "issueDocId", di.number AS "issueDoc", a.return_doc_id AS "returnDocId", dr.number AS "returnDoc"
               FROM inv_assignments a JOIN inv_refs h ON h.id = a.holder_id
               LEFT JOIN inv_refs l ON l.id = a.location_id LEFT JOIN inv_refs p ON p.id = a.department_id
               LEFT JOIN inv_documents di ON di.id = a.issue_doc_id LEFT JOIN inv_documents dr ON dr.id = a.return_doc_id
               WHERE a.tenant_id=$1 AND a.device_id=$2 AND a.deleted_at IS NULL
               ORDER BY a.open DESC, a.to_on DESC NULLS LAST, a.created_at DESC""", tid, did)
    except asyncpg.DataError:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    return [dict(r) for r in rows]


@router.post("/devices", status_code=201)
async def create_device(tid: str, body: dict, req: Request, check: bool = False, user=Depends(get_current_user)):
    """INVENTORY_WIZARD_V1: check=true proverava podatke bez upisa (prvi korak unosa); body.purchaseId vezuje za nabavku."""
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid, dry=check) as c:
        did, _ = await inv.save(c, tid, body)
        if body.get("purchaseId"):
            await buy.set_items(c, tid, body["purchaseId"], [{"type": "device", "id": did}], True)
        d = await inv.get(c, tid, did)
    if check:
        return {"ok": True}
    await _log("inventory.create", tid, req, user, did, name=_title(d), holder=d["holder"])
    return d


@router.put("/devices/{did}")
async def update_device(tid: str, did: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        _, changes = await inv.save(c, tid, body, did, base_rev=body.get("baseRev"))
        d = await inv.get(c, tid, did)
    if changes:
        await _log("inventory.update", tid, req, user, did, name=_title(d), changes=changes)
    return d


@router.delete("/devices/{did}")
async def delete_device(tid: str, did: str, req: Request, baseRev: int | None = None, user=Depends(get_current_user)):
    """Za pogresan unos; uredjaj koji vise nije u upotrebi ide u otpis."""
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        d = await inv.get(c, tid, did, lock=True)
        if not d:
            raise inv.InvError("Uredjaj nije pronadjen")
        if baseRev is not None and d["rev"] != baseRev:
            raise inv.Conflict("Uredjaj je u medjuvremenu promenjen")
        await c.execute("UPDATE inv_devices SET deleted_at=NOW(), updated_at=NOW() WHERE id=$1", did)
        await c.execute("UPDATE inv_assignments SET open=false, to_on=CURRENT_DATE, updated_at=NOW() WHERE device_id=$1 AND open", did)
        await c.execute("UPDATE inv_license_assignments SET released_on=GREATEST(CURRENT_DATE, assigned_on), updated_at=NOW() WHERE device_id=$1 AND released_on IS NULL", did)
    await _log("inventory.delete", tid, req, user, did, name=_title(d), holder=d["holder"])
    return {"ok": True}


@router.post("/writeoff")
async def write_off(tid: str, body: dict, req: Request, user=Depends(get_current_user)):
    """INVENTORY_WRITEOFF_V1: body: ids, to (writeoff | retired | free), note?, day?"""
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        r = await off.change(c, tid, body)
    names = ", ".join(r["items"][:20]) + (" …" if len(r["items"]) > 20 else "")
    await _log({"writeoff": "inventory.writeoff", "retired": "inventory.retire", "free": "inventory.writeoff_cancel"}[body["to"]],
               tid, req, user, body["ids"][0] if len(r["items"]) == 1 else None, name=names)
    return r


@router.post("/move")
async def move_to_firm(tid: str, body: dict, req: Request, user=Depends(get_current_user)):
    """INVENTORY_FIRMS_V1: prenos u drugu firmu; potrebna je dozvola za izmene u obe. body: to, devices, licenses, parts."""
    try:
        to = str(uuid.UUID(str(body.get("to"))))
    except ValueError:
        raise HTTPException(400, "Izaberi drugu firmu")
    await check_tenant_perm(tid, user, PERM)
    await check_tenant_perm(to, user, PERM)
    async with _tx() as c:
        r = await firms.move(c, tid, to, body, user.get("username"))
    names = ", ".join(r["items"][:20]) + (" …" if len(r["items"]) > 20 else "")
    await _log("inventory.move_out", tid, req, user, None, name=f"{names} → {r['to']}")
    await _log("inventory.move_in", to, req, user, None, name=f"{names} ← {r['from']}")
    return r


@router.post("/import")
async def import_devices(tid: str, body: ImportIn, req: Request, user=Depends(get_current_user)):
    """apply=false: samo pregled (nista se ne upisuje). apply=true: sve ili nista; red sa greskom prekida uvoz."""
    await check_tenant_perm(tid, user, PERM)
    central_only(user)
    total = len(body.rows) + len(body.parts)
    if not total or total > inv.MAX_ROWS:
        raise HTTPException(400, "Fajl nema redova za uvoz" if not total else "Fajl ima previse redova")
    async with _tx(tid, dry=not body.apply) as c:
        res = await inv.run_import(c, tid, body.rows, body.apply)
        res += await parts.run_import(c, tid, body.parts, user.get("username"))
        if body.apply and any(r["error"] for r in res):
            raise inv.InvError("Uvoz nije uradjen: neki redovi imaju gresku. Ponovo otvori fajl")
    for r in res:
        r["error"] = translate(r["error"], lang_of(req))
    n = {a: sum(r["action"] == a for r in res) for a in ("new", "update", "same", "error")}
    if body.apply and n["new"] + n["update"]:
        await _log("inventory.import", tid, req, user, None, added=n["new"], updated=n["update"])
    return {"rows": res, "counts": n, "parts": len(body.parts)}   # parts: po tome interfejs zna da server ume i delove


# ── rezervni delovi (INVENTORY_PARTS_V1, pravila u services/inventory_parts.py) ──
@router.get("/parts")
async def list_parts(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(parts.SELECT + " ORDER BY p.category NULLS LAST, p.name", tid)]


@router.post("/parts", status_code=201)
async def create_part(tid: str, body: dict, req: Request, check: bool = False, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid, dry=check) as c:
        p, _ = await parts.save(c, tid, body, username=user.get("username"))
    if check:
        return {"ok": True}
    await _log("inventory.part_create", tid, req, user, str(p["id"]), name=f"{p['name']}: {p['quantity']}")
    return p


@router.put("/parts/{pid}")
async def update_part(tid: str, pid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p, changes = await parts.save(c, tid, body, pid, base_rev=body.get("baseRev"))
    if changes:
        await _log("inventory.part_update", tid, req, user, pid, name=p["name"], changes=changes)
    return p


@router.delete("/parts/{pid}")
async def delete_part(tid: str, pid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p = await parts.get(c, tid, pid)
        await c.execute("UPDATE inv_parts SET deleted_at=NOW(), updated_at=NOW() WHERE id=$1", pid)
    await _log("inventory.part_delete", tid, req, user, pid, name=p["name"])
    return {"ok": True}


@router.post("/parts/{pid}/moves", status_code=201)
async def move_part(tid: str, pid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p, delta = await parts.move(c, tid, pid, body, user.get("username"))
    await _log("inventory.part_move", tid, req, user, pid, name=f"{p['name']}: {delta:+d} → {p['quantity']}")
    return p


async def _moves(where: str, tid: str, rid: str):
    try:
        return [dict(r) for r in await fetch(
            f"""SELECT m.id, m.kind, m.delta, m.quantity_after AS "quantityAfter", m.moved_on AS "movedOn", m.note, m.created_by AS "createdBy",
                       p.name AS part, d.asset_id AS "assetId", NULLIF(concat_ws(' ', d.manufacturer, d.model), '') AS device, m.device_id AS "deviceId"
                FROM inv_part_moves m JOIN inv_parts p ON p.id = m.part_id LEFT JOIN inv_devices d ON d.id = m.device_id
                WHERE m.tenant_id=$1 AND {where}=$2 ORDER BY m.rev DESC LIMIT 200""", tid, rid)]
    except asyncpg.DataError:
        raise HTTPException(404, "Deo nije pronadjen")


@router.get("/parts/{pid}/moves")
async def part_moves(tid: str, pid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return await _moves("m.part_id", tid, pid)


@router.get("/devices/{did}/parts")
async def device_parts(tid: str, did: str, user=Depends(get_current_user)):
    """Delovi ugradjeni u uredjaj."""
    await check_tenant_perm(tid, user)
    return await _moves("m.device_id", tid, did)


# ── licence (INVENTORY_LICENSES_V1, pravila u services/inventory_licenses.py) ──
@router.get("/licenses")
async def list_licenses(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(lic.SELECT + " ORDER BY lower(s.name), s.created_at", tid)]


@router.post("/licenses", status_code=201)
async def create_license(tid: str, body: dict, req: Request, check: bool = False, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid, dry=check) as c:
        s, _ = await lic.save(c, tid, body)
        if body.get("purchaseId"):
            await buy.set_items(c, tid, body["purchaseId"], [{"type": "license", "id": str(s["id"])}], True)
            s = await lic.get(c, tid, str(s["id"]))
    if check:
        return {"ok": True}
    await _log("inventory.license_create", tid, req, user, str(s["id"]), name=s["name"])
    return s


@router.put("/licenses/{lid}")
async def update_license(tid: str, lid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        s, changes = await lic.save(c, tid, body, lid, base_rev=body.get("baseRev"))
    if changes:
        await _log("inventory.license_update", tid, req, user, lid, name=s["name"], changes=changes)
    return s


@router.delete("/licenses/{lid}")
async def delete_license(tid: str, lid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        s = await lic.get(c, tid, lid)
        await c.execute("UPDATE inv_license_assignments SET released_on=GREATEST(CURRENT_DATE, assigned_on), updated_at=NOW() WHERE license_id=$1 AND released_on IS NULL", lid)
        await c.execute("UPDATE inv_licenses SET deleted_at=NOW(), key_enc=NULL, updated_at=NOW() WHERE id=$1", lid)
    await _log("inventory.license_delete", tid, req, user, lid, name=s["name"])
    return {"ok": True}


@router.get("/licenses/{lid}/key")
async def license_key(tid: str, lid: str, req: Request, user=Depends(get_current_user)):
    """Kljuc vidi samo ko sme da menja inventar, i svaki prikaz ostaje u dnevniku."""
    await check_tenant_perm(tid, user, PERM)
    async with _tx() as c:
        name, key = await lic.key_of(c, tid, lid)
    await log_event("inventory.license_key", user_id=user["id"], username=user.get("username"), tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="inventory", resource_id=lid, details={"name": name})
    return Response(json.dumps({"key": key}), media_type="application/json", headers={"Cache-Control": "no-store"})


class KeysIn(BaseModel):
    password: str = ""
    ids: list[str]


@router.post("/licenses/keys")
async def license_keys(tid: str, body: KeysIn, req: Request, user=Depends(get_current_user)):
    """INVENTORY_EXCEL_V2: kljucevi za izvoz u Excel. Samo administrator, uz ponovo upisanu lozinku; ostaje u dnevniku."""
    await check_tenant_perm(tid, user, PERM)
    await confirm_admin(user, body.password)
    async with _tx() as c:
        keys = await lic.all_keys(c, tid, body.ids)
    await log_event("inventory.license_keys_export", user_id=user["id"], username=user.get("username"), tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="inventory", resource_id=None, details={"name": str(len(keys))})
    return Response(json.dumps(keys), media_type="application/json", headers={"Cache-Control": "no-store"})


@router.get("/licenses/{lid}/assignments")
async def license_assignments(tid: str, lid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return await _assigned(" AND a.license_id=$2 ORDER BY a.released_on DESC NULLS FIRST, a.rev DESC LIMIT 500", tid, lid)


@router.get("/devices/{did}/licenses")
async def device_licenses(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return await _assigned(" AND a.device_id=$2 AND a.released_on IS NULL ORDER BY s.name", tid, did)


async def _assigned(where: str, tid: str, rid: str):
    try:
        return [dict(r) for r in await fetch(lic.ASSIGNED + where, tid, rid)]
    except asyncpg.DataError:
        raise HTTPException(404, "Licenca nije pronadjena")


@router.post("/licenses/{lid}/assignments", status_code=201)
async def assign_license(tid: str, lid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        r = await lic.assign(c, tid, lid, body, user.get("username"))
    await _log("inventory.license_assign", tid, req, user, lid, name=f"{r['name']} → {r['to']}")
    return {"ok": True}


@router.delete("/licenses/{lid}/assignments/{aid}")
async def release_license(tid: str, lid: str, aid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        r = await lic.release(c, tid, lid, aid)
    await _log("inventory.license_release", tid, req, user, lid, name=f"{r['name']} ← {r['to']}")
    return {"ok": True}


# ── nabavke (INVENTORY_PURCHASES_V1, pravila u services/inventory_purchases.py) ──
@router.get("/purchases")
async def list_purchases(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(buy.SELECT + " ORDER BY p.purchased_on DESC, p.created_at DESC", tid)]


@router.post("/purchases", status_code=201)
async def create_purchase(tid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p, _ = await buy.save(c, tid, body)
    await _log("inventory.purchase_create", tid, req, user, str(p["id"]), name=buy.label(p))
    return p


@router.get("/purchase-items")
async def free_items(tid: str, user=Depends(get_current_user)):
    """Stavke koje jos nisu vezane ni za jednu nabavku."""
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(buy.ITEMS, tid, None)]


@router.put("/purchases/{pid}")
async def update_purchase(tid: str, pid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p, changes = await buy.save(c, tid, body, pid, base_rev=body.get("baseRev"))
    if changes:
        await _log("inventory.purchase_update", tid, req, user, pid, name=buy.label(p), changes=changes)
    return p


@router.delete("/purchases/{pid}")
async def delete_purchase(tid: str, pid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p = await buy.delete(c, tid, pid)
    await _log("inventory.purchase_delete", tid, req, user, pid, name=buy.label(p))
    return {"ok": True}


@router.get("/purchases/{pid}/items")
async def purchase_items(tid: str, pid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    try:
        return [dict(r) for r in await fetch(buy.ITEMS, tid, pid)]
    except asyncpg.DataError:
        raise HTTPException(404, "Nabavka nije pronadjena")


@router.post("/purchases/{pid}/items")
async def link_items(tid: str, pid: str, body: dict, req: Request, user=Depends(get_current_user)):
    """body: {items: [{type, id}], remove?: true}"""
    await check_tenant_perm(tid, user, PERM)
    link = not body.get("remove")
    async with _tx(tid) as c:
        p, n = await buy.set_items(c, tid, pid, body.get("items"), link)
    if n:
        await _log("inventory.purchase_items", tid, req, user, pid, name=f"{buy.label(p)} ({'+' if link else '-'}{n})")
    return {"count": n}


@router.put("/purchases/{pid}/file")
async def upload_file(tid: str, pid: str, req: Request, user=Depends(get_current_user)):
    """Telo zahteva je sam PDF, a naziv je u zaglavlju X-File-Name (URL kodiran)."""
    await check_tenant_perm(tid, user, PERM)
    data = bytearray()
    async for chunk in req.stream():
        data += chunk
        if len(data) > buy.MAX_FILE:
            raise HTTPException(413, "Fajl je prevelik (najvise 5 MB)")
    async with _tx(tid) as c:
        p = await buy.set_file(c, tid, pid, unquote(req.headers.get("x-file-name", "")), bytes(data))
    await _log("inventory.purchase_file", tid, req, user, pid, name=buy.label(p))
    return {"ok": True}


@router.delete("/purchases/{pid}/file")
async def remove_file(tid: str, pid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        p = await buy.drop_file(c, tid, pid)
    await _log("inventory.purchase_file_delete", tid, req, user, pid, name=buy.label(p))
    return {"ok": True}


@router.get("/purchases/{pid}/file")
async def get_file(tid: str, pid: str, user=Depends(get_current_user)):
    """Racun ima cene, pa ga otvara samo ko sme da menja inventar."""
    await check_tenant_perm(tid, user, PERM)
    async with _tx() as c:
        f = await c.fetchrow("SELECT name, data FROM inv_purchase_files WHERE tenant_id=$1 AND purchase_id=$2 AND data IS NOT NULL", tid, pid)
        if not f:
            raise inv.InvError("Fajl nije pronadjen")
    return Response(f["data"], media_type="application/pdf", headers={"Content-Disposition": f"inline; filename*=UTF-8''{quote(f['name'])}",
                                                                     "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})


# ── spiskovi ─────────────────────────────────────────────────────────────────
@router.get("/refs")
async def list_refs(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(
        """SELECT r.id, r.kind, r.name,
                  (SELECT COUNT(*) FROM inv_devices d WHERE d.deleted_at IS NULL AND r.id IN (d.holder_id, d.location_id, d.department_id))
                  + (SELECT COUNT(*) FROM inv_parts p WHERE p.deleted_at IS NULL AND p.location_id = r.id)
                  + (SELECT COUNT(*) FROM inv_license_assignments x WHERE x.released_on IS NULL AND x.holder_id = r.id) AS used,
                  EXISTS (SELECT 1 FROM inv_assignments a WHERE a.deleted_at IS NULL AND r.id IN (a.holder_id, a.location_id, a.department_id)) AS "inHistory"
           FROM inv_refs r WHERE r.tenant_id=$1 AND r.deleted_at IS NULL ORDER BY r.name""", tid)]


@router.post("/refs", status_code=201)
async def create_ref(tid: str, body: RefIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    name = inv.clean(body.name)
    async with _tx(tid) as c:
        if body.kind not in inv.REF_KINDS or not name or len(name) > 200:
            raise inv.InvError("Naziv je obavezan")
        r = await c.fetchrow("INSERT INTO inv_refs (tenant_id, kind, name) VALUES ($1,$2,$3) RETURNING id, kind, name", tid, body.kind, name)
    await _log("inventory.ref_create", tid, req, user, str(r["id"]), name=name, kind=body.kind)
    return dict(r)


@router.put("/refs/{rid}")
async def update_ref(tid: str, rid: str, body: RefEdit, req: Request, user=Depends(get_current_user)):
    """Promena naziva, ili spajanje (mergeInto): sve sa ove stavke prelazi na drugu istog spiska."""
    await check_tenant_perm(tid, user, PERM)
    q = "SELECT id, kind, name FROM inv_refs WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE"
    async with _tx(tid) as c:
        old = await c.fetchrow(q, tid, rid)
        if not old:
            raise inv.InvError("Stavka nije pronadjena")
        if body.mergeInto:
            to = await c.fetchrow(q, tid, body.mergeInto)
            group = ("person", "place") if old["kind"] in ("person", "place") else (old["kind"],)
            if not to or to["id"] == old["id"] or to["kind"] not in group:
                raise inv.InvError("Stavka moze da se spoji samo sa drugom stavkom istog spiska")
            for col in ("holder_id", "location_id", "department_id"):
                await c.execute(f"UPDATE inv_devices SET {col}=$2, updated_at=NOW() WHERE {col}=$1", old["id"], to["id"])
                await c.execute(f"UPDATE inv_assignments SET {col}=$2, updated_at=NOW() WHERE {col}=$1", old["id"], to["id"])
            await c.execute("UPDATE inv_license_assignments SET holder_id=$2, updated_at=NOW() WHERE holder_id=$1", old["id"], to["id"])
            await c.execute("UPDATE inv_parts SET location_id=$2, updated_at=NOW() WHERE location_id=$1", old["id"], to["id"])
            await c.execute("UPDATE inv_refs SET deleted_at=NOW(), updated_at=NOW() WHERE id=$1", old["id"])
            name = to["name"]
        else:
            name = inv.clean(body.name)
            if not name or len(name) > 200:
                raise inv.InvError("Naziv je obavezan")
            await c.execute("UPDATE inv_refs SET name=$2, updated_at=NOW() WHERE id=$1", old["id"], name)
    await _log("inventory.ref_merge" if body.mergeInto else "inventory.ref_update", tid, req, user, rid,
               **{"name": name, "from": old["name"], "kind": old["kind"]})
    return {"ok": True}


@router.delete("/refs/{rid}")
async def delete_ref(tid: str, rid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        r = await c.fetchrow("SELECT id, name, kind FROM inv_refs WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE", tid, rid)
        if not r:
            raise inv.InvError("Stavka nije pronadjena")
        if await c.fetchval("SELECT EXISTS (SELECT 1 FROM inv_devices WHERE deleted_at IS NULL AND $1 IN (holder_id, location_id, department_id)) OR EXISTS (SELECT 1 FROM inv_parts WHERE deleted_at IS NULL AND location_id = $1) OR EXISTS (SELECT 1 FROM inv_license_assignments WHERE released_on IS NULL AND holder_id = $1)", r["id"]):
            raise inv.InvError("Stavka se koristi -- spoji je sa drugom")
        await c.execute("UPDATE inv_refs SET deleted_at=NOW(), updated_at=NOW() WHERE id=$1", r["id"])   # istorija i dalje pokazuje naziv
    await _log("inventory.ref_delete", tid, req, user, rid, name=r["name"], kind=r["kind"])
    return {"ok": True}


# ── revers i razduzenje (INVENTORY_DOCS_V1, pravila u services/inventory_docs.py) ──
class CompanyIn(BaseModel):
    name: str
    address: str | None = None
    language: str = "sr"
    logo: str | None = None     # data URL ili base64; None uz keepLogo=true ostavlja postojeci
    keepLogo: bool = True


@router.get("/company")
async def get_company(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    async with _tx() as c:
        return await docs.company(c, tid)


@router.put("/company")
async def put_company(tid: str, body: CompanyIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        await docs.save_company(c, tid, body.name, body.address, body.language, body.logo, body.keepLogo and not body.logo)
        out = await docs.company(c, tid)
    await _log("inventory.company", tid, req, user, None, name=out["name"])
    return out


@router.put("/codes")
async def put_codes(tid: str, body: dict, req: Request, user=Depends(get_current_user)):
    """INVENTORY_KINDS_V1: oznake vrsta u ID-u, npr. {"LT": "NB"}; prazno = podrazumevana."""
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        out = await inv.save_codes(c, tid, body)
    await _log("inventory.codes", tid, req, user, None, name=", ".join(out.values()))
    return out


@router.get("/documents")
async def list_documents(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(
        """SELECT d.id, d.kind, d.number, d.doc_date AS "docDate", d.content->>'holder' AS holder, d.content->>'holderKind' AS "holderKind",
                  (SELECT jsonb_agg(jsonb_build_object('assetId', i->>'assetId', 'manufacturer', i->>'manufacturer', 'model', i->>'model') ORDER BY n)
                   FROM jsonb_array_elements(d.content->'items') WITH ORDINALITY x(i, n)) AS items,
                  d.created_by AS "createdBy", d.created_at AS "createdAt", d.voided_at AS "voidedAt", d.voided_by AS "voidedBy"
           FROM inv_documents d WHERE d.tenant_id=$1 ORDER BY d.doc_date DESC, d.created_at DESC""", tid)]


@router.post("/documents", status_code=201)
async def create_document(tid: str, body: dict, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        d = await docs.create(c, tid, body, user.get("username"))
    await _log("inventory.doc_" + d["kind"], tid, req, user, d["id"], name=d["number"], holder=d["holder"], count=d["count"])
    return d


@router.get("/documents/{doc_id}/pdf")
async def document_pdf(tid: str, doc_id: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    async with _tx() as c:
        d = await c.fetchrow("SELECT * FROM inv_documents WHERE tenant_id=$1 AND id=$2", tid, doc_id)
        if not d:
            raise inv.InvError("Dokument nije pronadjen")
    pdf = await asyncio.to_thread(docs.render_pdf, dict(d))
    name = ("Revers" if d["kind"] == "issue" else "Razduzenje") + f"_{d['number']}.pdf"
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{name}"'})


@router.post("/documents/{doc_id}/void")
async def void_document(tid: str, doc_id: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, PERM)
    async with _tx(tid) as c:
        d = await docs.void(c, tid, doc_id, user.get("username"))
    await _log("inventory.doc_void", tid, req, user, doc_id, name=d["number"], holder=d["holder"])
    return {"ok": True}
