# app/routers/admin.py -- firme, korisnici, dnevnik i backup (samo administrator)
import logging
import re

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.database import execute, fetch, fetchval, get_pool
from app.services import auth, backup, mfa
from app.services.audit import log_event

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin", tags=["admin"])
USERNAME = re.compile(r"^[A-Za-z0-9._@-]{3,50}$")
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


async def _log(action, req: Request, user, success=True, **details):
    await log_event(action, user_id=user["id"], username=user["username"], success=success,
                    ip_address=req.client.host if req.client else None, details=details)


# ── firme ────────────────────────────────────────────────────────────────────
class FirmIn(BaseModel):
    name: str
    color: str = "#6366f1"
    active: bool = True


def _firm(b: FirmIn) -> tuple:
    name = re.sub(r"\s+", " ", b.name).strip()
    if not name or len(name) > 200:
        raise HTTPException(400, "Naziv je obavezan")
    return name, b.color if COLOR.match(b.color) else "#6366f1", b.active


@router.get("/firms")
async def list_firms(user=Depends(auth.require_admin)):
    return [dict(r) for r in await fetch(
        """SELECT t.id, t.name, t.color, t.active,
                  (SELECT COUNT(*) FROM inv_devices d WHERE d.tenant_id = t.id AND d.deleted_at IS NULL) AS devices,
                  (SELECT COUNT(*) FROM user_tenants u WHERE u.tenant_id = t.id) AS users
           FROM tenants t ORDER BY lower(t.name)""")]


@router.post("/firms", status_code=201)
async def create_firm(body: FirmIn, req: Request, user=Depends(auth.require_admin)):
    v = _firm(body)
    try:
        fid = await fetchval("INSERT INTO tenants (name, color, active) VALUES ($1,$2,$3) RETURNING id", *v)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Firma sa tim nazivom vec postoji")
    await _log("firm.create", req, user, name=v[0])
    return {"id": str(fid)}


@router.put("/firms/{fid}")
async def update_firm(fid: str, body: FirmIn, req: Request, user=Depends(auth.require_admin)):
    v = _firm(body)
    try:
        ok = await fetchval("UPDATE tenants SET name=$2, color=$3, active=$4, updated_at=NOW() WHERE id=$1 RETURNING id", fid, *v)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Firma sa tim nazivom vec postoji")
    except asyncpg.DataError:
        ok = None
    if not ok:
        raise HTTPException(404, "Firma nije pronadjena")
    await _log("firm.update", req, user, name=v[0], active=v[2])
    return {"ok": True}


@router.delete("/firms/{fid}")
async def delete_firm(fid: str, req: Request, user=Depends(auth.require_admin)):
    """Samo firma u koju nista nije uneto; ostale se iskljucuju."""
    try:
        name = await fetchval(
            """DELETE FROM tenants t WHERE id=$1
                 AND NOT EXISTS (SELECT 1 FROM inv_devices WHERE tenant_id=t.id)
                 AND NOT EXISTS (SELECT 1 FROM inv_documents WHERE tenant_id=t.id)
                 AND NOT EXISTS (SELECT 1 FROM inv_refs WHERE tenant_id=t.id) RETURNING name""", fid)
        if not name and await fetchval("SELECT 1 FROM tenants WHERE id=$1", fid):
            raise HTTPException(400, "Firma ima inventar i ne moze da se obrise -- iskljuci je")
    except asyncpg.DataError:
        name = None
    if not name:
        raise HTTPException(404, "Firma nije pronadjena")
    await _log("firm.delete", req, user, name=name)
    return {"ok": True}


# ── korisnici ────────────────────────────────────────────────────────────────
class FirmAccess(BaseModel):
    tenantId: str
    canEdit: bool = False


class UserIn(BaseModel):
    username: str
    fullName: str | None = None
    role: str = "user"
    language: str = "sr"
    active: bool = True
    password: str | None = None      # obavezna za novog; kod izmene None = ne menja se
    firms: list[FirmAccess] = []


@router.get("/users")
async def list_users(user=Depends(auth.require_admin)):
    return [dict(r) for r in await fetch(
        """SELECT u.id, u.username, u.full_name AS "fullName", u.role, u.language, u.active, u.last_login_at AS "lastLoginAt", u.totp_secret IS NOT NULL AS mfa,
                  COALESCE((SELECT jsonb_agg(jsonb_build_object('tenantId', t.id, 'name', t.name, 'canEdit', ut.can_edit) ORDER BY lower(t.name))
                            FROM user_tenants ut JOIN tenants t ON t.id = ut.tenant_id WHERE ut.user_id = u.id), '[]') AS firms
           FROM users u ORDER BY u.role, lower(u.username)""")]


async def _save_user(uid: str | None, b: UserIn, me: dict) -> str:
    name = b.username.strip()
    if not USERNAME.match(name):
        raise HTTPException(400, "Korisnicko ime: 3-50 znakova, slova, brojevi i . _ - @")
    if b.role not in ("admin", "user"):
        raise HTTPException(400, "Nepoznata uloga")
    if b.language not in ("en", "sr"):
        raise HTTPException(400, "Nepoznat jezik")
    if uid == me["id"] and (not b.active or b.role != "admin"):
        raise HTTPException(400, "Ne mozes da obrises ili iskljucis svoj nalog" if not b.active else "Mora da ostane bar jedan aktivan administrator")
    pw = await auth.hash_password(b.password) if b.password or not uid else None
    full = (b.fullName or "").strip()[:200] or None
    pool = await get_pool()
    try:
        async with pool.acquire() as c, c.transaction():
            if uid:
                got = await c.fetchval(
                    """UPDATE users SET username=$2, full_name=$3, role=$4, language=$5, active=$6, password_hash=COALESCE($7, password_hash)
                       WHERE id=$1 RETURNING id""", uid, name, full, b.role, b.language, b.active, pw)
                if not got:
                    raise HTTPException(404, "Korisnik nije pronadjen")
            else:
                got = await c.fetchval(
                    "INSERT INTO users (username, full_name, role, language, active, password_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
                    name, full, b.role, b.language, b.active, pw)
            await c.execute("DELETE FROM user_tenants WHERE user_id=$1", got)
            if b.role == "user":
                await c.executemany("INSERT INTO user_tenants (user_id, tenant_id, can_edit) VALUES ($1,$2,$3)",
                                    [(got, x.tenantId, x.canEdit) for x in {f.tenantId: f for f in b.firms}.values()])
            if uid and (pw or not b.active):   # nova lozinka ili iskljucen nalog: odjava svuda
                await c.execute("DELETE FROM user_sessions WHERE user_id=$1", got)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Korisnicko ime vec postoji")
    except asyncpg.ForeignKeyViolationError:
        raise HTTPException(404, "Firma nije pronadjena")
    except asyncpg.DataError:
        raise HTTPException(404, "Korisnik nije pronadjen")
    return str(got)


@router.post("/users", status_code=201)
async def create_user(body: UserIn, req: Request, user=Depends(auth.require_admin)):
    uid = await _save_user(None, body, user)
    await _log("user.create", req, user, name=body.username.strip(), role=body.role)
    return {"id": uid}


@router.put("/users/{uid}")
async def update_user(uid: str, body: UserIn, req: Request, user=Depends(auth.require_admin)):
    await _save_user(uid, body, user)
    await _log("user.update", req, user, name=body.username.strip(), role=body.role, active=body.active, passwordChanged=bool(body.password))
    return {"ok": True}


@router.post("/users/{uid}/mfa-reset")
async def mfa_reset(uid: str, req: Request, user=Depends(auth.require_admin)):
    """Izgubljen telefon: pri sledecoj prijavi korisnik podesava drugi korak ispocetka (ako mu je obavezan)."""
    if uid == user["id"]:
        raise HTTPException(400, "Svoj drugi korak menjas u meniju svog naloga")
    try:
        name = await fetchval("SELECT username FROM users WHERE id=$1", uid)
    except asyncpg.DataError:
        name = None
    if not name:
        raise HTTPException(404, "Korisnik nije pronadjen")
    await mfa.reset(uid)
    await auth.drop_sessions(uid)
    await _log("user.mfa_reset", req, user, name=name)
    return {"ok": True}


class PolicyIn(BaseModel):
    mfaAll: bool


@router.get("/policy")
async def policy(user=Depends(auth.require_admin)):
    return {"mfaAll": await fetchval("SELECT mfa_all FROM app_policy")}


@router.put("/policy")
async def set_policy(body: PolicyIn, req: Request, user=Depends(auth.require_admin)):
    await execute("UPDATE app_policy SET mfa_all=$1", body.mfaAll)
    await _log("policy.mfa_on" if body.mfaAll else "policy.mfa_off", req, user)
    return {"ok": True}


@router.delete("/users/{uid}")
async def delete_user(uid: str, req: Request, user=Depends(auth.require_admin)):
    if uid == user["id"]:
        raise HTTPException(400, "Ne mozes da obrises ili iskljucis svoj nalog")
    try:
        name = await fetchval("DELETE FROM users WHERE id=$1 RETURNING username", uid)
    except asyncpg.DataError:
        name = None
    if not name:
        raise HTTPException(404, "Korisnik nije pronadjen")
    await _log("user.delete", req, user, name=name)
    return {"ok": True}


# ── dnevnik ──────────────────────────────────────────────────────────────────
@router.get("/log")
async def get_log(before: int | None = None, q: str = "", firm: str | None = None, user=Depends(auth.require_admin)):
    """Po 100 zapisa, najnoviji prvi; before = id poslednjeg prikazanog."""
    like = "%" + re.sub(r"([\\%_])", r"\\\1", q.strip()[:100]) + "%"
    try:
        return [dict(r) for r in await fetch(
            """SELECT l.id, l.occurred_at AS "at", l.username, l.action, l.ip_address AS ip, l.details, l.success, l.error_message AS error, t.name AS firm
               FROM audit_log l LEFT JOIN tenants t ON t.id = l.tenant_id
               WHERE ($1::bigint IS NULL OR l.id < $1) AND ($3::uuid IS NULL OR l.tenant_id = $3)
                 AND ($2 = '%%' OR l.username ILIKE $2 OR l.details::text ILIKE $2 OR t.name ILIKE $2)
               ORDER BY l.id DESC LIMIT 100""", before, like, firm or None)]
    except asyncpg.DataError:
        raise HTTPException(404, "Firma nije pronadjena")


# ── backup ───────────────────────────────────────────────────────────────────
@router.get("/backups")
async def list_backups(user=Depends(auth.require_admin)):
    return backup.list_backups()


@router.post("/backups", status_code=201)
async def create_backup(req: Request, user=Depends(auth.require_admin)):
    try:
        name = await backup.create(auto=False)
    except Exception as e:
        logger.error(f"Backup nije uspeo: {e}")
        await _log("backup.create", req, user, success=False)
        raise HTTPException(500, "Backup nije uspeo -- proveri prostor na disku i logove")
    await _log("backup.create", req, user, name=name)
    return {"name": name}


def _backup(name: str):
    p = backup.path_of(name)
    if not p:
        raise HTTPException(404, "Backup nije pronadjen")
    return p


@router.get("/backups/{name}")
async def download_backup(name: str, req: Request, user=Depends(auth.require_admin)):
    p = _backup(name)
    await _log("backup.download", req, user, name=name)
    return FileResponse(p, filename=name, media_type="application/octet-stream")


@router.delete("/backups/{name}")
async def delete_backup(name: str, req: Request, user=Depends(auth.require_admin)):
    _backup(name).unlink()
    await _log("backup.delete", req, user, name=name)
    return {"ok": True}
