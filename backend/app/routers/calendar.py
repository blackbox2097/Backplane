# app/routers/calendar.py -- GLOBAL_CAL_V1 (21.12.2026)
# Globalni kalendar: termini svih tenanata kojima korisnik ima pristup (superadmin = svi aktivni).
from datetime import datetime

from fastapi import APIRouter, Depends

from app.database import fetch
from app.services import schedules as core
from app.services.auth import get_current_user
from app.routers.dashboard import _accessible_tenant_ids
from app.routers.schedules import calendar_range, tenant_occurrences

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


@router.get("")
async def calendar(start: datetime, end: datetime, user=Depends(get_current_user)):
    start, end = calendar_range(start, end)
    tids = await _accessible_tenant_ids(user)      # None = superadmin
    rows = await fetch(
        """SELECT id FROM tenants t WHERE active AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))
              AND (EXISTS (SELECT 1 FROM schedules s WHERE s.tenant_id = t.id)
                   OR EXISTS (SELECT 1 FROM schedule_runs r WHERE r.tenant_id = t.id AND r.occurrence >= $2 AND r.occurrence < $3))
            ORDER BY name""", tids, start, end)
    schedules, items = {}, []
    for t in rows:
        tid = str(t["id"])
        d = await tenant_occurrences(tid, start, end)
        schedules.update(d["schedules"])
        items += [{**x, "tenantId": tid} for x in d["items"]]
    return {"schedules": schedules, "items": items, "now": core.now_local().isoformat()}
