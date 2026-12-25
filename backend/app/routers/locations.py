# app/routers/locations.py -- LOCATIONS_V1 (25.12.2026): spisak lokacija za Mrezne uredjaje i mapu mreze
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.database import fetch, get_pool
from app.services import locations as loc
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/api/tenants", tags=["locations"])


@router.get("/{tid}/locations")
async def list_locations(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    used = await loc.usage(tid)
    titles = {r["location"]: r["title"] for r in await fetch("SELECT location, title FROM topo_maps WHERE tenant_id=$1 AND title IS NOT NULL", tid)}
    return [{"name": n, "title": titles.get(n), "devices": used.get(n, 0)} for n in await loc.names(tid)]


class Row(BaseModel):
    old: str | None = Field(None, max_length=200)          # null = nova
    name: str = Field(max_length=200)


class LocationsIn(BaseModel):
    rows: list[Row] = Field(max_length=500)                # redom kojim treba da stoje
    removed: list[str] = Field([], max_length=500)


@router.put("/{tid}/locations")
async def save_locations(tid: str, body: LocationsIn, req: Request, user=Depends(get_current_user)):
    """Ceo spisak odjednom. Lokacija koja nije pomenuta (dodao je neko drugi) ostaje, na kraju."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    rows = [(r.old, r.name.strip()) for r in body.rows]
    known = set(await loc.names(tid))
    rows = [(o, n) for o, n in rows if o is None or o in known]
    if any(not n for _o, n in rows):
        raise HTTPException(400, "Naziv lokacije je obavezan")
    rest = known - {o for o, _n in rows if o} - set(body.removed)
    final = [n for _o, n in rows] + sorted(rest)
    if len({n.lower() for n in final}) < len(final):
        raise HTTPException(409, "Lokacija sa tim nazivom vec postoji")
    gone = [n for n in body.removed if n in known and n not in {o for o, _n in rows}]
    used = await loc.usage(tid) if gone else {}
    for n in gone:
        if used.get(n):
            raise HTTPException(400, f"Lokacija {n} nije prazna, prvo premesti ili obrisi njene uredjaje")
    changed = [(o, n) for o, n in rows if o and o != n]
    new = [n for o, n in rows if o is None]
    async with (await get_pool()).acquire() as con, con.transaction():
        await con.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"loc:{tid}")
        for n in gone:
            await con.execute("DELETE FROM network_locations WHERE tenant_id=$1 AND name=$2", tid, n)
            await con.execute("DELETE FROM topo_maps WHERE tenant_id=$1 AND location=$2", tid, n)
        await loc.rename(con, tid, changed)
        for n in new:
            await loc.ensure(con, tid, n)
        await con.executemany("UPDATE network_locations SET sort=$3 WHERE tenant_id=$1 AND name=$2", [(tid, n, i) for i, (_o, n) in enumerate(rows)])
        await con.execute("UPDATE network_locations SET sort=NULL WHERE tenant_id=$1 AND name = ANY($2)", tid, sorted(rest))
    text = [f"+ {n}" for n in new] + [f"{o} → {n}" for o, n in changed] + [f"− {n}" for n in gone]
    if text:
        await log_event("networkdevice.locations", user_id=user["id"], username=user.get("username"), tenant_id=tid,
                        ip_address=req.client.host if req.client else None, resource_type="network_location", details={"name": ", ".join(text)})
    await ws_manager.broadcast("topology", {"tenantId": tid, "running": False}, tenant_id=tid)
    return await list_locations(tid, user)
