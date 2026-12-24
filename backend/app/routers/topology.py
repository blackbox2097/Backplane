# app/routers/topology.py -- TOPOLOGY_V1 (24.12.2026)
# Mapa mreze: poslednje skeniranje spojeno sa trenutnim stanjem iz nadzora i onim sto je korisnik podesio.
# Gledanje: svako ko vidi tenant; skeniranje i izmene: perm_network_manage.
import math
from collections import defaultdict, deque
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.database import execute, fetch, fetchrow, get_pool
from app.services import topology as topo
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user
from app.services.topology_edit import apply, pair

router = APIRouter(prefix="/api/tenants", tags=["topology"])
KINDS = ("switch", "router", "ap", "internet", "server", "nas", "ups", "other")      # vrste za uredjaj koji korisnik doda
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


async def _sources(tid: str, scan) -> tuple[dict, dict, dict, list[dict]]:
    """-> (oprema iz nadzora, poslednje skeniranje, rucno dodati uredjaji, rucne veze). Veze ka uredjajima kojih vise nema se izostavljaju."""
    graph = (scan and scan["graph"]) or {"links": [], "ext": {}, "shared": {}, "clients": {}}
    objects = await _objects(tid)
    added = {f"m:{r['id']}": dict(r) for r in await fetch("SELECT id, location, name, kind, ip FROM topo_devices WHERE tenant_id=$1", tid)}
    known = lambda n: n in objects or n in graph["ext"] or n in graph["shared"] or n in added
    ok = lambda ln: known(ln["a"]) and known(ln["b"])
    rows = [dict(r) for r in await fetch("SELECT * FROM topo_links WHERE tenant_id=$1 ORDER BY a, b", tid)]
    return objects, {**graph, "links": [ln for ln in graph["links"] if ok(ln)]}, added, [r for r in rows if ok(r)]


@router.get("/{tid}/topology")
async def get_map(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    scan = await fetchrow("SELECT * FROM topo_scans WHERE tenant_id=$1", tid)
    objects, graph, added, rows = await _sources(tid, scan)
    ext, shared = graph["ext"], graph["shared"]
    links = apply(graph["links"], rows)
    loc = place({**objects, **added}, links)
    loc |= {n: o["location"] for n, o in added.items() if n not in loc}

    # brzina i stanje porta iz redovnog nadzora
    ports = {(f"n:{r['device_id']}", r["if_name"]): r for r in await fetch(
        """SELECT i.device_id, i.if_name, i.if_speed_bps, i.oper_status, i.warning FROM network_device_interfaces i JOIN network_devices d ON d.id=i.device_id
            WHERE d.tenant_id=$1 AND d.active AND i.if_name IS NOT NULL""", tid)}
    for ln in links:
        ends = [e for e in (ports.get((ln["a"], ln["pa"])), ports.get((ln["b"], ln["pb"]))) if e]
        speeds = [e["if_speed_bps"] for e in ends if e["if_speed_bps"]]
        ln["speed"] = ln.pop("speedSet", None) or (min(speeds) if speeds and not ln["wifi"] else None)
        ln["warning"] = next((e["warning"] for e in ends if e["warning"]), None)

    nodes = []
    for n, where in sorted(loc.items()):
        if n in objects:
            o = objects[n]
            nodes.append({"id": n, "name": o["name"], "kind": o["kind"], "vendor": o.get("vendor"), "model": o.get("model"), "ip": o["ip"], "status": o["status"],
                          "error": o["last_error"] if o["status"] != "online" else None, "clients": graph["clients"].get(n, 0), "location": where})
        elif n in added:
            nodes.append({"id": n, "name": added[n]["name"], "kind": added[n]["kind"], "ip": added[n]["ip"], "ext": True, "manual": True, "location": where})
        elif n in ext:
            nodes.append({"id": n, "name": ext[n]["name"], "kind": "switch" if ext[n]["hub"] else "other", "ip": ext[n]["ip"], "ext": True, "location": where})
        else:
            nodes.append({"id": n, "name": "", "kind": "shared", "names": shared[n]["names"], "port": shared[n].get("port", False), "location": where})
    maps = {r["location"]: {"root": r["root"], "split": r["split"]} for r in await fetch("SELECT location, root, split FROM topo_maps WHERE tenant_id=$1", tid)}
    done, total = topo.progress.get(tid, (0, 0))
    return {
        "scan": {"running": topo.running(tid), "done": done, "total": total, "finishedAt": scan["finished_at"] if scan else None, "startedBy": scan["started_by"] if scan else None,
                 "error": scan["error"] if scan else None, "failed": scan["failed"] if scan else []},
        "maps": [{"location": x, **maps.get(x, {"root": None, "split": []})} for x in sorted({n["location"] for n in nodes}, key=lambda v: (v == "", v.lower()))],
        "nodes": nodes, "links": links,
        "edits": [{k: r[k] for k in ("a", "b", "pa", "pb", "speed", "medium", "hidden")} for r in rows],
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


class SplitIn(BaseModel):
    location: str = ""
    packs: list[str] = Field(max_length=1000)


@router.put("/{tid}/topology/split")
async def save_split(tid: str, body: SplitIn, user=Depends(get_current_user)):
    """Automatski okviri koje je korisnik razdvojio (PACK_SPLIT_V1)."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    await execute("""INSERT INTO topo_maps (tenant_id, location, split) VALUES ($1, $2, $3)
                     ON CONFLICT (tenant_id, location) DO UPDATE SET split=$3""", tid, body.location, sorted({p[:300] for p in body.packs}))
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


# ── rucne izmene (TOPOLOGY_EDIT_V1) ────────────────────────────────────────────
class LinkIn(BaseModel):
    a: str = Field(max_length=200)
    b: str = Field(max_length=200)
    pa: str | None = Field(None, max_length=100)
    pb: str | None = Field(None, max_length=100)
    speed: int | None = Field(None, ge=1_000_000, le=1_000_000_000_000)
    medium: Literal["fiber", "copper", "wifi"] | None = None
    old: tuple[str, str] | None = None                    # veza koju ova zamenjuje (uredjaj prelazi na drugo mesto)


class PairIn(BaseModel):
    a: str = Field(max_length=200)
    b: str = Field(max_length=200)


class DeviceIn(BaseModel):
    location: str = Field("", max_length=200)
    name: str = Field(max_length=100)
    kind: str = "other"
    ip: str | None = Field(None, max_length=100)
    to: str | None = Field(None, max_length=200)          # na koji uredjaj je povezan i na kom portu
    port: str | None = Field(None, max_length=100)
    replace: str | None = Field(None, max_length=200)     # pretpostavljeni cvor (s:) koji je zapravo ovaj uredjaj


async def _now(tid: str) -> tuple[dict[str, str], dict, list[dict]]:
    """-> (id -> naziv svega sto moze da se poveze, skeniranje, rucne veze)"""
    objects, graph, added, rows = await _sources(tid, await fetchrow("SELECT graph FROM topo_scans WHERE tenant_id=$1", tid))
    names = {n: o["name"] for n, o in {**graph["ext"], **objects, **added}.items()} | {n: "svic van nadzora" for n in graph["shared"]}
    return names, graph, rows


async def _set_link(con, tid: str, a: str, b: str, pa, pb, speed=None, medium=None, hidden=False):
    if a > b:
        a, b, pa, pb = b, a, pb, pa
    await con.execute("""INSERT INTO topo_links (tenant_id, a, b, pa, pb, speed, medium, hidden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                         ON CONFLICT (tenant_id, a, b) DO UPDATE SET pa=$4, pb=$5, speed=$6, medium=$7, hidden=$8""",
                      tid, a, b, (pa or "").strip() or None, (pb or "").strip() or None, speed, medium, hidden)


async def _drop_link(con, tid: str, k: tuple[str, str], graph: dict, rows: list[dict]):
    """Brise vezu. Ako bi je skeniranje vratilo, pamti se kao obrisana."""
    await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND a=$2 AND b=$3", tid, *k)
    if any((ln["a"], ln["b"]) == k for ln in apply(graph["links"], [r for r in rows if (r["a"], r["b"]) != k])):
        await _set_link(con, tid, *k, None, None, hidden=True)


def _port_free(rows: list[dict], names: dict, ends, skip: set):
    """Jedan zican port = jedan kabl, i kod rucnih veza."""
    for dev, port, other in ends:
        port = (port or "").strip()
        for r in rows if port else ():
            if r["hidden"] or r["medium"] == "wifi" or (r["a"], r["b"]) in skip or pair(dev, other) == (r["a"], r["b"]):
                continue
            for n, p, m in ((r["a"], r["pa"], r["b"]), (r["b"], r["pb"], r["a"])):
                if (n, p) == (dev, port):
                    raise HTTPException(400, f"Na portu {port} je vec rucna veza sa uredjajem {names.get(m, m)}")


@router.put("/{tid}/topology/links")
async def save_link(tid: str, body: LinkIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, graph, rows = await _now(tid)
    if body.a == body.b or body.a not in names or body.b not in names:
        raise HTTPException(400, "Izaberi dva razlicita uredjaja sa mape")
    k, old = pair(body.a, body.b), pair(*body.old) if body.old else None
    if body.medium != "wifi":
        _port_free(rows, names, ((body.a, body.pa, body.b), (body.b, body.pb, body.a)), {old} if old else set())
    async with (await get_pool()).acquire() as con, con.transaction():
        await _set_link(con, tid, body.a, body.b, body.pa, body.pb, body.speed, body.medium)
        if old and old != k and all(n in names for n in old):
            await _drop_link(con, tid, old, graph, rows)
    await _log("topology.link_set", tid, user, req, name=f"{names[body.a]} – {names[body.b]}", ports=[body.pa, body.pb])
    return {"ok": True}


@router.post("/{tid}/topology/links/delete")
async def delete_link(tid: str, body: PairIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, graph, rows = await _now(tid)
    if body.a not in names or body.b not in names or body.a == body.b:
        raise HTTPException(404, "Veza nije pronadjena")
    async with (await get_pool()).acquire() as con, con.transaction():
        await _drop_link(con, tid, pair(body.a, body.b), graph, rows)
    await _log("topology.link_delete", tid, user, req, name=f"{names[body.a]} – {names[body.b]}")
    return {"ok": True}


@router.post("/{tid}/topology/links/reset")
async def reset_link(tid: str, body: PairIn, req: Request, user=Depends(get_current_user)):
    """Ponistava rucnu izmenu: vazi ono sto je naslo skeniranje."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, _graph, _rows = await _now(tid)
    if await execute("DELETE FROM topo_links WHERE tenant_id=$1 AND a=$2 AND b=$3", tid, *pair(body.a, body.b)) == "DELETE 0":
        raise HTTPException(404, "Veza nije pronadjena")
    await _log("topology.link_reset", tid, user, req, name=f"{names.get(body.a, '?')} – {names.get(body.b, '?')}")
    return {"ok": True}


@router.get("/{tid}/topology/ports")
async def list_ports(tid: str, node: str, user=Depends(get_current_user)):
    """Fizicki i bezicni portovi mreznog uredjaja, za izbor u formi veze."""
    await check_tenant_perm(tid, user)
    return [r["if_name"] for r in await fetch(
        """SELECT i.if_name FROM network_device_interfaces i JOIN network_devices d ON d.id=i.device_id
            WHERE d.tenant_id=$1 AND 'n:' || d.id = $2 AND i.if_name IS NOT NULL AND COALESCE(i.if_type::text, '6') IN ('6', '62', '69', '71', '117', '161') ORDER BY i.if_index""", tid, node)]


def _device(b: DeviceIn) -> tuple[str, str, str | None]:
    if not b.name.strip():
        raise HTTPException(400, "Naziv je obavezan")
    return b.name.strip(), b.kind if b.kind in KINDS else "other", (b.ip or "").strip() or None


@router.post("/{tid}/topology/devices", status_code=201)
async def create_device(tid: str, body: DeviceIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    name, kind, ip = _device(body)
    names, graph, rows = await _now(tid)
    near = []                                              # (sused, port na njemu)
    if body.replace:
        near = [(ln["a"], ln["pa"]) if ln["b"] == body.replace else (ln["b"], ln["pb"]) for ln in apply(graph["links"], rows) if body.replace in (ln["a"], ln["b"])]
        if not near:
            raise HTTPException(400, "Izaberi dva razlicita uredjaja sa mape")
    elif body.to:
        if body.to not in names:
            raise HTTPException(400, "Izaberi dva razlicita uredjaja sa mape")
        _port_free(rows, names, ((body.to, body.port, ""),), set())
        near = [(body.to, body.port)]
    async with (await get_pool()).acquire() as con, con.transaction():
        did = await con.fetchval("INSERT INTO topo_devices (tenant_id, location, name, kind, ip) VALUES ($1,$2,$3,$4,$5) RETURNING id", tid, body.location, name, kind, ip)
        for n, p in near:
            await _set_link(con, tid, f"m:{did}", n, None, p)
        if body.replace:                                   # novi uredjaj staje tacno na mesto pretpostavljenog
            await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND $2 IN (a, b)", tid, body.replace)
            await _rename_node(con, tid, body.replace, f"m:{did}")
    await _log("topology.device_create", tid, user, req, name=name)
    return {"id": f"m:{did}"}


async def _rename_node(con, tid: str, old: str, new: str):
    await con.execute("UPDATE topo_positions SET node=$3 WHERE tenant_id=$1 AND node=$2", tid, old, new)
    await con.execute("UPDATE topo_groups SET nodes=array_replace(nodes, $2, $3) WHERE tenant_id=$1 AND $2 = ANY(nodes)", tid, old, new)
    await con.execute("UPDATE topo_maps SET root=$3 WHERE tenant_id=$1 AND root=$2", tid, old, new)


@router.put("/{tid}/topology/devices/{did}")
async def update_device(tid: str, did: UUID, body: DeviceIn, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    if await execute("UPDATE topo_devices SET name=$3, kind=$4, ip=$5 WHERE id=$1 AND tenant_id=$2", did, tid, *_device(body)) == "UPDATE 0":
        raise HTTPException(404, "Uredjaj nije pronadjen")
    return {"ok": True}


@router.delete("/{tid}/topology/devices/{did}")
async def delete_device(tid: str, did: UUID, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    n = f"m:{did}"
    _names, graph, rows = await _now(tid)
    async with (await get_pool()).acquire() as con, con.transaction():
        name = await con.fetchval("DELETE FROM topo_devices WHERE id=$1 AND tenant_id=$2 RETURNING name", did, tid)
        if name is None:
            raise HTTPException(404, "Uredjaj nije pronadjen")
        await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND $2 IN (a, b)", tid, n)
        # uredjaj koji je bio premesten iza ovoga vraca se tamo gde ga je naslo skeniranje
        near = {m for r in rows if n in (r["a"], r["b"]) for m in (r["a"], r["b"])} - {n}
        rest = [r for r in rows if n not in (r["a"], r["b"])]
        alone = near - {m for ln in apply(graph["links"], rest) for m in (ln["a"], ln["b"])}
        await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND hidden AND (a = ANY($2) OR b = ANY($2))", tid, sorted(alone))
        await con.execute("DELETE FROM topo_positions WHERE tenant_id=$1 AND node=$2", tid, n)
        await con.execute("UPDATE topo_maps SET root=NULL WHERE tenant_id=$1 AND root=$2", tid, n)
        await _claim(con, tid, None, [n])
    await _log("topology.device_delete", tid, user, req, name=name)
    return {"ok": True}


async def _log(action: str, tid: str, user: dict, req: Request, **details):
    await log_event(action, user_id=user["id"], username=user.get("username"), tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="topology", details=details)
