# app/routers/services.py -- SERVICES_V1 (22.12.2026)
# Sajtovi i servisi: sajt (http), port (tcp) i DNS zapis. Dozvola perm_services_manage.
import ipaddress
import json
import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.config import get_settings
from app.database import fetch, fetchrow
from app.services import domains   # DOMAINS_V1
from app.services import service_check as sc
from app.services import service_poller as poller
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user
from app.services.bgtasks import create_bg_task

router = APIRouter(prefix="/api/tenants", tags=["services"])


class ServiceIn(BaseModel):
    name: str = ""
    description: str | None = None
    kind: str = "http"
    target: str = ""                   # http: URL; tcp: ime ili IP; dns: ime
    port: int | None = None            # tcp
    recordType: str | None = None      # dns
    keyword: str | None = None         # http: tekst na stranici; dns: ocekivana vrednost
    expectedStatus: str | None = None  # http: "200" ili "200, 401"; prazno = 200-399
    verifyTls: bool = True
    certWarnDays: int | None = None    # None = globalno, 0 = ne prati
    dnsServer: str | None = None       # None = DNS servera aplikacije, "public", ili IP
    pollIntervalSec: int = 60
    timeoutSec: int = 10
    emailAlerts: bool = True
    serverIds: list[UUID] = []         # PATCH_MUTE_V2: na kojim serverima radi (utisavanje tokom patchinga)


def _clean(b: ServiceIn, need_name: bool = True) -> dict:
    name = b.name.strip()[:200]
    if need_name and not name:
        raise HTTPException(400, "Naziv je obavezan")
    if b.kind not in sc.KINDS:
        raise HTTPException(400, "Nepoznata vrsta provere")
    if not b.target.strip():
        raise HTTPException(400, "Adresa je obavezna")
    try:
        target = sc.norm_url(b.target) if b.kind == "http" else sc.norm_host(b.target)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if b.kind == "tcp" and not (b.port and 1 <= b.port <= 65535):
        raise HTTPException(400, "Port mora biti 1-65535")
    if b.kind == "dns" and (b.recordType or "A") not in sc.RECORDS:
        raise HTTPException(400, "Nepoznata vrsta DNS zapisa")
    codes = (b.expectedStatus or "").strip()
    if codes and not re.fullmatch(r"[1-5]\d\d(\s*,\s*[1-5]\d\d){0,9}", codes):
        raise HTTPException(400, "Ocekivani kod upisi kao broj, npr. 200 ili 200, 401")
    server = (b.dnsServer or "").strip() or None
    if server and server != "public":
        try:
            server = str(ipaddress.ip_address(server))
        except ValueError:
            raise HTTPException(400, "DNS server mora biti IP adresa")
    if not 30 <= b.pollIntervalSec <= 86400:
        raise HTTPException(400, "Interval mora biti od 30 sekundi do 24 sata")
    if not 1 <= b.timeoutSec <= 30:
        raise HTTPException(400, "Cekanje na odgovor mora biti 1-30 sekundi")
    if b.certWarnDays is not None and not 0 <= b.certWarnDays <= 365:
        raise HTTPException(400, "Upozorenje za sertifikat mora biti 0-365 dana")
    http, dns = b.kind == "http", b.kind == "dns"
    return {"name": name, "description": (b.description or "").strip()[:500] or None, "kind": b.kind, "target": target,
            "port": b.port if b.kind == "tcp" else None, "record_type": (b.recordType or "A") if dns else None,
            "keyword": ((b.keyword or "").strip()[:300] or None) if http or dns else None, "expected_status": codes or None if http else None,
            "verify_tls": b.verifyTls if http else True, "cert_warn_days": b.certWarnDays if http else None, "dns_server": server,
            "poll_interval_sec": b.pollIntervalSec, "timeout_sec": b.timeoutSec, "email_alerts": b.emailAlerts}


async def _servers(tid: str, ids: list[UUID]) -> list[UUID]:
    """Samo serveri istog tenanta -- tenanti su potpuno odvojeni."""
    ids = list(dict.fromkeys(ids))
    if ids and len(await fetch("SELECT id FROM servers WHERE tenant_id=$1 AND active AND id = ANY($2::uuid[])", tid, ids)) != len(ids):
        raise HTTPException(400, "Server nije pronadjen")
    return ids


# dostupnost: pojedinacna merenja i sabrani sati zajedno
_SELECT = """
    SELECT s.*, u.up_24h, u.up_30d,
           ARRAY(SELECT v.name FROM servers v WHERE v.id = ANY(s.server_ids) ORDER BY lower(v.name)) AS server_names,
           EXISTS (SELECT 1 FROM servers v WHERE v.id = ANY(s.server_ids) AND v.patch_mute_until > NOW()) AS muted
      FROM service_checks s
      LEFT JOIN LATERAL (
          SELECT 100.0 * sum(ok_count) FILTER (WHERE t > NOW() - INTERVAL '24 hours') / NULLIF(sum(n) FILTER (WHERE t > NOW() - INTERVAL '24 hours'), 0) AS up_24h,
                 100.0 * sum(ok_count) / NULLIF(sum(n), 0) AS up_30d
            FROM (SELECT date_trunc('hour', checked_at) + INTERVAL '1 hour' AS t, count(*) AS n, count(*) FILTER (WHERE ok) AS ok_count
                    FROM service_metrics WHERE service_id = s.id AND checked_at > NOW() - INTERVAL '30 days' GROUP BY 1
                  UNION ALL
                  SELECT bucket_start + make_interval(mins => bucket_minutes), sample_count, ok_count
                    FROM service_metrics_rollup WHERE service_id = s.id AND bucket_start > NOW() - INTERVAL '30 days') x
      ) u ON true
"""


def _row(r) -> dict:
    d = dict(r)
    if isinstance(d.get("info"), str):
        d["info"] = json.loads(d["info"])
    for k in ("up_24h", "up_30d"):
        d[k] = float(d[k]) if d[k] is not None else None
    d["cert_days"] = sc.cert_days(d["cert_expires_at"])
    d["cert_warn"] = poller.cert_warning(d, d["cert_expires_at"]) is not None
    return d


async def _one(tid: str, sid: str):
    r = await fetchrow("SELECT * FROM service_checks WHERE id::text=$1 AND tenant_id=$2", sid, tid)
    if not r:
        raise HTTPException(404, "Servis nije pronadjen")
    return r


async def _log(action: str, tid: str, sid: str, user: dict, req: Request, **details):
    await log_event(f"service.{action}", user_id=user["id"], username=user.get("username"), tenant_id=tid,
                    ip_address=req.client.host if req.client else None, resource_type="service", resource_id=sid, details=details)


@router.get("/{tid}/services")
async def list_services(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    rows = await fetch(_SELECT + " WHERE s.tenant_id=$1 ORDER BY lower(s.name)", tid)
    return {"services": [_row(r) for r in rows], "defaults": {"certWarnDays": get_settings().service_cert_warn_days}}


@router.post("/{tid}/services/test")
async def test_service(tid: str, body: ServiceIn, user=Depends(get_current_user)):
    """Proba iz forme, bez cuvanja."""
    await check_tenant_perm(tid, user, "perm_services_manage")
    row = _clean(body, need_name=False)
    try:
        r = await sc.run(row)
    except sc.CheckFail as e:
        return {"ok": False, "error": str(e), "ip": e.ip}
    return {"ok": True, "ms": r["ms"], "ip": r.get("ip"), "httpStatus": r.get("http_status"), "finalUrl": r.get("final_url"),
            "answers": r.get("answers"), "certExpiresAt": r.get("cert_expires_at"), "certDays": sc.cert_days(r.get("cert_expires_at")),
            "warning": poller.cert_warning(row, r.get("cert_expires_at")),
            "chain": poller.warnings(row, {"chain_missing": r.get("chain_missing")}) if r.get("chain_missing") else None}


@router.post("/{tid}/services", status_code=201)
async def create_service(tid: str, body: ServiceIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_services_manage")
    row = {**_clean(body), "server_ids": await _servers(tid, body.serverIds), "tenant_id": tid, "created_by": user["id"]}
    r = await fetchrow(f"INSERT INTO service_checks ({', '.join(row)}) VALUES ({', '.join(f'${i + 1}' for i in range(len(row)))}) RETURNING id", *row.values())
    sid = str(r["id"])
    await _log("create", tid, sid, user, req, name=row["name"], target=row["target"])
    await domains.sync(tid)
    create_bg_task(poller.poll_single(sid))
    return {"id": sid}


@router.put("/{tid}/services/{sid}")
async def update_service(tid: str, sid: str, body: ServiceIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_services_manage")
    old, row = await _one(tid, sid), {**_clean(body), "server_ids": await _servers(tid, body.serverIds)}
    # druga adresa ili vrsta: staro stanje i sertifikat vise ne vaze
    moved = any(old[k] != row[k] for k in ("kind", "target", "port", "record_type"))
    sets = ", ".join(f"{k}=${i + 2}" for i, k in enumerate(row))
    if moved:
        sets += ", status='unknown', last_error=NULL, response_ms=NULL, cert_expires_at=NULL, cert_issuer=NULL, info=NULL, mute_from=NULL"
    await fetchrow(f"UPDATE service_checks SET {sets}, updated_at=NOW() WHERE id=$1 RETURNING id", old["id"], *row.values())
    poller.forget(sid)
    await _log("update", tid, sid, user, req, name=row["name"], target=row["target"])
    await domains.sync(tid)
    create_bg_task(poller.poll_single(sid))
    return {"id": sid}


@router.delete("/{tid}/services/{sid}")
async def delete_service(tid: str, sid: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_services_manage")
    r = await fetchrow("DELETE FROM service_checks WHERE id::text=$1 AND tenant_id=$2 RETURNING name", sid, tid)
    if not r:
        raise HTTPException(404, "Servis nije pronadjen")
    await _log("delete", tid, sid, user, req, name=r["name"])
    await domains.sync(tid)
    return {"ok": True}


@router.post("/{tid}/services/{sid}/check")
async def check_now(tid: str, sid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    await _one(tid, sid)
    await poller.poll_single(sid)
    r = await fetchrow(_SELECT + " WHERE s.id::text=$1", sid)
    if not r:
        raise HTTPException(404, "Servis nije pronadjen")
    return _row(r)


@router.get("/{tid}/services/{sid}/history")
async def history(tid: str, sid: str, hours: int = 24, user=Depends(get_current_user)):
    """Najvise oko 300 odsecaka: broj provera, uspesne, najveci i prosecan odziv."""
    await check_tenant_perm(tid, user)
    await _one(tid, sid)
    hours = max(1, min(hours, 24 * 365))
    rows = await fetch(
        """SELECT to_timestamp(floor(extract(epoch FROM t) / $3) * $3) AS t, sum(n)::int AS n, sum(okc)::int AS ok,
                  max(mx)::int AS ms_max, (sum(av * okc) / NULLIF(sum(okc) FILTER (WHERE av IS NOT NULL), 0))::int AS ms_avg
             FROM (SELECT checked_at AS t, 1 AS n, CASE WHEN ok THEN 1 ELSE 0 END AS okc, response_ms::numeric AS av, response_ms AS mx
                     FROM service_metrics WHERE service_id::text = $1 AND checked_at > NOW() - make_interval(hours => $2)
                   UNION ALL
                   SELECT bucket_start, sample_count, ok_count, ms_avg, ms_max
                     FROM service_metrics_rollup WHERE service_id::text = $1 AND bucket_start > NOW() - make_interval(hours => $2)) x
            GROUP BY 1 ORDER BY 1""", sid, hours, max(60, hours * 3600 // 288))
    n, ok = sum(r["n"] for r in rows), sum(r["ok"] for r in rows)
    return {"points": [dict(r) for r in rows], "uptime": 100 * ok / n if n else None, "checks": n, "failed": n - ok}
