# app/routers/auth.py -- odgovori su istog oblika kao u Server Manageru (services/api.js i store)
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import execute, fetch, fetchrow, fetchval
from app.services import auth
from app.services.audit import log_event

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    username: str
    password: str


class RefreshIn(BaseModel):
    refreshToken: str | None = None


class PasswordIn(BaseModel):
    currentPassword: str
    newPassword: str


class LanguageIn(BaseModel):
    language: str


def ip(req: Request):
    return req.client.host if req.client else None


async def firms_for(user: dict) -> list[dict]:
    return [dict(r) for r in await fetch(
        """SELECT t.id, t.name, t.color, ($2 OR ut.can_edit) AS perm_inventory_manage
           FROM tenants t LEFT JOIN user_tenants ut ON ut.tenant_id = t.id AND ut.user_id = $1
           WHERE t.active AND ($2 OR ut.user_id IS NOT NULL) ORDER BY lower(t.name)""", user["id"], user["role"] == "admin")]


@router.post("/login")
async def login(body: LoginIn, req: Request):
    name = body.username.strip()[:100]
    bad = await fetchval(
        "SELECT COUNT(*) FROM audit_log WHERE action='auth.login_failed' AND username=lower($1) AND occurred_at > NOW() - INTERVAL '15 minutes'", name)
    if bad >= 5:
        raise HTTPException(429, "Previse neuspesnih pokusaja. Pokusaj ponovo za 15 minuta.")
    u = await fetchrow("SELECT id, username, password_hash, full_name, role, language FROM users WHERE lower(username)=lower($1) AND active", name)
    if not await auth.verify_password(body.password, u["password_hash"] if u else None):
        await log_event("auth.login_failed", username=name.lower(), ip_address=ip(req), success=False)
        raise HTTPException(401, "Pogresno korisnicko ime ili lozinka")
    await execute("UPDATE users SET last_login_at=NOW() WHERE id=$1", u["id"])
    await log_event("auth.login", user_id=u["id"], username=u["username"], ip_address=ip(req))
    return {"accessToken": auth.access_token(u), "refreshToken": await auth.new_session(u["id"]), "tenants": await firms_for(u),
            "user": {"id": str(u["id"]), "username": u["username"], "fullName": u["full_name"], "role": u["role"], "language": u["language"]}}


@router.post("/refresh")
async def refresh(body: RefreshIn):
    u = await auth.take_session(body.refreshToken)
    if not u:
        raise HTTPException(401, "Prijava je istekla")
    return {"accessToken": auth.access_token(u), "refreshToken": await auth.new_session(u["id"])}


@router.post("/logout")
async def logout(body: RefreshIn):
    if body.refreshToken:
        await auth.take_session(body.refreshToken)
    return {"ok": True}


@router.get("/me")
async def me(user=Depends(auth.get_current_user)):
    u = await fetchrow("SELECT id, username, full_name AS \"fullName\", role, language FROM users WHERE id=$1", user["id"])
    return {"user": dict(u), "tenants": await firms_for(user)}


@router.post("/change-password")
async def change_password(body: PasswordIn, req: Request, user=Depends(auth.get_current_user)):
    h = await fetchval("SELECT password_hash FROM users WHERE id=$1", user["id"])
    if not await auth.verify_password(body.currentPassword, h):
        raise HTTPException(400, "Trenutna lozinka nije ispravna")
    await execute("UPDATE users SET password_hash=$2 WHERE id=$1", user["id"], await auth.hash_password(body.newPassword))
    await auth.drop_sessions(user["id"])   # ostali uredjaji se odjavljuju, a ovaj dobija novu sesiju
    await log_event("auth.password_change", user_id=user["id"], username=user["username"], ip_address=ip(req))
    return {"refreshToken": await auth.new_session(user["id"])}


@router.put("/language")
async def language(body: LanguageIn, user=Depends(auth.get_current_user)):
    if body.language not in ("en", "sr"):
        raise HTTPException(400, "Nepoznat jezik")
    await execute("UPDATE users SET language=$2 WHERE id=$1", user["id"], body.language)
    return {"ok": True}
