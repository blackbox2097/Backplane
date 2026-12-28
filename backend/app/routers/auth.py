# app/routers/auth.py
import asyncio
import re
from fastapi import APIRouter, HTTPException, Request, Depends
from pydantic import BaseModel
from app.config import get_settings
from app.database import fetchrow, fetch, execute, fetchval
from app.services.auth import (
    verify_password, hash_password, make_access_token,
    make_refresh_token, token_hash, get_current_user, ALIVE, DUMMY_HASH
)
from app.services.audit import log_event

router = APIRouter(prefix="/api/auth", tags=["auth"])


async def _tenants_for(user_id: str, role: str) -> list:
    if role == "superadmin":
        rows = await fetch(
            """SELECT id, name, slug, color,
                      true AS perm_view, true AS perm_scripts_run, true AS perm_scripts_manage,
                      true AS perm_servers_manage, true AS perm_keys_manage, true AS perm_network_manage, true AS perm_ups_manage, true AS perm_nas_manage, true AS perm_inventory_manage, true AS perm_services_manage
               FROM tenants WHERE active=true ORDER BY name""")
    else:
        rows = await fetch(
            """SELECT t.id, t.name, t.slug, t.color,
                      ot.perm_view, ot.perm_scripts_run, ot.perm_scripts_manage,
                      ot.perm_servers_manage, ot.perm_keys_manage, ot.perm_network_manage, ot.perm_ups_manage, ot.perm_nas_manage, ot.perm_inventory_manage, ot.perm_services_manage
               FROM operator_tenants ot JOIN tenants t ON t.id=ot.tenant_id
               WHERE ot.operator_id=$1 AND t.active=true ORDER BY t.name""", user_id)
    return [dict(r) for r in rows]


class LoginReq(BaseModel):
    username: str
    password: str
    remember: bool = False      # "Ostani prijavljen"

class RefreshReq(BaseModel):
    refreshToken: str

class LogoutReq(BaseModel):
    refreshToken: str | None = None

class ChangePwReq(BaseModel):
    currentPassword: str
    newPassword: str

class LanguageReq(BaseModel):   # I18N_V1
    language: str

LANGUAGES = ("en", "sr")


# SECURITY_V1: neuspesne prijave u 15 min. Nalog se blokira po adresi, da niko sa druge adrese ne moze da zakljuca tudji nalog; cela adresa
# tek posle 20, jer iza nje moze biti kancelarija. Ukupno po nalogu je zastita od pogadjanja sa vise adresa. Isto kao u ITventaru.
PER_USER_IP, PER_IP, PER_USER = 5, 20, 50
_login_lock = asyncio.Lock()       # provera broja i upis neuspeha su jedna celina (aplikacija ima jedan proces)


@router.post("/login")
async def login(body: LoginReq, req: Request):
    async with _login_lock:
        user = await _check_login(body, req)
    return await _signed_in(user, body, req)


async def _check_login(body: LoginReq, req: Request):
    ip = req.client.host if req.client else None

    n = await fetchrow(
        """SELECT COUNT(*) FILTER (WHERE username=$1 AND ip_address=$2) AS pair,
                  COUNT(*) FILTER (WHERE ip_address=$2) AS addr, COUNT(*) FILTER (WHERE username=$1) AS name
           FROM audit_log WHERE action='auth.login_failed' AND occurred_at > NOW() - INTERVAL '15 minutes'
             AND (username=$1 OR ip_address=$2)""",
        body.username, ip)
    if n["pair"] >= PER_USER_IP or n["addr"] >= PER_IP or n["name"] >= PER_USER:
        await log_event("auth.login_blocked", username=body.username, ip_address=ip,
                        success=False, error_message="Previse neuspesnih pokusaja prijave")
        raise HTTPException(429, "Previse neuspesnih pokusaja prijave. Pokusaj ponovo za 15 minuta.")

    user = await fetchrow(
        "SELECT id, username, password_hash, full_name, role, auth_type, active, language FROM users WHERE username=$1",
        body.username)

    if not user or not user["active"]:
        await asyncio.to_thread(verify_password, body.password, DUMMY_HASH)
        await log_event("auth.login_failed", username=body.username, ip_address=ip,
                        success=False, error_message="Korisnik ne postoji ili je neaktivan")
        raise HTTPException(401, "Pogresan username ili password")

    if user["auth_type"] == "ldap":
        raise HTTPException(400, "Koristite LDAP login")

    if not await asyncio.to_thread(verify_password, body.password, user["password_hash"]):
        await log_event("auth.login_failed", user_id=str(user["id"]), username=body.username,
                        ip_address=ip, success=False, error_message="Pogresna lozinka")
        raise HTTPException(401, "Pogresan username ili password")
    return user


async def _signed_in(user, body: LoginReq, req: Request) -> dict:
    ip = req.client.host if req.client else None
    # SESSION_LIMIT_V1: rok se racuna od prijave i ne produzava
    cfg = get_settings()
    refresh = make_refresh_token()
    await execute("DELETE FROM user_sessions WHERE user_id=$1 AND (expires_at < NOW() OR revoked_at IS NOT NULL OR active_at IS NULL)", user["id"])
    sid = await fetchval(
        """INSERT INTO user_sessions (user_id, refresh_token, ip_address, user_agent, remember, active_at, expires_at)
           VALUES ($1,$2,$3,$4,$5,NOW(),NOW() + make_interval(hours => $6)) RETURNING id""",
        user["id"], token_hash(refresh), ip, req.headers.get("user-agent"), body.remember, cfg.session_days * 24 if body.remember else cfg.session_hours)
    access = make_access_token(str(user["id"]), user["role"], user["username"], sid)
    await execute("UPDATE users SET last_login_at=NOW(), last_login_ip=$1 WHERE id=$2", ip, user["id"])

    await log_event("auth.login", user_id=str(user["id"]), username=user["username"], ip_address=ip)

    tenants = await _tenants_for(str(user["id"]), user["role"])
    return {
        "accessToken": access, "refreshToken": refresh,
        "idleMinutes": 0 if body.remember else cfg.session_idle_min,      # 0 = bez odjave zbog neaktivnosti
        "user": {"id": str(user["id"]), "username": user["username"],
                 "fullName": user["full_name"], "role": user["role"],
                 "language": user["language"] or "en"},   # I18N_V1
        "tenants": tenants,
    }


@router.post("/refresh")
async def refresh(body: RefreshReq):
    """Nov pristupni token za istu prijavu. Refresh token se ne menja, pa vise kartica ne odjavljuje jedna drugu."""
    s = await fetchrow(
        f"""SELECT s.id, u.id AS uid, u.username, u.role FROM user_sessions s JOIN users u ON u.id=s.user_id
            WHERE s.refresh_token=$2 AND u.active AND {ALIVE}""", get_settings().session_idle_min, token_hash(body.refreshToken))
    if not s:
        raise HTTPException(401, "Prijava je istekla")
    return {"accessToken": make_access_token(str(s["uid"]), s["role"], s["username"], s["id"]), "refreshToken": body.refreshToken}


@router.get("/alive")
async def alive(user: dict = Depends(get_current_user)):
    """Korisnik radi, a strana nista ne trazi od servera (npr. duga forma)."""
    return {"ok": True}


@router.post("/logout")
async def logout(body: LogoutReq, req: Request):
    """Dovoljan je refresh token: odjava mora da uspe i kad je pristupni istekao."""
    s = await fetchrow("""UPDATE user_sessions s SET revoked_at=NOW() FROM users u
                          WHERE u.id=s.user_id AND s.refresh_token=$1 AND s.revoked_at IS NULL RETURNING u.id, u.username""", token_hash(body.refreshToken))
    if s:
        await log_event("auth.logout", user_id=str(s["id"]), username=s["username"], ip_address=req.client.host if req.client else None)
    return {"ok": True}


@router.post("/change-password")
async def change_pw(body: ChangePwReq, req: Request, user: dict = Depends(get_current_user)):
    if len(body.newPassword) < 10:
        raise HTTPException(400, "Minimum 10 karaktera")
    row = await fetchrow("SELECT password_hash, auth_type FROM users WHERE id=$1", user["id"])
    if not row or row["auth_type"] == "ldap":
        raise HTTPException(400, "LDAP korisnici ne mogu mijenjati lozinku ovdje")
    if not await asyncio.to_thread(verify_password, body.currentPassword, row["password_hash"]):
        raise HTTPException(400, "Trenutna lozinka nije ispravna")
    await execute("UPDATE users SET password_hash=$1 WHERE id=$2", hash_password(body.newPassword), user["id"])
    await execute("UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL", user["id"])

    await log_event("auth.password_change", user_id=user["id"], username=user["username"],
                    ip_address=req.client.host if req.client else None)
    return {"ok": True}


@router.get("/me")
async def me(user: dict = Depends(get_current_user)):
    row = await fetchrow(
        "SELECT id, username, full_name, email, role, last_login_at, language FROM users WHERE id=$1", user["id"])
    if not row:
        raise HTTPException(404, "Korisnik nije pronadjen")
    tenants = await _tenants_for(str(row["id"]), row["role"])
    return {"user": dict(row), "tenants": tenants}


# REMINDERS_V1: svoj mejl (podsetnici iz kalendara); operaterima ga moze upisati i superadmin
class EmailReq(BaseModel):
    email: str = ""


@router.put("/email")
async def set_email(body: EmailReq, req: Request, user: dict = Depends(get_current_user)):
    email = body.email.strip()
    if email and (len(email) > 254 or not re.fullmatch(r"[^@\s<>,;\"]+@[^@\s<>,;\"]+\.[^@\s<>,;\"]+", email)):
        raise HTTPException(400, "Neispravna mejl adresa")
    await execute("UPDATE users SET email=$1 WHERE id=$2", email or None, user["id"])
    await log_event("auth.email_change", user_id=user["id"], username=user["username"], ip_address=req.client.host if req.client else None)
    return {"email": email or None}


# I18N_V1: jezik interfejsa korisnika (cuva se u bazi, vazi na svakom racunaru)
@router.put("/language")
async def set_language(body: LanguageReq, user: dict = Depends(get_current_user)):
    if body.language not in LANGUAGES:
        raise HTTPException(400, "Nepodrzan jezik")
    await execute("UPDATE users SET language=$1 WHERE id=$2", body.language, user["id"])
    return {"ok": True, "language": body.language}
