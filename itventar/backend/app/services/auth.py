# app/services/auth.py -- prijava i dozvole. get_current_user i check_tenant_perm imaju isti potpis kao u
# Server Manageru, jer ih koristi ruter inventara.
import asyncio
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

from app.config import get_settings
from app.database import execute, fetchrow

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


def _h(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def new_session(user_id) -> str:
    token = secrets.token_urlsafe(48)
    await execute("INSERT INTO user_sessions (user_id, token_hash, expires_at) VALUES ($1,$2,NOW() + make_interval(days => $3))",
                  user_id, _h(token), get_settings().session_days)
    return token


async def take_session(token: str):
    """Refresh token vazi jednom: brise se i vraca korisnika."""
    return await fetchrow(
        """WITH s AS (DELETE FROM user_sessions WHERE token_hash=$1 AND expires_at > NOW() RETURNING user_id)
           SELECT u.id, u.username, u.role FROM users u JOIN s ON s.user_id = u.id WHERE u.active""", _h(token or ""))


async def drop_sessions(user_id):
    await execute("DELETE FROM user_sessions WHERE user_id=$1", user_id)


async def user_from_token(token: str | None) -> dict | None:
    try:
        sub = jwt.decode(token or "", get_settings().jwt_secret, algorithms=["HS256"])["sub"]
    except (JWTError, KeyError):
        return None
    row = await fetchrow("SELECT id, username, role FROM users WHERE id=$1 AND active", sub)
    return {"id": str(row["id"]), "username": row["username"], "role": row["role"]} if row else None


async def get_current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    user = await user_from_token(creds.credentials if creds else None)
    if not user:
        raise HTTPException(401, "Prijava je istekla")
    return user


async def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Samo administrator moze ovo")
    return user


async def check_tenant_perm(tenant_id: str, user: dict, perm: str | None = None):
    """perm je None (pregled) ili perm_inventory_manage (izmena)."""
    try:
        uuid.UUID(str(tenant_id))
    except ValueError:
        raise HTTPException(404, "Firma nije pronadjena")
    r = await fetchrow(
        """SELECT ut.can_edit FROM tenants t LEFT JOIN user_tenants ut ON ut.tenant_id = t.id AND ut.user_id = $1
           WHERE t.id = $2 AND t.active AND ($3 OR ut.user_id IS NOT NULL)""", user["id"], tenant_id, user["role"] == "admin")
    if not r:
        raise HTTPException(403, "Nemate pristup ovoj firmi")
    if perm and user["role"] != "admin" and not r["can_edit"]:
        raise HTTPException(403, "Nemate dozvolu za izmene")
