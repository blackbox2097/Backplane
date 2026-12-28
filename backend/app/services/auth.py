# app/services/auth.py
import asyncio
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
from jose import JWTError, jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from app.config import get_settings
from app.database import execute, fetchrow

bearer = HTTPBearer()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(12)).decode()


# SECURITY_V1: za nepostojeceg korisnika se proverava lazni otisak, da odgovor traje isto
DUMMY_HASH = bcrypt.hashpw(b"-", bcrypt.gensalt(12)).decode()


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode(), hashed.encode())
    except Exception:
        return False


def make_access_token(user_id: str, role: str, username: str, sid: str) -> str:
    cfg = get_settings()
    raw = cfg.jwt_expires_in
    if raw.endswith("h"):
        delta = timedelta(hours=int(raw[:-1]))
    elif raw.endswith("m"):
        delta = timedelta(minutes=int(raw[:-1]))
    else:
        delta = timedelta(hours=8)
    payload = {
        "sub":  str(user_id),
        "role": role,
        "name": username,
        "sid":  str(sid),
        "exp":  datetime.now(timezone.utc) + delta,
    }
    return jwt.encode(payload, cfg.jwt_secret, algorithm="HS256")


def make_refresh_token() -> str:
    return secrets.token_hex(48)


def token_hash(token: str) -> str:
    """SECURITY_V1: u bazi (user_sessions.refresh_token) stoji samo otisak, pa procitana baza ili backup ne daju upotrebljiv token."""
    return hashlib.sha256((token or "").encode()).hexdigest()


# SESSION_LIMIT_V1: prijava vazi do expires_at, a bez "Ostani prijavljen" i dok korisnik radi ($1 = dozvoljena neaktivnost u min)
ALIVE = "s.revoked_at IS NULL AND s.expires_at > NOW() AND s.active_at IS NOT NULL AND (s.remember OR s.active_at > NOW() - make_interval(mins => $1))"


def idle_seconds(request: Request) -> int | None:
    """Koliko dugo korisnik nije dirao misa i tastaturu (salje services/session.js); osvezavanje u pozadini zato nije rad."""
    v = request.headers.get("x-idle", "")
    return int(v) if v.isdigit() and len(v) < 9 else None


async def user_from_token(token: str, idle: int | None = None) -> dict[str, Any] | None:
    cfg = get_settings()
    try:
        c = jwt.decode(token or "", cfg.jwt_secret, algorithms=["HS256"])
    except JWTError:
        return None
    if not c.get("sid"):
        return None
    row = await fetchrow(
        f"""SELECT u.id, u.username, u.role, EXTRACT(EPOCH FROM NOW() - s.active_at)::float AS stale
            FROM user_sessions s JOIN users u ON u.id = s.user_id
            WHERE s.id = $2 AND u.id = $3 AND u.active AND {ALIVE}""", cfg.session_idle_min, c["sid"], c["sub"])
    if not row:
        return None
    if idle is not None and row["stale"] > 60 and idle < row["stale"] - 30:      # najvise jedan upis u minutu
        await execute("UPDATE user_sessions SET active_at = GREATEST(active_at, NOW() - make_interval(secs => $2)) WHERE id=$1", c["sid"], float(idle))
    return {"id": str(row["id"]), "username": row["username"], "role": row["role"], "name": c.get("name", ""), "sid": c["sid"]}


async def still_allowed(user: dict, tenant_id: str | None = None, perm: str | None = None) -> bool:
    """SECURITY_V1: za otvoren WebSocket -- da li prijava i dozvola i dalje vaze (odjava, nova lozinka, ukinuta dozvola)."""
    row = await fetchrow(f"SELECT u.role FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.id=$2 AND u.active AND {ALIVE}",
                         get_settings().session_idle_min, user["sid"])
    if not row:
        return False
    if tenant_id:
        try:
            await check_tenant_perm(tenant_id, {**user, "role": row["role"]}, perm)
        except HTTPException:
            return False
    return True


async def get_current_user(request: Request, creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict[str, Any]:
    user = await user_from_token(creds.credentials, idle_seconds(request))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Prijava je istekla")
    return user


def require_superadmin(user: dict = Depends(get_current_user)) -> dict:
    if user["role"] != "superadmin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Samo superadmin moze ovo")
    return user


async def confirm_admin(user: dict, password: str):
    """INVENTORY_EXCEL_V2: osetljiva radnja -- samo superadmin, uz ponovo upisanu lozinku. Isti potpis ima ITventar."""
    require_superadmin(user)
    row = await fetchrow("SELECT password_hash FROM users WHERE id=$1", user["id"])
    if not row or not await asyncio.to_thread(verify_password, password or "", row["password_hash"] or ""):
        raise HTTPException(400, "Lozinka tvog naloga nije ispravna")


def central_only(user: dict):
    """Radnja koja se u ITventaru radi samo iz Backplane-a (uvoz Excela). Ovde je uvek dozvoljena; isti potpis ima ITventar."""


async def check_tenant_perm(tenant_id: str, user: dict, perm: str | None = None):
    if user["role"] == "superadmin":
        return
    row = await fetchrow(
        """SELECT perm_view, perm_scripts_run, perm_scripts_manage,
                  perm_servers_manage, perm_keys_manage, perm_network_manage, perm_ups_manage,
                  perm_nas_manage, perm_inventory_manage, perm_services_manage
           FROM operator_tenants WHERE operator_id = $1 AND tenant_id = $2""",
        user["id"], tenant_id
    )
    if not row:
        raise HTTPException(403, "Nemate pristup ovom tenantu")
    if perm and not row[perm]:
        raise HTTPException(403, f"Nemate dozvolu: {perm}")
