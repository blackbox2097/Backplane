# app/routers/auth.py -- odgovori su istog oblika kao u Backplane-u (services/api.js i store)
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import execute, fetch, fetchrow, fetchval
from app.services import auth, mfa
from app.services.audit import log_event
from app.version import __version__

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    username: str
    password: str
    remember: bool = False      # SESSION_LIMIT_V1: "Ostani prijavljen"; salje se u svakom koraku prijave


class CodeIn(BaseModel):
    challenge: str
    code: str = ""
    remember: bool = False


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


async def signed_in(u, req: Request, remember: bool, **extra) -> dict:
    # ITVENTAR_NEWS_V1: ko se prijavljuje prvi put ne dobija "Sta je novo"
    # nego predlog da pogleda uputstvo (ITVENTAR_GUIDE_V1)
    x = await fetchrow("""UPDATE users SET news_seen = CASE WHEN last_login_at IS NULL THEN $2 ELSE news_seen END, welcome = welcome OR last_login_at IS NULL,
                                 last_login_at=NOW() WHERE id=$1 RETURNING news_seen, welcome""", u["id"], __version__)
    await log_event("auth.login", user_id=u["id"], username=u["username"], ip_address=ip(req), details=extra.pop("details", None))
    return {**await auth.new_session(u, remember), "tenants": await firms_for(u),
            "user": {"id": str(u["id"]), "username": u["username"], "fullName": u["full_name"], "role": u["role"], "language": u["language"], "newsSeen": x["news_seen"], "welcome": x["welcome"]}, **extra}


@router.post("/login")
async def login(body: LoginIn, req: Request):
    """Lozinka. Ako treba i drugi korak, umesto pristupa vraca {mfa: 'code' | 'setup', challenge}."""
    name = body.username.strip()[:100]
    await mfa.attempt("password", name, ip(req))
    u = await fetchrow("SELECT id, username, password_hash, full_name, role, language, totp_secret IS NOT NULL AS has_mfa FROM users WHERE lower(username)=lower($1) AND active", name)
    if not await auth.verify_password(body.password, u["password_hash"] if u else None):
        await log_event("auth.login_failed", username=name.lower(), ip_address=ip(req), success=False)
        raise HTTPException(401, "Pogresno korisnicko ime ili lozinka")
    await mfa.clear("password", name, ip(req))
    if u["has_mfa"] or await mfa.required(u["role"]):
        return {"mfa": "code" if u["has_mfa"] else "setup", "challenge": auth.challenge(u)}
    return await signed_in(u, req, body.remember)


async def _bad_code(u, req: Request):
    await log_event("auth.login_failed", username=u["username"].lower(), ip_address=ip(req), success=False, error_message="2. korak")
    raise HTTPException(400, "Kod nije ispravan")      # 401 = prijava je istekla, forma se vraca na lozinku


@router.post("/login/code")
async def login_code(body: CodeIn, req: Request):
    u = await auth.from_challenge(body.challenge)
    await mfa.attempt("code", u["username"], ip(req))
    how = await mfa.check(u["id"], body.code)
    if not how:
        await _bad_code(u, req)
    await mfa.clear("code", u["username"], ip(req))
    if how == "recovery":
        left = await fetchval("SELECT COUNT(*) FROM user_recovery WHERE user_id=$1", u["id"])
        await log_event("auth.mfa_recovery", user_id=u["id"], username=u["username"], ip_address=ip(req))
        return await signed_in(u, req, body.remember, codesLeft=left)
    return await signed_in(u, req, body.remember)


@router.post("/login/setup")
async def login_setup(body: CodeIn, req: Request):
    """Prvo podesavanje pri prijavi. Ko vec ima drugi korak, ovuda ne moze da ga zameni."""
    u = await auth.from_challenge(body.challenge)
    if u["has_mfa"]:
        raise HTTPException(401, "Prijava je istekla, pocni ponovo")
    return await mfa.start(u["id"], u["username"], auth.host(req))


@router.post("/login/enable")
async def login_enable(body: CodeIn, req: Request):
    u = await auth.from_challenge(body.challenge)
    if u["has_mfa"]:
        raise HTTPException(401, "Prijava je istekla, pocni ponovo")
    await mfa.attempt("code", u["username"], ip(req))
    codes = await mfa.enable(u["id"], body.code)
    if not codes:
        await _bad_code(u, req)
    await mfa.clear("code", u["username"], ip(req))
    await log_event("auth.mfa_on", user_id=u["id"], username=u["username"], ip_address=ip(req))
    return await signed_in(u, req, body.remember, recoveryCodes=codes)


@router.post("/refresh")
async def refresh(body: RefreshIn):
    token = await auth.renew(body.refreshToken)
    if not token:
        raise HTTPException(401, "Prijava je istekla")
    return {"accessToken": token, "refreshToken": body.refreshToken}


@router.get("/alive")
async def alive(user=Depends(auth.get_current_user)):
    """Korisnik radi, a strana nista ne trazi od servera (npr. duga forma)."""
    return {"ok": True}


@router.post("/logout")
async def logout(body: RefreshIn):
    if body.refreshToken:
        await auth.end_session(body.refreshToken)
    return {"ok": True}


@router.get("/me")
async def me(user=Depends(auth.get_current_user)):
    u = await fetchrow("SELECT id, username, full_name AS \"fullName\", role, language, news_seen AS \"newsSeen\", welcome FROM users WHERE id=$1", user["id"])
    return {"user": dict(u), "tenants": await firms_for(user)}


@router.post("/change-password")
async def change_password(body: PasswordIn, req: Request, user=Depends(auth.get_current_user)):
    h = await fetchval("SELECT password_hash FROM users WHERE id=$1", user["id"])
    await mfa.attempt("password", user["username"], ip(req))
    if not await auth.verify_password(body.currentPassword, h):
        raise HTTPException(400, "Trenutna lozinka nije ispravna")
    await mfa.clear("password", user["username"], ip(req))
    await execute("UPDATE users SET password_hash=$2 WHERE id=$1", user["id"], await auth.hash_password(body.newPassword))
    await auth.drop_sessions(user["id"], keep=user["sid"])   # ostali uredjaji se odjavljuju
    await log_event("auth.password_change", user_id=user["id"], username=user["username"], ip_address=ip(req))
    return {"ok": True}


@router.put("/language")
async def language(body: LanguageIn, user=Depends(auth.get_current_user)):
    if body.language not in ("en", "sr"):
        raise HTTPException(400, "Nepoznat jezik")
    await execute("UPDATE users SET language=$2 WHERE id=$1", user["id"], body.language)
    return {"ok": True}
