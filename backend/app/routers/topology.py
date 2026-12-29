# app/routers/topology.py -- TOPOLOGY_V1 (24.12.2026)
# Mapa mreze: poslednje skeniranje spojeno sa trenutnim stanjem iz nadzora i onim sto je korisnik podesio.
# Gledanje: svako ko vidi tenant; skeniranje i izmene: perm_network_manage.
import asyncio
import ipaddress
import math
from collections import Counter
from typing import Annotated, Literal
from uuid import UUID

from asyncpg import UniqueViolationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from app.config import get_settings
from app.database import execute, fetch, fetchrow, fetchval, get_pool
from app.services import locations
from app.services import topology as topo
from app.services import topology_history as history
from app.services import topology_pdf
from app.services import vlans
from app.services.audit import log_event
from app.services.auth import check_tenant_perm, get_current_user
from app.services.topology_edit import apply, pair

router = APIRouter(prefix="/api/tenants", tags=["topology"])
KINDS = ("switch", "router", "ap", "internet", "server", "nas", "ups", "other")      # vrste za uredjaj koji korisnik doda
CABLE = ["6", "62", "69", "71", "117", "161"]               # ifType fizickih i bezicnih portova
COLORS = ("indigo", "sky", "teal", "amber", "rose", "gray")


async def _flow(tid: str, links: list[dict], objects: dict):
    """TOPOLOGY_FLOW_V1: poslednji izmeren protok veze, ab = od a ka b, ba = obrnuto, u KB/s (kolone se zovu kbps, ali su kilobajti).
    Merenje bez vrednosti ili sa obe nule (prvo posle restarta) se preskace: port koji radi uvek ima bar malo saobracaja.
    Meri se na portu mreznog uredjaja; server bez poznatog porta daje svoj ukupan. Hipervizor ne, jer zbraja i mostove i kartice masina."""
    ends = {(ln[x][2:], ln["p" + x]) for ln in links for x in ("a", "b") if ln[x].startswith("n:") and ln["p" + x]}
    port = {(f"n:{r['device_id']}", r["if_name"], r["cable"]): (float(r["in_kbps"] or 0), float(r["out_kbps"] or 0)) for r in await fetch(
        """SELECT i.device_id, i.if_name, COALESCE(i.if_type::text, '6') = ANY($5) AS cable, m.in_kbps, m.out_kbps
             FROM unnest($2::uuid[], $3::text[]) AS e(device_id, if_name)
             JOIN network_device_interfaces i ON i.device_id=e.device_id AND i.if_name=e.if_name
             JOIN network_devices d ON d.id=i.device_id AND d.tenant_id=$1 AND d.status <> 'offline'
             JOIN LATERAL (SELECT in_kbps, out_kbps FROM network_device_interface_metrics
                            WHERE interface_id=i.id AND (in_kbps > 0 OR out_kbps > 0) AND collected_at > NOW() - make_interval(secs => $4) ORDER BY collected_at DESC LIMIT 1) m ON true""",
        tid, [d for d, _ in ends], [p for _, p in ends], float(get_settings().snmp_iface_poll_interval_sec * 3), CABLE)} if ends else {}
    ways = Counter(ln[x] for ln in links for x in ("a", "b"))
    # server sa vise veza: ne zna se koliko ide kroz koju
    alone = {ln[x][2:] for ln in links for x in ("a", "b") if ln[x].startswith("v:") and objects[ln[x]]["kind"] == "server" and ways[ln[x]] == 1}
    srv = {f"v:{r['id']}": (float(r["net_rx_kbps"] or 0), float(r["net_tx_kbps"] or 0)) for r in await fetch(
        """SELECT s.id, m.net_rx_kbps, m.net_tx_kbps FROM servers s
             JOIN LATERAL (SELECT net_rx_kbps, net_tx_kbps FROM metrics WHERE server_id=s.id AND net_rx_kbps IS NOT NULL AND collected_at > NOW() - INTERVAL '15 minutes' ORDER BY collected_at DESC LIMIT 1) m ON true
            WHERE s.tenant_id=$1 AND s.status <> 'offline' AND s.id = ANY($2::uuid[])""", tid, sorted(alone))} if alone else {}
    for ln in links:
        # VPN preko WAN porta: kroz port ide i ostali saobracaj, pa se racuna samo kad VPN ima svoj interfejs
        a, b = (port.get((ln[x], ln["p" + x], False)) or (None if ln.get("vpn") else port.get((ln[x], ln["p" + x], True))) for x in ("a", "b"))
        a, b = (a, b) if a or b or ln.get("vpn") else (srv.get(ln["a"]), srv.get(ln["b"]))
        if a or b:                                         # oba kraja mere isto; veci je onaj cije je merenje potpunije
            ln["ab"] = max(a[1] if a else 0, b[0] if b else 0)
            ln["ba"] = max(a[0] if a else 0, b[1] if b else 0)


@router.get("/{tid}/topology")
async def get_map(tid: str, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user)
    scan = await fetchrow("SELECT * FROM topo_scans WHERE tenant_id=$1", tid)
    objects, graph, added, rows, over = await topo.sources(tid, scan)
    ext, shared = graph["ext"], graph["shared"]
    links = apply(graph["links"], rows)
    loc = topo.place({**objects, **added}, links, over)
    loc |= {n: o["location"] for n, o in added.items() if n not in loc}
    # sta je korisnik sakrio, prebacio ili prepoznao (TOPOLOGY_NODES_V1)
    kinds = {n: o["kind"] for n, o in {**objects, **added}.items()}
    named = {n: o["name"] for n, o in {**ext, **((scan and scan["graph"]) or topo.EMPTY)["ext"], **objects, **added}.items()}
    changed = []
    for n, o in sorted(over.items()):
        if n not in named and n not in loc and not o["same"]:
            continue
        base = {"node": n, "name": o["name"] or named.get(n) or n[2:], "kind": kinds.get(n, "other")}
        if o["hidden"]:
            changed.append({**base, "type": "hidden", "location": loc.get(n)})
        elif o["location"] is not None and n in loc:
            changed.append({**base, "type": "moved", "location": loc[n]})
        if o["same"]:
            changed.append({**base, "type": "same", "target": objects[o["same"]]["name"], "location": loc.get(o["same"])})
    hidden = {n for n, o in over.items() if o["hidden"]}
    links = [ln for ln in links if ln["a"] not in hidden and ln["b"] not in hidden]
    loc = {n: x for n, x in loc.items() if n not in hidden}

    # brzina i stanje porta iz redovnog nadzora
    ports = {(f"n:{r['device_id']}", r["if_name"]): r for r in await fetch(
        """SELECT i.device_id, i.if_name, i.if_speed_bps, i.oper_status, i.warning FROM network_device_interfaces i JOIN network_devices d ON d.id=i.device_id
            WHERE d.tenant_id=$1 AND d.active AND i.if_name IS NOT NULL""", tid)}
    for ln in links:
        ends = [e for e in (ports.get((ln["a"], ln["pa"])), ports.get((ln["b"], ln["pb"]))) if e]
        speeds = [e["if_speed_bps"] for e in ends if e["if_speed_bps"]]
        ln["speed"] = ln.pop("speedSet", None) or (min(speeds) if speeds and not ln["wifi"] and not ln.get("vpn") else None)
        ln["warning"] = next((e["warning"] for e in ends if e["warning"] and not ln.get("vpn")), None)

    titles = {(r["a"], r["b"], r["n"]): r["name"] for r in await fetch("SELECT a, b, n, name FROM topo_link_names WHERE tenant_id=$1", tid)}      # LINK_NAME_V1
    for ln in links:
        ln["name"] = titles.get((ln["a"], ln["b"], ln.get("n", 0)))
    have = {(ln["a"], ln["b"], ln.get("n", 0)): ln for ln in links}
    bundles = []                                           # LINK_BUNDLE_V1
    for r in await fetch("SELECT id, a, b, n, name FROM topo_link_groups WHERE tenant_id=$1 ORDER BY id", tid):
        mine = [have[k] for n in r["n"] if (k := (r["a"], r["b"], n)) in have]
        if len(mine) > 1:                                  # kabl moze da bude privremeno sakriven sa uredjajem
            bundles.append({**dict(r), "id": str(r["id"])})
            for ln in mine:
                ln["bundle"], ln["bundleName"] = str(r["id"]), r["name"]
    await _flow(tid, links, objects)
    nodes = []
    for n, where in sorted(loc.items()):
        if n in objects:
            o = objects[n]
            nodes.append({"id": n, "name": o["name"], "kind": o["kind"], "vendor": o.get("vendor"), "model": o.get("model"), "ip": o["ip"], "status": o["status"],
                          # listed: u Mreznim uredjajima je, ali bez nadzora (LOCATIONS_V1)
                          **({} if o.get("monitored", True) else {"ext": True, "listed": True}),
                          "error": o["last_error"] if o["status"] not in ("online", None) else None, "clients": graph["clients"].get(n, 0), "location": where})
        elif n in added:
            nodes.append({"id": n, "name": added[n]["name"], "kind": added[n]["kind"], "ip": added[n]["ip"], "ext": True, "manual": True, "location": where})
        elif n in ext:
            nodes.append({"id": n, "name": ext[n]["name"], "kind": over.get(n, {}).get("kind") or ("ap" if ext[n].get("ap") else "switch" if ext[n]["hub"] else "other"), "ip": ext[n]["ip"], "ext": True, "location": where})
        else:
            nodes.append({"id": n, "name": "", "kind": "shared", "names": shared[n]["names"], "port": shared[n].get("port", False), "location": where})
    # pre SCAN_LOCATION_V1 se skenirala cela mreza odjednom
    done_at = scan["finished_at"] if scan and not await fetchrow("SELECT 1 FROM topo_maps WHERE tenant_id=$1 AND scanned_at IS NOT NULL LIMIT 1", tid) else None
    maps = {r["location"]: {"root": r["root"], "split": r["split"], "scannedAt": r["scanned_at"] or done_at,
                            "title": r["title"], "changes": r["changes"] or [], "pending": (r["pending"] or {}).get("changes") or []}
            for r in await fetch("SELECT location, root, split, scanned_at, title, changes, pending FROM topo_maps WHERE tenant_id=$1", tid)}
    blank = {"root": None, "split": [], "scannedAt": done_at, "title": None, "changes": [], "pending": []}
    listed = await locations.names(tid)                    # i prazna lokacija ima svoju mapu
    order = lambda v: (v == "", listed.index(v) if v in listed else len(listed), v.lower())
    done, total = topo.progress.get(tid, (0, 0))
    return {
        "scan": {"running": topo.running(tid), "done": done, "total": total, "finishedAt": scan["finished_at"] if scan else None, "startedBy": scan["started_by"] if scan else None,
                 "error": scan["error"] if scan else None, "failed": scan["failed"] if scan else []},
        "maps": [{"location": x, **maps.get(x, blank)} for x in sorted({n["location"] for n in nodes} | set(listed), key=order)],
        "nodes": nodes, "links": links, "bundles": bundles,
        "edits": [{k: r[k] for k in ("a", "b", "n", "pa", "pb", "speed", "medium", "hidden")} for r in rows],
        "overrides": changed,
        # skenirana veza za svaki par koji je korisnik menjao, da moze da se vidi i vrati
        "scanned": [{k: ln[k] for k in ("a", "b", "pa", "pb")} for ln in apply(graph["links"], []) if any(r["a"] == ln["a"] and r["b"] == ln["b"] for r in rows)],
        "positions": [dict(r) for r in await fetch("SELECT location, node, x, y FROM topo_positions WHERE tenant_id=$1", tid)],
        "groups": [dict(r) for r in await fetch("SELECT id, location, name, color, nodes FROM topo_groups WHERE tenant_id=$1 ORDER BY id", tid)],
        # serveri, NAS i UPS kojima skeniranje nije naslo mesto
        "unplaced": sorted(({"id": n, "name": o["name"], "kind": o["kind"], "status": o["status"]} for n, o in objects.items() if n not in loc and n not in hidden), key=lambda v: v["name"].lower()),
    }


@router.post("/{tid}/topology/pdf")
async def map_pdf(tid: str, body: topology_pdf.Scene, user=Depends(get_current_user)):
    """MAP_PDF_V1: crta ono sto je pregledac rasporedio; iz baze se nista ne cita."""
    await check_tenant_perm(tid, user)
    return Response(await asyncio.to_thread(topology_pdf.render, body), media_type="application/pdf")


@router.get("/{tid}/topology/vlans")
async def get_vlans(tid: str, user=Depends(get_current_user)):
    """VLAN-ovi po portu, sa poslednjeg skeniranja (MAP_VLAN_V1). Odvojeno od mape, jer se menjaju samo skeniranjem."""
    await check_tenant_perm(tid, user)
    rows = await fetch("""SELECT t.device_id, t.data->'vlans' AS vlans, t.data->'bports' AS bports,
                                 CASE WHEN t.data->'vlans'->>'how'='open' THEN t.data->'fdb' END AS fdb FROM topo_reads t JOIN network_devices d ON d.id=t.device_id
                           WHERE d.tenant_id=$1 AND d.active AND d.monitored AND jsonb_typeof(t.data->'vlans')='object'""", tid)
    ports, types = {}, {}
    for r in await fetch("""SELECT device_id, if_index, if_name, if_type FROM network_device_interfaces WHERE if_name IS NOT NULL AND device_id = ANY($1::uuid[])""", [r["device_id"] for r in rows]):
        ports[(r["device_id"], str(r["if_index"]))] = r["if_name"]
        types.setdefault(r["device_id"], {})[str(r["if_index"])] = str(r["if_type"] or "")
    by_mac = vlans.vlan_of_mac([r["vlans"] for r in rows])
    return {"names": vlans.names_of([r["vlans"] for r in rows]),
            "devices": {f"n:{r['device_id']}": vlans.by_name(vlans.guess(vlans.checked(r["vlans"], r["bports"], types.get(r["device_id"], {})), r["fdb"], by_mac), lambda i, d=r["device_id"]: ports.get((d, i)) or (f"port {i[1:]}" if i.startswith("?") else f"if{i}")) for r in rows}}


class ScanIn(BaseModel):
    location: str = Field("", max_length=200)
    force: bool = False


@router.post("/{tid}/topology/scan", status_code=202)
async def scan_now(tid: str, body: ScanIn, user=Depends(get_current_user)):
    """Skenira uredjaje jedne mape. force: brise rucne izmene na njoj (samo superadmin)."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    if body.force and user["role"] != "superadmin":
        raise HTTPException(403, "Samo superadmin moze ovo")
    if not await topo.targets_of(tid, body.location):
        raise HTTPException(400, "Nema mreznih uredjaja za skeniranje")
    if not await topo.start_scan(tid, user.get("username"), body.location, body.force):
        raise HTTPException(409, "Skeniranje je vec u toku")
    return {"ok": True}


class ReviewIn(BaseModel):
    location: str = Field("", max_length=200)
    accept: bool


@router.post("/{tid}/topology/scan/review")
async def review(tid: str, body: ReviewIn, req: Request, user=Depends(get_current_user)):
    """Prihvata ili odbacuje promene koje je naslo ponovno skeniranje (SCAN_REVIEW_V1)."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    if topo.running(tid):
        raise HTTPException(409, "Skeniranje je vec u toku")
    n = await topo.settle(tid, body.location, body.accept)
    if n is None:
        raise HTTPException(409, "Nema promena koje cekaju potvrdu")
    await history.sync(tid, user.get("username"), scan=True)
    await _log("topology.scan_accept" if body.accept else "topology.scan_reject", tid, user, req, location=body.location, changes=n)
    return {"ok": True}


# naziv uredjaja sa mape (TOPOLOGY_NAME_V1): menja se sam uredjaj, pa vazi u celoj aplikaciji
NAMED = {"n": ("network_devices", "perm_network_manage"), "v": ("servers", "perm_servers_manage"), "h": ("nas_devices", "perm_nas_manage"),
         "u": ("ups_devices", "perm_ups_manage"), "m": ("topo_devices", "perm_network_manage")}


class NameIn(BaseModel):
    node: str = Field(max_length=200)
    name: str = Field(max_length=100)


@router.put("/{tid}/topology/name")
async def rename(tid: str, body: NameIn, req: Request, user=Depends(get_current_user)):
    kind, _, key = body.node.partition(":")
    table, perm = NAMED.get(kind, (None, "perm_network_manage"))
    await check_tenant_perm(tid, user, perm)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Naziv je obavezan")
    if kind == "x":                                        # nije u nadzoru: naziv vazi samo na mapi
        await execute("INSERT INTO topo_names (tenant_id, node, name) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, node) DO UPDATE SET name=$3", tid, body.node, name)
    elif table:
        try:
            old = await fetchrow(f"SELECT name FROM {table} WHERE id=$1 AND tenant_id=$2", UUID(key), tid)
        except ValueError:
            old = None
        if not old:
            raise HTTPException(404, "Uredjaj nije pronadjen")
        try:
            await execute(f"UPDATE {table} SET name=$3 WHERE id=$1 AND tenant_id=$2", UUID(key), tid, name)
        except UniqueViolationError:
            raise HTTPException(409, "Uredjaj sa tim imenom vec postoji na ovoj lokaciji" if kind == "n" else "Uredjaj sa tim imenom vec postoji")
        await _log("topology.rename", tid, user, req, name=f"{old['name']} → {name}")
    else:
        raise HTTPException(404, "Uredjaj nije pronadjen")
    await history.sync(tid, user.get("username"))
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
    medium: Literal["fiber", "copper", "dac", "wifi", "vpn"] | None = None
    old: tuple[str, str] | None = None                    # veza koja se menja ili premesta; bez toga se dodaje nova
    n: int = Field(0, ge=0, le=1000)                      # koji kabl izmedju ta dva uredjaja (old)
    name: str | None = Field(None, max_length=80)         # LINK_NAME_V1; ako nije poslat, ostaje kakav jeste


class PairIn(BaseModel):
    a: str = Field(max_length=200)
    b: str = Field(max_length=200)
    n: int | None = Field(0, ge=0, le=1000)               # null = svi kablovi izmedju njih (samo reset)


class LinkNameIn(PairIn):
    n: int = Field(0, ge=0, le=1000)
    name: str = Field("", max_length=80)                  # prazno = bez naziva


class BundleIn(BaseModel):
    id: UUID | None = None                                # null = nova grupa
    a: str = Field(max_length=200)
    b: str = Field(max_length=200)
    n: list[Annotated[int, Field(ge=0, le=1000)]] = Field(min_length=2, max_length=64)
    name: str = Field("", max_length=80)


class DeviceIn(BaseModel):
    location: str = Field("", max_length=200)
    name: str = Field(max_length=100)
    kind: str = "other"
    ip: str | None = Field(None, max_length=100)
    to: str | None = Field(None, max_length=200)          # na koji uredjaj je povezan i na kom portu
    port: str | None = Field(None, max_length=100)
    replace: str | None = Field(None, max_length=200)     # pretpostavljeni cvor (s:) koji je zapravo ovaj uredjaj


async def _now(tid: str, where: bool = False) -> tuple:
    """-> (id -> naziv svega sto moze da se poveze, skeniranje, rucne veze[, id -> mapa])"""
    objects, graph, added, rows, over = await topo.sources(tid, await fetchrow("SELECT graph FROM topo_scans WHERE tenant_id=$1", tid))
    names = {n: o["name"] for n, o in {**graph["ext"], **objects, **added}.items()} | {n: "svic van nadzora" for n in graph["shared"]}
    return (names, graph, rows, topo.place({**objects, **added}, apply(graph["links"], rows), over)) if where else (names, graph, rows)


async def _set_link(con, tid: str, a: str, b: str, pa, pb, speed=None, medium=None, hidden=False, n=0, extra=False, away=False):
    if a > b:
        a, b, pa, pb = b, a, pb, pa
    await con.execute("""INSERT INTO topo_links (tenant_id, a, b, pa, pb, speed, medium, hidden, n, extra, away) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
                         ON CONFLICT (tenant_id, a, b, n) DO UPDATE SET pa=$4, pb=$5, speed=$6, medium=$7, hidden=$8, extra=$10, away=$11""",
                      tid, a, b, (pa or "").strip() or None, (pb or "").strip() or None, speed, medium, hidden, n, extra, away)


async def _name_link(con, tid: str, k: tuple[str, str], n: int, name: str | None):
    name = " ".join((name or "").split())
    if name:
        await con.execute("INSERT INTO topo_link_names (tenant_id, a, b, n, name) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, a, b, n) DO UPDATE SET name=$5", tid, *k, n, name)
    else:
        await con.execute("DELETE FROM topo_link_names WHERE tenant_id=$1 AND a=$2 AND b=$3 AND n=$4", tid, *k, n)


async def _unbundle(con, tid: str, k: tuple[str, str], gone: list[int], keep=None):
    """Kablovi izlaze iz grupa (osim iz grupe keep); grupa od jednog kabla ne postoji."""
    await con.execute("""UPDATE topo_link_groups SET n=ARRAY(SELECT x FROM unnest(n) x WHERE x <> ALL($4::smallint[]))
                          WHERE tenant_id=$1 AND a=$2 AND b=$3 AND id IS DISTINCT FROM $5""", tid, *k, gone, keep)
    await con.execute("DELETE FROM topo_link_groups WHERE tenant_id=$1 AND a=$2 AND b=$3 AND cardinality(n) < 2", tid, *k)


async def _cut(con, tid: str, k: tuple[str, str], n: int) -> str:
    """Uklanja jedan kabl. Glavni (n = 0) uvek postoji dok ima ijednog, pa ga po potrebi zamenjuje sledeci."""
    done = await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND a=$2 AND b=$3 AND n=$4", tid, *k, n)
    await _unbundle(con, tid, k, [n])
    if n:
        await _name_link(con, tid, k, n, None)
    elif (m := await con.fetchval("SELECT min(n) FROM topo_links WHERE tenant_id=$1 AND a=$2 AND b=$3", tid, *k)):
        await con.execute("UPDATE topo_links SET n=0 WHERE tenant_id=$1 AND a=$2 AND b=$3 AND n=$4", tid, *k, m)
        await _name_link(con, tid, k, 0, None)             # i naziv prelazi sa kablom
        await con.execute("UPDATE topo_link_names SET n=0 WHERE tenant_id=$1 AND a=$2 AND b=$3 AND n=$4", tid, *k, m)
        await con.execute("UPDATE topo_link_groups SET n=array_replace(n, $4::smallint, 0::smallint) WHERE tenant_id=$1 AND a=$2 AND b=$3", tid, *k, m)
    return done


async def _drop_link(con, tid: str, k: tuple[str, str], n: int, graph: dict, rows: list[dict]):
    """Brise vezu. Ako bi je skeniranje vratilo, pamti se kao obrisana."""
    if n == 0 and not any((r["a"], r["b"]) == k and r["n"] for r in rows):
        await _name_link(con, tid, k, 0, None)             # poslednja veza izmedju njih; pri vracanju na skenirano (reset) naziv ostaje
    await _cut(con, tid, k, n)
    if any((r["a"], r["b"]) == k and r["n"] == n and not r["extra"] for r in rows):
        # veza koja je serveru odredila mesto: to preuzimaju ostale rucne, da se skenirano ne vrati samo od sebe
        await con.execute("UPDATE topo_links SET extra=false WHERE tenant_id=$1 AND NOT hidden AND (a = ANY($2) OR b = ANY($2))", tid, [x for x in k if x[0] in "vhu"])
    if any((r["a"], r["b"]) == k and r["n"] != n for r in rows):
        return
    if any((ln["a"], ln["b"]) == k for ln in apply(graph["links"], [r for r in rows if (r["a"], r["b"]) != k])):
        await _set_link(con, tid, *k, None, None, hidden=True)


def _port_free(rows: list[dict], names: dict, ends, skip: set):
    """Jedan zican port = jedan kabl, i kod rucnih veza."""
    for dev, port in ends:
        port = (port or "").strip()
        for r in rows if port else ():
            if r["hidden"] or r["medium"] in ("wifi", "vpn") or (r["a"], r["b"], r["n"]) in skip:
                continue
            for n, p, m in ((r["a"], r["pa"], r["b"]), (r["b"], r["pb"], r["a"])):
                if (n, p) == (dev, port):
                    raise HTTPException(400, f"Na portu {port} je vec rucna veza sa uredjajem {names.get(m, m)}")


@router.put("/{tid}/topology/links")
async def save_link(tid: str, body: LinkIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, graph, rows, loc = await _now(tid, where=True)
    if body.a == body.b or body.a not in names or body.b not in names:
        raise HTTPException(400, "Izaberi dva razlicita uredjaja sa mape")
    k, old = pair(body.a, body.b), pair(*body.old) if body.old else None
    shown = apply(graph["links"], rows)
    at = lambda ln: (ln["a"], ln["b"], ln.get("n", 0))
    row = next((r for r in rows if old and at(r) == (*old, body.n) and not r["hidden"]), None)
    if old and body.n and not row:
        raise HTTPException(404, "Veza nije pronadjena")
    here = [ln for ln in shown if at(ln)[:2] == k]
    n, pin = body.n if old == k else 0, None
    if old != k and here:                                  # jos jedan kabl izmedju istih uredjaja
        n = max(at(ln)[2] for ln in here) + 1
        if here[0]["proof"] != "manual":                   # glavni mora da bude upisan, inace bi ga skeniranje pomeralo ispod ovog
            pin = {**here[0], "n": 0, "hidden": False, "medium": None, "speed": None, "extra": any(x[0] in "vhu" for x in k)}
    # server, NAS ili UPS koji vec ima mesto dobija jos jednu vezu; ono sto je skeniranje naslo ostaje
    # veza ka drugoj mapi ne seli uredjaj, osim kad je bas premesten
    away = all(x in loc for x in k) and loc[k[0]] != loc[k[1]] and (old is None or old == k or bool(row and row["away"]))
    stays = [ln for ln in shown if not old or at(ln) != (*old, body.n)]
    extra = row["extra"] if row else any(e[0] in "vhu" and o[0] in "nmxs" and any(e in v[:2] and any(x[0] in "nmxs" for x in v[:2]) for v in map(at, stays))
                                         for e, o in (k, k[::-1]))
    if body.medium not in ("wifi", "vpn"):
        _port_free(rows + ([pin] if pin else []), names, ((body.a, body.pa), (body.b, body.pb)), {(*old, body.n)} if old else set())
    async with (await get_pool()).acquire() as con, con.transaction():
        if pin:
            await _set_link(con, tid, *k, pin["pa"], pin["pb"], extra=pin["extra"], away=away)
        await _set_link(con, tid, body.a, body.b, body.pa, body.pb, body.speed, body.medium, n=n, extra=extra, away=away)
        if "name" in body.model_fields_set:
            await _name_link(con, tid, k, n, body.name)
        elif old and old != k:                             # premestena veza nosi svoj naziv
            await _name_link(con, tid, k, n, await con.fetchval("SELECT name FROM topo_link_names WHERE tenant_id=$1 AND a=$2 AND b=$3 AND n=$4", tid, *old, body.n))
        if old and old != k and all(x in names for x in old):
            await _drop_link(con, tid, old, body.n, graph, rows)
    await history.sync(tid, user.get("username"))
    await _log("topology.link_set", tid, user, req, name=f"{names[body.a]} – {names[body.b]}", ports=[body.pa, body.pb])
    return {"ok": True}


@router.put("/{tid}/topology/links/name")
async def name_link(tid: str, body: LinkNameIn, req: Request, user=Depends(get_current_user)):
    """LINK_NAME_V1: samo naziv; skenirana veza ostaje skenirana."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, graph, rows = await _now(tid)
    k = pair(body.a, body.b)
    if not any((ln["a"], ln["b"], ln.get("n", 0)) == (*k, body.n) for ln in apply(graph["links"], rows)):
        raise HTTPException(404, "Veza nije pronadjena")
    async with (await get_pool()).acquire() as con, con.transaction():
        await _name_link(con, tid, k, body.n, body.name)
    await _log("topology.link_name", tid, user, req, name=f"{names[body.a]} – {names[body.b]}: {' '.join(body.name.split()) or '—'}")
    return {"ok": True}


@router.put("/{tid}/topology/links/bundle")
async def save_bundle(tid: str, body: BundleIn, req: Request, user=Depends(get_current_user)):
    """LINK_BUNDLE_V1: kablovi izmedju ista dva uredjaja koji rade zajedno (LAG)."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, graph, rows = await _now(tid)
    k, ns = pair(body.a, body.b), sorted(set(body.n))
    if len(ns) < 2 or not {(*k, n) for n in ns} <= {(ln["a"], ln["b"], ln.get("n", 0)) for ln in apply(graph["links"], rows)}:
        raise HTTPException(404, "Veza nije pronadjena")
    name = " ".join(body.name.split())
    async with (await get_pool()).acquire() as con, con.transaction():
        if body.id:
            if await con.execute("UPDATE topo_link_groups SET n=$5, name=$6 WHERE id=$1 AND tenant_id=$2 AND a=$3 AND b=$4", body.id, tid, *k, ns, name) == "UPDATE 0":
                raise HTTPException(404, "Grupa nije pronadjena")
        gid = body.id or await con.fetchval("INSERT INTO topo_link_groups (tenant_id, a, b, n, name) VALUES ($1,$2,$3,$4,$5) RETURNING id", tid, *k, ns, name)
        await _unbundle(con, tid, k, ns, gid)
    await _log("topology.bundle_set", tid, user, req, name=f"{names[body.a]} – {names[body.b]}{': ' + name if name else ''}", cables=len(ns))
    return {"id": str(gid)}


@router.delete("/{tid}/topology/links/bundle/{gid}")
async def delete_bundle(tid: str, gid: UUID, req: Request, user=Depends(get_current_user)):
    """Kablovi ostaju, samo vise nisu grupisani."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    r = await fetchrow("DELETE FROM topo_link_groups WHERE id=$1 AND tenant_id=$2 RETURNING a, b, name", gid, tid)
    if not r:
        raise HTTPException(404, "Grupa nije pronadjena")
    names, _graph, _rows = await _now(tid)
    await _log("topology.bundle_delete", tid, user, req, name=f"{names.get(r['a'], '?')} – {names.get(r['b'], '?')}{': ' + r['name'] if r['name'] else ''}")
    return {"ok": True}


@router.post("/{tid}/topology/links/delete")
async def delete_link(tid: str, body: PairIn, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, graph, rows = await _now(tid)
    if body.a not in names or body.b not in names or body.a == body.b:
        raise HTTPException(404, "Veza nije pronadjena")
    async with (await get_pool()).acquire() as con, con.transaction():
        await _drop_link(con, tid, pair(body.a, body.b), body.n or 0, graph, rows)
    await history.sync(tid, user.get("username"))
    await _log("topology.link_delete", tid, user, req, name=f"{names[body.a]} – {names[body.b]}")
    return {"ok": True}


@router.get("/{tid}/topology/history")
async def link_history(tid: str, node: str | None = None, user=Depends(get_current_user)):
    """TOPOLOGY_HISTORY_V1: ranije veze, svih mapa ili jednog uredjaja."""
    await check_tenant_perm(tid, user)
    return {"rows": await history.past(tid, node), "days": get_settings().topo_history_days}


@router.get("/{tid}/topology/connected")
async def connected(tid: str, node: str, user=Depends(get_current_user)):
    """Na sta je uredjaj sada povezan; za potvrdu pre brisanja."""
    await check_tenant_perm(tid, user)
    return await history.current(tid, node)


@router.post("/{tid}/topology/links/reset")
async def reset_link(tid: str, body: PairIn, req: Request, user=Depends(get_current_user)):
    """Ponistava rucnu izmenu: vazi ono sto je naslo skeniranje."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    names, _graph, _rows = await _now(tid)
    k = pair(body.a, body.b)
    async with (await get_pool()).acquire() as con, con.transaction():
        if body.n is None:
            await con.execute("DELETE FROM topo_link_groups WHERE tenant_id=$1 AND a=$2 AND b=$3", tid, *k)
        done = await _cut(con, tid, k, body.n) if body.n is not None else await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND a=$2 AND b=$3", tid, *k)
    if done == "DELETE 0":
        raise HTTPException(404, "Veza nije pronadjena")
    await history.sync(tid, user.get("username"))
    await _log("topology.link_reset", tid, user, req, name=f"{names.get(body.a, '?')} – {names.get(body.b, '?')}")
    return {"ok": True}


@router.get("/{tid}/topology/ports")
async def list_ports(tid: str, node: str, virtual: bool = False, user=Depends(get_current_user)):
    """Fizicki i bezicni portovi mreznog uredjaja, za izbor u formi veze; virtual: svi interfejsi (za VPN)."""
    await check_tenant_perm(tid, user)
    return [r["if_name"] for r in await fetch(
        """SELECT i.if_name FROM network_device_interfaces i JOIN network_devices d ON d.id=i.device_id
            WHERE d.tenant_id=$1 AND 'n:' || d.id = $2 AND i.if_name IS NOT NULL AND ($3 OR COALESCE(i.if_type::text, '6') = ANY($4)) ORDER BY i.if_index""", tid, node, virtual, CABLE)]


@router.get("/{tid}/topology/seen")
async def seen_ports(tid: str, a: str, b: str, user=Depends(get_current_user)):
    """Na kom portu skeniranje vidi ova dva uredjaja, i kad izmedju njih ima drugih: {a: port na a, b: port na b}."""
    await check_tenant_perm(tid, user)
    sees = {f"n:{r['device_id']}": r["sees"] or {} for r in await fetch(
        "SELECT t.device_id, t.sees FROM topo_reads t JOIN network_devices d ON d.id=t.device_id WHERE d.tenant_id=$1 AND 'n:' || d.id = ANY($2)", tid, [a, b])}
    return {"a": sees.get(a, {}).get(b), "b": sees.get(b, {}).get(a)}


class NodeIn(BaseModel):
    node: str = Field(max_length=200)
    location: str | None = Field(None, max_length=200)    # null = automatski
    hidden: bool = False
    same: str | None = Field(None, max_length=200)
    kind: str | None = Field(None, max_length=20)         # samo za uredjaj van nadzora; null = kako ga je prepoznalo skeniranje


async def _same(con, tid: str, node: str, dev: str):
    """Skenirani uredjaj van nadzora (x:) je zapravo dev: rucne veze prelaze na njega, a stari naziv ostaje na spisku izmena."""
    old = await con.fetchval("SELECT graph->'ext'->$2::text->>'name' FROM topo_scans WHERE tenant_id=$1", tid, node)
    await con.execute("INSERT INTO topo_names (tenant_id, node, name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", tid, node, old or node[2:])
    await con.execute("""INSERT INTO topo_links (tenant_id, a, b, pa, pb, speed, medium, hidden, n, extra, away)
        SELECT tenant_id, LEAST(o, $3), GREATEST(o, $3), CASE WHEN o < $3 THEN po ELSE pn END, CASE WHEN o < $3 THEN pn ELSE po END, speed, medium, hidden, n, extra, away
          FROM (SELECT *, CASE WHEN a=$2 THEN b ELSE a END AS o, CASE WHEN a=$2 THEN pb ELSE pa END AS po, CASE WHEN a=$2 THEN pa ELSE pb END AS pn
                  FROM topo_links WHERE tenant_id=$1 AND $2 IN (a, b)) q WHERE o <> $3 ON CONFLICT DO NOTHING""", tid, node, dev)
    await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND $2 IN (a, b)", tid, node)
    await con.execute("SELECT topo_move_names($1, $2, $3)", tid, node, dev)


@router.put("/{tid}/topology/node")
async def save_node(tid: str, body: NodeIn, req: Request, user=Depends(get_current_user)):
    """Prebacivanje na drugu mapu, sakrivanje i "ovo je taj uredjaj". Menja samo poslata polja."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    sent = body.model_fields_set - {"node"}
    objects = await topo.objects_of(tid)
    kind = body.node[:2]
    if not sent or kind not in ("n:", "v:", "h:", "u:", "x:", "m:") or (kind in ("n:", "v:", "h:", "u:") and body.node not in objects):
        raise HTTPException(404, "Uredjaj nije pronadjen")
    if "kind" in sent and (kind != "x:" or body.kind not in (None, *KINDS)):
        raise HTTPException(400, "Vrsta se menja samo uredjaju van nadzora")
    if body.same and (kind != "x:" or body.same not in objects):
        raise HTTPException(400, "Izaberi uredjaj iz nadzora")
    async with (await get_pool()).acquire() as con, con.transaction():
        if kind == "m:" and body.location is not None:     # rucno dodat uredjaj ima svoju mapu
            await con.execute("UPDATE topo_devices SET location=$3 WHERE tenant_id=$1 AND 'm:' || id = $2", tid, body.node, body.location)
            sent.discard("location")
        await con.execute("INSERT INTO topo_nodes (tenant_id, node) VALUES ($1, $2) ON CONFLICT DO NOTHING", tid, body.node)
        for f in sorted(sent):
            await con.execute(f"UPDATE topo_nodes SET {f}=$3 WHERE tenant_id=$1 AND node=$2", tid, body.node, getattr(body, f))
        await con.execute("DELETE FROM topo_nodes WHERE tenant_id=$1 AND location IS NULL AND NOT hidden AND same IS NULL AND kind IS NULL", tid)
        if "location" in body.model_fields_set or body.hidden:              # polozaj i grupa vaze samo na mapi na kojoj su napravljeni
            await _claim(con, tid, None, [body.node])
        if body.same:
            await _same(con, tid, body.node, body.same)
            await _claim(con, tid, None, [body.node])
    await history.sync(tid, user.get("username"))
    name = objects.get(body.node, {}).get("name") or body.node[2:]
    action = "kind" if "kind" in sent else "same" if "same" in sent else "hide" if "hidden" in sent else "move"
    await _log(f"topology.{action}", tid, user, req, name=f"{name} = {objects[body.same]['name']}" if body.same else name, undo=not (body.kind or body.same or body.hidden or body.location is not None))
    return {"ok": True}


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
        _port_free(rows, names, ((body.to, body.port),), set())
        near = [(body.to, body.port)]
    if kind in LISTED:
        await _name_free(tid, name, body.location)
        _ip(ip)
    async with (await get_pool()).acquire() as con, con.transaction():
        did = await con.fetchval("INSERT INTO topo_devices (tenant_id, location, name, kind, ip) VALUES ($1,$2,$3,$4,$5) RETURNING id", tid, body.location, name, kind, ip)
        for n, p in near:
            await _set_link(con, tid, f"m:{did}", n, None, p)
        if body.replace:                                   # novi uredjaj staje tacno na mesto pretpostavljenog
            await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND $2 IN (a, b)", tid, body.replace)
            await _rename_node(con, tid, body.replace, f"m:{did}")
            await con.execute("SELECT topo_move_names($1, $2, $3)", tid, body.replace, f"m:{did}")
        listed = kind in LISTED and await con.fetchval("SELECT topo_to_list($1)", did)
    await history.sync(tid, user.get("username"))
    await _log("topology.device_create", tid, user, req, name=name)
    return {"id": f"{'n' if listed else 'm'}:{did}"}


# ruter, svic i AP dodati na mapi upisuju se i u Mrezne uredjaje, bez nadzora (LOCATIONS_V1)
LISTED = ("router", "switch", "ap")


def _ip(ip: str | None):
    try:
        ip and ipaddress.ip_interface(ip)
    except ValueError:
        raise HTTPException(400, "IP adresa nije ispravna")


async def _name_free(tid: str, name: str, location: str, skip: UUID | None = None):
    if await fetchrow("SELECT 1 FROM network_devices WHERE tenant_id=$1 AND name=$2 AND active AND id IS DISTINCT FROM $3 AND COALESCE(btrim(location), '')=btrim($4)", tid, name, skip, location):
        raise HTTPException(409, "Uredjaj sa tim imenom vec postoji na ovoj lokaciji")


class ListRow(BaseModel):
    node: str = Field(max_length=200)
    name: str = Field(max_length=100)
    kind: str = "other"


class ListIn(BaseModel):
    devices: list[ListRow] = Field(min_length=1, max_length=500)


@router.post("/{tid}/topology/list")
async def add_to_list(tid: str, body: ListIn, req: Request, user=Depends(get_current_user)):
    """TOPOLOGY_LIST_V1: uredjaji van nadzora koje je naslo skeniranje (x:) upisuju se u Mrezne uredjaje, bez nadzora. Na mapi ostaju gde su bili,
    a sledece skeniranje ih prepoznaje preko topo_nodes.same."""
    await check_tenant_perm(tid, user, "perm_network_manage")
    _names, graph, _rows, where = await _now(tid, True)
    rows = {r.node: r for r in body.devices}
    out = []
    async with (await get_pool()).acquire() as con, con.transaction():
        for n, r in rows.items():
            name, loc = r.name.strip(), where.get(n, "").strip()
            if n not in graph["ext"]:
                raise HTTPException(404, "Uredjaj nije pronadjen")
            if not name:
                raise HTTPException(400, "Naziv je obavezan")
            ip = graph["ext"][n].get("ip")
            try:
                async with con.transaction():
                    did = await con.fetchval("""INSERT INTO network_devices (tenant_id, name, ip_address, device_type, location, monitored)
                                                VALUES ($1,$2,$3::text::inet,$4,NULLIF($5, ''),false) RETURNING id""", tid, name, ip, r.kind if r.kind in LISTED else "other", loc)
            except UniqueViolationError:
                raise HTTPException(409, f"{name}: uredjaj sa tim imenom vec postoji na ovoj lokaciji")
            dev = f"n:{did}"
            if loc:
                await con.execute("INSERT INTO network_locations (tenant_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING", tid, loc)
            await _same(con, tid, n, dev)
            await con.execute("""INSERT INTO topo_nodes (tenant_id, node, same) VALUES ($1,$2,$3)
                                 ON CONFLICT (tenant_id, node) DO UPDATE SET same=$3, location=NULL, hidden=false""", tid, n, dev)
            await _rename_node(con, tid, n, dev)
            out.append(dev)
    await history.sync(tid, user.get("username"))
    await _log("topology.list_add", tid, user, req, name=", ".join(r.name.strip() for r in rows.values())[:500], devices=len(out))
    return {"ids": out}


async def _rename_node(con, tid: str, old: str, new: str):
    await con.execute("UPDATE topo_positions SET node=$3 WHERE tenant_id=$1 AND node=$2", tid, old, new)
    await con.execute("UPDATE topo_groups SET nodes=array_replace(nodes, $2, $3) WHERE tenant_id=$1 AND $2 = ANY(nodes)", tid, old, new)
    await con.execute("UPDATE topo_maps SET root=$3 WHERE tenant_id=$1 AND root=$2", tid, old, new)
    # okviri: pack:<uredjaj>[:<grupa>]
    await con.execute("""UPDATE topo_maps SET split=ARRAY(SELECT CASE WHEN starts_with(ltrim(s, '+') || ':', 'pack:' || $2::text || ':') THEN replace(s, 'pack:' || $2::text, 'pack:' || $3::text) ELSE s END
                                                         FROM unnest(split) s) WHERE tenant_id=$1 AND cardinality(split) > 0""", tid, old, new)


@router.put("/{tid}/topology/devices/{did}")
async def update_device(tid: str, did: UUID, body: DeviceIn, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    name, kind, ip = _device(body)
    listed = await fetchrow("SELECT COALESCE(location, '') AS location FROM network_devices WHERE id=$1 AND tenant_id=$2 AND NOT monitored", did, tid)
    if listed:
        await _name_free(tid, name, listed["location"], did)
        _ip(ip)
        await execute("UPDATE network_devices SET name=$3, device_type=$4, ip_address=$5::text::inet WHERE id=$1 AND tenant_id=$2", did, tid, name, kind if kind in LISTED else "other", ip)
        await history.sync(tid, user.get("username"))
        return {"id": f"n:{did}"}
    if kind in LISTED:
        await _name_free(tid, name, await fetchval("SELECT location FROM topo_devices WHERE id=$1 AND tenant_id=$2", did, tid) or "")
        _ip(ip)
    async with (await get_pool()).acquire() as con, con.transaction():
        if await con.execute("UPDATE topo_devices SET name=$3, kind=$4, ip=$5 WHERE id=$1 AND tenant_id=$2", did, tid, name, kind, ip) == "UPDATE 0":
            raise HTTPException(404, "Uredjaj nije pronadjen")
        listed = kind in LISTED and await con.fetchval("SELECT topo_to_list($1)", did)
    await history.sync(tid, user.get("username"))
    return {"id": f"{'n' if listed else 'm'}:{did}"}


@router.delete("/{tid}/topology/devices/{did}")
async def delete_device(tid: str, did: UUID, req: Request, user=Depends(get_current_user)):
    await check_tenant_perm(tid, user, "perm_network_manage")
    listed = await fetchrow("SELECT 1 FROM network_devices WHERE id=$1 AND tenant_id=$2 AND NOT monitored", did, tid)
    n = f"{'n' if listed else 'm'}:{did}"
    _names, graph, rows = await _now(tid)
    async with (await get_pool()).acquire() as con, con.transaction():
        name = await con.fetchval(f"DELETE FROM {'network_devices' if listed else 'topo_devices'} WHERE id=$1 AND tenant_id=$2 RETURNING name", did, tid)
        if name is None:
            raise HTTPException(404, "Uredjaj nije pronadjen")
        await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND $2 IN (a, b)", tid, n)
        await con.execute("DELETE FROM topo_link_names WHERE tenant_id=$1 AND $2 IN (a, b)", tid, n)
        await con.execute("DELETE FROM topo_link_groups WHERE tenant_id=$1 AND $2 IN (a, b)", tid, n)
        # uredjaj koji je bio premesten iza ovoga vraca se tamo gde ga je naslo skeniranje
        near = {m for r in rows if n in (r["a"], r["b"]) for m in (r["a"], r["b"])} - {n}
        rest = [r for r in rows if n not in (r["a"], r["b"])]
        alone = near - {m for ln in apply(graph["links"], rest) for m in (ln["a"], ln["b"])}
        await con.execute("DELETE FROM topo_links WHERE tenant_id=$1 AND hidden AND (a = ANY($2) OR b = ANY($2))", tid, sorted(alone))
        await con.execute("DELETE FROM topo_nodes WHERE tenant_id=$1 AND node=$2", tid, n)
        await con.execute("DELETE FROM topo_positions WHERE tenant_id=$1 AND node=$2", tid, n)
        await con.execute("UPDATE topo_maps SET root=NULL WHERE tenant_id=$1 AND root=$2", tid, n)
        await _claim(con, tid, None, [n])
    await history.sync(tid, user.get("username"))
    await _log("topology.device_delete", tid, user, req, name=name)
    return {"ok": True}


async def _log(action: str, tid: str, user: dict, req: Request, **details):
    await log_event(action, user_id=user["id"], username=user.get("username"), tenant_id=tid, ip_address=req.client.host if req.client else None,
                    resource_type="topology", details=details)
