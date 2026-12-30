# app/routers/error_logs.py -- ERRORLOG_V1 (30.12.2026): Logovi gresaka
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.database import execute, fetch, fetchrow
from app.services import error_logs as svc
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user

router = APIRouter(prefix="/api/tenants", tags=["error-logs"])
MANAGE = "perm_servers_manage"
Level = Literal["critical", "important", "watch", "noise"]


@router.get("/{tid}/error-logs")
async def list_problems(tid: UUID, user=Depends(get_current_user)):
    await check_tenant_perm(str(tid), user)
    items = await fetch(
        """SELECT v.id, v.server_id AS "serverId", s.name AS "serverName", v.source, v.msg, v.rule, v.category, v.level, v.auto_level AS "autoLevel", v.scope, v.count, v.quiet, v.recent,
                  v.first_at AS "firstAt", v.last_at AS "lastAt", v.samples, v.state, v.reopened
             FROM error_log_view v JOIN servers s ON s.id=v.server_id WHERE v.tenant_id=$1 AND s.active ORDER BY v.last_at DESC LIMIT 5000""", tid)
    servers = await fetch(
        """SELECT s.id, s.name, s.status, s.error_logs AS enabled, r.read_at AS "readAt", r.error, r.error_at AS "errorAt", COALESCE(r.limited, FALSE) AS limited, COALESCE(r.skipped, 0) AS skipped
             FROM servers s LEFT JOIN error_log_reads r ON r.server_id=s.id WHERE s.tenant_id=$1 AND s.active AND s.os_type = ANY($2::text[]) ORDER BY s.name""", tid, list(svc.TYPES))
    return {"items": [dict(r) for r in items], "servers": [dict(r) for r in servers], "reading": svc.busy([r["id"] for r in servers])}


class StateIn(BaseModel):
    ids: list[Annotated[int, Field(ge=1, le=2**62)]] = Field(min_length=1, max_length=5000)
    state: Literal["new", "seen", "resolved"]


@router.put("/{tid}/error-logs/state")
async def set_state(tid: UUID, body: StateIn, user=Depends(get_current_user)):
    await check_tenant_perm(str(tid), user, MANAGE)
    await execute("""UPDATE error_logs SET state=$3, reopened=FALSE, resolved_at=CASE WHEN $3='resolved' THEN NOW() END WHERE tenant_id=$1 AND id = ANY($2::bigint[])""", tid, body.ids, body.state)
    return {"ok": True}


class LevelIn(BaseModel):
    level: Level | None = None                         # None = vrati na automatsku ocenu
    scope: Literal["server", "tenant", "all"] = "server"


@router.put("/{tid}/error-logs/{pid}/level")
async def set_level(tid: UUID, pid: int, body: LevelIn, req: Request, user=Depends(get_current_user)):
    """Odluka o hitnosti postaje pravilo za server, tenant ili sve. Uza pravila koja bi je nadjacala se brisu, da vazi ono sto je korisnik upravo izabrao."""
    await check_tenant_perm(str(tid), user, MANAGE)
    if body.scope == "all" and user["role"] != "superadmin":
        raise HTTPException(403, "Pravilo za sve tenante menja samo superadmin")
    p = await fetchrow("SELECT e.*, s.name AS server_name FROM error_logs e JOIN servers s ON s.id=e.server_id WHERE e.id=$1 AND e.tenant_id=$2", pid, tid)
    if not p:
        raise HTTPException(404, "Zapis nije pronadjen")
    if body.scope == "all":
        await execute("DELETE FROM error_log_rules WHERE key=$1", p["key"])
    elif body.scope == "tenant":
        await execute("DELETE FROM error_log_rules WHERE key=$1 AND tenant_id=$2", p["key"], tid)
    else:
        await execute("DELETE FROM error_log_rules WHERE key=$1 AND server_id=$2", p["key"], p["server_id"])
    if body.level:
        await execute("INSERT INTO error_log_rules (key, tenant_id, server_id, level, created_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
                      p["key"], None if body.scope == "all" else tid, p["server_id"] if body.scope == "server" else None, body.level, user["username"])
    await log_event("errorlog.level", user_id=str(user["id"]), username=user["username"], tenant_id=str(tid), ip_address=req.client.host if req.client else None, resource_type="server",
                    resource_id=str(p["server_id"]), details={"name": p["server_name"], "source": p["source"], "level": body.level, "scope": body.scope})
    return {"ok": True}


class ServerIn(BaseModel):
    enabled: bool


@router.put("/{tid}/error-logs/servers/{sid}")
async def set_server(tid: UUID, sid: UUID, body: ServerIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(str(tid), user, MANAGE)
    r = await fetchrow("UPDATE servers SET error_logs=$3 WHERE id=$1 AND tenant_id=$2 AND active RETURNING name", sid, tid, body.enabled)
    if not r:
        raise HTTPException(404, "Server nije pronadjen")
    await log_event("errorlog.server", user_id=str(user["id"]), username=user["username"], tenant_id=str(tid), ip_address=req.client.host if req.client else None, resource_type="server",
                    resource_id=str(sid), details={"name": r["name"], "enabled": body.enabled})
    return {"ok": True}


@router.post("/{tid}/error-logs/read")
async def read_now(tid: UUID, user=Depends(get_current_user)):
    await check_tenant_perm(str(tid), user, MANAGE)
    rows = await fetch("SELECT id FROM servers WHERE tenant_id=$1 AND active AND error_logs AND status IN ('online', 'warning') AND os_type = ANY($2::text[])", tid, list(svc.TYPES))
    return {"started": svc.hurry([r["id"] for r in rows])}


@router.get("/{tid}/error-logs/{pid}/context")
async def around(tid: UUID, pid: int, n: int = -1, user=Depends(get_current_user)):
    """Ceo log oko jednog primera (n = redni broj u samples). Cita se sa servera i ne cuva."""
    await check_tenant_perm(str(tid), user, MANAGE)
    p = await fetchrow("SELECT e.* FROM error_logs e JOIN servers s ON s.id=e.server_id WHERE e.id=$1 AND e.tenant_id=$2 AND s.active", pid, tid)
    if not p or not p["samples"]:
        raise HTTPException(404, "Zapis nije pronadjen")
    s = p["samples"][n if -len(p["samples"]) <= n < len(p["samples"]) else -1]
    try:
        return {"at": s["at"], "lines": await svc.context(p["server_id"], s.get("source") or p["source"], s["at"])}
    except Exception as e:
        raise HTTPException(502, f"Log nije procitan: {str(e)[:200] or type(e).__name__}")
