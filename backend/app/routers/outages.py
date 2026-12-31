# app/routers/outages.py -- OUTAGES_V1 (29.12.2026): evidencija prekida
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.database import execute, fetch
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user

router = APIRouter(prefix="/api/tenants", tags=["outages"])
LIMIT = 2000


@router.get("/{tid}/outages")
async def list_outages(tid: str, dateFrom: datetime, dateTo: datetime | None = None, user=Depends(get_current_user)):
    """Prekidi koji su u periodu poceli ili trajali. more = ima ih vise nego sto je vraceno."""
    await check_tenant_perm(tid, user)
    rows = await fetch(
        f"""SELECT id, kind, resource_id AS "resourceId", name, location, state, started_at AS "startedAt", ended_at AS "endedAt", error, planned,
                   planned_until AS "plannedUntil", ran, counts, note, note_by AS "noteBy"
              FROM outages WHERE tenant_id=$1 AND (ended_at IS NULL OR ended_at >= $2) AND started_at < COALESCE($3, NOW())
             ORDER BY started_at DESC LIMIT {LIMIT + 1}""", tid, dateFrom, dateTo)
    gaps = await fetch("""SELECT id, kind, started_at AS "startedAt", ended_at AS "endedAt" FROM monitor_gaps
                           WHERE ended_at >= $1 AND started_at < COALESCE($2, NOW()) ORDER BY started_at DESC LIMIT 200""", dateFrom, dateTo)
    first = await fetch("SELECT min(started_at) AS at FROM outages WHERE tenant_id=$1", tid)
    return {"items": [dict(r) for r in rows[:LIMIT]], "more": len(rows) > LIMIT, "gaps": [dict(r) for r in gaps], "since": first[0]["at"]}


class NoteIn(BaseModel):
    ids: list[Annotated[int, Field(ge=1, le=2**62)]] = Field(min_length=1, max_length=LIMIT)
    note: str | None = Field("", max_length=200)     # None = ne dira se (izabrani imaju razlicite razloge)
    planned: bool | None = None                       # None = ne dira se
    whole: bool = False                               # sa planned: rucna odluka za ceo prekid, i kad je oznaka vec ista ali delimicna ili automatska (stranica izvestaja)
    counts: Literal["auto", "yes", "no"] | None = None      # OUTAGE_UPTIME_V1: da li ulazi u izvestaj; auto = po uptime-u


@router.put("/{tid}/outages/note")
async def set_note(tid: str, body: NoteIn, req: Request, user=Depends(get_current_user)):
    """Razlog, za jedan ili vise prekida odjednom (npr. nestanak struje obori pola lokacije)."""
    await check_tenant_perm(tid, user)
    keep = body.note is None
    note = " ".join((body.note or "").split()) or None
    done = await execute(
        """UPDATE outages SET note=CASE WHEN $7 THEN note ELSE $3 END, note_by=CASE WHEN $7 THEN note_by WHEN $3::text IS NOT NULL THEN $4 END,
                  planned_until=CASE WHEN $5::boolean IS NULL OR ($5 = planned AND NOT $8) THEN planned_until END, planned=COALESCE($5, planned),
                  planned_by=CASE WHEN $5::boolean IS NULL OR ($5 = planned AND NOT $8) THEN planned_by ELSE 'manual' END,
                  counts=CASE $6::text WHEN 'yes' THEN TRUE WHEN 'no' THEN FALSE WHEN 'auto' THEN NULL ELSE counts END
            WHERE tenant_id=$1 AND id = ANY($2::bigint[])""", tid, body.ids, note, user["username"], body.planned, body.counts, keep, body.whole)
    n = int(done.split()[-1])
    if not n:
        raise HTTPException(404, "Prekid nije pronadjen")
    await log_event("outage.note", user_id=str(user["id"]), username=user["username"], tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="outage", details={**({} if keep else {"note": note}), "count": n, **({"planned": body.planned} if body.planned is not None else {})})
    return {"count": n}
