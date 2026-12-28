# app/routers/network_devices.py
from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel, field_validator
import ipaddress
from app.database import fetch, fetchrow, execute
from app.services import device_models as dm
from app.services.auth import get_current_user, check_tenant_perm
from app.services.crypto import encrypt
from app.services.audit import log_event
from app.services.bgtasks import create_bg_task
from app.services import topology_history
from app.config import get_settings
from asyncpg import UniqueViolationError

router = APIRouter(prefix="/api/tenants", tags=["network-devices"])


def _n(v): return None if v == "" else v
def _ip(req: Request) -> str | None: return req.client.host if req.client else None


class NetworkDeviceIn(BaseModel):
    name: str
    ipAddress: str | None = None
    monitored: bool = True     # LOCATIONS_V1: false = samo u popisu i na mapi, IP nije obavezan
    description: str | None = None
    deviceType: str = "other"
    vendor: str | None = None
    model: str | None = None
    location: str | None = None
    snmpPort: int = 161
    snmpVersion: str = "v2c"
    community: str | None = None
    v3Username: str | None = None
    v3SecurityLevel: str | None = None
    v3AuthProtocol: str | None = None
    v3AuthPassword: str | None = None
    v3PrivProtocol: str | None = None
    v3PrivPassword: str | None = None
    pollIntervalSec: int = 60
    rawRetentionHours: int = 72
    rollupBucketMinutes: int = 60
    rollupRetentionDays: int = 90
    emailAlerts: bool = True   # NW_WARN_V1: mejl za upozorenja (samo warning)
    webScheme: str | None = None  # WEBPROXY_V1: None = automatski (HTTPS pa HTTP)
    webPort: int | None = None    # None = podrazumevani (443/80)

    @field_validator("webScheme")
    @classmethod
    def check_web_scheme(cls, v):
        if v in (None, ""):
            return None
        if v not in ("http", "https"):
            raise ValueError("webScheme mora biti http ili https")
        return v

    @field_validator("webPort")
    @classmethod
    def check_web_port(cls, v):
        if v is not None and not (1 <= v <= 65535):
            raise ValueError("Web port mora biti 1-65535")
        return v

    @field_validator("snmpVersion")
    @classmethod
    def check_version(cls, v):
        if v not in ("v2c", "v3"):
            raise ValueError("snmpVersion mora biti v2c ili v3")
        return v

    @field_validator("pollIntervalSec")
    @classmethod
    def check_interval(cls, v):
        if v < 10:
            raise ValueError("Minimalni interval osvezavanja je 10 sekundi")
        return v


class NetworkDeviceUp(NetworkDeviceIn):
    pass


def _clean(body: NetworkDeviceIn):
    body.name, body.location = body.name.strip(), (body.location or "").strip() or None
    body.ipAddress = (body.ipAddress or "").strip() or None
    if not body.name or (body.monitored and not body.ipAddress):
        raise HTTPException(400, "Naziv i IP adresa su obavezni" if body.monitored else "Naziv je obavezan")
    if body.ipAddress:
        try:
            ipaddress.ip_interface(body.ipAddress)
        except ValueError:
            raise HTTPException(400, "IP adresa nije ispravna")


async def _keep_location(tid: str, name: str | None):
    if name:
        await execute("INSERT INTO network_locations (tenant_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING", tid, name)


@router.get("/{tid}/network-devices")
async def list_network_devices(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    rows = await fetch(
        """SELECT id, name, description, ip_address, device_type, vendor, model, location,
                  snmp_port, snmp_version, poll_interval_sec, status, sys_descr,
                  sys_uptime_ticks, last_seen_at, last_error, active, created_at,
                  email_alerts, warning_kind, web_scheme, web_port, monitored,
                  (SELECT COUNT(*) FROM network_device_interfaces WHERE device_id=network_devices.id) AS interface_count
           FROM network_devices WHERE tenant_id=$1 AND active=true ORDER BY name""",
        tid)
    return [dict(r) for r in rows]


@router.post("/{tid}/network-devices", status_code=201)
async def create_network_device(tid: str, req: Request, body: NetworkDeviceIn, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    _clean(body)
    try:
        row = await fetchrow(
            """INSERT INTO network_devices
                 (tenant_id, name, description, ip_address, device_type, vendor, model, location,
                  snmp_port, snmp_version, community_enc, v3_username, v3_security_level,
                  v3_auth_protocol, v3_auth_password_enc, v3_priv_protocol, v3_priv_password_enc,
                  poll_interval_sec, raw_retention_hours, rollup_bucket_minutes,
                  rollup_retention_days, created_by, email_alerts, web_scheme, web_port, monitored)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
               RETURNING id, name, ip_address, device_type, snmp_version, status, created_at""",
            tid, body.name, _n(body.description), body.ipAddress, body.deviceType, _n(body.vendor), _n(body.model), _n(body.location),
            body.snmpPort, body.snmpVersion,
            encrypt(body.community) if body.community else None,
            _n(body.v3Username), _n(body.v3SecurityLevel), _n(body.v3AuthProtocol),
            encrypt(body.v3AuthPassword) if body.v3AuthPassword else None,
            _n(body.v3PrivProtocol),
            encrypt(body.v3PrivPassword) if body.v3PrivPassword else None,
            body.pollIntervalSec, body.rawRetentionHours, body.rollupBucketMinutes,
            body.rollupRetentionDays, user["id"], body.emailAlerts, body.webScheme, body.webPort, body.monitored)
        await _keep_location(tid, body.location)
        await log_event("networkdevice.create", user_id=user["id"], username=user.get("username"),
                        tenant_id=tid, ip_address=_ip(req), resource_type="network_device",
                        resource_id=str(row["id"]), details={"name": body.name})
        if body.monitored:
            from app.services.snmp import poll_snmp_single
            create_bg_task(poll_snmp_single(str(row["id"])))   # prva provera odmah
        return dict(row)
    except Exception as e:
        if "unique" in str(e).lower():
            raise HTTPException(409, "Uredjaj sa tim imenom vec postoji na ovoj lokaciji")
        raise


@router.put("/{tid}/network-devices/{did}")
async def update_network_device(tid: str, did: str, req: Request, body: NetworkDeviceUp, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    _clean(body)
    try:
        row = await fetchrow(
        """UPDATE network_devices SET
             name=$1, description=$2, ip_address=$3, device_type=$4, vendor=$5, model=$6, location=$7,
             snmp_port=$8, snmp_version=$9,
             community_enc = COALESCE($10, community_enc),
             v3_username=$11, v3_security_level=$12, v3_auth_protocol=$13,
             v3_auth_password_enc = COALESCE($14, v3_auth_password_enc),
             v3_priv_protocol=$15,
             v3_priv_password_enc = COALESCE($16, v3_priv_password_enc),
             poll_interval_sec=$17, raw_retention_hours=$18, rollup_bucket_minutes=$19,
             rollup_retention_days=$20, email_alerts=$23, web_scheme=$24, web_port=$25, monitored=$26,
             status=CASE WHEN $26 AND monitored THEN status ELSE 'unknown' END,
             last_error=CASE WHEN $26 AND monitored THEN last_error END, warning_kind=CASE WHEN $26 AND monitored THEN warning_kind END
           WHERE id=$21 AND tenant_id=$22
           RETURNING id, name, ip_address, device_type, snmp_version, status""",
        body.name, _n(body.description), body.ipAddress, body.deviceType, _n(body.vendor), _n(body.model), _n(body.location),
        body.snmpPort, body.snmpVersion,
        encrypt(body.community) if body.community else None,
        _n(body.v3Username), _n(body.v3SecurityLevel), _n(body.v3AuthProtocol),
        encrypt(body.v3AuthPassword) if body.v3AuthPassword else None,
        _n(body.v3PrivProtocol),
        encrypt(body.v3PrivPassword) if body.v3PrivPassword else None,
        body.pollIntervalSec, body.rawRetentionHours, body.rollupBucketMinutes,
        body.rollupRetentionDays, did, tid, body.emailAlerts, body.webScheme, body.webPort, body.monitored)
    except UniqueViolationError:
        raise HTTPException(409, "Uredjaj sa tim imenom vec postoji na ovoj lokaciji")
    if not row:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    await log_event("networkdevice.update", user_id=user["id"], username=user.get("username"),
                    tenant_id=tid, ip_address=_ip(req), resource_type="network_device",
                    resource_id=did, details={"name": body.name})
    from app.services import snmp
    snmp.order.invalidate(did)                       # POLL_ORDER_V1: provera u toku ima stare podatke
    await _keep_location(tid, body.location)
    if body.monitored:
        create_bg_task(snmp.poll_snmp_single(did))
    else:
        await execute("UPDATE network_device_interfaces SET warning=NULL WHERE device_id=$1 AND warning IS NOT NULL", did)
    return dict(row)


@router.delete("/{tid}/network-devices/{did}")
async def delete_network_device(tid: str, did: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    row = await fetchrow(
        "DELETE FROM network_devices WHERE id=$1 AND tenant_id=$2 RETURNING id, name",
        did, tid)
    if not row:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    from app.services.webproxy import close_for_resource  # WEBPROXY_V1
    await close_for_resource(did)
    create_bg_task(topology_history.sync(tid, user.get("username")))   # TOPOLOGY_HISTORY_V1
    await log_event("networkdevice.delete", user_id=user["id"], username=user.get("username"),
                    tenant_id=tid, ip_address=_ip(req), resource_type="network_device",
                    resource_id=did, details={"name": row["name"]})
    return {"ok": True}


# WEBPROXY_V1: otvaranje web interfejsa uredjaja kroz Backplane (Nginx proxy port)
@router.post("/{tid}/network-devices/{did}/web")
async def open_web(tid: str, did: str, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    from app.services import webproxy
    if not get_settings().webproxy_secret:
        raise HTTPException(503, "Web proxy nije podesen na serveru (WEBPROXY_SECRET)")
    dev = await fetchrow(
        """SELECT id, name, host(ip_address) AS ip, web_scheme, web_port
           FROM network_devices WHERE id=$1 AND tenant_id=$2 AND active=true AND ip_address IS NOT NULL""", did, tid)
    if not dev:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    client_ip = req.headers.get("x-real-ip") or _ip(req)
    try:
        scheme, port = await webproxy.detect_target(dev["ip"], dev["web_scheme"], dev["web_port"])
    except LookupError as e:
        raise HTTPException(502, str(e))
    try:
        sess = await webproxy.open_session(
            user=user, tenant_id=tid, resource_type="network_device", resource_id=did,
            client_ip=client_ip, host=dev["ip"], scheme=scheme, port=port)
    except RuntimeError as e:
        raise HTTPException(503, str(e))
    target = f"{scheme}://{dev['ip']}:{port}"
    await log_event("networkdevice.web_open", user_id=user["id"], username=user.get("username"),
                    tenant_id=tid, ip_address=client_ip, resource_type="network_device",
                    resource_id=did, details={"name": dev["name"], "target": target,
                                              "proxyPort": sess["port"]})
    return {"port": sess["port"], "token": sess["token"], "target": target,
            "scheme": sess.get("scheme", "http")}   # WEBPROXY_TLS_V1: sema proxy porta


@router.post("/{tid}/network-devices/{did}/test")
async def test_network_device(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    row = await fetchrow(
        "SELECT id FROM network_devices WHERE id=$1 AND tenant_id=$2 AND active=true AND monitored", did, tid)
    if not row:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    from app.services.snmp import poll_snmp_single
    try:
        await poll_snmp_single(did)
    except Exception as e:
        raise HTTPException(502, str(e))
    fresh = await fetchrow(
        "SELECT status, sys_descr, last_error FROM network_devices WHERE id=$1", did)
    return dict(fresh)


@router.get("/{tid}/network-devices/{did}/interfaces")
async def list_interfaces(tid: str, did: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    # model za crtez prednje strane: prvo onaj izabran u racku, pa prepoznat (MAP_PORTS_V1)
    dev = await fetchrow(
        """SELECT d.id, d.name, d.sys_descr, d.sys_object_id, d.model,
                  (SELECT i.model_id FROM infra_devices i WHERE i.network_device_id = d.id AND i.model_id IS NOT NULL LIMIT 1) AS rack_model
             FROM network_devices d WHERE d.id=$1 AND d.tenant_id=$2""", did, tid)
    if not dev:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    model = dm.get_model(dev["rack_model"] or "") or dm.find_model(dev["sys_descr"], dev["sys_object_id"], dev["model"])
    iv = float(get_settings().snmp_iface_poll_interval_sec)
    rows = await fetch(
        """SELECT i.id, i.if_index, i.if_name, i.if_descr, i.if_alias, i.if_type,
                  i.if_speed_bps, i.mac_address, i.admin_status, i.oper_status,
                  i.last_change_at, i.last_polled_at, i.warning,
                  m.in_kbps, m.out_kbps, m.in_errors, m.out_errors,
                  m.in_discards, m.out_discards, m.collected_at AS last_metric_at,
                  w.win_n, w.win_err_polls, w.win_errors, w.win_disc_per_min
           FROM network_device_interfaces i
           LEFT JOIN LATERAL (
               SELECT in_kbps, out_kbps, in_errors, out_errors, in_discards, out_discards, collected_at
               FROM network_device_interface_metrics
               WHERE interface_id = i.id ORDER BY collected_at DESC LIMIT 1
           ) m ON true
           -- NW_WARN_WIN: isti prozor kao warning logika u snmp.py (poslednja 3 walka)
           LEFT JOIN LATERAL (
               SELECT count(*) AS win_n,
                      count(*) FILTER (WHERE x.in_errors + x.out_errors > 0) AS win_err_polls,
                      COALESCE(sum(x.in_errors + x.out_errors), 0) AS win_errors,
                      round((COALESCE(sum(x.in_discards + x.out_discards), 0) / $3::float8)::numeric, 1)
                          AS win_disc_per_min
               FROM (
                   SELECT in_errors, out_errors, in_discards, out_discards
                   FROM network_device_interface_metrics
                   WHERE interface_id = i.id
                     AND collected_at > NOW() - make_interval(secs => $2)
                   ORDER BY collected_at DESC LIMIT 3
               ) x
           ) w ON true
           WHERE i.device_id=$1 ORDER BY i.if_index""",
        did, iv * 4, iv * 3 / 60.0)
    return {"deviceName": dev["name"], "modelId": model.id if model else None, "interfaces": [dict(r) for r in rows]}
