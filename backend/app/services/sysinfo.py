# app/services/sysinfo.py -- SYSINFO_V1 (16.12.2026)
# Hardver i sistem servera za otvoreni red u listi servera: procesor, jezgra, RAM, diskovi,
# particije i tacan OS. Proizvodjac, model i serijski broj NAMERNO nisu ovde (inventarni modul).
#
# Podaci se retko menjaju, pa ne idu uz svako merenje: monitor._poll posle uspesnog merenja zove
# maybe_refresh(), koji cita prvi put, na REFRESH_SEC i posle restarta servera (po uptime-u);
# rucno: POST /sysinfo. Pri gresci ostaju poslednji poznati podaci uz razlog. Tabela server_sysinfo.
#
# Oblik (isti za sve vrste servera; None/[] = izvor ne daje podatak):
#   {"os": {"name", "version", "kernel", "arch"}, "cpu": {"model", "sockets", "cores", "threads"},
#    "ramBytes", "virtual": bool, "disks": [{"name", "type", "size"}],
#    "pools": [{"name", "kind": zfs|dynamic|spaces, "layout", "state", "level": ok|warn|bad, "busy", "detail"}],
#    "volumes": [{"name", "label", "fs", "size", "used"?}]}  -- name kao u metrics.disks (popunjenost uzivo);
#    uz pool/RAID: disks[].pool/raid (RAID1, RAID-Z2…)/vdev/state/level/errors (R/W/C) i volumes[].state/level/note (ZFS: SYSINFO_ZFS_V1,
#    Windows: win_raid.py, SYSINFO_RAID_V1);
#    raidUnread (Windows) = razlog zasto RAID nije proveren;
#    used (bajtovi) samo Proxmox: merenja ne prate storage, pa se zauzece cita uz ove podatke
#
# UPOZORENJA (SYSINFO_RAID_V1): server sa pool-om/RAID-om i svaki Proxmox citaju se na POOL_SEC. _check_storage:
#   - pool/RAID nije ispravan -> audit server.pool_problem + JEDAN hitan mejl po novom problemu, i jedan kad se
#     sve otkloni (server.pool_ok); javljeno je u server_sysinfo.alarm_keys (kao nas_devices.pool_problem_keys)
#   - greske na disku, obnavljanje RAID-a, storage iznad praga diska -> upozorenje; monitor._poll ga preko
#     storage_state() dodaje razlozima statusa, pa dalje ide kao CPU/RAM/disk (lista, sazetak, automatizacija)
import asyncio
import json
import logging
import re
import time
from datetime import timezone
from urllib.parse import quote

from app.database import fetchrow, execute
from app.services import win_raid
from app.services.bgtasks import create_bg_task

logger = logging.getLogger(__name__)

REFRESH_SEC = 24 * 3600
POOL_SEC = 600
INFO_V = 3             # oblik podataka; stariji zapis se cita ponovo odmah
USAGE_HYST = 1         # popunjenost: upozorenje se skida tek ispod (prag - 1 %)
RETRY_SEC = 3600
MAX_PARALLEL = 5
TIMEOUT_SEC = 120

_collected: dict[str, float] = {}      # server_id -> vreme poslednjeg citanja (0 = nikad)
_tried: dict[str, float] = {}
_every: dict[str, int] = {}            # server_id -> na koliko sekundi se cita
_info: dict[str, dict] = {}            # server_id -> poslednji podaci (za upozorenja)
_full: dict[str, set] = {}             # histereza popunjenosti: server_id -> storage iznad praga
_locks: dict[str, asyncio.Lock] = {}
_sem: asyncio.Semaphore | None = None


def _int(v) -> int | None:
    try:
        n = int(float(str(v).strip()))
        return n if n > 0 else None
    except (TypeError, ValueError):
        return None


def _result(**k) -> dict:
    out = {"os": {"name": None, "version": None, "kernel": None, "arch": None},
           "cpu": {"model": None, "sockets": None, "cores": None, "threads": None},
           "ramBytes": None, "virtual": False, "disks": [], "volumes": [], "pools": [], "v": INFO_V}
    out["os"].update(k.pop("os", {}))
    out["cpu"].update(k.pop("cpu", {}))
    if out["cpu"]["model"]:
        out["cpu"]["model"] = re.sub(r"\s+", " ", out["cpu"]["model"]).strip()
    out.update(k)
    return out


# ── Linux ─────────────────────────────────────────────────────────────────────
LINUX_CMD = r"""export LC_ALL=C
T=$(command -v timeout >/dev/null 2>&1 && echo "timeout -k 2 10")
echo "---OS---"; (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME" || uname -sr)
echo "---OSID---"; (. /etc/os-release 2>/dev/null; echo "$ID")
echo "---DEBVER---"; cat /etc/debian_version 2>/dev/null
echo "---KERNEL---"; uname -r
echo "---ARCH---"; uname -m
echo "---VIRT---"; systemd-detect-virt 2>/dev/null || true
echo "---MODEL---"; grep -m1 -i '^model name' /proc/cpuinfo | cut -d: -f2-; lscpu 2>/dev/null | grep -m1 -i '^model name' | cut -d: -f2-
echo "---THREADS---"; nproc 2>/dev/null || grep -c '^processor' /proc/cpuinfo
echo "---TOPO---"; lscpu -p=CORE,SOCKET 2>/dev/null | grep -v '^#' | sort -u
echo "---MEM---"; awk '/^MemTotal:/{printf "%.0f\n", $2*1024}' /proc/meminfo
echo "---MEMBLOCK---"; cat /sys/devices/system/memory/block_size_bytes 2>/dev/null; cat /sys/devices/system/memory/memory*/online 2>/dev/null | grep -c 1
echo "---DISKS---"; $T lsblk -b -d -n -r -o NAME,SIZE,ROTA,TYPE 2>/dev/null
echo "---VOLS---"; $T df -l -B1 -x tmpfs -x devtmpfs -x squashfs -x overlay -x proc -x sysfs -x cgroup -x cgroup2 -x efivarfs --output=size,fstype,target 2>/dev/null | tail -n +2
echo "---END---"
"""
_CONTAINERS = ("lxc", "lxc-libvirt", "openvz", "docker", "podman", "systemd-nspawn", "container-other", "rkt")


def parse_linux(out: str) -> dict:
    sec, cur = {}, None
    for raw in out.splitlines():
        m = re.fullmatch(r"---([A-Z]+)---", raw.strip())
        if m:
            cur = m.group(1)
            sec[cur] = []
        elif cur and raw.strip():
            sec[cur].append(raw.strip())
    if "END" not in sec:
        raise RuntimeError("Nepotpun odgovor servera")

    def first(k):
        return (sec.get(k) or [None])[0]

    virt = first("VIRT") or "none"
    threads = _int(first("THREADS"))
    topo = [x.split(",") for x in sec.get("TOPO", []) if re.fullmatch(r"\d+,\d+", x)]
    cores, sockets = len(topo) or None, len({t[1] for t in topo}) or None
    if cores and threads and cores > threads:       # kontejner vidi jezgra hosta, ne svoja
        cores = sockets = None

    # instaliran RAM = zbir memorijskih blokova (MemTotal je bez dela koji zauzme kernel)
    total = _int(first("MEM"))
    blk = sec.get("MEMBLOCK", [])
    if total and len(blk) == 2:
        try:
            installed = int(blk[0], 16) * int(blk[1])
            if total <= installed <= total * 1.15:
                total = installed
        except ValueError:
            pass

    disks = []
    if virt not in _CONTAINERS:                     # kontejner vidi diskove hosta
        for line in sec.get("DISKS", []):
            p = line.split()
            if len(p) < 4 or p[3] != "disk" or not _int(p[1]) or re.match(r"(zram|ram|fd|nbd|loop)\d", p[0]):
                continue
            kind = "virtual" if virt != "none" else "NVMe" if p[0].startswith("nvme") else "HDD" if p[2] == "1" else "SSD"
            disks.append({"name": p[0], "type": kind, "size": int(p[1])})
    vols = []
    for line in sec.get("VOLS", []):
        p = line.split(None, 2)
        if len(p) == 3 and _int(p[0]):
            vols.append({"name": p[2], "label": None, "fs": p[1], "size": int(p[0])})
    deb = first("DEBVER") if first("OSID") == "debian" else None
    return _result(
        os={"name": first("OS"), "version": deb, "kernel": first("KERNEL"), "arch": first("ARCH")},
        cpu={"model": first("MODEL"), "sockets": sockets, "cores": cores, "threads": threads},
        ramBytes=total, virtual=virt != "none", disks=disks, volumes=vols)


async def _linux(srv: dict) -> dict:
    from app.services import ssh

    def run():
        client = ssh._connect(srv)
        try:
            return ssh._exec(client, LINUX_CMD, deadline=60)[0]
        finally:
            client.close()
    return parse_linux(await asyncio.get_running_loop().run_in_executor(None, run))


# ── Windows / Hyper-V ─────────────────────────────────────────────────────────
# WinRM fallback prima najvise ~3000 znakova -- skripta mora da ostane kratka
WIN_PS = r"""$ErrorActionPreference='SilentlyContinue'
$o=Get-CimInstance Win32_OperatingSystem
$v=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$c=@(Get-CimInstance Win32_Processor)
$m=(Get-CimInstance Win32_PhysicalMemory | Measure-Object Capacity -Sum).Sum
$t=@{}
Get-PhysicalDisk | ForEach-Object { $t["$($_.DeviceId)"]="$($_.MediaType)/$($_.BusType)/$($_.HealthStatus)/$($_.Size)" }
$d=@(Get-CimInstance Win32_DiskDrive | Where-Object { $_.Size -gt 0 } | Sort-Object Index | ForEach-Object { @{n="Disk $($_.Index)";s=$_.Size;t=$t["$($_.Index)"]} })
$l=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Where-Object { $_.Size -gt 0 } | ForEach-Object { @{n=$_.DeviceID;s=$_.Size;f=$_.FileSystem;l=$_.VolumeName} })
$r=@{os=$o.Caption;build=$o.BuildNumber;ubr=$v.UBR;rel=$v.ReleaseId;disp=$v.DisplayVersion;arch=$o.OSArchitecture;vis=$o.TotalVisibleMemorySize;mem=$m
cpu=$(if($c.Count){$c[0].Name});sockets=$c.Count;cores=($c | Measure-Object NumberOfCores -Sum).Sum;threads=($c | Measure-Object NumberOfLogicalProcessors -Sum).Sum;disks=$d;vols=$l;pd=$t
sp=@(Get-VirtualDisk | ForEach-Object { @{n=$_.FriendlyName;r=$_.ResiliencySettingName;p=$_.PhysicalDiskRedundancy;h="$($_.HealthStatus)";o="$($_.OperationalStatus)";d=@($_ | Get-PhysicalDisk | ForEach-Object { "$($_.DeviceId)" })} })}
Write-Output ('SM_SYS:'+($r | ConvertTo-Json -Compress -Depth 4))
$q=@('list disk','list volume')
$n=@(Get-CimInstance Win32_Volume).Count
for ($i=0; $i -lt $n; $i++) { $q+="select volume $i"; $q+='detail volume' }
Write-Output 'SM_DISKPART'
($q+'exit') | diskpart
"""


def _win_disk_type(raw: str | None, virtual: bool) -> str | None:
    media, bus = ((raw or "").split("/") + ["", ""])[:2]
    if virtual or "virtual" in bus.lower():
        return "virtual"
    if bus == "NVMe":
        return "NVMe"
    if media in ("SSD", "HDD"):
        return media
    return "RAID" if bus == "RAID" else None


def parse_windows(out: str, virtual: bool) -> dict:
    line = next((x for x in (out or "").splitlines() if x.startswith("SM_SYS:")), None)
    if not line:
        raise RuntimeError("Nepotpun odgovor servera")
    r = json.loads(line[7:])
    if not r.get("os"):
        raise RuntimeError("Nepotpun odgovor servera")
    build = f"{r.get('build')}.{r['ubr']}" if r.get("ubr") else r.get("build")
    rel = r.get("disp") or r.get("rel")
    phys = {}
    for num, raw in (r.get("pd") or {}).items():
        p = (raw.split("/") + [""] * 4)[:4]
        phys[str(num)] = {"type": _win_disk_type(raw, virtual), "health": p[2], "size": _int(p[3])}
    info = _result(
        os={"name": re.sub(r"^Microsoft\s+", "", r["os"]).strip(),
            "version": " ".join(x for x in (rel, f"(build {build})" if build else None) if x) or None,
            "arch": r.get("arch")},
        cpu={"model": r.get("cpu"), "sockets": _int(r.get("sockets")), "cores": _int(r.get("cores")),
             "threads": _int(r.get("threads"))},
        ramBytes=_int(r.get("mem")) or (_int(r.get("vis")) or 0) * 1024 or None, virtual=virtual,
        disks=[{"name": d["n"], "type": _win_disk_type(d.get("t"), virtual), "size": _int(d.get("s"))}
               for d in r.get("disks") or []],
        volumes=[{"name": v["n"], "label": v.get("l") or None, "fs": v.get("f"), "size": _int(v.get("s"))}
                 for v in r.get("vols") or []])
    try:
        dp = out.partition("SM_DISKPART")[2]
        info["raidUnread"] = win_raid.unread_reason(dp)       # inace bi izostanak RAID-a izgledao kao "sve u redu"
        win_raid.attach(info, win_raid.parse_diskpart(dp), r.get("sp") or [], phys)
    except Exception as e:          # RAID je dodatak -- ostali podaci se prikazuju i bez njega
        logger.warning(f"sysinfo: RAID nije procitan: {e!r}")
        info["raidUnread"] = "neocekivan izlaz diskpart-a"
    return info


async def _windows(srv: dict) -> dict:
    from app.services.conn_dispatch import execute_script
    r = await execute_script(srv, WIN_PS)
    if "SM_SYS:" not in (r.get("stdout") or ""):
        raise RuntimeError((r.get("stderr") or "").strip()[:300] or "Nepotpun odgovor servera")
    virtual = srv.get("os_type") != "hyperv" and (srv.get("virt_type") or "none") not in ("none", "unknown")
    return parse_windows(r["stdout"], virtual)


# ── Proxmox ───────────────────────────────────────────────────────────────────
def _dev_key(path: str) -> str:
    """'/dev/disk/by-id/scsi-35000…-part1' -> 'scsi-35000…', '/dev/sde1' -> 'sde'."""
    n = path.rsplit("/", 1)[-1]
    n = re.sub(r"-part\d+$", "", n)
    n = re.sub(r"^(sd[a-z]+|vd[a-z]+)\d+$", r"\1", n)
    return re.sub(r"^(nvme\d+n\d+)p\d+$", r"\1", n)


def _disk_index(disks: list) -> dict:
    """Sva imena pod kojima ZFS moze da vodi disk -> devpath. Ime koje ima vise diskova se izbacuje
    (jeftini SSD-ovi dele isti wwn, npr. 0x5000000000000000)."""
    idx, dup = {}, set()
    for d in disks:
        dev = _dev_key(d.get("devpath") or "")
        keys = {dev}
        if d.get("by_id_link"):
            keys.add(_dev_key(d["by_id_link"]))
        wwn = str(d.get("wwn") or "")
        if wwn.startswith("0x"):
            keys |= {f"wwn-{wwn}", f"scsi-3{wwn[2:]}"}
        for k in keys:
            if k in idx and idx[k] != dev:
                dup.add(k)
            idx[k] = dev
    return {k: v for k, v in idx.items() if k not in dup}


def _zfs_leaves(pool: dict) -> list[dict]:
    """Diskovi pool-a sa vdev-om prvog nivoa (mirror-0, raidz2-0, logs…; None = disk direktno u pool-u)."""
    out = []

    def walk(node, vdev):
        for c in node.get("children") or []:
            if c.get("children"):
                walk(c, vdev or (None if c.get("name") == pool.get("name") else c.get("name")))
            elif c.get("name") != pool.get("name"):
                out.append({"dev": c.get("name") or "?", "vdev": vdev, "state": c.get("state"),
                            "errors": [int(c.get(k) or 0) for k in ("read", "write", "cksum")]})
    walk(pool, None)
    return out


_ZFS_ROLES = {"logs": "log", "cache": "cache", "spares": "spare", "special": "special", "dedup": "dedup"}


def _zfs_level(leaves: list[dict]) -> str | None:
    """RAID nivo pool-a: jedan mirror = RAID1, vise njih = RAID10, raidzN = RAID-ZN, diskovi bez vdev-a = RAID0;
    None = jedan disk (bez RAID-a). Log, cache i rezervni diskovi se ne racunaju."""
    data = [x["vdev"] for x in leaves if x["vdev"] not in _ZFS_ROLES]
    groups, names = {v for v in data if v}, []
    kinds = sorted({re.sub(r"-\d+$", "", v) for v in groups})
    for k in kinds:
        if k == "mirror":
            names.append("RAID10" if sum(v.startswith("mirror") for v in groups) > 1 else "RAID1")
        elif k.startswith("raidz"):
            names.append(f"RAID-Z{k[5:] or 1}")
        elif k.startswith("draid"):
            names.append("dRAID" + k[5:].split(":")[0])
    if not names and len(data) > 1:
        names.append("RAID0")
    return " + ".join(names) or None


def _attach_zfs(disks: list, raw_disks: list, volumes: list, pools: list, cfg: list) -> list[dict]:
    """Upisuje pool/vdev/stanje diskovima i stanje pool-a storage-ima (menja liste u mestu)."""
    idx, by_name = _disk_index(raw_disks), {d["name"]: d for d in disks}
    state, out = {}, []
    ok = ("ONLINE", "AVAIL", "INUSE")
    for p in pools:
        leaves = _zfs_leaves(p)
        bad = any(any(x["errors"]) for x in leaves)
        down, scan = [x for x in leaves if x["state"] not in ok], p.get("scan") or ""
        level = "bad" if p.get("state") != "ONLINE" or down else "warn" if bad else "ok"
        state[p.get("name")] = {"state": p.get("state"), "note": p.get("status") if level != "ok" else None, "level": level}
        names, raid = [], _zfs_level(leaves)
        for x in leaves:
            d = by_name.get(idx.get(_dev_key(x["dev"])))
            if d is None:                # disk koji pool trazi, a host ga vise ne vidi
                d = {"name": _dev_key(x["dev"]), "type": None, "size": None}
                disks.append(d)
            d.update(pool=p.get("name"), vdev=x["vdev"], state=x["state"], errors=x["errors"],
                     raid=_ZFS_ROLES.get(x["vdev"], raid),
                     level="ok" if x["state"] in ok else "bad")
            if x in down:
                names.append(f"{d['name']} {x['state']}")
        out.append({"name": p.get("name"), "kind": "zfs", "state": p.get("state"), "level": level,
                    "layout": raid,
                    "busy": "resilver in progress" in scan, "detail": " · ".join(names)})
    roots = {c.get("storage"): (c.get("pool") or "").split("/")[0] for c in cfg if c.get("type") == "zfspool"}
    for v in volumes:
        st = state.get(roots.get(v["name"]))
        if st:
            v.update(pool=roots[v["name"]], **st)
    return out


async def _proxmox(srv: dict) -> dict:
    from app.services import proxmox as px
    async with px._client(srv) as client:
        node = await px._get_single_node(client)
        r = await client.get(f"/nodes/{node}/status")
        r.raise_for_status()
        s = r.json()["data"]

        async def extra(path):          # token bez prava na diskove/storage -- ostalo se ipak prikazuje
            try:
                x = await client.get(path if path.startswith("/") else f"/nodes/{node}/{path}")
                x.raise_for_status()
                return x.json().get("data") or []
            except Exception as e:
                logger.info(f"sysinfo {srv.get('name')}: {path}: {e}")
                return []
        disks, storages = await extra("disks/list"), await extra("storage")
        pools = []
        for p in await extra("disks/zfs"):
            d = await extra(f"disks/zfs/{quote(str(p.get('name')), safe='')}")
            if d:
                pools.append(d)
        cfg = await extra("/storage") if pools else []
    cpu = s.get("cpuinfo") or {}
    ver = (s.get("pveversion") or "").split("/")
    kernel = (s.get("current-kernel") or {}).get("release")
    if not kernel:
        m = re.match(r"Linux (\S+)", s.get("kversion") or "")
        kernel = m.group(1) if m else None
    # SAS diskove sa plocama Proxmox prijavljuje kao "unknown" (tip odredjuje po ATA podatku o obrtajima);
    # SSD prepoznaje i na SAS-u, pa je "unknown" = HDD
    kinds = {"ssd": "SSD", "hdd": "HDD", "nvme": "NVMe", "usb": "USB", "unknown": "HDD"}
    res = _result(
        os={"name": "Proxmox VE " + (ver[1] if len(ver) > 1 else ver[0]), "kernel": kernel,
            "arch": (s.get("current-kernel") or {}).get("machine")},
        cpu={"model": cpu.get("model"), "sockets": _int(cpu.get("sockets")), "cores": _int(cpu.get("cores")),
             "threads": _int(cpu.get("cpus"))},          # cores = zbir svih procesora
        ramBytes=_int((s.get("memory") or {}).get("total")),
        disks=[{"name": re.sub(r"^/dev/", "", d.get("devpath") or "?"), "size": _int(d.get("size")),
                "type": "NVMe" if "nvme" in (d.get("devpath") or "") else kinds.get(d.get("type"))} for d in disks],
        volumes=[{"name": v.get("storage"), "label": None, "fs": v.get("type"), "size": _int(v.get("total")),
                  "used": float(v.get("used") or 0),
                  "shared": bool(v.get("shared")) or v.get("type") in ("nfs", "cifs", "pbs", "cephfs", "rbd", "esxi")}
                 for v in sorted(storages, key=lambda x: x.get("storage") or "") if _int(v.get("total"))])
    res["pools"] = _attach_zfs(res["disks"], disks, res["volumes"], pools, cfg)
    return res


# ── ESXi ──────────────────────────────────────────────────────────────────────
def _esxi_info(host) -> dict:
    hw = host.summary.hardware
    prod = host.summary.config.product if host.summary.config else None
    disks, vols = [], []
    try:
        for lun in host.config.storageDevice.scsiLun or []:
            cap = getattr(lun, "capacity", None)         # samo HostScsiDisk ima kapacitet
            if cap and cap.block:
                disks.append({"name": f"Disk {len(disks) + 1}", "size": cap.block * cap.blockSize,
                              "type": "SSD" if getattr(lun, "ssd", None) else "HDD" if getattr(lun, "ssd", None) is False else None})
    except Exception as e:
        logger.info(f"sysinfo ESXi diskovi: {e}")
    try:
        for ds in host.datastore:
            if ds.summary.capacity:
                vols.append({"name": ds.summary.name, "label": None, "fs": ds.summary.type, "size": ds.summary.capacity})
    except Exception as e:
        logger.info(f"sysinfo ESXi datastore: {e}")
    return _result(
        os={"name": prod.fullName if prod else "VMware ESXi"},
        cpu={"model": hw.cpuModel, "sockets": hw.numCpuPkgs, "cores": hw.numCpuCores, "threads": hw.numCpuThreads},
        ramBytes=hw.memorySize, disks=disks, volumes=vols)


async def _esxi(srv: dict) -> dict:
    from app.services import esxi

    def run():
        from pyVim.connect import Disconnect
        si = esxi._connect(srv)
        try:
            return _esxi_info(esxi._get_single_host(si))
        finally:
            Disconnect(si)
    return await asyncio.get_running_loop().run_in_executor(None, run)


_BY_TYPE = {"linux": _linux, "windows": _windows, "hyperv": _windows, "proxmox": _proxmox, "esxi": _esxi}


# ── cuvanje i osvezavanje ─────────────────────────────────────────────────────
async def get(sid: str) -> dict:
    r = await fetchrow("SELECT info, collected_at, error FROM server_sysinfo WHERE server_id=$1", sid)
    return {"info": r["info"] if r else None, "collectedAt": r["collected_at"] if r else None,
            "error": r["error"] if r else None}


async def collect(srv: dict) -> dict:
    """Cita i cuva podatke; srv ima desifrovane tajne (kao u monitor._poll). Greska ide u "error"."""
    global _sem
    if _sem is None:
        _sem = asyncio.Semaphore(MAX_PARALLEL)
    sid = str(srv["id"])
    asked = time.time()
    async with _locks.setdefault(sid, asyncio.Lock()), _sem:
        if _collected.get(sid, 0) >= asked:          # neko je upravo procitao dok smo cekali
            return await get(sid)
        _tried[sid] = time.time()
        try:
            info = await asyncio.wait_for(_BY_TYPE[srv["os_type"]](srv), TIMEOUT_SEC)
            await execute("""INSERT INTO server_sysinfo (server_id, info, collected_at) VALUES ($1, $2::jsonb, NOW())
                             ON CONFLICT (server_id) DO UPDATE SET info=EXCLUDED.info, collected_at=NOW(), error=NULL""",
                          sid, info)
            _collected[sid] = time.time()
            _remember(srv, info)
            await _check_storage(srv, info)
        except Exception as e:
            err = ("Server nije odgovorio na vreme" if isinstance(e, asyncio.TimeoutError) else str(e) or type(e).__name__)[:300]
            logger.warning(f"sysinfo {srv.get('name')}: {err}")
            await execute("""INSERT INTO server_sysinfo (server_id, error)
                             SELECT id, $2 FROM servers WHERE id=$1
                             ON CONFLICT (server_id) DO UPDATE SET error=EXCLUDED.error""", sid, err)
    return await get(sid)


# ── upozorenja (SYSINFO_RAID_V1) ─────────────────────────────────────────────
def _remember(srv: dict, info: dict):
    sid = str(srv["id"])
    _info[sid] = info
    _every[sid] = POOL_SEC if info.get("pools") or srv["os_type"] == "proxmox" else REFRESH_SEC


async def _load(srv: dict):
    """Jednom po serveru posle starta aplikacije: poslednji podaci iz baze."""
    sid = str(srv["id"])
    if sid in _collected:
        return
    r = await fetchrow("SELECT info, collected_at FROM server_sysinfo WHERE server_id=$1", sid)
    info, at = (r["info"], r["collected_at"]) if r else (None, None)
    if info and info.get("v") == INFO_V and at:
        _remember(srv, info)
        _collected.setdefault(sid, at.astimezone(timezone.utc).timestamp())
    else:
        _collected.setdefault(sid, 0)


def evaluate(srv: dict, info: dict) -> tuple[list[str], list[str]]:
    """-> (problemi pool-a/RAID-a, ostala upozorenja). Tekstovi se prevode preko status_messages.json."""
    from app.config import get_settings
    problems, warns, sid = [], [], str(srv["id"])
    label = {"zfs": lambda p: f"pool {p['name']}",
             "dynamic": lambda p: f"volumen {p['name']} [{p['layout']}]",
             "spaces": lambda p: f"Storage Spaces {p['name']} [{p['layout'] or 'Simple'}]"}
    for p in info.get("pools") or []:
        txt = f"{label[p['kind']](p)}: {p['state']}" + (f" ({p['detail']})" if p.get("detail") else "")
        if p["level"] == "bad":
            problems.append(txt)
        elif p.get("busy") or (p["level"] == "warn" and p["kind"] != "zfs"):
            warns.append(txt)
    for d in info.get("disks") or []:
        where = f"{d['name']} ({d['pool']})" if d.get("pool") else d["name"]
        if any(d.get("errors") or []):
            warns.append(f"disk {where}: greške R/W/C {'/'.join(str(x) for x in d['errors'])}")
        elif d.get("state") in ("Warning", "Unhealthy"):
            warns.append(f"disk {where}: {d['state']}")
    thr = srv.get("warn_disk_pct")
    thr = get_settings().server_warn_disk_pct if thr is None else int(thr)
    full = set()
    for v in info.get("volumes") or []:
        if thr > 0 and v.get("used") is not None and v.get("size") and not v.get("shared"):
            pct = v["used"] / v["size"] * 100
            if pct >= thr or (v["name"] in _full.get(sid, ()) and pct >= thr - USAGE_HYST):
                full.add(v["name"])
                warns.append(f"storage {v['name']}: popunjen {pct:.0f}% (prag {thr}%)")
    _full[sid] = full
    return problems, warns


async def storage_state(srv: dict) -> tuple[list[str], list[str]]:
    """Za monitor._poll: problemi i upozorenja iz poslednjeg citanja. Nikad ne baca izuzetak."""
    try:
        await _load(srv)
        info = _info.get(str(srv["id"]))
        return evaluate(srv, info) if info else ([], [])
    except Exception as e:
        logger.warning(f"sysinfo {srv.get('name')}: {e!r}")
        return [], []


async def _check_storage(srv: dict, info: dict):
    """Nov problem -> jedan hitan mejl; svi otklonjeni -> jedan mejl. Dok se RAID obnavlja, problem traje."""
    from app.services.audit import log_event
    from app.services.notify import notify_server_pool
    problems, _ = evaluate(srv, info)
    r = await fetchrow("SELECT alarm_keys FROM server_sysinfo WHERE server_id=$1", srv["id"])
    prev = (r["alarm_keys"] if r else None) or []
    if not problems and prev and any(p.get("busy") for p in info.get("pools") or []):
        return
    new = [x for x in problems if x not in prev]
    if problems != prev:
        await execute("UPDATE server_sysinfo SET alarm_keys=$2::jsonb WHERE server_id=$1", srv["id"], problems)
    if not new and not (prev and not problems):
        return
    txt = "; ".join(new) if new else "Pool-ovi i RAID ponovo ispravni"
    await log_event("server.pool_problem" if new else "server.pool_ok", tenant_id=str(srv["tenant_id"]),
                    resource_type="server", resource_id=str(srv["id"]), success=not new,
                    error_message=txt[:300] if new else None,
                    details={"name": srv["name"], "reason": txt, **({"eventText": txt} if new else {})})
    await notify_server_pool(srv, bool(new), txt)


async def maybe_refresh(srv: dict, uptime_sec):
    """Iz monitor._poll posle uspesnog merenja: pokrece citanje u pozadini kad je vreme."""
    try:
        sid, now = str(srv["id"]), time.time()
        if srv["os_type"] not in _BY_TYPE:
            return
        await _load(srv)
        every = _every.get(sid, REFRESH_SEC)
        if now - _tried.get(sid, 0) < min(RETRY_SEC, every):
            return
        last = _collected[sid]
        rebooted = bool(uptime_sec) and now - uptime_sec > last
        if rebooted or now - last > every:
            _tried[sid] = now
            create_bg_task(collect(dict(srv)))
    except Exception as e:
        logger.warning(f"sysinfo {srv.get('name')}: {e}")
