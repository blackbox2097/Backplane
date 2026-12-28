# app/services/proxmox.py -- Proxmox VE konektor preko REST API-ja (api2/json).
#
# Autentikacija: API Token (preporuceno od strane Proxmox-a umesto lozinke).
# Token format u Proxmox UI-ju: Datacenter -> Permissions -> API Tokens.
#   hv_auth_id     = "user@realm!tokenname" (npr. "root@pam!backplane")
#   hv_secret_enc  = enkriptovan token secret (isti crypto.py mehanizam kao
#                    ostale lozinke)
#
# NAPOMENA o klasterima: ova prva verzija pretpostavlja single-node Proxmox
# (uzima prvi node iz /nodes odgovora). Ako API vrati vise od jednog node-a,
# bacamo jasnu gresku umesto da tiho pogresno izaberemo -- multi-node/cluster
# podrska je namerno ostavljena za kasnije.

import logging
import httpx

from app.services import trust

logger = logging.getLogger(__name__)


class ProxmoxConnectionError(Exception):
    """Konekcija/autentikacija ka Proxmox API-ju nije uspela."""
    pass


def _client(server: dict) -> httpx.AsyncClient:
    auth_id = server.get("hv_auth_id")
    secret = server.get("_hv_secret")  # vec dekriptovano od strane pozivaoca (isti obrazac kao _ssh_password)
    host = server.get("hv_api_host")
    if not auth_id or not secret or not host:
        raise ProxmoxConnectionError("Nedostaju Proxmox API kredencijali (host/auth_id/secret)")

    port = server.get("hv_api_port") or 8006
    base_url = f"https://{host}:{port}/api2/json"

    return httpx.AsyncClient(
        base_url=base_url,
        headers={"Authorization": f"PVEAPIToken={auth_id}={secret}"},
        verify=True if server.get("hv_verify_tls", True) else trust.tls_context(server, "api"),   # SERVER_TRUST_V1
        timeout=15.0,
    )


async def _get_single_node(client: httpx.AsyncClient) -> str:
    r = await client.get("/nodes")
    r.raise_for_status()
    nodes = r.json().get("data", [])
    if not nodes:
        raise ProxmoxConnectionError("Proxmox API nije vratio nijedan node")
    if len(nodes) > 1:
        raise ProxmoxConnectionError(
            f"Proxmox API vraca {len(nodes)} node-ova (cluster) -- "
            "multi-node podrska jos nije implementirana, ocekuje se single-node."
        )
    return nodes[0]["node"]


async def get_metrics(server: dict) -> dict:
    """Host-nivo metrike Proxmox node-a. Vraca isti oblik kao ssh.py/winrm.py
    get_metrics -- uklapa se u postojeci monitor.py poll ciklus bez izmena."""
    try:
        async with _client(server) as client:
            node = await _get_single_node(client)

            r = await client.get(f"/nodes/{node}/status")
            r.raise_for_status()
            s = r.json()["data"]

            cpu_percent = round((s.get("cpu") or 0) * 100)
            mem = s.get("memory", {})
            mem_total = mem.get("total") or 0
            mem_used = mem.get("used") or 0
            ram_percent = round((mem_used / mem_total) * 100) if mem_total else 0

            rootfs = s.get("rootfs", {})
            disk_total = rootfs.get("total") or 0
            disk_used = rootfs.get("used") or 0
            disk_percent = round((disk_used / disk_total) * 100) if disk_total else 0

            loadavg = s.get("loadavg") or []
            cpuinfo = s.get("cpuinfo", {})

            return {
                "cpuPercent": min(100, cpu_percent),
                "ramPercent": min(100, ram_percent),
                "diskPercent": min(100, disk_percent),
                "disks": [],
                "uptimeSeconds": int(s.get("uptime") or 0),
                "loadAvg1m": float(loadavg[0]) if len(loadavg) > 0 else None,
                "loadAvg5m": float(loadavg[1]) if len(loadavg) > 1 else None,
                "loadAvg15m": float(loadavg[2]) if len(loadavg) > 2 else None,
                "netRxBytes": 0,
                "netTxBytes": 0,
                "processCount": None,
                "osName": f"Proxmox VE {s.get('pveversion', '')}".strip(),
                # dodatna polja za total_cpu_cores/total_ram_mb/total_disk_gb
                # kolone na servers tabeli -- monitor.py hook ih cita ako postoje
                "totalCpuCores": cpuinfo.get("cpus"),
                "totalRamMb": round(mem_total / (1024 * 1024)) if mem_total else None,
                "totalDiskGb": round(disk_total / (1024 ** 3)) if disk_total else None,
            }
    except httpx.HTTPStatusError as e:
        raise ProxmoxConnectionError(f"Proxmox API HTTP greska: {e.response.status_code}") from e
    except httpx.RequestError as e:
        raise ProxmoxConnectionError(f"Proxmox API konekcija neuspesna: {e}") from e


_QEMU_OSTYPE_LABELS = {
    "l26": "Linux", "l24": "Linux (starije jezgro)",
    "win11": "Windows 11", "win10": "Windows 10", "win8": "Windows 8",
    "win7": "Windows 7", "w2k8": "Windows Server 2008", "w2k3": "Windows Server 2003",
    "w2k": "Windows 2000", "wxp": "Windows XP", "wvista": "Windows Vista",
    "solaris": "Solaris", "other": "Nepoznato",
}
_LXC_OSTYPE_LABELS = {
    "ubuntu": "Ubuntu", "debian": "Debian", "alpine": "Alpine",
    "centos": "CentOS", "fedora": "Fedora", "opensuse": "openSUSE",
    "archlinux": "Arch Linux", "gentoo": "Gentoo", "unmanaged": "Nepoznato",
}


async def _get_ostype(client, node: str, kind: str, vmid) -> str | None:
    """Dodatni poziv po VM-u za citanje ostype iz config-a (namerno prihvacen
    trosak -- isti kompromis kao sto je ranije odbijen disk_sizes_gb za
    Proxmox, ali OS tip je vredniji podatak operateru)."""
    try:
        r = await client.get(f"/nodes/{node}/{kind}/{vmid}/config")
        r.raise_for_status()
        return r.json().get("data", {}).get("ostype")
    except Exception:
        return None


async def list_vms(server: dict) -> list[dict]:
    """Lista VM-ova (qemu) i kontejnera (lxc) na Proxmox node-u.
    Vraca listu dict-ova spremnih za upis u virtual_machines tabelu."""
    try:
        async with _client(server) as client:
            node = await _get_single_node(client)
            vms: list[dict] = []

            r = await client.get(f"/nodes/{node}/qemu")
            r.raise_for_status()
            for vm in r.json().get("data", []):
                ostype = await _get_ostype(client, node, "qemu", vm["vmid"])
                vms.append({
                    "vmIdOnHost": str(vm["vmid"]),
                    "name": vm.get("name") or f"vm-{vm['vmid']}",
                    "powerState": vm.get("status", "unknown"),
                    "cpuCores": vm.get("cpus"),
                    "ramMb": round(vm["maxmem"] / (1024 * 1024)) if vm.get("maxmem") else None,
                    "diskGb": round(vm["maxdisk"] / (1024 ** 3)) if vm.get("maxdisk") else None,
                    "guestOs": _QEMU_OSTYPE_LABELS.get(ostype, ostype),
                    "ipAddress": None,
                    "vmType": "vm",
                })

            r = await client.get(f"/nodes/{node}/lxc")
            r.raise_for_status()
            for ct in r.json().get("data", []):
                ostype = await _get_ostype(client, node, "lxc", ct["vmid"])
                vms.append({
                    "vmIdOnHost": str(ct["vmid"]),
                    "name": ct.get("name") or f"ct-{ct['vmid']}",
                    "powerState": ct.get("status", "unknown"),
                    "cpuCores": ct.get("cpus"),
                    "ramMb": round(ct["maxmem"] / (1024 * 1024)) if ct.get("maxmem") else None,
                    "diskGb": round(ct["maxdisk"] / (1024 ** 3)) if ct.get("maxdisk") else None,
                    "guestOs": _LXC_OSTYPE_LABELS.get(ostype, ostype.capitalize() if ostype else None),
                    "ipAddress": None,
                    "vmType": "container",
                })

            return vms
    except httpx.HTTPStatusError as e:
        raise ProxmoxConnectionError(f"Proxmox API HTTP greska: {e.response.status_code}") from e
    except httpx.RequestError as e:
        raise ProxmoxConnectionError(f"Proxmox API konekcija neuspesna: {e}") from e


async def test_connection(server: dict) -> dict:
    """Test konekcije -- isti oblik odgovora kao ssh.py/winrm.py test_connection."""
    import time
    start = time.time()
    try:
        async with _client(server) as client:
            node = await _get_single_node(client)
        return {"ok": True, "hostname": node, "durationMs": int((time.time() - start) * 1000)}
    except Exception as e:
        return {"ok": False, "error": str(e), "durationMs": int((time.time() - start) * 1000)}


# ── AUTO_POWER_V1 (15.12.2026): restart/gasenje hosta preko API-ja (automatizacija, faza 3b) ──
# VM-ovi se gase uredno (shutdown, forceStop=0) PRE komande za host -- automation_power.py vodi
# redosled; ovde su samo API pozivi. Token mora imati VM.PowerMgmt i Sys.PowerMgmt.
# Isti oblik funkcija kao u esxi.py: power_info, guest_shutdown, running_guests, guest_start,
# host_power, boot_time. Id gosta: "qemu/101" ili "lxc/102".
import re as _re
import time as _time


async def _api(client, method: str, path: str, **kw):
    try:
        r = await client.request(method, path, **kw)
    except httpx.RequestError as e:
        raise ProxmoxConnectionError(f"Proxmox API konekcija neuspesna: {e}") from e
    if r.status_code >= 400:
        raise ProxmoxConnectionError(f"Proxmox API greška {r.status_code}: {(r.reason_phrase or '').strip()[:200]}")
    return r.json().get("data")


async def _guests(client, node: str) -> list[dict]:
    out = []
    for kind in ("qemu", "lxc"):
        for g in await _api(client, "GET", f"/nodes/{node}/{kind}") or []:
            out.append({"id": f"{kind}/{g['vmid']}", "name": g.get("name") or f"{kind}-{g['vmid']}",
                        "running": g.get("status") == "running"})
    return out


async def power_info(server: dict) -> dict:
    """Ukljuceni gosti (MAC adrese, autostart) i vreme podizanja hosta. Pre bilo kakvog gasenja
    proverava prava tokena, da VM-ovi ne ostanu ugaseni a host odbije komandu."""
    async with _client(server) as client:
        node = await _get_single_node(client)
        guests = [g for g in await _guests(client, node) if g["running"]]
        need = [(f"/nodes/{node}", "Sys.PowerMgmt")] + [(f"/vms/{g['id'].split('/')[1]}", "VM.PowerMgmt") for g in guests]
        missing = set()
        for path, priv in need:
            have = (await _api(client, "GET", "/access/permissions", params={"path": path}) or {}).get(path) or {}
            if priv not in have:
                missing.add(priv)
        if missing:
            raise ProxmoxConnectionError(f"Proxmox API token nema pravo: {' + '.join(sorted(missing))}")
        for g in guests:
            cfg = await _api(client, "GET", f"/nodes/{node}/{g['id']}/config") or {}
            g["autostart"] = str(cfg.get("onboot") or "0") == "1"
            g["blocked"] = None
            g["macs"] = [m.lower() for k, v in cfg.items() if _re.fullmatch(r"net\d+", k)
                         for m in _re.findall(r"(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}", str(v))]
        st = await _api(client, "GET", f"/nodes/{node}/status")
        return {"guests": guests, "boot": _time.time() - int(st.get("uptime") or 0)}


async def running_guests(server: dict) -> dict[str, str]:
    async with _client(server) as client:
        node = await _get_single_node(client)
        return {g["id"]: g["name"] for g in await _guests(client, node) if g["running"]}


async def _guest_cmd(server: dict, ids: list[str], cmd: str, data: dict | None = None) -> dict[str, str]:
    errs = {}
    async with _client(server) as client:
        node = await _get_single_node(client)
        for gid in ids:
            try:
                await _api(client, "POST", f"/nodes/{node}/{gid}/status/{cmd}", data=data or {})
            except ProxmoxConnectionError as e:
                errs[gid] = str(e)
    return errs


async def guest_shutdown(server: dict, ids: list[str], timeout_sec: int) -> dict[str, str]:
    """Uredno gasenje (ACPI/guest agent); forceStop=0 -- VM se ne ubija ni kad istekne rok."""
    return await _guest_cmd(server, ids, "shutdown", {"timeout": timeout_sec, "forceStop": 0})


async def guest_start(server: dict, ids: list[str]) -> dict[str, str]:
    return await _guest_cmd(server, ids, "start")


async def host_power(server: dict, restart: bool):
    async with _client(server) as client:
        node = await _get_single_node(client)
        await _api(client, "POST", f"/nodes/{node}/status", data={"command": "reboot" if restart else "shutdown"})


async def boot_time(server: dict) -> float:
    async with _client(server) as client:
        node = await _get_single_node(client)
        st = await _api(client, "GET", f"/nodes/{node}/status")
        return _time.time() - int(st.get("uptime") or 0)
