# app/routers/account.py -- LOGIN_MFA_V1: drugi korak prijave za sopstveni nalog (korisnik je vec prijavljen)
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import execute, fetchrow, fetchval
from app.services import auth, mfa
from app.services.audit import log_event
from app.version import __version__

router = APIRouter(prefix="/api/account", tags=["account"])


class ConfirmIn(BaseModel):
    password: str = ""
    code: str = ""


def ip(req: Request):
    return req.client.host if req.client else None


async def me(user=Depends(auth.get_current_user)) -> dict:
    if user["role"] == "service":
        raise HTTPException(403, "Nemate dozvolu za izmene")
    return user


async def _confirm(user: dict, body: ConfirmIn, req: Request) -> bool:
    """Lozinka, a ako je drugi korak ukljucen i kod. Vraca da li je ukljucen."""
    r = await fetchrow("SELECT password_hash, totp_secret IS NOT NULL AS has_mfa FROM users WHERE id=$1", user["id"])
    await mfa.attempt("password", user["username"], ip(req))
    if not await auth.verify_password(body.password, r["password_hash"]):
        raise HTTPException(400, "Lozinka tvog naloga nije ispravna")
    await mfa.clear("password", user["username"], ip(req))
    if r["has_mfa"]:
        await mfa.attempt("code", user["username"], ip(req))
        if not await mfa.check(user["id"], body.code):
            raise HTTPException(400, "Kod nije ispravan")
        await mfa.clear("code", user["username"], ip(req))
    return r["has_mfa"]


async def _log(action, user, req):
    await log_event(action, user_id=user["id"], username=user["username"], ip_address=ip(req))


@router.put("/news")
async def news(user=Depends(me)):
    """ITVENTAR_NEWS_V1: korisnik je zatvorio "Sta je novo"."""
    await execute("UPDATE users SET news_seen=$2 WHERE id=$1", user["id"], __version__)
    return {"ok": True}


@router.put("/welcome")
async def welcome(user=Depends(me)):
    """ITVENTAR_GUIDE_V1: zatvoren prozor koji posle prve prijave predlaze uputstvo."""
    await execute("UPDATE users SET welcome=FALSE WHERE id=$1", user["id"])
    return {"ok": True}


@router.get("/mfa")
async def status(user=Depends(me)):
    return {"enabled": await fetchval("SELECT totp_secret IS NOT NULL FROM users WHERE id=$1", user["id"]), "required": await mfa.required(user["role"]),
            "codesLeft": await fetchval("SELECT COUNT(*) FROM user_recovery WHERE user_id=$1", user["id"])}


@router.post("/mfa/setup")
async def setup(body: ConfirmIn, req: Request, user=Depends(me)):
    await _confirm(user, body, req)
    return await mfa.start(user["id"], user["username"], auth.host(req))


@router.post("/mfa/enable")
async def enable(body: ConfirmIn, req: Request, user=Depends(me)):
    """Ostali uredjaji se odjavljuju."""
    await mfa.attempt("code", user["username"], ip(req))
    codes = await mfa.enable(user["id"], body.code)
    if not codes:
        raise HTTPException(400, "Kod nije ispravan")
    await mfa.clear("code", user["username"], ip(req))
    await auth.drop_sessions(user["id"], keep=user["sid"])
    await _log("auth.mfa_on", user, req)
    return {"recoveryCodes": codes, "ok": True}


@router.post("/mfa/codes")
async def codes(body: ConfirmIn, req: Request, user=Depends(me)):
    if not await _confirm(user, body, req):
        raise HTTPException(400, "Prijava u dva koraka nije ukljucena")
    await _log("auth.mfa_codes", user, req)
    return {"recoveryCodes": await mfa.new_codes(user["id"])}


@router.post("/mfa/disable")
async def disable(body: ConfirmIn, req: Request, user=Depends(me)):
    if await mfa.required(user["role"]):
        raise HTTPException(400, "Prijava u dva koraka je obavezna za tvoj nalog")
    await _confirm(user, body, req)
    await mfa.reset(user["id"])
    await _log("auth.mfa_off", user, req)
    return {"ok": True}
