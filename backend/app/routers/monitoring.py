# app/routers/monitoring.py
import asyncio
from fastapi import APIRouter, WebSocket, HTTPException, Depends, Query
from app.database import fetchrow, fetch
from app.services.auth import get_current_user, check_tenant_perm, still_allowed, user_from_token
from app.services.ws_manager import ws_manager
from app.services.monitor import get_latest, get_history, get_history_range, poll_single

router = APIRouter(tags=["monitoring"])


RECHECK_SEC = 60                 # SECURITY_V1: koliko cesto se proverava da li prijava i dozvole otvorene veze jos vaze


async def _tenants_of(uid: str, role: str) -> list[str] | None:
    if role == "superadmin":
        return None
    return [str(r["tenant_id"]) for r in await fetch("SELECT tenant_id FROM operator_tenants WHERE operator_id=$1", uid)]


async def _recheck(ws: WebSocket, user: dict):
    while True:
        await asyncio.sleep(RECHECK_SEC)
        try:
            if not await still_allowed(user):
                await ws.close(code=1008)
                return
            ws_manager.set_tenants(ws, await _tenants_of(user["id"], user["role"]))
        except asyncio.CancelledError:
            raise
        except Exception:        # baza trenutno nedostupna: sledeca provera za minut
            pass


@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket, token: str = Query(...)):
    user = await user_from_token(token)
    if not user:
        await ws.close(code=1008)
        return
    uid, role = user["id"], user["role"]
    tids = await _tenants_of(uid, role)
    await ws.accept()
    await ws_manager.connect(ws, uid, role, tids)
    watch = asyncio.create_task(_recheck(ws, user))
    try:
        while True:
            data = await ws.receive_text()
            if data == '{"type":"ping"}':
                await ws.send_text('{"event":"pong"}')
    except Exception:            # i WebSocketDisconnect
        pass
    finally:
        watch.cancel()
        ws_manager.disconnect(ws)


@router.get("/api/tenants/{tid}/monitoring")
async def monitoring(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return await get_latest(tid)


@router.get("/api/tenants/{tid}/monitoring/{sid}/history")
async def history(tid: str, sid: str, limit: int = Query(60, ge=1, le=1440),
                  minutes: int | None = Query(None, ge=5, le=90 * 24 * 60),
                  user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    row = await fetchrow("SELECT id FROM servers WHERE id=$1 AND tenant_id=$2 AND active=true", sid, tid)
    if not row: raise HTTPException(404, "Server nije pronadjen")
    if minutes:   # MON_RANGE_V1: period (30 min / 24 h / 72 h), raw + rollup
        return await get_history_range(sid, minutes)
    return await get_history(sid, limit)


@router.post("/api/tenants/{tid}/monitoring/{sid}/poll")
async def manual_poll(tid: str, sid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    if not await fetchrow("SELECT 1 FROM servers WHERE id=$1 AND tenant_id=$2 AND active=true", sid, tid):   # SECURITY_V1: samo server ovog tenanta
        raise HTTPException(404, "Server nije pronadjen")
    try:
        return await poll_single(sid)
    except ValueError as e:
        raise HTTPException(404, str(e))
    except Exception as e:
        raise HTTPException(500, str(e))
