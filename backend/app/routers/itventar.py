# app/routers/itventar.py -- ITVENTAR_HOST_V1: ITventar server i klijenti na njemu (samo superadmin; pravila u services/itventar.py)
import re

import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.database import execute, fetch, get_pool
from app.services import itventar as itv
from app.services import itventar_backup as bak
from app.services import itventar_transfer as move
from app.services.audit import log_event
from app.services.auth import confirm_admin, require_superadmin
from app.services.crypto import ssh_fingerprint
from app.services.i18n import lang_of, translate
from app.services.inventory_transfer import live_counts

router = APIRouter(prefix="/api/admin/itventar", tags=["itventar"])
SLUG = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?")
ACTIONS = {"stop": 60, "start": 150, "backup": 280, "upgrade": 290}   # trajanje najvise (s); nginx ceka 310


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


async def _counts(tid) -> dict | None:
    n = await live_counts(await get_pool(), tid)
    return n if any(n.values()) else None


@router.get("")
async def overview(user=Depends(require_superadmin)):
    h = await itv.host_row()
    try:
        saved = await asyncio.to_thread(bak.last_ok)
    except itv.ItvError:      # folder za backup nije dostupan; o tome javlja strana Backup
        saved = {}
    return {"host": h["host"], "port": h["ssh_port"], "connected": bool(h["host_key"] and h["cert"]), "hostKey": ssh_fingerprint(h["host_key"] or ""),
            "command": f"sudo itventar-ctl authorize '{h['public_key']}'", "minVersion": itv.MIN_VERSION, "hostApi": itv.SELF_API, "backups": saved, "backupProblems": bak.problems(), "available": (itv.package() or (None,))[0],
            # inventory = sta tenant ima u Server Manageru; kod povezanog je to sakriveni original posle prenosa
            "tenants": [{**dict(r), "inventory": await _counts(r["id"])} for r in await fetch(
                """SELECT t.id, t.name, t.color, l.slug, l.hostname, l.main, l.created_at AS "linkedAt" FROM tenants t LEFT JOIN itventar_links l ON l.tenant_id = t.id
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
            out["moved"] = (await _link(slug, body.tenantId, None, req, user)).get("moved")
            out["linked"] = True
        except HTTPException as e:
            out["linkError"] = e.detail
    return out


async def _link(slug: str, tid: str, firm: str | None, req: Request, user) -> dict:
    """INVENTORY_TRANSFER_V1: postojeci inventar se prenosi uvek, pa i kad to stranica ne trazi."""
    has = tid in [str(r["id"]) for r in await fetch("SELECT id FROM tenants")] and await _counts(tid)
    return await _do("transfer" if has else "link", req, user, itv.link(tid, _slug(slug), firm, user=user["username"], lang=lang_of(req)), name=slug)


@router.post("/firms/{slug}/link")
async def link(slug: str, body: LinkIn, req: Request, user=Depends(require_superadmin)):
    return await _link(slug, body.tenantId, body.firmId, req, user)


@router.delete("/links/{tid}/original")
async def drop_original(tid: str, req: Request, user=Depends(require_superadmin)):
    """Posle prenosa: trajno brise original iz Server Managera. Inventar u ITventaru se ne dira."""
    return await _do("original", req, user, move.drop_original(tid), name=tid)


@router.delete("/links/{tid}")
async def unlink(tid: str, req: Request, user=Depends(require_superadmin)):
    """Podaci ostaju u ITventaru; tenant se vraca na inventar u Server Manageru (prazan, ili original sa dana prenosa)."""
    r = await fetch("DELETE FROM itventar_links WHERE tenant_id=$1 RETURNING slug", tid)
    if r:
        await _log("unlink", req, user, name=r[0]["slug"])
    return {"ok": True}


@router.get("/firms/{slug}/companies")
async def companies(slug: str, user=Depends(require_superadmin)):
    try:
        return await itv.companies(_slug(slug))
    except itv.ItvError as e:
        raise HTTPException(400, str(e))


class DeleteIn(BaseModel):
    confirm: str


@router.post("/firms/{slug}/delete")
async def delete(slug: str, body: DeleteIn, req: Request, user=Depends(require_superadmin)):
    """ITVENTAR_DELETE_V1: i za klijenta iz arhive (klijent_datum_vreme)."""
    if not SLUG.fullmatch(re.sub(r"_\d{8}_\d{6}$", "", slug)):
        raise HTTPException(400, "Klijent vise ne postoji na ITventar serveru")
    return await _do("delete", req, user, bak.delete_client(slug, body.confirm), name=slug)


@router.post("/firms/{slug}/password")
async def password(slug: str, req: Request, user=Depends(require_superadmin)):
    r = await _do("password", req, user, itv.ctl("password", _slug(slug)), name=slug)
    return {"user": r["user"], "password": r["password"]}


@router.post("/firms/{slug}/{action}")
async def act(slug: str, action: str, req: Request, user=Depends(require_superadmin)):
    if action not in ACTIONS:
        raise HTTPException(404, "Nepoznata radnja")
    if action == "backup":               # ITVENTAR_BACKUP_V1: kopija dolazi u Server Manager
        return await _do(action, req, user, bak.pull(_slug(slug), "manual"), name=slug)
    r = await _do(action, req, user, itv.ctl(action, _slug(slug), timeout=ACTIONS[action]), name=slug)
    return r


# ── ITVENTAR_BACKUP_V1: backup-i klijenata (Admin -> Backup) ──────────────────
class RestoreIn(BaseModel):
    password: str = ""
    passphrase: str | None = None


@router.get("/backups")
async def backups(req: Request, user=Depends(require_superadmin)):
    """Radi i kad ITventar server nije dostupan: spisak fajlova je ovde, a server samo dopunjava stanje klijenata."""
    try:
        items = await asyncio.to_thread(bak.files)
    except itv.ItvError as e:
        raise HTTPException(400, str(e))
    out = {"items": items, "problems": bak.problems(), "keep": bak.KEEP, "firms": [], "error": None, "ready": False, "manual": (itv.package() or ("",))[0]}
    if not (await itv.host_row())["host"]:
        return out | {"error": "ITventar server nije podesen" if items else None, "off": True}
    try:
        st = await itv.ctl("list")
        out |= {"firms": [{k: f[k] for k in ("slug", "name", "version", "state")} for f in st["firms"]], "ready": (st.get("hostApi") or 0) >= itv.BACKUP_API}
    except itv.ItvError as e:
        out["error"] = translate(str(e), lang_of(req))
    return out


@router.post("/backups/upload", status_code=201)
async def backup_upload(req: Request, file: UploadFile = File(...), user=Depends(require_superadmin)):
    return await _do("backup_upload", req, user, bak.save_upload(file), name=file.filename)


@router.get("/backups/{name}/download")
async def backup_download(name: str, req: Request, user=Depends(require_superadmin)):
    try:
        p = bak.path_of(name)
    except itv.ItvError as e:
        raise HTTPException(404, str(e))
    await _log("backup_download", req, user, name=name)
    return FileResponse(p, filename=name, media_type="application/octet-stream")


@router.delete("/backups/{name}")
async def backup_delete(name: str, req: Request, user=Depends(require_superadmin)):
    try:
        bak.path_of(name).unlink()
    except itv.ItvError as e:
        raise HTTPException(404, str(e))
    await _log("backup_delete", req, user, name=name)
    return {"ok": True}


@router.post("/backups/{name}/restore")
async def backup_restore(name: str, body: RestoreIn, req: Request, user=Depends(require_superadmin)):
    """Zamenjuje sve podatke klijenta, zato i lozinka naloga."""
    await confirm_admin(user, body.password)
    r = await _do("restore", req, user, bak.restore(name, body.passphrase, user["username"], lang_of(req)), name=name)
    return {**r, "problem": translate(r["problem"], lang_of(req)) if r["problem"] else None}
