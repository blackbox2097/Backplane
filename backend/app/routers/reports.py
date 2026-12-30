# app/routers/reports.py -- REPORTS_V1 (29.12.2026): mesecni izvestaj klijentu i logo koji ide na izvestaje
import asyncio
import base64
import re
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.database import execute, fetchrow
from app.services import report_pdf, reports
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user, require_superadmin
from app.services.inventory import InvError
from app.services.inventory_docs import clean_logo

router = APIRouter(prefix="/api", tags=["reports"])
Lang = Literal["sr", "en"]


def _month(v: str | None) -> date | str | None:
    if not v:
        return None
    if v == reports.WEEKS:
        return v
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", v):
        raise HTTPException(400, "Neispravan mesec")
    return date(int(v[:4]), int(v[5:]), 1)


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
    two = r["month"] == reports.WEEKS                  # period se pomera svakog dana, pa se preporuke za njega ne cuvaju
    name = lambda m: m if m == reports.WEEKS else m.strftime("%Y-%m")
    saved = None if two else await fetchrow("SELECT advice FROM report_months WHERE tenant_id=$1 AND month=$2 AND lang=$3", tid, r["month"], lang)
    logo = await fetchrow("SELECT logo IS NOT NULL AS has FROM report_settings WHERE id=1")
    return {**r, "month": name(r["month"]), "months": [m.strftime("%Y-%m") for m in r["months"]],
            "previous": r["previous"] and {**r["previous"], "month": name(r["previous"]["month"])},
            "suggested": await reports.advice(tid, lang), "saved": saved["advice"] if saved else None, "hasLogo": bool(logo and logo["has"])}


class Tip(BaseModel):
    title: str = Field("", max_length=200)
    text: str = Field("", max_length=600)


class MonthlyIn(BaseModel):
    month: str
    lang: Lang = "sr"
    incidents: bool = False                            # spisak svih incidenata; bez njega klijent vidi samo broj
    advice: Annotated[list[Tip], Field(max_length=20)] = []


@router.post("/tenants/{tid}/reports/monthly/pdf")
async def monthly_pdf(tid: str, body: MonthlyIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    r = await _data(tid, body.month, body.lang)
    tips = [{"title": " ".join(a.title.split()), "text": " ".join(a.text.split())} for a in body.advice]
    tips = [a for a in tips if a["title"] or a["text"]]
    tenant = await fetchrow("SELECT name FROM tenants WHERE id=$1", tid)
    logo = await fetchrow("SELECT logo FROM report_settings WHERE id=1")
    pdf = await asyncio.to_thread(report_pdf.render, r, tenant["name"], bytes(logo["logo"]) if logo and logo["logo"] else None, tips, body.incidents, body.lang)
    if r["month"] != reports.WEEKS:
        await execute("""INSERT INTO report_months (tenant_id, month, lang, advice, saved_by) VALUES ($1,$2,$3,$4::jsonb,$5)
                         ON CONFLICT (tenant_id, month, lang) DO UPDATE SET advice=EXCLUDED.advice, saved_by=EXCLUDED.saved_by, saved_at=NOW()""", tid, r["month"], body.lang, tips, user["username"])
    await log_event("report.monthly", user_id=str(user["id"]), username=user["username"], tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="report", details={"month": body.month})
    return Response(pdf, media_type="application/pdf")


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
