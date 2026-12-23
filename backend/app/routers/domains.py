# app/routers/domains.py -- DOMAINS_V1 (23.12.2026)
# Domeni: registracija i mejl zapisi. Lista nastaje iz sajtova i servisa (services/domains.py). Dozvola perm_services_manage.
import re
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.database import execute, fetch, fetchrow
from app.services import domain_check as dc
from app.services import domains as core
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user
from app.services.bgtasks import create_bg_task

router = APIRouter(prefix="/api/tenants", tags=["domains"])
EMAIL = re.compile(r"[^@\s,;<>\"]+@[^@\s,;<>\"]+\.[^@\s,;<>\"]+")


class DomainIn(BaseModel):
    name: str = ""                      # samo pri dodavanju
    active: bool = True                 # False = ne prati
    emails: str | None = None           # umesto primalaca tenanta; vise adresa razdvaja zarez
    dkimSelectors: str | None = None
    expiresManual: date | None = None


def _clean(b: DomainIn) -> dict:
    mails = list(dict.fromkeys(x for x in re.split(r"[\s,;]+", b.emails or "") if x))
    if len(mails) > 10 or any(len(x) > 200 or not EMAIL.fullmatch(x) for x in mails):
        raise HTTPException(400, "Neispravna mejl adresa")
    sels = list(dict.fromkeys(x.lower().removesuffix("._domainkey") for x in re.split(r"[\s,;]+", b.dkimSelectors or "") if x))
    if len(sels) > 10 or any(not re.fullmatch(r"[a-z0-9_](?:[a-z0-9_.-]{0,61}[a-z0-9_])?", x) for x in sels):
        raise HTTPException(400, "Neispravan DKIM selektor")
    if b.expiresManual and not 2000 <= b.expiresManual.year <= 2200:
        raise HTTPException(400, "Neispravan datum")
    return {"active": b.active, "emails": ",".join(mails) or None, "dkim_selectors": ",".join(sels) or None, "expires_manual": b.expiresManual}


def _label(name: str) -> str:
    try:
        return name.encode("ascii").decode("idna") if "xn--" in name else name
    except UnicodeError:
        return name


def _row(r, services: list[dict]) -> dict:
    d, rec = dict(r), r["records"]
    exp = core.expires(r)
    return {"id": str(d["id"]), "name": _label(d["name"]), "manual": d["manual"], "active": d["active"], "emails": d["emails"], "dkimSelectors": d["dkim_selectors"],
            "expiresManual": d["expires_manual"], "status": d["status"] if d["active"] else "unknown", "error": d["last_error"] if d["active"] else None,
            "registered": d["registered"], "registrar": d["registrar"], "registeredOn": d["registered_on"], "expiresOn": exp, "days": dc.days_left(exp),
            "fromRegistry": d["expires_on"] is not None, "registryStatus": d["registry_status"] or [], "records": rec, "mail": dc.mail_state(rec) if rec else None,
            "pending": sorted(d["pending"] or {}), "whoisError": d["whois_error"], "dnsError": d["dns_error"], "whoisAt": d["whois_at"], "dnsAt": d["dns_at"],
            "services": services}


async def _services(tid: str) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for s in await fetch("SELECT id, name, kind, target, port, status FROM service_checks WHERE tenant_id=$1 ORDER BY lower(name)", tid):
        name = dc.base_domain(s["kind"], s["target"])
        if name:
            out.setdefault(name, []).append({"id": str(s["id"]), "name": s["name"], "kind": s["kind"], "status": s["status"],
                                             "target": s["target"] + (f":{s['port']}" if s["port"] else "")})
    return out


async def _one(tid: str, did: str):
    r = await fetchrow("SELECT * FROM domains WHERE id::text=$1 AND tenant_id=$2", did, tid)
    if not r:
        raise HTTPException(404, "Domen nije pronadjen")
    return r


async def _log(action: str, tid: str, did: str, user: dict, req: Request, **details):
    await log_event(f"domain.{action}", user_id=user["id"], username=user.get("username"), tenant_id=tid,
                    ip_address=req.client.host if req.client else None, resource_type="domain", resource_id=did, details=details)


@router.get("/{tid}/domains")
async def list_domains(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    rows, svcs = await fetch("SELECT * FROM domains WHERE tenant_id=$1 ORDER BY name", tid), await _services(tid)
    return [_row(r, svcs.get(r["name"], [])) for r in rows]


@router.post("/{tid}/domains", status_code=201)
async def add_domain(tid: str, body: DomainIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_services_manage")
    raw = body.name.strip()
    name = dc.base_domain("http", raw if "://" in raw else "http://" + raw.split("@")[-1])
    if not name:
        raise HTTPException(400, "Neispravan naziv domena")
    row = {"tenant_id": tid, "name": name, "manual": True, **_clean(body), "active": True}
    r = await fetchrow(f"""INSERT INTO domains ({', '.join(row)}) VALUES ({', '.join(f'${i + 1}' for i in range(len(row)))})
                           ON CONFLICT (tenant_id, name) DO NOTHING RETURNING id""", *row.values())
    if not r:
        raise HTTPException(409, "Domen je vec u listi")
    did = str(r["id"])
    await _log("create", tid, did, user, req, name=name)
    create_bg_task(core.check(did))
    return {"id": did}


@router.put("/{tid}/domains/{did}")
async def update_domain(tid: str, did: str, body: DomainIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_services_manage")
    old, row = await _one(tid, did), _clean(body)
    sets = ", ".join(f"{k}=${i + 2}" for i, k in enumerate(row))
    if not row["active"] or not old["active"]:     # praceno iznova: stari zapisi se ne porede sa novim
        sets += ", status='unknown', last_error=NULL, records=NULL, pending=NULL, notified_days=NULL, dns_next_at=NOW(), whois_next_at=NOW()"
    await execute(f"UPDATE domains SET {sets}, updated_at=NOW() WHERE id=$1", old["id"], *row.values())
    await _log("update", tid, did, user, req, name=old["name"], active=row["active"])
    if row["active"]:
        create_bg_task(core.check(did, whois=not old["active"]))
    return {"id": did}


@router.delete("/{tid}/domains/{did}")
async def delete_domain(tid: str, did: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_services_manage")
    r = await _one(tid, did)
    if r["name"] in await _services(tid):
        raise HTTPException(409, "Domen se koristi u Sajtovima i servisima. Umesto brisanja iskljuci pracenje.")
    await execute("DELETE FROM domains WHERE id=$1", r["id"])
    await _log("delete", tid, did, user, req, name=r["name"])
    return {"ok": True}


@router.post("/{tid}/domains/{did}/check")
async def check_now(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    r = await _one(tid, did)
    fresh = r["whois_at"] and not r["whois_error"] and datetime.now(timezone.utc) - r["whois_at"] < core.WHOIS_MIN
    await core.check(did, whois=not fresh)
    r = await _one(tid, did)
    return _row(r, (await _services(tid)).get(r["name"], []))


@router.get("/{tid}/domains/{did}/changes")
async def changes(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    await _one(tid, did)
    rows = await fetch(
        """SELECT occurred_at, action, details FROM audit_log WHERE resource_id=$1 AND tenant_id=$2
              AND action IN ('domain.changed', 'domain.status_warning', 'domain.status_offline', 'domain.recovery') ORDER BY occurred_at DESC LIMIT 20""", did, tid)
    return [{"at": r["occurred_at"], "action": r["action"].split(".")[1], "reason": (r["details"] or {}).get("reason"),
             "changes": (r["details"] or {}).get("changes")} for r in rows]
