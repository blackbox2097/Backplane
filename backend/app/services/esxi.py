# app/services/esxi.py -- ESXi/vCenter konektor preko pyVmomi (VMware SOAP/VIM API).
#
# pyVmomi-ov SmartConnect() je transportno identican bez obzira da li se
# konektujes direktno na standalone ESXi host ili na vCenter Server -- isti
# kod radi za oba slucaja. Jedina razlika: vCenter moze da upravlja VISE
# hostova odjednom, sto kvari pretpostavku "jedan server unos = jedan host".
#
# Zato: ako endpoint vrati TACNO JEDAN host (standalone ESXi, ili vCenter
# koji upravlja samo jednim hostom) -- radi normalno. Ako vrati VISE hostova
# (vCenter sa flotom), baca jasnu gresku umesto da nagadja koji host
# prikazati -- ista filozofija kao Proxmox multi-node zastita.
#
# NAPOMENA: multi-host (cluster) podrska namerno nije implementirana u ovoj
# verziji -- vidi gornji komentar.

import asyncio
import time
import logging

from app.services import trust

logger = logging.getLogger(__name__)


class EsxiConnectionError(Exception):
    """Konekcija/autentikacija ka ESXi/vCenter-u nije uspela."""
    pass


def _ssl_context(server: dict):
    if server.get("hv_verify_tls", True):
        return None
    return trust.tls_context(server, "api")   # SERVER_TRUST_V1


def _connect(server: dict):
    """Vraca ServiceInstance (si). Pozivalac je odgovoran za Disconnect(si)."""
    from pyVim.connect import SmartConnect

    host = server.get("hv_api_host")
    user = server.get("hv_auth_id")
    pwd  = server.get("_hv_secret")
    if not host or not user or not pwd:
        raise EsxiConnectionError("Nedostaju ESXi/vCenter kredencijali (host/korisnik/lozinka)")

    port = server.get("hv_api_port") or 443
    ctx = _ssl_context(server)
    try:
        si = SmartConnect(
            host=host, port=port, user=user, pwd=pwd,
            sslContext=ctx,
            connectionPoolTimeout=15,
        )
    except Exception as e:
        raise EsxiConnectionError(trust.CHANGED if ctx and ctx.refused else str(e)) from e
    return si


def _get_single_host(si):
    """Vraca jedini HostSystem, ili baca gresku ako ih ima 0 ili vise od 1."""
    from pyVmomi import vim
    content = si.RetrieveContent()
    view = content.viewManager.CreateContainerView(content.rootFolder, [vim.HostSystem], True)
    hosts = list(view.view)
    view.Destroy()

    if not hosts:
        raise EsxiConnectionError("Nijedan ESXi host nije pronadjen preko API-ja")
    if len(hosts) > 1:
        raise EsxiConnectionError(
            f"Endpoint upravlja sa {len(hosts)} hostova (vCenter cluster) -- "
            "multi-host podrska jos nije implementirana, ocekuje se single-host."
        )
    return hosts[0]


async def get_metrics(server: dict) -> dict:
    """Host-nivo metrike. Vraca isti oblik kao ssh.py/proxmox.py get_metrics."""
    start = time.time()

    def _run():
        from pyVim.connect import Disconnect
        si = _connect(server)
        try:
            host = _get_single_host(si)
            summary = host.summary
            hw = summary.hardware
            qs = summary.quickStats

            cpu_mhz_total = (hw.cpuMhz or 0) * (hw.numCpuCores or 0)
            cpu_used_mhz  = qs.overallCpuUsage or 0
            cpu_percent   = round((cpu_used_mhz / cpu_mhz_total) * 100) if cpu_mhz_total else 0

            mem_total_mb = round((hw.memorySize or 0) / (1024 * 1024))
            mem_used_mb  = qs.overallMemoryUsage or 0
            ram_percent  = round((mem_used_mb / mem_total_mb) * 100) if mem_total_mb else 0

            product = summary.config.product if summary.config else None
            os_name = product.fullName if product else "VMware ESXi"

            disks = []
            total_disk_gb = None
            try:
                for ds in host.datastore:
                    cap = ds.summary.capacity
                    free = ds.summary.freeSpace
                    if cap:
                        pct = round(((cap - free) / cap) * 100)
                        disks.append({"name": ds.summary.name, "percent": min(100, max(0, pct))})
                if disks:
                    total_disk_gb = round(
                        sum(ds.summary.capacity for ds in host.datastore) / (1024 ** 3)
                    )
            except Exception:
                pass
            disk_percent = max((d["percent"] for d in disks), default=0)

            return {
                "cpuPercent": min(100, max(0, cpu_percent)),
                "ramPercent": min(100, max(0, ram_percent)),
                "diskPercent": disk_percent,
                "disks": disks,
                "uptimeSeconds": int(qs.uptime or 0),
                "loadAvg1m": None, "loadAvg5m": None, "loadAvg15m": None,
                "netRxBytes": 0,
                "netTxBytes": 0,
                "processCount": None,
                "osName": os_name,
                "totalCpuCores": hw.numCpuCores,
                "totalRamMb": mem_total_mb,
                "totalDiskGb": total_disk_gb,
            }
        finally:
            Disconnect(si)

    try:
        return await asyncio.get_event_loop().run_in_executor(None, _run)
    except EsxiConnectionError:
        raise
    except Exception as e:
        raise EsxiConnectionError(str(e)) from e


async def list_vms(server: dict) -> list[dict]:
    """Lista VM-ova na (jedinom) hostu. IP adresa dostupna samo ako VMware Tools
    radi u gostu -- isto ogranicenje kao kod Proxmox QEMU Guest Agent-a."""

    def _run():
        from pyVim.connect import Disconnect
        from pyVmomi import vim
        si = _connect(server)
        try:
            _get_single_host(si)  # samo da potvrdi single-host, ne koristimo direktno

            content = si.RetrieveContent()
            view = content.viewManager.CreateContainerView(content.rootFolder, [vim.VirtualMachine], True)
            vms_raw = list(view.view)
            view.Destroy()

            power_map = {"poweredOn": "running", "poweredOff": "stopped", "suspended": "paused"}
            vms = []
            for vm in vms_raw:
                try:
                    summary = vm.summary
                    cfg = summary.config
                    runtime = summary.runtime
                    guest = summary.guest
                    disk_gb = None
                    disk_sizes_gb = None
                    try:
                        disk_sizes_kb = [
                            d.capacityInKB for d in vm.config.hardware.device
                            if isinstance(d, vim.vm.device.VirtualDisk)
                        ]
                        if disk_sizes_kb:
                            disk_sizes_gb = [round(kb / (1024 ** 2)) for kb in disk_sizes_kb]
                            disk_gb = sum(disk_sizes_gb)
                    except Exception:
                        disk_gb = None
                        disk_sizes_gb = None
                    vms.append({
                        "vmIdOnHost": str(cfg.instanceUuid or cfg.uuid or vm._moId),
                        "name": cfg.name,
                        "powerState": power_map.get(str(runtime.powerState), "unknown"),
                        "cpuCores": cfg.numCpu,
                        "ramMb": cfg.memorySizeMB,
                        "diskGb": disk_gb,
                        "diskSizesGb": disk_sizes_gb,
                        "guestOs": cfg.guestFullName,
                        "ipAddress": guest.ipAddress if guest else None,
                    })
                except Exception:
                    continue
            return vms
        finally:
            Disconnect(si)

    try:
        return await asyncio.get_event_loop().run_in_executor(None, _run)
    except EsxiConnectionError:
        raise
    except Exception as e:
        raise EsxiConnectionError(str(e)) from e


async def test_connection(server: dict) -> dict:
    """Test konekcije -- isti oblik odgovora kao ssh.py/proxmox.py test_connection."""
    start = time.time()

    def _run():
        from pyVim.connect import Disconnect
        si = _connect(server)
        try:
            host = _get_single_host(si)
            return host.name
        finally:
            Disconnect(si)

    try:
        hostname = await asyncio.get_event_loop().run_in_executor(None, _run)
        return {"ok": True, "hostname": hostname, "durationMs": int((time.time() - start) * 1000)}
    except Exception as e:
        return {"ok": False, "error": str(e), "durationMs": int((time.time() - start) * 1000)}


# ── AUTO_POWER_V1 (15.12.2026): restart/gasenje hosta preko API-ja (automatizacija, faza 3b) ──
# Isti oblik funkcija kao u proxmox.py; redosled (prvo VM-ovi, pa host) vodi automation_power.py.
# Id gosta = moId. VM bez VMware Tools-a ne moze uredno da se ugasi -- "blocked", ne ubija se.
_PRIV_HOST = "Host.Config.Maintenance"
_PRIV_OFF = "VirtualMachine.Interact.PowerOff"
_PRIV_ON = "VirtualMachine.Interact.PowerOn"


def _fault(e: Exception) -> str:
    """pyVmomi izuzeci kao tekst nose ceo objekat -- dovoljna je kratka poruka."""
    if type(e).__name__.endswith("RestrictedVersion"):
        return "ESXi licenca ne dozvoljava upravljanje preko API-ja (besplatna verzija je samo za čitanje)"
    return (getattr(e, "msg", None) or str(e) or type(e).__name__).strip()[:200]


async def _with_host(server: dict, fn):
    def _run():
        from pyVim.connect import Disconnect
        si = _connect(server)
        try:
            return fn(si, _get_single_host(si))
        finally:
            try:
                Disconnect(si)
            except Exception:
                pass    # host se upravo gasi
    try:
        return await asyncio.get_running_loop().run_in_executor(None, _run)
    except EsxiConnectionError:
        raise
    except Exception as e:
        raise EsxiConnectionError(_fault(e)) from e


def _missing_privs(si, host, on) -> set[str]:
    """ESXI_PRIV_V1: HasPrivilegeOnEntity postoji samo na vCenter-u -- sam ESXi vraca NotSupported
    ("The operation is not supported on the object"), pa se tu prava citaju iz uloge naloga.
    Uloga koja ne moze da se procita ne blokira korak: host svejedno sam odbija bez prava."""
    content = si.RetrieveContent()
    am = content.authorizationManager
    if content.about.apiType == "VirtualCenter":
        key = content.sessionManager.currentSession.key

        def lacks(obj, privs):
            return {p for p, ok in zip(privs, am.HasPrivilegeOnEntity(obj, key, privs)) if not ok}
    else:
        try:
            roles = {r.roleId: set(r.privilege or []) for r in am.roleList or []}
        except Exception as e:
            logger.warning(f"ESXi uloge nisu procitane, prava se ne proveravaju: {_fault(e)}")
            return set()

        def lacks(obj, privs):
            mine = [roles[i] for i in obj.effectiveRole or [] if i in roles]
            return set(privs) - set().union(*mine) if mine else set()
    missing = lacks(host, [_PRIV_HOST])
    for vm in on:
        missing |= lacks(vm, [_PRIV_OFF, _PRIV_ON])
    return missing


def _is_on(vm) -> bool:
    return str(vm.runtime.powerState) == "poweredOn"


async def power_info(server: dict) -> dict:
    def fn(si, host):
        from pyVmomi import vim
        on = [vm for vm in host.vm if _is_on(vm)]
        missing = _missing_privs(si, host, on)
        if missing:
            raise EsxiConnectionError(f"ESXi nalog nema pravo: {' + '.join(sorted(missing))}")
        auto = set()
        try:
            cfg = host.configManager.autoStartManager.config
            if cfg.defaults and cfg.defaults.enabled:
                auto = {p.key._moId for p in cfg.powerInfo or [] if str(p.startAction).lower() == "poweron"}
        except Exception:
            pass
        guests = []
        for vm in on:
            tools = str(vm.guest.toolsRunningStatus) if vm.guest else ""
            guests.append({
                "id": vm._moId, "name": vm.name, "running": True, "autostart": vm._moId in auto,
                "blocked": None if tools == "guestToolsRunning" else f"VMware Tools: {tools or 'n/a'}",
                "macs": [d.macAddress.lower() for d in vm.config.hardware.device
                         if isinstance(d, vim.vm.device.VirtualEthernetCard) and d.macAddress]})
        return {"guests": guests, "boot": host.runtime.bootTime.timestamp()}
    return await _with_host(server, fn)


async def running_guests(server: dict) -> dict[str, str]:
    return await _with_host(server, lambda si, host: {vm._moId: vm.name for vm in host.vm if _is_on(vm)})


async def _guest_cmd(server: dict, ids: list[str], call) -> dict[str, str]:
    def fn(si, host):
        errs = {}
        for vm in host.vm:
            if vm._moId in ids:
                try:
                    call(vm)
                except Exception as e:
                    errs[vm._moId] = _fault(e)
        return errs
    return await _with_host(server, fn)


async def guest_shutdown(server: dict, ids: list[str], timeout_sec: int) -> dict[str, str]:
    return await _guest_cmd(server, ids, lambda vm: vm.ShutdownGuest())


async def guest_start(server: dict, ids: list[str]) -> dict[str, str]:
    from pyVim.task import WaitForTask

    def start(vm):
        if not _is_on(vm):
            WaitForTask(vm.PowerOnVM_Task())
    return await _guest_cmd(server, ids, start)


async def host_power(server: dict, restart: bool):
    """force=True znaci "bez maintenance mode-a" i ugasio bi ukljucene VM-ove na silu -- zato se
    neposredno pre komande, u istoj sesiji, jos jednom proverava da nijedan ne radi."""
    def fn(si, host):
        on = [vm.name for vm in host.vm if _is_on(vm)]
        if on:
            raise EsxiConnectionError(f"VM-ovi još rade: {', '.join(on)}")
        task = (host.RebootHost_Task if restart else host.ShutdownHost_Task)(force=True)
        # odbijena komanda se vidi tek u tasku; prekid veze ovde znaci da se host vec gasi
        for _ in range(10):
            try:
                info = task.info
                state, err = str(info.state), info.error
            except Exception:
                return
            if state == "error":
                raise EsxiConnectionError(_fault(err) if err else "Host je odbio komandu")
            if state == "success":
                return
            time.sleep(1)
    await _with_host(server, fn)


async def boot_time(server: dict) -> float:
    return await _with_host(server, lambda si, host: host.runtime.bootTime.timestamp())
