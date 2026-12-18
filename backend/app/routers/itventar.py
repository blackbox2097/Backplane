# app/routers/itventar.py -- ITVENTAR_HOST_V1: ITventar server i klijenti na njemu (samo superadmin; pravila u services/itventar.py)
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import execute, fetch
from app.services import itventar as itv
from app.services.audit import log_event
from app.services.auth import require_superadmin
from app.services.crypto import ssh_fingerprint

router = APIRouter(prefix="/api/admin/itventar", tags=["itventar"])
SLUG = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?")
ACTIONS = {"stop": 60, "start": 150, "backup": 280, "upgrade": 290, "archive": 280}   # trajanje najvise (s); nginx ceka 310


class HostIn(BaseModel):
    host: str
    port: int = 22


class FirmIn(BaseModel):
    slug: str
    name: str
    admin: str = "admin"
    tenantId: str | None = None


class LinkIn(BaseModel):
    tenantId: str
    firmId: str | None = None


async def _log(action, req: Request, user, ok=True, error=None, **details):
    await log_event(f"itventar.{action}", user_id=user["id"], username=user["username"], ip_address=req.client.host if req.client else None,
                    resource_type="itventar", details=details, success=ok, error_message=error)


async def _do(action, req, user, coro, **details):
    """Greska ITventar servera -> 400 sa razlogom; i uspeh i neuspeh idu u logove."""
    try:
        r = await coro
    except itv.ItvError as e:
        await _log(action, req, user, False, str(e)[:300], **details)
        raise HTTPException(400, str(e))
    await _log(action, req, user, **details)
    return r


def _slug(s: str) -> str:
    if not SLUG.fullmatch(s):
        raise HTTPException(400, "Poddomen moze imati mala slova bez kvacica, cifre i crticu (najvise 30)")
    return s


@router.get("")
async def overview(user=Depends(require_superadmin)):
    h = await itv.host_row()
    return {"host": h["host"], "port": h["ssh_port"], "connected": bool(h["host_key"] and h["cert"]), "hostKey": ssh_fingerprint(h["host_key"] or ""),
            "command": f"sudo itventar-ctl authorize '{h['public_key']}'", "minVersion": itv.MIN_VERSION, "available": (itv.package() or (None,))[0],
            "tenants": [dict(r) for r in await fetch(
                """SELECT t.id, t.name, t.color, l.slug, l.hostname FROM tenants t LEFT JOIN itventar_links l ON l.tenant_id = t.id
                   WHERE t.active OR l.slug IS NOT NULL ORDER BY lower(t.name)""")]}


@router.put("/host")
async def set_host(body: HostIn, req: Request, user=Depends(require_superadmin)):
    """Cuvanje adrese zaboravlja zapamcen kljuc servera, pa se pamti ponovo pri sledecoj proveri."""
    host = body.host.strip()
    if not re.fullmatch(r"[A-Za-z0-9.:-]{1,253}", host) or not 1 <= body.port <= 65535:
        raise HTTPException(400, "Neispravna adresa ili port")
    await itv.host_row()
    await execute("UPDATE itventar_host SET host=$1, ssh_port=$2, host_key=NULL, cert=NULL, https_port=NULL, updated_at=NOW()", host, body.port)
    await _log("host", req, user, name=f"{host}:{body.port}")
    return {"ok": True}


@router.get("/firms")
async def firms(user=Depends(require_superadmin)):
    try:
        return await itv.ctl("list")
    except itv.ItvError as e:
        raise HTTPException(400, str(e))


@router.post("/update")
async def update(req: Request, user=Depends(require_superadmin)):
    """ITVENTAR_PUSH_V1: nova verzija na ITventar server; klijente zatim nadogradjuje /firms/{slug}/upgrade."""
    return await _do("update", req, user, itv.push(), name=(itv.package() or ("",))[0])


@router.post("/firms", status_code=201)
async def create(body: FirmIn, req: Request, user=Depends(require_superadmin)):
    """Klijent i povezivanje su dva koraka: ako povezivanje ne uspe, klijent ostaje, a lozinka se ipak prikazuje."""
    slug, name = _slug(body.slug), " ".join(body.name.split())
    if not name or name.startswith("-") or body.admin.startswith("-"):
        raise HTTPException(400, "Naziv je obavezan")
    r = await _do("create", req, user, itv.ctl("new", slug, "--name", name, "--admin", body.admin.strip() or "admin", timeout=280), name=name, slug=slug)
    out = {k: r[k] for k in ("slug", "name", "host", "port", "admin", "password", "version")}
    if body.tenantId:
        try:
            await _do("link", req, user, itv.link(body.tenantId, slug), name=name, slug=slug)
            out["linked"] = True
        except HTTPException as e:
            out["linkError"] = e.detail
    return out


@router.post("/firms/{slug}/link")
async def link(slug: str, body: LinkIn, req: Request, user=Depends(require_superadmin)):
    return await _do("link", req, user, itv.link(body.tenantId, _slug(slug), body.firmId), name=slug)


@router.delete("/links/{tid}")
async def unlink(tid: str, req: Request, user=Depends(require_superadmin)):
    """Podaci ostaju u ITventaru; tenant se vraca na (prazan) inventar u Server Manageru."""
    r = await fetch("DELETE FROM itventar_links WHERE tenant_id=$1 RETURNING slug", tid)
    if r:
        await _log("unlink", req, user, name=r[0]["slug"])
    return {"ok": True}


@router.post("/firms/{slug}/password")
async def password(slug: str, req: Request, user=Depends(require_superadmin)):
    r = await _do("password", req, user, itv.ctl("password", _slug(slug)), name=slug)
    return {"user": r["user"], "password": r["password"]}


@router.post("/firms/{slug}/{action}")
async def act(slug: str, action: str, req: Request, user=Depends(require_superadmin)):
    if action not in ACTIONS:
        raise HTTPException(404, "Nepoznata radnja")
    r = await _do(action, req, user, itv.ctl(action, _slug(slug), timeout=ACTIONS[action]), name=slug)
    if action == "archive":
        await execute("DELETE FROM itventar_links WHERE slug=$1", slug)
    return r
