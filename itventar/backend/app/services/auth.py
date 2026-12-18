# app/services/auth.py -- prijava i dozvole. get_current_user i check_tenant_perm imaju isti potpis kao u
# Server Manageru, jer ih koristi ruter inventara.
import asyncio
import hashlib
import secrets
import uuid
from urllib.parse import unquote
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

from app.config import get_settings
from app.database import execute, fetchrow
from app.services import mfa

bearer = HTTPBearer(auto_error=False)
MIN_PASSWORD = 10
_DUMMY = bcrypt.hashpw(b"-", bcrypt.gensalt(12)).decode()


async def hash_password(password: str) -> str:
    if len(password or "") < MIN_PASSWORD:
        raise HTTPException(400, "Lozinka mora imati najmanje 10 karaktera")
    if len(password.encode()) > 72:   # bcrypt ignorise ostatak
        raise HTTPException(400, "Lozinka je predugacka (najvise 72 bajta)")
    return (await asyncio.to_thread(bcrypt.hashpw, password.encode(), bcrypt.gensalt(12))).decode()


async def verify_password(plain: str, hashed: str | None) -> bool:
    """Bez korisnika proverava lazni otisak, da odgovor traje isto."""
    try:
        ok = await asyncio.to_thread(bcrypt.checkpw, (plain or "").encode()[:72], (hashed or _DUMMY).encode())
    except ValueError:
        return False
    return ok and hashed is not None


def access_token(user: dict) -> str:
    cfg = get_settings()
    exp = datetime.now(timezone.utc) + timedelta(minutes=cfg.access_token_min)
    return jwt.encode({"sub": str(user["id"]), "exp": exp}, cfg.jwt_secret, algorithm="HS256")


def _print(password_hash: str) -> str:
    return hashlib.sha256(password_hash.encode()).hexdigest()[:24]


def challenge(user: dict) -> str:
    """Lozinka je tacna, ceka se drugi korak. Vazi 10 minuta i samo za /auth/login/*; nova lozinka ga ponistava."""
    exp = datetime.now(timezone.utc) + timedelta(minutes=10)
    return jwt.encode({"sub": str(user["id"]), "typ": "mfa", "pw": _print(user["password_hash"]), "exp": exp}, get_settings().jwt_secret, algorithm="HS256")


async def from_challenge(token: str):
    try:
        c = jwt.decode(token or "", get_settings().jwt_secret, algorithms=["HS256"])
    except JWTError:
        c = {}
    u = await fetchrow("SELECT id, username, password_hash, full_name, role, language, totp_secret IS NOT NULL AS has_mfa FROM users WHERE id=$1 AND active",
                       c["sub"]) if c.get("typ") == "mfa" else None
    if not u or _print(u["password_hash"]) != c["pw"]:
        raise HTTPException(401, "Prijava je istekla, pocni ponovo")
    return u


def host(request: Request) -> str:
    """Ime klijenta za aplikaciju na telefonu (npr. pekara.itventar.rs)."""
    return (request.url.hostname or "ITventar")[:60]


def _h(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def new_session(user_id) -> str:
    token = secrets.token_urlsafe(48)
    await execute("INSERT INTO user_sessions (user_id, token_hash, expires_at) VALUES ($1,$2,NOW() + make_interval(days => $3))",
                  user_id, _h(token), get_settings().session_days)
    return token


async def take_session(token: str):
    """Refresh token vazi jednom: brise se i vraca korisnika. Ko mora da ima drugi korak, a nema ga, prijavljuje se ponovo."""
    u = await fetchrow(
        """WITH s AS (DELETE FROM user_sessions WHERE token_hash=$1 AND expires_at > NOW() RETURNING user_id)
           SELECT u.id, u.username, u.role, u.totp_secret IS NOT NULL AS has_mfa FROM users u JOIN s ON s.user_id = u.id WHERE u.active""", _h(token or ""))
    return u if u and (u["has_mfa"] or not await mfa.required(u["role"])) else None


async def drop_sessions(user_id):
    await execute("DELETE FROM user_sessions WHERE user_id=$1", user_id)


async def user_from_token(token: str | None) -> dict | None:
    try:
        c = jwt.decode(token or "", get_settings().jwt_secret, algorithms=["HS256"])
        sub = c["sub"]
    except (JWTError, KeyError):
        return None
    if "typ" in c:       # nedovrsena prijava (challenge) nije pristup
        return None
    row = await fetchrow("SELECT id, username, role FROM users WHERE id=$1 AND active", sub)
    return {"id": str(row["id"]), "username": row["username"], "role": row["role"]} if row else None


SERVICE = "itvs_"


async def new_service_token(name: str) -> str:
    """Novi token ponistava prethodni sa istim imenom."""
    token = SERVICE + secrets.token_urlsafe(48)
    await execute("INSERT INTO service_tokens (name, token_hash) VALUES ($1,$2) ON CONFLICT (name) DO UPDATE SET token_hash=$2, created_at=NOW(), last_used_at=NULL", name, _h(token))
    return token


async def service_user(token: str, request: Request) -> dict | None:
    """Server Manager radi u ime svog korisnika: ime i pravo izmene javlja u zaglavljima. Samo inventar i /api/service."""
    if not request.url.path.startswith(("/api/tenants/", "/api/service/")):
        return None
    if not await fetchrow("UPDATE service_tokens SET last_used_at=NOW() WHERE token_hash=$1 RETURNING name", _h(token)):
        return None
    who = unquote(request.headers.get("x-acting-user", ""))[:50].strip() or "?"
    return {"id": None, "username": f"{who} (Server Manager)", "role": "service", "can_edit": request.headers.get("x-can-edit") == "1",
            "confirmed": request.headers.get("x-confirmed") == "1"}


async def get_current_user(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    token = creds.credentials if creds else None
    user = await (service_user(token, request) if (token or "").startswith(SERVICE) else user_from_token(token))
    if not user:
        raise HTTPException(401, "Prijava je istekla")
    return user


async def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Samo administrator moze ovo")
    return user


async def confirm_admin(user: dict, password: str):
    """Osetljiva radnja: samo administrator, uz ponovo upisanu lozinku. Za Server Manager to proverava on sam (X-Confirmed)."""
    if user["role"] == "service":
        if not user["confirmed"]:
            raise HTTPException(403, "Samo administrator moze ovo")
        return
    await require_admin(user)
    r = await fetchrow("SELECT password_hash FROM users WHERE id=$1", user["id"])
    if not await verify_password(password, r["password_hash"] if r else None):
        raise HTTPException(400, "Lozinka tvog naloga nije ispravna")


async def check_tenant_perm(tenant_id: str, user: dict, perm: str | None = None):
    """perm je None (pregled) ili perm_inventory_manage (izmena)."""
    try:
        uuid.UUID(str(tenant_id))
    except ValueError:
        raise HTTPException(404, "Firma nije pronadjena")
    r = await fetchrow(
        """SELECT ut.can_edit FROM tenants t LEFT JOIN user_tenants ut ON ut.tenant_id = t.id AND ut.user_id = $1
           WHERE t.id = $2 AND t.active AND ($3 OR ut.user_id IS NOT NULL)""", user["id"], tenant_id, user["role"] in ("admin", "service"))
    if not r:
        raise HTTPException(403, "Nemate pristup ovoj firmi")
    if perm and user["role"] != "admin" and not (user["can_edit"] if user["role"] == "service" else r["can_edit"]):
        raise HTTPException(403, "Nemate dozvolu za izmene")
