# app/routers/service.py -- ono sto Backplane radi pre povezivanja (inventar posle ide kroz routers/inventory.py)
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import fetch
from app.services import auth, transfer
from app.services.audit import log_event
from app.version import __version__

router = APIRouter(prefix="/api/service", tags=["service"])


class StartIn(BaseModel):
    id: str


class FinishIn(StartIn):
    parts: int
    digest: dict


async def service(user=Depends(auth.get_current_user)) -> dict:
    if user["role"] != "service":
        raise HTTPException(403, "Samo administrator moze ovo")
    return user


async def target(firm: str, user=Depends(service)) -> str:
    await auth.check_tenant_perm(firm, user, "perm_inventory_manage")
    return firm


@router.get("/info")
async def info(user=Depends(service)):
    return {"version": __version__, "firms": [dict(r) for r in await fetch(
        """SELECT id::text, name, (SELECT count(*) FROM inv_devices d WHERE d.tenant_id=t.id AND d.deleted_at IS NULL AND d.status NOT IN ('writeoff', 'retired', 'moved')) AS devices
           FROM tenants t WHERE active ORDER BY created_at""")]}


# INVENTORY_TRANSFER_V1
@router.post("/transfer/{firm}/start")
async def start(body: StartIn, firm: str = Depends(target)):
    return {"done": await transfer.start(firm, body.id)}


@router.post("/transfer/{firm}/part/{seq}")
async def part(seq: int, req: Request, firm: str = Depends(target)):
    try:
        data = await req.json()
    except ValueError:
        data = None
    if not isinstance(data, dict):
        raise HTTPException(400, "Neispravan prenos")
    await transfer.part(firm, seq, data)
    return {"ok": True}


@router.post("/transfer/{firm}/finish")
async def finish(body: FinishIn, req: Request, firm: str = Depends(target), user=Depends(service)):
    counts = await transfer.finish(firm, body.id, body.parts, body.digest)
    await log_event("inventory.transfer", username=user["username"], tenant_id=firm, ip_address=req.client.host if req.client else None, resource_type="inventory", details=counts)
    return counts


@router.delete("/transfer/{firm}")
async def cancel(firm: str = Depends(target)):
    await transfer.cancel(firm)
    return {"ok": True}
