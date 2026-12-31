# app/routers/reports.py -- REPORTS_V1 (29.12.2026): mesecni izvestaj klijentu i logo koji ide na izvestaje
import asyncio
import base64
import re
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.database import execute, fetch, fetchrow, fetchval
from app.services import report_pdf, reports, teamviewer
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user, require_superadmin
from app.services.bgtasks import create_bg_task
from app.services.crypto import encrypt
from app.services.i18n import lang_of, translate
from app.services.inventory import InvError
from app.services.inventory_docs import clean_logo

router = APIRouter(prefix="/api", tags=["reports"])
Lang = Literal["sr", "en"]
KEEP = "NOW() - interval '1 year'"                 # REPORT_ARCHIVE_V1


def _month(v: str | None) -> date | int | str | None:
    if not v:
        return None
    if v == reports.WEEKS:
        return v
    if re.fullmatch(r"20\d\d", v):                      # REPORT_YEAR_V1: cela kalendarska godina
        return int(v)
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", v):
        raise HTTPException(400, "Neispravan mesec")
    return date(int(v[:4]), int(v[5:]), 1)


def _name(m: date | int | str) -> str:
    return m.strftime("%Y-%m") if isinstance(m, date) else str(m)


def _key(m: date | int) -> date:
    """Red u report_months: mesec je prvi dan meseca, a godina 31.12."""
    return date(m, 12, 31) if isinstance(m, int) else m


async def _data(tid: str, month: str | None, lang: str) -> dict:
    r = await reports.monthly(tid, _month(month), lang)
    if not r:
        raise HTTPException(404, "Za taj mesec nema podataka")
    return r


@router.get("/tenants/{tid}/reports/monthly")
async def monthly(tid: str, month: str | None = None, lang: Lang = "sr", user=Depends(get_current_user)):
    """Podaci za pregled pre pravljenja. saved = preporuke sacuvane kad je PDF poslednji put napravljen."""
    await check_tenant_perm(tid, user)
    r = await _data(tid, month, lang)
    two = r["month"] == reports.WEEKS                  # period se pomera svakog dana, pa se preporuke i napomene za njega ne cuvaju
    saved = None if two else await fetchrow("SELECT advice, notes FROM report_months WHERE tenant_id=$1 AND month=$2 AND lang=$3", tid, _key(r["month"]), lang)
    logo = await fetchrow("SELECT logo IS NOT NULL AS has FROM report_settings WHERE id=1")
    return {**r, "month": _name(r["month"]), "months": [_name(m) for m in r["months"]], "years": [str(y) for y in r["years"]],
            "previous": r["previous"] and {**r["previous"], "month": _name(r["previous"]["month"])},
            "suggested": await reports.advice(tid, lang), "saved": saved["advice"] if saved else None, "notes": saved["notes"] if saved else "", "hasLogo": bool(logo and logo["has"])}


class Tip(BaseModel):
    title: str = Field("", max_length=200)
    text: str = Field("", max_length=600)


class MonthlyIn(BaseModel):
    month: str
    lang: Lang = "sr"
    incidents: bool = False                            # spisak svih incidenata; bez njega klijent vidi samo broj
    connections: bool = True                           # TV_LIST_V1: lista TeamViewer konekcija; broj i trajanje idu uvek
    advice: Annotated[list[Tip], Field(max_length=20)] = []
    notes: str = Field("", max_length=3000)            # REPORT_WORK_V1


@router.post("/tenants/{tid}/reports/monthly/pdf")
async def monthly_pdf(tid: str, body: MonthlyIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    r = await _data(tid, body.month, body.lang)
    tips = [{"title": " ".join(a.title.split()), "text": " ".join(a.text.split())} for a in body.advice]
    tips = [a for a in tips if a["title"] or a["text"]]
    notes = "\n".join(" ".join(x.split()) for x in body.notes.strip().splitlines())
    tenant = await fetchrow("SELECT name FROM tenants WHERE id=$1", tid)
    logo = await fetchrow("SELECT logo FROM report_settings WHERE id=1")
    pdf = await asyncio.to_thread(report_pdf.render, r, tenant["name"], bytes(logo["logo"]) if logo and logo["logo"] else None, tips, body.incidents, body.lang, notes, body.connections)
    if r["month"] != reports.WEEKS:
        await execute("""INSERT INTO report_months (tenant_id, month, lang, advice, saved_by, notes) VALUES ($1,$2,$3,$4::jsonb,$5,$6)
                         ON CONFLICT (tenant_id, month, lang) DO UPDATE SET advice=EXCLUDED.advice, notes=EXCLUDED.notes, saved_by=EXCLUDED.saved_by, saved_at=NOW()""", tid, _key(r["month"]), body.lang, tips, user["username"], notes)
    # REPORT_ARCHIVE_V1: poslednji PDF za svaki period i jezik, godinu dana
    last = (r["end"].astimezone() - timedelta(seconds=1)).date()
    await execute("""INSERT INTO report_archive (tenant_id, period, lang, start_on, end_on, pdf, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)
                     ON CONFLICT (tenant_id, period, lang) DO UPDATE SET start_on=EXCLUDED.start_on, end_on=EXCLUDED.end_on, pdf=EXCLUDED.pdf, created_by=EXCLUDED.created_by, created_at=NOW()""",
                  tid, f"{reports.WEEKS}:{last}" if r["month"] == reports.WEEKS else _name(r["month"]), body.lang, r["from"], last, pdf, user["username"])
    await execute(f"DELETE FROM report_archive WHERE created_at < {KEEP}")
    await log_event("report.monthly", user_id=str(user["id"]), username=user["username"], tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="report", details={"month": body.month})
    return Response(pdf, media_type="application/pdf")


@router.get("/tenants/{tid}/reports/archive")
async def archive(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    return [dict(r) for r in await fetch(f"""SELECT id, split_part(period, ':', 1) AS period, lang, start_on AS "from", end_on AS "to", length(pdf) AS size, created_by AS "createdBy", created_at AS "createdAt"
                                               FROM report_archive WHERE tenant_id=$1 AND created_at >= {KEEP} ORDER BY created_at DESC""", tid)]


@router.get("/tenants/{tid}/reports/archive/{rid}")
async def archive_pdf(tid: str, rid: int, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    pdf = await fetchval("SELECT pdf FROM report_archive WHERE tenant_id=$1 AND id=$2", tid, rid)
    if pdf is None:
        raise HTTPException(404, "Izvestaj nije pronadjen")
    return Response(bytes(pdf), media_type="application/pdf")


@router.delete("/tenants/{tid}/reports/archive/{rid}")
async def archive_delete(tid: str, rid: int, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    r = await fetchrow("DELETE FROM report_archive WHERE tenant_id=$1 AND id=$2 RETURNING split_part(period, ':', 1) AS period", tid, rid)
    if not r:
        raise HTTPException(404, "Izvestaj nije pronadjen")
    await _log("report.deleted", tid, user, req, {"month": r["period"]})
    return {"ok": True}


async def _log(action: str, tid: str, user, req: Request, details: dict):
    await log_event(action, user_id=str(user["id"]), username=user["username"], tenant_id=tid, ip_address=req.client.host if req.client else None, resource_type="report", details=details)


# ── REPORT_WORK_V1: intervencije ──
class WorkIn(BaseModel):
    day: date
    remote: bool
    text: str = Field(max_length=500)


def _work(body: WorkIn) -> str:
    text = " ".join(body.text.split())
    if not text:
        raise HTTPException(400, "Upisi sta je uradjeno")
    if body.day > date.today():
        raise HTTPException(400, "Datum intervencije ne moze biti u buducnosti")
    return text


@router.post("/tenants/{tid}/reports/interventions")
async def work_add(tid: str, body: WorkIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    text = _work(body)
    r = await fetchrow("INSERT INTO report_interventions (tenant_id, day, remote, text, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, day, remote, text", tid, body.day, body.remote, text, user["username"])
    await _log("report.work_add", tid, user, req, {"day": str(body.day), "text": text})
    return dict(r)


@router.put("/tenants/{tid}/reports/interventions/{wid}")
async def work_edit(tid: str, wid: int, body: WorkIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    text = _work(body)
    r = await fetchrow("UPDATE report_interventions SET day=$3, remote=$4, text=$5 WHERE tenant_id=$1 AND id=$2 RETURNING id, day, remote, text", tid, wid, body.day, body.remote, text)
    if not r:
        raise HTTPException(404, "Intervencija nije pronadjena")
    await _log("report.work_edit", tid, user, req, {"day": str(body.day), "text": text})
    return dict(r)


@router.delete("/tenants/{tid}/reports/interventions/{wid}")
async def work_delete(tid: str, wid: int, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    r = await fetchrow("DELETE FROM report_interventions WHERE tenant_id=$1 AND id=$2 RETURNING day, text", tid, wid)
    if not r:
        raise HTTPException(404, "Intervencija nije pronadjena")
    await _log("report.work_delete", tid, user, req, {"day": str(r["day"]), "text": r["text"]})
    return {"ok": True}


# ── TV_REPORT_V1: TeamViewer. Token i izbor grupa su za superadmina, jer se u spisku vide grupe svih klijenata ──
@router.get("/reports/teamviewer")
async def tv_status(req: Request, user=Depends(require_superadmin)):
    return await _tv_status(req)


async def _tv_status(req: Request) -> dict:
    s = await teamviewer.status()
    return {**s, "error": translate(s["error"], lang_of(req))}


class TokenIn(BaseModel):
    token: str | None = Field(None, max_length=500)


@router.put("/reports/teamviewer")
async def tv_token(body: TokenIn, req: Request, user=Depends(require_superadmin)):
    """Prazan token prekida vezu; vec preuzete konekcije ostaju."""
    token = (body.token or "").strip()
    if token:
        if not token.isascii() or any(c.isspace() for c in token):
            raise HTTPException(400, "TeamViewer je odbio token")
        try:
            await teamviewer.check(token)
        except teamviewer.TVError as e:
            raise HTTPException(400, str(e))
    await execute("INSERT INTO report_settings (id, tv_token_enc) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET tv_token_enc=$1, tv_error=NULL, updated_at=NOW()", encrypt(token))
    await log_event("report.tv_token", user_id=str(user["id"]), username=user["username"], ip_address=req.client.host if req.client else None, resource_type="report", details={"removed": not token})
    if token:
        create_bg_task(teamviewer.read())
        await asyncio.sleep(0)                          # da odgovor vec kaze da preuzimanje traje
    return await _tv_status(req)


@router.post("/reports/teamviewer/read")
async def tv_read(req: Request, user=Depends(require_superadmin)):
    if not teamviewer.reading():
        create_bg_task(teamviewer.read())
        await asyncio.sleep(0)
    return await _tv_status(req)


@router.get("/tenants/{tid}/reports/teamviewer")
async def tv_choices(tid: str, user=Depends(require_superadmin)):
    t = await fetchrow("SELECT name FROM tenants WHERE id=$1", tid)
    if not t:
        raise HTTPException(404, "Tenant nije pronadjen")
    return await teamviewer.choices(tid, t["name"])


Key = Annotated[str, Field(max_length=300)]


class ChoiceIn(BaseModel):
    users: Annotated[list[Key], Field(max_length=500)] = []
    groups: Annotated[list[Key], Field(max_length=1000)] = []


@router.put("/tenants/{tid}/reports/teamviewer")
async def tv_choose(tid: str, body: ChoiceIn, req: Request, user=Depends(require_superadmin)):
    if not await fetchrow("SELECT 1 FROM tenants WHERE id=$1", tid):
        raise HTTPException(404, "Tenant nije pronadjen")
    await execute("""INSERT INTO report_tv (tenant_id, users, groups, updated_by) VALUES ($1,$2,$3,$4)
                     ON CONFLICT (tenant_id) DO UPDATE SET users=EXCLUDED.users, groups=EXCLUDED.groups, updated_by=EXCLUDED.updated_by, updated_at=NOW()""", tid, list(dict.fromkeys(body.users)), list(dict.fromkeys(body.groups)), user["username"])
    await _log("report.tv_choice", tid, user, req, {"users": len(set(body.users)), "groups": len(set(body.groups))})
    return {"ok": True}


@router.get("/reports/logo")
async def get_logo(user=Depends(require_superadmin)):
    r = await fetchrow("SELECT logo FROM report_settings WHERE id=1")
    return {"logo": base64.b64encode(r["logo"]).decode() if r and r["logo"] else None}


class LogoIn(BaseModel):
    logo: str | None = Field(None, max_length=3_000_000)


@router.put("/reports/logo")
async def set_logo(body: LogoIn, req: Request, user=Depends(require_superadmin)):
    """Jedan logo za izvestaje svih tenanata (nasa firma, ne klijentova)."""
    data = None
    if body.logo:
        try:
            data = await asyncio.to_thread(lambda: clean_logo(base64.b64decode(body.logo.split(",")[-1], validate=True)))
        except InvError as e:
            raise HTTPException(400, str(e))
        except ValueError:
            raise HTTPException(400, "Logo mora biti PNG ili JPEG slika")
    await execute("INSERT INTO report_settings (id, logo) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET logo=$1, updated_at=NOW()", data)
    await log_event("report.logo", user_id=str(user["id"]), username=user["username"], ip_address=req.client.host if req.client else None, resource_type="report", details={"removed": data is None})
    return {"logo": base64.b64encode(data).decode() if data else None}
