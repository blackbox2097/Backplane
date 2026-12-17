# app/routers/service.py -- ono sto Server Manager pita pre povezivanja (inventar ide kroz routers/inventory.py)
from fastapi import APIRouter, Depends, HTTPException

from app.database import fetch
from app.services import auth
from app.version import __version__

router = APIRouter(prefix="/api/service", tags=["service"])


@router.get("/info")
async def info(user=Depends(auth.get_current_user)):
    if user["role"] != "service":
        raise HTTPException(403, "Samo administrator moze ovo")
    return {"version": __version__, "firms": [dict(r) for r in await fetch("SELECT id, name FROM tenants WHERE active ORDER BY created_at")]}
