# app/services/topology.py -- TOPOLOGY_V1 (24.12.2026)
# Mapa mreze: skeniranje (SNMP, samo citanje), prepoznavanje suseda i cuvanje rezultata. Same veze racuna topology_build.py.
#
# Pravila (Ivan, 24.12.2026):
#   - skenira se na dugme, samo uredjaji iz nadzora tog tenanta; radi i kroz VPN (nema ARP/mDNS skeniranja)
#   - na mapi je oprema (mrezni uredjaji, serveri, NAS, UPS); racunari i telefoni su samo broj uz uredjaj
#   - skeniranje ne dira nista sto je korisnik podesio (polozaj, grupe, pocetna tacka)
# Prepoznavanje suseda: MAC, pa sve IP adrese uredjaja, pa ime bez razmaka i crtica (KKB Cisco = KKBCisco), samo ako je jedinstveno.
import asyncio
import ipaddress
import logging
import re
from collections import Counter, defaultdict

from pysnmp.hlapi.v3arch.asyncio import ContextData, ObjectIdentity, ObjectType, UdpTransportTarget, bulk_walk_cmd, get_cmd

from app.database import execute, fetch, fetchrow
from app.services.bgtasks import create_bg_task
from app.services.snmp import SNMPError, _build_auth, _get_engine
from app.services.topology_build import Facts, build
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)

PARALLEL, MAX_ROWS, WALK_SEC, DEVICE_SEC = 8, 8000, 25, 150

SYSNAME, BRIDGE_MAC, LOC_CHASSIS = "1.3.6.1.2.1.1.5.0", "1.3.6.1.2.1.17.1.1.0", "1.0.8802.1.1.2.1.3.2.0"
LLDP_REM, LLDP_ADDR, LLDP_LOC = "1.0.8802.1.1.2.1.4.1.1", "1.0.8802.1.1.2.1.4.2.1.3", "1.0.8802.1.1.2.1.3.7.1"
MT_NB    = "1.3.6.1.4.1.14988.1.1.11.1.1"          # .2 IP, .3 MAC, .5 platforma, .6 ime, .8 ifIndex
MT_AP    = "1.3.6.1.4.1.14988.1.1.1.3.1.4"         # mtxrWlApSsid: postoji samo za radio koji radi kao AP; indeks = ifIndex
CDP_ID   = "1.3.6.1.4.1.9.9.23.1.2.1.1.6"          # indeks: ifIndex.red
PORT_IF  = "1.3.6.1.2.1.17.1.4.1.2"                # port mosta -> ifIndex
FDB_D, FDB_Q = "1.3.6.1.2.1.17.4.3.1.2", "1.3.6.1.2.1.17.7.1.2.2.1.2"
ARP      = "1.3.6.1.2.1.4.22.1.2"                  # indeks: ifIndex.a.b.c.d
IP_ADDR  = "1.3.6.1.2.1.4.20.1.1"
MAU      = "1.3.6.1.2.1.26.2.1.1.3"                # ifMauType; indeks: ifIndex.red, vrednost: dot3MauType.<broj>
MT_OPT   = "1.3.6.1.4.1.14988.1.1.19.1.1"          # .2 ime porta, .5 talasna duzina (0 = bakar ili DAC)
# dot3MauType koji sigurno znace opticko vlakno (1000BASE-X i 10GBASE-R ne kazu sta je u modulu, pa se ne racunaju)
MAU_FIBER = {17, 18, 23, 24, 25, 26, 32, 34, 35, 36, 38, 39, 40, *range(44, 54), 55}
CAP_REPEATER, CAP_BRIDGE, CAP_AP, CAP_ROUTER, CAP_PHONE = 1, 2, 3, 4, 5      # bitovi LldpSystemCapabilitiesMap
NO_NAME  = {"", "not set", "mikrotik", "routeros", "switch0"}
WIFI_NAME = re.compile(r"(wlan|wifi|wds|ath|cap)-?\d", re.I)

_running: set[str] = set()
progress: dict[str, tuple[int, int]] = {}          # tenant -> (gotovo, ukupno)


# ── citanje ───────────────────────────────────────────────────────────────────
def _raw(v) -> bytes:
    try:
        return v.asOctets()
    except Exception:
        return b""


def _mac(b: bytes) -> str | None:
    return ":".join(f"{x:02x}" for x in b) if len(b) == 6 and any(b) and not b[0] & 1 else None


def _text(v) -> str:
    b = _raw(v)
    if len(b) == 6 and not all(32 <= x < 127 for x in b):
        return _mac(b) or ""
    # PostgreSQL ne prima \x00 u tekstu
    return b.decode("utf-8", "replace").replace("\x00", "").strip() if b else ("" if hasattr(v, "asOctets") else str(v))


def as_mac(text: str | None) -> str | None:
    h = re.sub(r"[^0-9a-f]", "", (text or "").lower())
    return ":".join(h[i:i + 2] for i in range(0, 12, 2)) if len(h) == 12 and re.fullmatch(r"[0-9A-Fa-f]{2}([:.-]?[0-9A-Fa-f]{2}){5}", text.strip()) else None


def _caps(v) -> set[int]:
    return {i * 8 + bit for i, x in enumerate(_raw(v)) for bit in range(8) if x & (0x80 >> bit)}


async def _walk(ctx, base: str) -> dict[str, object]:
    """Sufiks OID-a -> vrednost. Tabela koje nema ili ne odgovara je prazna -- uredjaj zbog nje ne ispada."""
    eng, auth, tgt = ctx
    out, pre = {}, base + "."

    async def go():
        gen = bulk_walk_cmd(eng, auth, tgt, ContextData(), 0, 25, ObjectType(ObjectIdentity(base)), lexicographicMode=False, lookupMib=False)
        try:
            async for ind, st, _i, vbs in gen:
                if ind or st:
                    return
                for vb in vbs:
                    oid = str(vb[0])
                    if not oid.startswith(pre) or type(vb[1]).__name__ in ("EndOfMibView", "NoSuchObject", "NoSuchInstance") or oid[len(pre):] in out:
                        return
                    out[oid[len(pre):]] = vb[1]
                if len(out) >= MAX_ROWS:
                    return
        finally:
            await gen.aclose()
    try:
        await asyncio.wait_for(go(), WALK_SEC)
    except asyncio.TimeoutError:
        pass
    return out


async def read_device(d: dict) -> dict:
    """Sve sto jedan uredjaj zna o susedima, bez tumacenja. Baca SNMPError kad uredjaj ne odgovara."""
    eng, auth = _get_engine(), _build_auth(d)
    tgt = await UdpTransportTarget.create((str(d["ip_address"]), d["snmp_port"]), timeout=3, retries=1)
    ctx = (eng, auth, tgt)

    async def one(oid):
        ind, st, _i, vbs = await get_cmd(eng, auth, tgt, ContextData(), ObjectType(ObjectIdentity(oid)), lookupMib=False)
        if ind:
            raise SNMPError(str(ind))
        return None if st or type(vbs[0][1]).__name__.startswith("NoSuch") else vbs[0][1]

    v = await one(SYSNAME)
    r = {"sysname": _text(v) if v is not None else "", "macs": set(), "lldp": [], "nb": [], "fdb": defaultdict(set), "arp": {}, "fiberIf": set(), "fiberName": set()}
    for oid in (BRIDGE_MAC, LOC_CHASSIS):
        try:
            v = await one(oid)
        except SNMPError:
            continue
        if v is not None and _mac(_raw(v)):
            r["macs"].add(_mac(_raw(v)))
    r["ips"] = set(await _walk(ctx, IP_ADDR))
    r["bports"] = {k: str(x) for k, x in (await _walk(ctx, PORT_IF)).items()}

    rem = defaultdict(dict)                                       # indeks: timeMark.lokalniPort.red
    for k, val in (await _walk(ctx, LLDP_REM)).items():
        p = k.split(".")
        if len(p) == 4 and p[0] in ("5", "7", "8", "9", "12"):
            rem[(p[2], p[3])][{"5": "chassis", "7": "port", "8": "portDesc", "9": "name", "12": "caps"}[p[0]]] = _caps(val) if p[0] == "12" else _text(val)
    if rem:
        for k in await _walk(ctx, LLDP_ADDR):
            p = k.split(".")
            if len(p) == 9 and p[3] == "1" and p[4] == "4" and (p[1], p[2]) in rem:
                rem[(p[1], p[2])]["ip"] = ".".join(p[5:])
        loc = {k: _text(x) for k, x in (await _walk(ctx, LLDP_LOC)).items()}
        for (num, _row), n in rem.items():
            r["lldp"].append({**n, "num": num, "locId": loc.get(f"3.{num}"), "locDesc": loc.get(f"4.{num}")})

    nb = defaultdict(dict)
    if (d.get("sys_object_id") or "").startswith("1.3.6.1.4.1.14988") or "mikrotik" in (d.get("vendor") or "").lower():
        for k, val in (await _walk(ctx, MT_NB)).items():
            c, _, i = k.partition(".")
            b = _raw(val)
            if c == "2":
                nb[i]["ip"] = ".".join(map(str, b)) if len(b) == 4 else str(val)
            elif c == "3":
                nb[i]["chassis"] = _mac(b) or ""
            elif c in ("5", "6", "8"):
                nb[i][{"5": "platform", "6": "name", "8": "ifIndex"}[c]] = _text(val)
    else:
        for k, val in (await _walk(ctx, CDP_ID)).items():
            nb[k] = {"name": _text(val), "ifIndex": k.split(".")[0], "platform": "cdp"}
    r["nb"] = list(nb.values())
    mikrotik = (d.get("sys_object_id") or "").startswith("1.3.6.1.4.1.14988") or "mikrotik" in (d.get("vendor") or "").lower()
    if mikrotik:
        opt = await _walk(ctx, MT_OPT + ".5")
        names = await _walk(ctx, MT_OPT + ".2") if opt else {}
        for k, val in opt.items():
            if str(val).isdigit() and int(val) > 0:
                r["fiberName"].add(_text(names[k])) if k in names and _text(names[k]) else r["fiberIf"].add(k)
    for k, val in (await _walk(ctx, MAU)).items():
        kind = str(val).removeprefix("1.3.6.1.2.1.26.4.")
        if kind.isdigit() and int(kind) in MAU_FIBER:
            r["fiberIf"].add(k.split(".")[0])
    r["apIf"] = {k.split(".")[0] for k in await _walk(ctx, MT_AP)} if nb else set()

    for oid in (FDB_Q, FDB_D):
        for k, val in (await _walk(ctx, oid)).items():
            p = [int(x) for x in k.split(".")][-6:]
            m = _mac(bytes(p)) if len(p) == 6 and max(p) < 256 else None
            if m and int(val):
                r["fdb"][r["bports"].get(str(val), f"?{val}")].add(m)
        if r["fdb"]:
            break
    for k, val in (await _walk(ctx, ARP)).items():
        m, ip = _mac(_raw(val)), ".".join(k.split(".")[-4:])
        if m:
            r["arp"][ip] = m
    return r


# ── ko je ko ──────────────────────────────────────────────────────────────────
def norm(name: str | None) -> str:
    return "".join(c for c in (name or "").lower() if c.isalnum())


def _usable_ip(ip: str | None) -> bool:
    try:
        a = ipaddress.ip_address(ip or "")
    except ValueError:
        return False
    return not (a.is_loopback or a.is_link_local or a.is_unspecified or a.is_multicast)


def interpret(devices: list[dict], ifaces: dict[str, dict[str, dict]], others: list[dict], data: dict[str, dict], vm: dict[str, str]) -> dict:
    """devices: mrezni uredjaji (id = n:<uuid>); ifaces: id -> {ifIndex: {name, type, mac}}; others: serveri, NAS i UPS {id, kind, name, ips, macs};
    data: id -> read_device(). -> graf za topo_scans.graph"""
    nodes = {d["id"]: {"kind": d["device_type"]} for d in devices} | {o["id"]: {"kind": o["kind"]} for o in others}
    mac_of, ip_of, name_of = defaultdict(set), defaultdict(set), defaultdict(set)

    def ifname(did, idx) -> str:
        return (ifaces.get(did, {}).get(idx) or {}).get("name") or (f"port {idx[1:]}" if idx.startswith("?") else f"if{idx}")

    for d in devices:
        i, r = d["id"], data.get(d["id"], {})
        for x in {str(d["ip_address"])} | r.get("ips", set()):
            if _usable_ip(x):
                ip_of[x].add(i)
        for m in r.get("macs", set()) | {f["mac"] for f in ifaces.get(i, {}).values() if f.get("mac")}:
            mac_of[m].add(i)
        for n in (d["name"], r.get("sysname")):
            if norm(n) and (n or "").strip().lower() not in NO_NAME:
                name_of[norm(n)].add(i)
    for o in others:
        for x in o["ips"]:
            if _usable_ip(x):
                ip_of[x].add(o["id"])
        for m in o["macs"]:
            mac_of[m].add(o["id"])
        if norm(o["name"]):
            name_of[norm(o["name"])].add(o["id"])
    # ARP tabele daju MAC za adrese iz nadzora (serveri bez procitanih mreznih kartica, NAS, UPS, AP-ovi)
    seen_arp = defaultdict(set)
    for r in data.values():
        for ip, m in r.get("arp", {}).items():
            seen_arp[ip].add(m)
    for ip, macs in seen_arp.items():
        hit = ip_of.get(ip, set())
        if len(hit) == 1 and len(macs) == 1 and not mac_of.get(next(iter(macs))):
            mac_of[next(iter(macs))] |= hit

    def only(table, key):
        hit = table.get(key) if key else None
        return next(iter(hit)) if hit and len(hit) == 1 else None

    def who(n: dict) -> str | None:
        return only(mac_of, as_mac(n.get("chassis"))) or only(mac_of, as_mac(n.get("port"))) or only(ip_of, n.get("ip")) \
            or (only(name_of, norm(n.get("name"))) if (n.get("name") or "").strip().lower() not in NO_NAME else None)

    sees: dict[str, dict[str, str]] = {n: {} for n in nodes}
    lldp, radio, ap, fiber = {}, set(), set(), set()
    ext_seen: dict[str, dict] = {}
    unknown: dict[str, Counter] = defaultdict(Counter)

    for d in devices:
        i, r = d["id"], data.get(d["id"])
        if not r:
            continue
        table = ifaces.get(i, {})
        by_label = {v: k for k, f in table.items() for v in (f.get("name"), f.get("descr"), f.get("alias")) if v}
        for idx, f in table.items():
            if f.get("type") == "71" or WIFI_NAME.match(f.get("name") or "") or idx in r["apIf"]:
                radio.add((i, ifname(i, idx)))
            if idx in r.get("fiberIf", ()) or r.get("fiberName", set()) & {f.get("name"), f.get("descr")}:
                fiber.add((i, ifname(i, idx)))
        if r["apIf"]:
            ap.add(i)
        # port sa manje poznatih je blizi: vlan podinterfejsi ne smeju da nadjacaju fizicki port
        for idx, macs in sorted(r["fdb"].items(), key=lambda t: (-len(t[1]), t[0])):
            for m in sorted(macs):
                o = only(mac_of, m)
                if o and o != i:
                    sees[i][o] = ifname(i, idx)
                elif not mac_of.get(m):
                    unknown[i][ifname(i, idx)] += 1

        def local(n: dict) -> str | None:
            for v in (n.get("locId"), n.get("locDesc"), (n.get("locDesc") or "").split("/")[-1]):
                if v in by_label:
                    return ifname(i, by_label[v])
            if n["num"] in r["bports"]:
                return ifname(i, r["bports"][n["num"]])
            return ifname(i, n["num"]) if n["num"] in table else None

        on_port = defaultdict(set)
        for n in r["lldp"]:
            o, p, caps = who(n), local(n), n.get("caps") or set()
            if o == i:
                continue
            infra = caps & {CAP_REPEATER, CAP_BRIDGE, CAP_AP, CAP_ROUTER} and CAP_PHONE not in caps
            if p:
                on_port[p].add(o or ("ext" if infra else "end"))
            if o:
                if p:
                    sees[i].setdefault(o, p)
            elif infra:
                _ext(ext_seen, n, i, p, bool(caps & {CAP_BRIDGE, CAP_REPEATER}) and CAP_AP not in caps, True)
        for p, who_ in on_port.items():
            real = who_ - {"end"}
            if len(real) == 1 and "ext" not in real:
                lldp[(i, next(iter(real)))] = p
        for n in r["nb"]:
            o, idx = who(n), n.get("ifIndex") or ""
            p = ifname(i, idx) if idx in table else None
            if o == i or not p or table[idx].get("type") in ("209", "53"):       # most vidi sve -- nije port
                continue
            if o:
                sees[i].setdefault(o, p)
            elif n.get("platform"):
                _ext(ext_seen, n, i, p, None, False)

    ext: dict[str, dict] = {}
    for key, e in sorted(ext_seen.items()):
        if len(e["by"]) < 2 and not e["sure"]:
            continue
        x = "x:" + key
        text = f"{e['name']} {e['platform']}".upper()
        hub = e["hub"] if e["hub"] is not None else bool(re.search(r"SWITCH|\bSW\b|SW[-_]|[-_]SW|CSS\d|CRS\d|SWOS", text))
        ext[x] = {"name": e["name"] or key, "ip": e["ip"], "hub": hub}
        nodes[x] = {"kind": "switch" if hub else "ext", "ext": True, "hub": hub}
        for dev, p in e["by"].items():
            if p:
                sees[dev].setdefault(x, p)

    res = build(Facts(nodes=nodes, sees=sees, lldp=lldp, radio=radio, ap=ap, vm=vm))
    used = defaultdict(set)
    for ln in res["links"]:
        used[ln["a"]].add(ln["pa"])
        used[ln["b"]].add(ln["pb"])
        ln["fiber"] = not ln["wifi"] and ((ln["a"], ln["pa"]) in fiber or (ln["b"], ln["pb"]) in fiber)
    # isti fizicki port moze da ima vlan podinterfejse; klijenti se broje samo na portovima bez ijednog poznatog uredjaja
    clients = {i: n for i, c in unknown.items() if (n := sum(v for p, v in c.items() if p not in used[i] and p not in set(sees[i].values())))}
    placed = {ln[k] for ln in res["links"] for k in ("a", "b")}
    return {"links": res["links"], "clients": clients,
            "shared": {k: {"names": [ext[n]["name"] for n in v["names"] if n in ext], "port": v.get("port", False)} for k, v in res["shared"].items()},
            "ext": {k: v for k, v in ext.items() if k in placed}}


def _ext(seen: dict, n: dict, by: str, port: str | None, hub: bool | None, sure: bool):
    name = (n.get("name") or "").strip()[:100]
    m = as_mac(n.get("chassis"))
    key = norm(name) if name.lower() not in NO_NAME else (m or "")
    if not key:
        return
    e = seen.setdefault(key, {"name": name if name.lower() not in NO_NAME else (m or name), "ip": None, "platform": "", "hub": None, "sure": False, "by": {}})
    e["ip"] = e["ip"] or (n.get("ip") if _usable_ip(n.get("ip")) else None)
    e["platform"] = e["platform"] or (n.get("platform") or "")
    e["hub"] = hub if hub is not None else e["hub"]
    e["sure"] = e["sure"] or (sure and bool(port))
    if port or by not in e["by"]:
        e["by"][by] = port


# ── skeniranje ────────────────────────────────────────────────────────────────
def running(tid: str) -> bool:
    return tid in _running


async def start_scan(tid: str, username: str | None) -> bool:
    if tid in _running:
        return False
    _running.add(tid)
    progress[tid] = (0, 0)
    await execute("""INSERT INTO topo_scans (tenant_id, running, started_at, started_by) VALUES ($1, true, NOW(), $2)
                     ON CONFLICT (tenant_id) DO UPDATE SET running=true, started_at=NOW(), started_by=$2, error=NULL""", tid, username)
    create_bg_task(_scan(tid, username))
    return True


async def _scan(tid: str, username: str | None):
    from app.services.audit import log_event
    err = None
    try:
        graph, total, failed = await _collect(tid)
        if total and len(failed) == total:
            err = "Nijedan mrezni uredjaj nije odgovorio na SNMP"       # stara mapa ostaje
        else:
            await execute("UPDATE topo_scans SET graph=$2::jsonb, devices=$3, failed=$4::jsonb, finished_at=NOW() WHERE tenant_id=$1", tid, graph, total, failed)
        await log_event("topology.scan", username=username, tenant_id=tid, resource_type="topology", success=err is None, error_message=err,
                        details={"devices": total, "failed": len(failed), "links": len(graph["links"])})
    except Exception:
        logger.exception(f"Mapa mreze: skeniranje nije uspelo za {tid}")
        err = "Skeniranje nije uspelo"
    finally:
        _running.discard(tid)
        progress.pop(tid, None)
        await execute("UPDATE topo_scans SET running=false, error=$2 WHERE tenant_id=$1", tid, err)
        await ws_manager.broadcast("topology", {"tenantId": tid, "running": False}, tenant_id=tid)


async def _collect(tid: str) -> tuple[dict, int, list[dict]]:
    devices = [{**dict(r), "id": f"n:{r['id']}"} for r in await fetch(
        "SELECT * , host(ip_address) AS ip FROM network_devices WHERE tenant_id=$1 AND active ORDER BY id", tid)]
    for d in devices:
        d["ip_address"] = d["ip"]
    ifaces: dict[str, dict[str, dict]] = defaultdict(dict)
    for r in await fetch("""SELECT i.device_id, i.if_index, i.if_name, i.if_descr, i.if_alias, i.if_type, lower(i.mac_address) AS mac
                              FROM network_device_interfaces i JOIN network_devices d ON d.id=i.device_id WHERE d.tenant_id=$1 AND d.active""", tid):
        ifaces[f"n:{r['device_id']}"][str(r["if_index"])] = {"name": r["if_name"], "descr": r["if_descr"], "alias": r["if_alias"], "type": r["if_type"], "mac": r["mac"]}
    servers = await fetch("SELECT id, name, host(ip_address) AS ip, os_type FROM servers WHERE tenant_id=$1 AND active ORDER BY id", tid)
    macs = defaultdict(set)
    for r in await fetch("SELECT n.server_id, lower(n.mac) AS mac FROM server_nics n JOIN servers s ON s.id=n.server_id WHERE s.tenant_id=$1 AND n.mac IS NOT NULL", tid):
        macs[r["server_id"]].add(r["mac"])
    others = [{"id": f"v:{s['id']}", "kind": "hyper" if s["os_type"] in ("proxmox", "esxi", "hyperv") else "server", "name": s["name"], "ips": {s["ip"]}, "macs": macs[s["id"]]} for s in servers]
    for pre, kind, table in (("h", "nas", "nas_devices"), ("u", "ups", "ups_devices")):
        others += [{"id": f"{pre}:{r['id']}", "kind": kind, "name": r["name"], "ips": {re.sub(r"^https?://|[:/].*$", "", r["host"] or "")}, "macs": set()}
                   for r in await fetch(f"SELECT id, name, host FROM {table} WHERE tenant_id=$1 AND active ORDER BY id", tid)]
    vm = {f"v:{r['linked_server_id']}": f"v:{r['hypervisor_id']}" for r in await fetch(
        "SELECT linked_server_id, hypervisor_id FROM virtual_machines WHERE tenant_id=$1 AND linked_server_id IS NOT NULL", tid)}

    data, failed, done, sem = {}, [], 0, asyncio.Semaphore(PARALLEL)
    progress[tid] = (0, len(devices))

    async def job(d):
        nonlocal done
        async with sem:
            try:
                data[d["id"]] = await asyncio.wait_for(read_device(d), DEVICE_SEC)
            except (SNMPError, asyncio.TimeoutError):
                failed.append({"name": d["name"], "error": "Uredjaj ne odgovara na SNMP"})
            except Exception:
                logger.exception(f"Mapa mreze: citanje nije uspelo za {d['name']}")
                failed.append({"name": d["name"], "error": "Citanje nije uspelo"})
            done += 1
            progress[tid] = (done, len(devices))
    await asyncio.gather(*(job(d) for d in devices))
    failed.sort(key=lambda x: x["name"])
    return interpret(devices, ifaces, others, data, vm), len(devices), failed


async def recover():
    """Restart aplikacije usred skeniranja: stara mapa ostaje, a dugme ponovo radi."""
    await execute("UPDATE topo_scans SET running=false, error='Skeniranje je prekinuto restartom aplikacije' WHERE running")
