# app/routers/dashboard.py
# Cross-tenant "samo problemi" dashboard -- agregira stanje preko svih tenanta
# na koje ulogovan operater ima pristup (superadmin = svi tenanti).

import os
import socket
from datetime import datetime, timezone
import psutil
from fastapi import APIRouter, Depends, HTTPException, Query
from app.config import get_settings
from app.database import fetch, fetchrow, execute
from app.services import planner
from app.services.auth import get_current_user

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


def _host_disks() -> list[dict]:
    """HOST_DISK_V1: particije koje aplikacija koristi (sistem, podaci, logovi, backup, baza),
    najpunija prva. Mrezni diskovi se preskacu -- nedostupan NFS bi zaglavio zahtev."""
    cfg = get_settings()
    local = {p.mountpoint for p in psutil.disk_partitions(all=False)} | {"/"}
    mounts = {p.mountpoint for p in psutil.disk_partitions(all=True)} | {"/"}
    used = set()
    for path in ("/", cfg.data_dir, cfg.log_dir, cfg.backup_dir, "/var/lib/postgresql"):
        path = os.path.normpath(path)
        used.add(max((m for m in mounts if m == "/" or path == m or path.startswith(m + "/")), key=len))
    disks = []
    for m in used & local:
        try:
            u = psutil.disk_usage(m)
        except OSError:
            continue
        disks.append({"mount": m, "percent": u.percent, "free": u.free, "total": u.total})
    return sorted(disks, key=lambda d: -d["percent"])


@router.get("/host-status")
async def host_status(user=Depends(get_current_user)):
    """Sat + CPU/RAM/disk zauzece masine na kojoj SAMA APLIKACIJA radi (ne
    monitorisanih servera -- za to postoji /problems)."""
    return {
        "time": datetime.now(timezone.utc).isoformat(),
        "cpuPercent": psutil.cpu_percent(interval=None),
        "ramPercent": psutil.virtual_memory().percent,
        "disks": _host_disks(),
        "hostname": socket.gethostname(),
    }


async def _accessible_tenant_ids(user: dict) -> list[str] | None:
    """None = superadmin (svi tenanti), inace lista tenant_id-jeva na koje
    operater ima perm_view."""
    if user["role"] == "superadmin":
        return None
    rows = await fetch(
        "SELECT tenant_id FROM operator_tenants WHERE operator_id=$1 AND perm_view=true",
        user["id"])
    return [str(r["tenant_id"]) for r in rows]


@router.get("/stats")
async def stats(user=Depends(get_current_user)):
    tids = await _accessible_tenant_ids(user)
    if tids is None:
        rows = await fetch("SELECT status, environment, os_type FROM servers WHERE active=true")
    else:
        rows = await fetch(
            """SELECT status, environment, os_type FROM servers
               WHERE active=true AND tenant_id = ANY($1::uuid[])""", tids)

    env_counts, os_counts = {}, {}
    online = warning = offline = 0
    for r in rows:
        if r["status"] == "online": online += 1
        elif r["status"] == "warning": warning += 1
        elif r["status"] == "offline": offline += 1
        env_counts[r["environment"]] = env_counts.get(r["environment"], 0) + 1
        os_counts[r["os_type"]] = os_counts.get(r["os_type"], 0) + 1

    return {
        "total": len(rows), "online": online, "warning": warning, "offline": offline,
        "envCounts": env_counts, "osCounts": os_counts,
    }


# DASH_V2 (15.12.2026): jedna lista problema za sve vrste uredjaja. since = poslednji prelaz u
# trenutno stanje (audit); sakriven problem (dashboard_dismissals) se vraca pri novom prelazu.
# vrsta -> (tabela, prefiks audit akcije, stanja koja su problem, kolona u dismissals, adresa, podvrsta)
_KINDS = {
    "server":  ("servers", "server", ("warning", "offline"), "server_id", "host(x.ip_address)", "x.os_type"),
    "network": ("network_devices", "networkdevice", ("warning", "offline"), "device_id", "host(x.ip_address)", "x.device_type"),
    "ups":     ("ups_devices", "ups", ("warning", "on_battery", "low_battery", "offline"), "ups_id", "x.host", "NULL::text"),
    "nas":     ("nas_devices", "nas", ("warning", "offline"), "nas_id", "x.host", "NULL::text"),
    "service": ("service_checks", "service", ("warning", "offline"), "service_id", "x.target || COALESCE(':' || x.port, '')", "x.kind"),   # SERVICES_V1
    "domain":  ("domains", "domain", ("warning", "offline"), "domain_id", "COALESCE(x.registrar, '')", "NULL::text"),   # DOMAINS_V1
}
_SEVERITY = {"offline": 0, "low_battery": 1, "on_battery": 2, "warning": 3}


@router.get("/problems")
async def problems(user=Depends(get_current_user)):
    tids = await _accessible_tenant_ids(user)
    out = []
    for kind, (table, prefix, states, col, addr, sub) in _KINDS.items():
        rows = await fetch(
            f"""SELECT x.id, {"network_device_label(x) AS name" if kind == "network" else "x.name"}, {addr} AS address, {sub} AS subtype, x.status, x.last_error,
                       x.tenant_id, t.name AS tenant_name, lt.since
                  FROM {table} x
                  JOIN tenants t ON t.id = x.tenant_id
                  LEFT JOIN LATERAL (
                      SELECT MAX(occurred_at) AS since FROM audit_log
                       WHERE resource_id = x.id::text AND action = ANY($2::text[])
                  ) lt ON true
                  LEFT JOIN dashboard_dismissals d ON d.{col} = x.id AND d.operator_id = $1
                 WHERE x.active AND x.status = ANY($3::text[])
                   AND (d.dismissed_at IS NULL OR lt.since IS NULL OR d.dismissed_at < lt.since)
                   AND ($4::uuid[] IS NULL OR x.tenant_id = ANY($4::uuid[]))""",
            user["id"], [f"{prefix}.status_{st}" for st in states], list(states), tids)
        out += [{"kind": kind, **dict(r)} for r in rows]
    out.sort(key=lambda r: (r["tenant_name"].lower(), str(r["tenant_id"]), _SEVERITY.get(r["status"], 9), r["name"].lower()))
    return out


@router.post("/dismiss/{kind}/{rid}")
async def dismiss(kind: str, rid: str, user=Depends(get_current_user)):
    if kind not in _KINDS:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    table, _, _, col, _, _ = _KINDS[kind]
    row = await fetchrow(f"SELECT tenant_id FROM {table} WHERE id=$1 AND active", rid)
    if not row:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    tids = await _accessible_tenant_ids(user)
    if tids is not None and str(row["tenant_id"]) not in tids:
        raise HTTPException(403, "Nemate pristup ovom uredjaju")
    await execute(
        f"""INSERT INTO dashboard_dismissals (operator_id, {col}, dismissed_at) VALUES ($1, $2, NOW())
            ON CONFLICT (operator_id, {col}) {"" if col == "server_id" else f"WHERE {col} IS NOT NULL"}
            DO UPDATE SET dismissed_at=NOW()""",   # DISMISS_DEV_V1: delimican indeks trazi i WHERE
        user["id"], rid)
    return {"ok": True}


@router.get("/schedules")
async def dashboard_schedules(user=Depends(get_current_user)):
    """Aktivna zakazivanja iz svih dostupnih tenanata (po sledecem pokretanju) i stanje patchinga
    (poslednja provera/primena po serveru) -- DASH_V2; tasks = nezavrseni zadaci iz Kalendara (DASH_V3)."""
    from app.routers.schedules import _out
    tids = await _accessible_tenant_ids(user)
    rows = await fetch(
        """SELECT sc.*, s.name AS script_name, t.name AS tenant_name
             FROM schedules sc JOIN tenants t ON t.id = sc.tenant_id
             LEFT JOIN scripts s ON s.id = sc.script_id
            WHERE sc.active AND ($1::uuid[] IS NULL OR sc.tenant_id = ANY($1::uuid[]))""", tids)
    last = {str(x["schedule_id"]): x for x in await fetch(
        """SELECT DISTINCT ON (schedule_id) schedule_id, category, status, summary, execution_id, occurrence
             FROM schedule_runs WHERE schedule_id = ANY($1::uuid[])
            ORDER BY schedule_id, occurrence DESC, created_at DESC""", [r["id"] for r in rows])}
    keep = ("id", "tenant_id", "tenant_name", "category", "name", "script_name", "action", "cron_expression",
            "run_once_at", "next_run_at", "last_run_at", "last_status")
    items = []
    for r in rows:
        d = _out(r, last.get(str(r["id"])))
        items.append({**{k: d.get(k) for k in keep}, "server_count": len(r["server_ids"] or [])})
    far = datetime.max.replace(tzinfo=timezone.utc)
    items.sort(key=lambda d: datetime.fromisoformat(d["next_run_at"]) if d["next_run_at"] else far)
    p = await fetchrow(
        """SELECT count(*) FILTER (WHERE r.status = 'pending_approval' OR r.reboot_status = 'pending_approval') AS approval,
                  count(*) FILTER (WHERE r.reboot_required) AS reboot
             FROM servers s JOIN LATERAL (
                  SELECT status, reboot_status, reboot_required FROM patch_runs
                   WHERE server_id = s.id ORDER BY created_at DESC LIMIT 1) r ON true
            WHERE s.active AND ($1::uuid[] IS NULL OR s.tenant_id = ANY($1::uuid[]))""", tids)
    mine = await planner.visible(user, tids)
    marks = await planner.dates([i["id"] for i in mine])
    names = {r["id"]: r["name"] for r in await fetch(
        "SELECT id, name FROM tenants WHERE id = ANY($1::uuid[])", [i["tenant_id"] for i in mine if i["tenant_id"]])}
    tasks = [{"id": f"{it['id']}:{occ}", "occ": occ, "tenant_id": it["tenant_id"], "tenant_name": names.get(it["tenant_id"]),
              "category": "entry", "name": it["title"], "author": it["created_by_name"], "at": a, "ends_at": b, "overdue": late,
              "all_day": it["start_time"] is None, "rec_unit": it["rec_unit"], "rec_every": it["rec_every"]}
             for it in mine for occ, a, b, late in planner.due(it, marks)]
    return {"items": items, "tasks": tasks, "patch": dict(p)}


@router.get("/network-stats")
async def network_stats(user=Depends(get_current_user)):
    tids = await _accessible_tenant_ids(user)
    if tids is None:
        rows = await fetch("SELECT status, device_type FROM network_devices WHERE active=true AND monitored")
    else:
        rows = await fetch(
            "SELECT status, device_type FROM network_devices WHERE active=true AND monitored AND tenant_id = ANY($1::uuid[])", tids)
    online = warning = offline = 0
    for r in rows:
        if r["status"] == "online": online += 1
        elif r["status"] == "warning": warning += 1
        elif r["status"] == "offline": offline += 1
    type_counts = {}
    for r in rows:
        t = r["device_type"] or "other"
        type_counts[t] = type_counts.get(t, 0) + 1
    return {"total": len(rows), "online": online, "warning": warning, "offline": offline,
            "typeCounts": type_counts}


@router.get("/nas-stats")
async def nas_stats(user=Depends(get_current_user)):
    """Semafor za NAS (NAS_V1); poolProblem = broj NAS-ova sa problemom pool-a."""
    tids = await _accessible_tenant_ids(user)
    q = "SELECT status, pool_alarm FROM nas_devices WHERE active=true"
    rows = await fetch(q) if tids is None else await fetch(q + " AND tenant_id = ANY($1::uuid[])", tids)
    c = {"online": 0, "warning": 0, "offline": 0}
    for r in rows:
        if r["status"] in c:
            c[r["status"]] += 1
    return {"total": len(rows), **c, "poolProblem": sum(1 for r in rows if r["pool_alarm"])}


@router.get("/service-stats")
async def service_stats(user=Depends(get_current_user)):
    """Semafor za sajtove i servise (SERVICES_V1)."""
    tids = await _accessible_tenant_ids(user)
    r = await fetchrow(
        """SELECT count(*) AS total, count(*) FILTER (WHERE status = 'online') AS online, count(*) FILTER (WHERE status = 'warning') AS warning,
                  count(*) FILTER (WHERE status = 'offline') AS offline, count(*) FILTER (WHERE kind = 'http') AS http,
                  count(*) FILTER (WHERE kind = 'tcp') AS tcp, count(*) FILTER (WHERE kind = 'dns') AS dns
             FROM service_checks WHERE $1::uuid[] IS NULL OR tenant_id = ANY($1::uuid[])""", tids)
    d = dict(r)
    return {**{k: d[k] for k in ("total", "online", "warning", "offline")}, "typeCounts": {k: d[k] for k in ("http", "tcp", "dns") if d[k]}}


@router.get("/domain-stats")
async def domain_stats(user=Depends(get_current_user)):
    """Semafor za domene (DOMAINS_V1); oni koji se ne prate se ne broje."""
    tids = await _accessible_tenant_ids(user)
    return dict(await fetchrow(
        """SELECT count(*) AS total, count(*) FILTER (WHERE status = 'online') AS online, count(*) FILTER (WHERE status = 'warning') AS warning,
                  count(*) FILTER (WHERE status = 'offline') AS offline
             FROM domains WHERE active AND ($1::uuid[] IS NULL OR tenant_id = ANY($1::uuid[]))""", tids))


@router.get("/ups-stats")
async def ups_stats(user=Depends(get_current_user)):
    """Semafor za UPS -- upozorenje obuhvata warning + on_battery + low_battery."""
    tids = await _accessible_tenant_ids(user)
    q = "SELECT status, replace_battery FROM ups_devices WHERE active=true"
    if tids is None:
        rows = await fetch(q)
    else:
        rows = await fetch(q + " AND tenant_id = ANY($1::uuid[])", tids)
    online = warning = offline = on_battery = replace = 0
    for r in rows:
        s = r["status"]
        if s == "online": online += 1
        elif s in ("warning", "on_battery", "low_battery"): warning += 1
        elif s == "offline": offline += 1
        if s in ("on_battery", "low_battery"): on_battery += 1
        if r["replace_battery"]: replace += 1
    return {"total": len(rows), "online": online, "warning": warning, "offline": offline,
            "onBattery": on_battery, "replaceBattery": replace}


@router.get("/logs")
async def dashboard_logs(limit: int = Query(6, ge=1, le=200), user=Depends(get_current_user)):
    tids = await _accessible_tenant_ids(user)
    base = """SELECT a.*, t.name AS tenant_name FROM audit_log a
              LEFT JOIN tenants t ON t.id=a.tenant_id"""
    if tids is None:
        rows = await fetch(base + " ORDER BY a.occurred_at DESC LIMIT $1", limit)
    else:
        rows = await fetch(
            base + " WHERE a.tenant_id = ANY($1::uuid[]) ORDER BY a.occurred_at DESC LIMIT $2",
            tids, limit)
    return [dict(r) for r in rows]
@router.get("/servers-by-status")
async def servers_by_status(status: str = Query(...), user=Depends(get_current_user)):
    if status not in ("online", "warning", "offline"):
        raise HTTPException(400, "Nevazeci status")
    tids = await _accessible_tenant_ids(user)
    base = """
        SELECT s.id, s.name, s.ip_address, s.os_type, s.status, s.last_error, s.virt_type,
               s.last_seen_at, s.tenant_id, t.name AS tenant_name,
               m.cpu_percent, m.ram_percent, m.disk_percent, m.disks, m.uptime_seconds
        FROM servers s
        JOIN tenants t ON t.id = s.tenant_id
        LEFT JOIN LATERAL (
            SELECT cpu_percent, ram_percent, disk_percent, disks, uptime_seconds
            FROM metrics WHERE server_id=s.id ORDER BY collected_at DESC LIMIT 1
        ) m ON true
        WHERE s.active=true AND s.status=$1
    """
    if tids is None:
        rows = await fetch(base + " ORDER BY t.name, s.name", status)
    else:
        rows = await fetch(base + " AND s.tenant_id = ANY($2::uuid[]) ORDER BY t.name, s.name", status, tids)
    return [dict(r) for r in rows]
@router.get("/network-devices-by-status")
async def network_devices_by_status(status: str = Query(...), user=Depends(get_current_user)):
    if status not in ("online", "warning", "offline"):
        raise HTTPException(400, "Nevazeci status")
    tids = await _accessible_tenant_ids(user)
    base = """
        SELECT nd.id, nd.name, nd.ip_address, nd.device_type, nd.vendor, nd.model, nd.location,
               nd.status, nd.last_error, nd.last_seen_at, nd.tenant_id, t.name AS tenant_name,
               nd.poll_interval_sec, nd.sys_uptime_ticks,
               (SELECT COUNT(*) FROM network_device_interfaces WHERE device_id=nd.id) AS interface_count
        FROM network_devices nd
        JOIN tenants t ON t.id = nd.tenant_id
        WHERE nd.active=true AND nd.status=$1
    """
    if tids is None:
        rows = await fetch(base + " ORDER BY t.name, nd.name", status)
    else:
        rows = await fetch(base + " AND nd.tenant_id = ANY($2::uuid[]) ORDER BY t.name, nd.name", status, tids)
    return [dict(r) for r in rows]
