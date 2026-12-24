# app/routers/topology.py -- TOPOLOGY_V1 (24.12.2026)
# Mapa mreze: poslednje skeniranje spojeno sa trenutnim stanjem iz nadzora i onim sto je korisnik podesio.
# Gledanje: svako ko vidi tenant; skeniranje i izmene: perm_network_manage.
import math
from collections import defaultdict, deque
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.database import execute, fetch, fetchrow, get_pool
from app.services import topology as topo
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user

router = APIRouter(prefix="/api/tenants", tags=["topology"])
COLORS = ("indigo", "sky", "teal", "amber", "rose", "gray")


async def _objects(tid: str) -> dict[str, dict]:
    """Oprema iz nadzora koja moze da bude na mapi, sa trenutnim stanjem."""
    out = {}
    for r in await fetch("""SELECT id, name, device_type AS kind, vendor, model, host(ip_address) AS ip, status, last_error, COALESCE(btrim(location), '') AS location
                              FROM network_devices WHERE tenant_id=$1 AND active""", tid):
        out[f"n:{r['id']}"] = dict(r)
    for r in await fetch("SELECT id, name, os_type, os_name AS model, host(ip_address) AS ip, status, last_error FROM servers WHERE tenant_id=$1 AND active", tid):
        out[f"v:{r['id']}"] = {**dict(r), "kind": "hyper" if r["os_type"] in ("proxmox", "esxi", "hyperv") else "server"}
    for pre, kind, table in (("h", "nas", "nas_devices"), ("u", "ups", "ups_devices")):
        for r in await fetch(f"SELECT id, name, model, host AS ip, status, last_error FROM {table} WHERE tenant_id=$1 AND active", tid):
            out[f"{pre}:{r['id']}"] = {**dict(r), "kind": kind}
    return out


def place(objects: dict[str, dict], links: list[dict]) -> dict[str, str]:
    """Cvor -> lokacija. Mrezni uredjaj ima svoju, a ostali idu na mapu najblizeg uredjaja koji je ima."""
    near = defaultdict(set)
    for ln in links:
        near[ln["a"]].add(ln["b"])
        near[ln["b"]].add(ln["a"])
    loc = {n: o["location"] for n, o in sorted(objects.items()) if o.get("location")}
    queue = deque(sorted(loc))
    while queue:
        n = queue.popleft()
        for m in sorted(near[n]):
            if m not in loc:
                loc[m] = loc[n]
                queue.append(m)
    for n in near:                       # cela celina bez lokacije
        loc.setdefault(n, "")
    for n, o in objects.items():
        if n.startswith("n:"):
            loc.setdefault(n, "")
    return loc


@router.get("/{tid}/topology")
async def get_map(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    scan = await fetchrow("SELECT * FROM topo_scans WHERE tenant_id=$1", tid)
    graph = (scan and scan["graph"]) or {"links": [], "ext": {}, "shared": {}, "clients": {}}
    objects = await _objects(tid)
    ext, shared = graph["ext"], graph["shared"]
    known = lambda n: n in objects or n in ext or n in shared
    links = [ln for ln in graph["links"] if known(ln["a"]) and known(ln["b"])]      # uredjaj obrisan posle skeniranja
    loc = place(objects, links)

    # brzina i stanje porta iz redovnog nadzora
    ports = {(f"n:{r['device_id']}", r["if_name"]): r for r in await fetch(
        """SELECT i.device_id, i.if_name, i.if_speed_bps, i.oper_status, i.warning FROM network_device_interfaces i JOIN network_devices d ON d.id=i.device_id
            WHERE d.tenant_id=$1 AND d.active AND i.if_name IS NOT NULL""", tid)}
    for ln in links:
        ends = [e for e in (ports.get((ln["a"], ln["pa"])), ports.get((ln["b"], ln["pb"]))) if e]
        speeds = [e["if_speed_bps"] for e in ends if e["if_speed_bps"]]
        ln["speed"] = min(speeds) if speeds and not ln["wifi"] else None
        ln["warning"] = next((e["warning"] for e in ends if e["warning"]), None)

    nodes = []
    for n, where in sorted(loc.items()):
        if n in objects:
            o = objects[n]
            nodes.append({"id": n, "name": o["name"], "kind": o["kind"], "vendor": o.get("vendor"), "model": o.get("model"), "ip": o["ip"], "status": o["status"],
                          "error": o["last_error"] if o["status"] != "online" else None, "clients": graph["clients"].get(n, 0), "location": where})
        elif n in ext:
            nodes.append({"id": n, "name": ext[n]["name"], "kind": "switch" if ext[n]["hub"] else "other", "ip": ext[n]["ip"], "ext": True, "location": where})
        else:
            nodes.append({"id": n, "name": "", "kind": "shared", "names": shared[n]["names"], "port": shared[n].get("port", False), "location": where})
    maps = {r["location"]: r["root"] for r in await fetch("SELECT location, root FROM topo_maps WHERE tenant_id=$1", tid)}
    done, total = topo.progress.get(tid, (0, 0))
    return {
        "scan": {"running": topo.running(tid), "done": done, "total": total, "finishedAt": scan["finished_at"] if scan else None, "startedBy": scan["started_by"] if scan else None,
                 "error": scan["error"] if scan else None, "failed": scan["failed"] if scan else []},
        "maps": [{"location": x, "root": maps.get(x)} for x in sorted({n["location"] for n in nodes}, key=lambda v: (v == "", v.lower()))],
        "nodes": nodes, "links": links,
        "positions": [dict(r) for r in await fetch("SELECT location, node, x, y FROM topo_positions WHERE tenant_id=$1", tid)],
        "groups": [dict(r) for r in await fetch("SELECT id, location, name, color, nodes FROM topo_groups WHERE tenant_id=$1 ORDER BY id", tid)],
        # serveri, NAS i UPS kojima skeniranje nije naslo mesto
        "unplaced": sorted(({"id": n, "name": o["name"], "kind": o["kind"], "status": o["status"]} for n, o in objects.items() if n not in loc), key=lambda v: v["name"].lower()),
    }


@router.post("/{tid}/topology/scan", status_code=202)
async def scan_now(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    if not await fetchrow("SELECT 1 FROM network_devices WHERE tenant_id=$1 AND active LIMIT 1", tid):
        raise HTTPException(400, "Nema mreznih uredjaja za skeniranje")
    if not await topo.start_scan(tid, user.get("username")):
        raise HTTPException(409, "Skeniranje je vec u toku")
    return {"ok": True}


class Point(BaseModel):
    node: str = Field(max_length=200)
    x: float
    y: float


class PositionsIn(BaseModel):
    location: str = ""
    positions: list[Point] = Field(max_length=5000)


@router.put("/{tid}/topology/positions")
async def save_positions(tid: str, body: PositionsIn, user=Depends(get_current_user)):
    """Zamenjuje ceo raspored jedne mape. Prazna lista = automatski raspored."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    pts = {p.node: p for p in body.positions if math.isfinite(p.x) and math.isfinite(p.y) and abs(p.x) < 1e6 and abs(p.y) < 1e6}
    async with (await get_pool()).acquire() as con, con.transaction():
        # dve kartice istog korisnika ne smeju da pomesaju rasporede
        await con.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"topo:{tid}:{body.location}")
        await con.execute("DELETE FROM topo_positions WHERE tenant_id=$1 AND location=$2", tid, body.location)
        await con.executemany("INSERT INTO topo_positions (tenant_id, location, node, x, y) VALUES ($1, $2, $3, $4, $5)",
                              [(tid, body.location, p.node, p.x, p.y) for p in pts.values()])
    return {"ok": True}


class RootIn(BaseModel):
    location: str = ""
    root: str | None = Field(None, max_length=200)


@router.put("/{tid}/topology/root")
async def save_root(tid: str, body: RootIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    await execute("""INSERT INTO topo_maps (tenant_id, location, root) VALUES ($1, $2, $3)
                     ON CONFLICT (tenant_id, location) DO UPDATE SET root=$3""", tid, body.location, body.root)
    return {"ok": True}


class GroupIn(BaseModel):
    location: str = ""
    name: str = Field("", max_length=80)
    color: str = "indigo"
    nodes: list[str] = Field(max_length=1000)


def _group(b: GroupIn) -> tuple[str, str, list[str]]:
    nodes = list(dict.fromkeys(b.nodes))
    if len(nodes) < 2:
        raise HTTPException(400, "Grupa mora imati bar dva uredjaja")
    return b.name.strip(), b.color if b.color in COLORS else COLORS[0], nodes


async def _claim(con, tid: str, gid, nodes: list[str]):
    """Uredjaj je u najvise jednoj grupi; grupa kojoj ostane manje od dva nestaje."""
    await con.execute("""UPDATE topo_groups SET nodes = ARRAY(SELECT n FROM unnest(nodes) n WHERE NOT n = ANY($2::text[]))
                          WHERE tenant_id=$1 AND nodes && $2::text[] AND id IS DISTINCT FROM $3""", tid, nodes, gid)
    await con.execute("DELETE FROM topo_groups WHERE tenant_id=$1 AND cardinality(nodes) < 2", tid)


@router.post("/{tid}/topology/groups", status_code=201)
async def create_group(tid: str, body: GroupIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    name, color, nodes = _group(body)
    async with (await get_pool()).acquire() as con, con.transaction():
        await _claim(con, tid, None, nodes)
        gid = await con.fetchval("INSERT INTO topo_groups (tenant_id, location, name, color, nodes) VALUES ($1,$2,$3,$4,$5) RETURNING id", tid, body.location, name, color, nodes)
    await _log("topology.group_create", tid, user, req, name=name, devices=len(nodes))
    return {"id": gid}


@router.put("/{tid}/topology/groups/{gid}")
async def update_group(tid: str, gid: UUID, body: GroupIn, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    name, color, nodes = _group(body)
    async with (await get_pool()).acquire() as con, con.transaction():
        if not await con.fetchval("UPDATE topo_groups SET name=$3, color=$4, nodes=$5 WHERE id=$1 AND tenant_id=$2 RETURNING id", gid, tid, name, color, nodes):
            raise HTTPException(404, "Grupa nije pronadjena")
        await _claim(con, tid, gid, nodes)
    return {"id": gid}


@router.delete("/{tid}/topology/groups/{gid}")
async def delete_group(tid: str, gid: UUID, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    r = await fetchrow("DELETE FROM topo_groups WHERE id=$1 AND tenant_id=$2 RETURNING name", gid, tid)
    if not r:
        raise HTTPException(404, "Grupa nije pronadjena")
    await _log("topology.group_delete", tid, user, req, name=r["name"])
    return {"ok": True}


async def _log(action: str, tid: str, user: dict, req: Request, **details):
    await log_event(action, user_id=user["id"], username=user.get("username"), tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="topology", details=details)
