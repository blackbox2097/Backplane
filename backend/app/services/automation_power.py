# app/services/automation_power.py -- AUTO_POWER_V1 (15.12.2026), faza 3b automatizacije
# Koraci pravila nad serverom (ugovor: services/events.py, register_action):
#   server_restart  -- restart; uspeh = server se vratio sa drugim boot ID-om / vremenom podizanja
#   server_shutdown -- uredno gasenje; uspeh = server je prestao da odgovara (port i ping)
#   docker_restart  -- docker restart kontejnera iz dogadjaja ili izabranih; uspeh = kontejner radi
#   patch_check     -- provera azuriranja, isto sto i dugme "Proveri" na stranici Patching
# restart i gasenje su destructive: pravilo cuva samo superadmin, neuspeh uvek ide mejlom.
#
# HIPERVIZORI: Proxmox i ESXi preko API-ja -- prvo se uredno gase svi VM-ovi, pa host. VM koji se ne
# ugasi u roku (vmTimeoutMin, podrazumevano 5) -> host OSTAJE UPALJEN i korak je neuspesan; nista se
# ne ubija na silu. Kod restarta se VM-ovi koji su radili, a nemaju autostart, ponovo ukljucuju (i
# kad restart otpadne zbog VM-a koji se nije ugasio). Hyper-V: VM-ove sprema sam host po njihovom
# "Automatic Stop Action" (Save/ShutDown); VM sa TurnOff zaustavlja korak.
#
# ZASTITE:
#   - Server Manager ne gasi i ne restartuje masinu na kojoj radi, ni hipervizor na kome je njegov VM
#     (lokalne IP i MAC adrese) -- inace bi prekinuo sopstveni posao na pola.
#   - jedan posao po serveru: ceka patching i skripte na serveru i na povezanim VM serverima
#     (conditions.maxWaitMinutes), a druga pravila cekaju ovaj (active() -> event_catalog.server_busy).
#   - ocekivan pad: restart utisava alarme i pravila kao patching (patch_mute_until); gasenje ne okida
#     pravila (quiet(), monitor.py), ali mejl o offline serveru stize.
import asyncio
import glob
import logging
import re
import socket
import time

import asyncpg

from app.database import fetch, fetchrow, execute
from app.services.crypto import decrypt
from app.services.events import register_action, step_targets, DEFAULT_MAX_WAIT_MIN
from app.version import APP_NAME

logger = logging.getLogger(__name__)

HV_API = ("proxmox", "esxi")
WIN = ("windows", "hyperv")
VM_TIMEOUT_MIN = 5
POLL_SEC = 10
GUEST_POLL_SEC = 5
AUTOSTART_GRACE_SEC = 60            # posle restarta hosta: koliko se ceka pre paljenja VM-ova bez autostarta
BACK_TIMEOUT_SEC = {"linux": 15 * 60, "windows": 45 * 60, "hypervisor": 30 * 60}
DOWN_TIMEOUT_SEC = {"linux": 10 * 60, "windows": 30 * 60, "hypervisor": 15 * 60}
QUIET_AFTER_SEC = 30 * 60
BUSY_POLL_SEC = 15
CONTAINER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,200}$")

OFF_LINUX = ('setsid sh -c "sleep 2; systemctl poweroff || /sbin/shutdown -h now" >/dev/null 2>&1 < /dev/null & '
             'echo SM_ACCEPTED')
BOOT_LINUX = ('setsid sh -c "sleep 2; systemctl reboot || /sbin/reboot" >/dev/null 2>&1 < /dev/null & '
              'echo SM_ACCEPTED')
PS_POWER = ("shutdown.exe {flag} /t 10 /f /d p:0:0 /c '" + APP_NAME + ": automatizacija'\n"
            "if ($LASTEXITCODE -eq 0) {{ Write-Output 'SM_ACCEPTED' }} else {{ Write-Output \"shutdown exit $LASTEXITCODE\" }}")
PS_HYPERV = ("$ErrorActionPreference = 'Stop'\n"
             "Get-VM | Where-Object { $_.State -eq 'Running' } | ForEach-Object {\n"
             "  if ($_.AutomaticStopAction -eq 'TurnOff') { Write-Output ('SM_TURNOFF:' + $_.Name) }\n"
             "  $_ | Get-VMNetworkAdapter | ForEach-Object { Write-Output ('SM_MAC:' + $_.MacAddress) }\n"
             "}\nWrite-Output 'SM_DONE'")

_active: dict[str, str] = {}        # server_id -> "restart" | "shutdown" (posao automatizacije u toku)
_quiet: dict[str, float] = {}       # server_id -> do kada je pad servera ocekivan (gasenje)


class StepError(Exception):
    """Ocekivan neuspeh koraka -- tekst ide u ishod, mejl i log."""


def active(sid) -> bool:
    return str(sid) in _active


def quiet(sid) -> bool:
    """Pad servera je posledica gasenja iz automatizacije (monitor.py: ne okidaj pravila)."""
    return _quiet.get(str(sid), 0) > time.time()


# ── server i okruzenje ────────────────────────────────────────────────────────
async def _load(sid: str) -> dict:
    row = await fetchrow(
        """SELECT s.*, sk.private_key_enc, sk.key_file_path FROM servers s
           LEFT JOIN ssh_keys sk ON sk.id = s.ssh_key_id WHERE s.id=$1 AND s.active""", sid)
    if not row:
        raise StepError("Server više ne postoji")
    srv = dict(row)
    for src, dst in (("private_key_enc", "_private_key"), ("ssh_password", "_ssh_password"),
                     ("sudo_password", "_sudo_password"), ("winrm_password", "_winrm_password"),
                     ("hv_secret_enc", "_hv_secret")):
        if srv.get(src):
            srv[dst] = decrypt(srv[src])
    return srv


def _kind(srv: dict) -> str:
    return "hypervisor" if srv["os_type"] in HV_API else "windows" if srv["os_type"] in WIN else "linux"


async def _related(sid: str) -> list[str]:
    """Server + povezani serveri koji su VM-ovi na njemu (padaju zajedno sa hostom)."""
    rows = await fetch("""SELECT linked_server_id AS id FROM virtual_machines
                           WHERE hypervisor_id=$1 AND linked_server_id IS NOT NULL""", sid)
    return [str(sid)] + [str(r["id"]) for r in rows]


def _local_macs() -> set[str]:
    out = set()
    for p in glob.glob("/sys/class/net/*/address"):
        try:
            with open(p) as f:
                m = f.read().strip().lower()
        except OSError:
            continue
        if m and m != "00:00:00:00:00:00":
            out.add(m)
    return out


def _is_local(host) -> bool:
    """Da li je adresa na ovoj masini: vezivanje soketa uspeva samo za sopstvene adrese."""
    host = str(host or "").split("/")[0]
    if not host:
        return False
    try:
        infos = socket.getaddrinfo(host, 0, type=socket.SOCK_STREAM)
    except OSError:
        return False
    for fam, typ, proto, _, addr in infos:
        with socket.socket(fam, typ, proto) as s:
            try:
                s.bind(addr)
                return True
            except OSError:
                continue
    return False


SELF_HOST = f"{APP_NAME} radi na ovom serveru"
SELF_VM = f"{APP_NAME} radi kao VM na ovom hipervizoru"


async def _self_reason(sid: str) -> str | None:
    loop = asyncio.get_running_loop()
    r = await fetchrow("SELECT ip_address, hv_api_host FROM servers WHERE id=$1", sid)
    if r and (await loop.run_in_executor(None, _is_local, r["ip_address"])
              or await loop.run_in_executor(None, _is_local, r["hv_api_host"])):
        return SELF_HOST
    for v in await fetch("""SELECT l.ip_address FROM virtual_machines v JOIN servers l ON l.id = v.linked_server_id
                             WHERE v.hypervisor_id=$1""", sid):
        if await loop.run_in_executor(None, _is_local, v["ip_address"]):
            return SELF_VM
    return None


def _addrs(srv: dict) -> list[tuple[str, int]]:
    """Adrese na kojima se server javlja (SSH, WinRM ako je podesen, ili API hipervizora)."""
    if srv["os_type"] in HV_API:
        return [(str(srv["hv_api_host"]), int(srv.get("hv_api_port") or (8006 if srv["os_type"] == "proxmox" else 443)))]
    ip = str(srv["ip_address"])
    winrm = srv["os_type"] in WIN and srv.get("_winrm_password")
    out = [] if winrm and srv.get("connection_method") == "winrm" else [(ip, int(srv.get("ssh_port") or 22))]
    if winrm and srv.get("connection_method") != "ssh":
        out.append((ip, int(srv.get("winrm_port") or 5985)))
    return out


async def _tcp(srv: dict) -> bool:
    for addr in _addrs(srv):
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection(*addr), 5)
            w.close()
            return True
        except (OSError, asyncio.TimeoutError):
            continue
    return False


async def _ping(srv: dict) -> bool:
    try:
        p = await asyncio.create_subprocess_exec(
            "ping", "-c", "1", "-W", "2", _addrs(srv)[0][0],
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        return await asyncio.wait_for(p.wait(), 10) == 0
    except (OSError, asyncio.TimeoutError):
        return False


async def _wait_down(srv: dict, use_ping: bool):
    """Dva uzastopna kruga bez odgovora. Ping se gleda samo ako je server pre gasenja odgovarao na
    njega: SSH i API stanu na pocetku gasenja, a mreza tek pri kraju."""
    end = time.time() + DOWN_TIMEOUT_SEC[_kind(srv)]
    miss = 0
    while True:
        await asyncio.sleep(POLL_SEC)
        up = await _tcp(srv) or (use_ping and await _ping(srv))
        miss = 0 if up else miss + 1
        if miss >= 2:
            return
        if time.time() > end:
            raise StepError(f"Server se nije ugasio za {DOWN_TIMEOUT_SEC[_kind(srv)] // 60} min")


async def _wait_back(srv: dict, changed, t0: float) -> int:
    """changed() -> True kad se server javi sa novim podizanjem."""
    limit = BACK_TIMEOUT_SEC[_kind(srv)]
    while True:
        await asyncio.sleep(POLL_SEC)
        try:
            if await _tcp(srv) and await changed():
                return int(time.time() - t0)
        except Exception:
            pass
        if time.time() - t0 > limit:
            raise StepError(f"Server se nije vratio za {limit // 60} min")


# ── Linux / Windows / Hyper-V ─────────────────────────────────────────────────
async def _ps(srv: dict, script: str) -> str:
    """PowerShell kroz SSH, uz WinRM fallback kao i ostale Windows operacije."""
    from app.services.conn_dispatch import execute_script
    r = await execute_script(srv, script)
    out = r.get("stdout") or ""
    if r.get("exitCode") not in (0, None) or not out.strip():
        raise StepError((r.get("stderr") or out or "prazan izlaz").strip()[:300])
    return out


async def _sh(srv: dict, cmd: str, root: bool = False) -> str:
    from app.services.patching import _Remote, _io, _close_quiet
    rem = _Remote(srv)
    try:
        out, err, code = await _io(rem.run, cmd, 60, root)
    finally:
        _close_quiet(rem)
    if code != 0:
        raise StepError((err or out or f"exit {code}").strip()[:300])
    return out


async def _boot_id(srv: dict) -> str:
    from app.services.patching import BOOT_ID_LINUX, BOOT_ID_WINDOWS
    out = await (_ps(srv, BOOT_ID_WINDOWS) if srv["os_type"] in WIN else _sh(srv, BOOT_ID_LINUX))
    return out.strip().splitlines()[-1].strip()


async def _os_power(srv: dict, restart: bool) -> dict:
    win = srv["os_type"] in WIN
    if srv["os_type"] == "hyperv":
        out = await _ps(srv, PS_HYPERV)
        if "SM_DONE" not in out:
            raise StepError("Spisak VM-ova na hostu nije pročitan")
        tags = [l.strip().split(":", 1) for l in out.splitlines() if l.strip().startswith("SM_") and ":" in l]
        macs = {":".join(re.findall("..", v.lower())) for k, v in tags if k == "SM_MAC"}
        if macs & _local_macs():
            raise StepError(SELF_VM)
        hard = [v for k, v in tags if k == "SM_TURNOFF"]
        if hard:
            raise StepError(f"VM-ovi podešeni na nasilno gašenje uz host (Automatic Stop Action: Turn off): {', '.join(hard)}")
    before = await _boot_id(srv)
    use_ping = await _ping(srv)
    t0 = time.time()
    if win:
        out = await _ps(srv, PS_POWER.format(flag="/r" if restart else "/s"))
    else:
        out = await _sh(srv, BOOT_LINUX if restart else OFF_LINUX, root=True)
    if "SM_ACCEPTED" not in out:
        raise StepError(f"Server nije prihvatio komandu: {out.strip()[:200]}")
    if not restart:
        await _wait_down(srv, use_ping)
        return {}

    async def changed():
        return await _boot_id(srv) != before
    return {"downtimeSec": await _wait_back(srv, changed, t0)}


# ── Proxmox / ESXi ────────────────────────────────────────────────────────────
def _hv(srv: dict):
    from app.services import proxmox, esxi
    return proxmox if srv["os_type"] == "proxmox" else esxi


async def _hv_power(srv: dict, restart: bool, vm_min: int) -> dict:
    api = _hv(srv)
    info = await api.power_info(srv)
    guests = {g["id"]: g for g in info["guests"]}
    if {m for g in guests.values() for m in g["macs"]} & _local_macs():
        raise StepError(SELF_VM)
    blocked = {i: g["blocked"] for i, g in guests.items() if g["blocked"]}
    if blocked and restart:     # restart nije hitan -- ne gasi nista ako unapred znamo da host ne sme da se restartuje
        raise StepError(_vm_list("VM-ovi ne mogu uredno da se ugase", guests, blocked))
    use_ping = await _ping(srv)
    asked = [i for i in guests if i not in blocked]
    left = dict(blocked)
    if asked:
        errs = await api.guest_shutdown(srv, asked, vm_min * 60)
        left.update(errs)
        end = time.time() + vm_min * 60
        running = {}
        while True:
            await asyncio.sleep(GUEST_POLL_SEC)
            try:
                running = await api.running_guests(srv)
                if not set(running) - set(left):
                    break
            except Exception as e:
                logger.warning(f"{srv['name']}: spisak VM-ova nije procitan: {e}")
                running = {i: guests[i]["name"] for i in asked}
            if time.time() > end:
                break
        left = {i: left.get(i) for i in running}
        for i, n in running.items():
            guests.setdefault(i, {"name": n, "autostart": False})
    if left:
        if restart:
            await _start_again(api, srv, [i for i in asked if i not in left])
        raise StepError(_vm_list(f"VM-ovi se nisu ugasili za {vm_min} min, host je ostao upaljen", guests, left))
    t0 = time.time()
    try:
        await api.host_power(srv, restart)
    except Exception as e:
        if not restart:
            raise
        # host je odbio restart -- VM-ovi koje smo ugasili ne smeju da ostanu ugaseni
        bad = await _start_again(api, srv, asked)
        raise StepError(f"Host nije prihvatio restart: {e}"
                        + (f". {_vm_list('VM-ovi nisu ponovo uključeni', guests, bad)}" if bad else ""))
    if not restart:
        await _wait_down(srv, use_ping)
        return {"vms": len(asked)}

    async def changed():
        return abs(await api.boot_time(srv) - info["boot"]) > 30
    down = await _wait_back(srv, changed, t0)
    manual = [i for i in asked if not guests[i]["autostart"]]
    if manual:
        await asyncio.sleep(AUTOSTART_GRACE_SEC)
        bad = await _start_again(api, srv, manual)
        if bad:
            raise StepError(_vm_list("Host se vratio, ali VM-ovi nisu uključeni", guests, bad))
    return {"downtimeSec": down, "vms": len(asked)}


async def _start_again(api, srv: dict, ids: list[str]) -> dict[str, str | None]:
    """Ukljucuje VM-ove koji su radili pre koraka; vraca one koji nisu krenuli."""
    for attempt in range(3):
        try:
            off = [i for i in ids if i not in await api.running_guests(srv)]
            errs = await api.guest_start(srv, off) if off else {}
            if not errs:
                return {}
        except Exception as e:
            errs = {i: str(e)[:200] for i in ids}
        if attempt < 2:
            await asyncio.sleep(20)
    logger.warning(f"{srv['name']}: VM-ovi nisu ukljuceni: {errs}")
    return errs


def _vm_list(title: str, guests: dict, ids: dict) -> str:
    return f"{title}: " + ", ".join(guests[i]["name"] + (f" ({why})" if why else "") for i, why in ids.items())


# ── jedan server ──────────────────────────────────────────────────────────────
async def _claim(sids: list[str], what: str, minutes: int):
    """Rezervacija servera: ceka drugi restart/gasenje, patching i skripte (isti rok kao i pravilo)."""
    from app.services.event_catalog import server_busy
    end = time.time() + minutes * 60
    while True:
        why = "power"
        if not any(s in _active for s in sids):
            for s in sids:
                _active[s] = what
            try:
                why = None
                for s in sids:
                    why = why or await server_busy(s, own=True)
            except BaseException:
                _release(sids)
                raise
            if not why:
                return
            _release(sids)
        if time.time() > end:
            raise StepError("Server je zauzet (patching, skripta ili drugi restart/gašenje)")
        await asyncio.sleep(BUSY_POLL_SEC)


def _release(sids: list[str]):
    for s in sids:
        _active.pop(s, None)


async def _audit(action: str, rule: dict, srv: dict, error: str | None = None, **details):
    from app.services.audit import log_event
    await log_event(action, username=f"automatizacija: {rule['name']}", tenant_id=str(srv["tenant_id"]),
                    resource_type="server", resource_id=str(srv["id"]), success=error is None, error_message=error,
                    details={"name": srv["name"], "rule": rule["name"], **({"error": error} if error else {}), **details})


async def _power_one(rule: dict, a: dict, ev: dict, sid: str, restart: bool) -> dict:
    from app.services.events import _j
    srv = await _load(sid)
    why = await _self_reason(sid)
    if why:
        raise StepError(why)
    wait = int((_j(rule.get("conditions"), {}) or {}).get("maxWaitMinutes") or DEFAULT_MAX_WAIT_MIN)
    sids = await _related(sid)
    await _claim(sids, "restart" if restart else "shutdown", wait)
    act = "server.auto_restart" if restart else "server.auto_shutdown"
    vm_min = int(a.get("vmTimeoutMin") or VM_TIMEOUT_MIN)
    muted = False
    try:
        if not await _tcp(srv) and not await _ping(srv):
            st = await fetchrow("SELECT status FROM servers WHERE id=$1", sid)
            if not restart and (quiet(sid) or st["status"] == "offline"):
                return {"note": "već ugašen (ne odgovara)"}
            raise StepError("Server ne odgovara")
        await _audit(act, rule, srv)
        limit = (BACK_TIMEOUT_SEC if restart else DOWN_TIMEOUT_SEC)[_kind(srv)] + vm_min * 60
        if restart:
            muted = True
            await execute("""UPDATE servers SET patch_mute_until = NOW() + make_interval(mins => $2)
                              WHERE id = ANY($1::uuid[])""", sids, limit // 60 + 15)
        else:
            for s in sids:
                _quiet[s] = time.time() + limit + QUIET_AFTER_SEC
        res = await (_hv_power(srv, restart, vm_min) if srv["os_type"] in HV_API else _os_power(srv, restart))
        if not restart:
            for s in sids:
                _quiet[s] = time.time() + QUIET_AFTER_SEC
        await _audit(act + "_done", rule, srv, **res)
        return res
    except asyncio.CancelledError:
        raise
    except Exception as e:
        if not restart:
            for s in sids:
                _quiet.pop(s, None)
        await _audit(act + "_done", rule, srv, error=str(e)[:500])
        raise
    finally:
        _release(sids)
        if muted:
            try:
                await execute("UPDATE servers SET patch_mute_until = NOW() + interval '5 minutes' WHERE id = ANY($1::uuid[])", sids)
            except Exception as e:
                logger.warning(f"Utisavanje posle restarta nije skraceno: {e}")


# ── vise servera: istovremeno ili redom (kao korak skripte, ORDER_PICK_V1) ────
async def _each(rule: dict, a: dict, ev: dict, one) -> dict:
    sids = step_targets(a, ev)
    rows = {str(r["id"]): r["name"] for r in await fetch(
        "SELECT id, name FROM servers WHERE id = ANY($1::uuid[]) AND tenant_id=$2 AND active", sids, ev["tenant_id"])}
    sids = [s for s in sids if s in rows]
    if not sids:
        return {"ok": False, "error": "Server za izvrsavanje ne postoji"}
    names, details, failed, skipped = [rows[s] for s in sids], [], [], []

    async def run(sid):
        try:
            return await one(sid) or {}
        except Exception as e:
            if not isinstance(e, StepError):
                logger.warning(f"Automatizacija '{rule['name']}': {a['type']} na {rows[sid]}: {e}")
            return {"error": (str(e) or type(e).__name__)[:500]}

    seq = bool(a.get("sequential")) and len(sids) > 1
    if seq:
        results = []
        for i, sid in enumerate(sids):
            results.append(await run(sid))
            if results[-1].get("error") and a.get("onError") != "continue":
                skipped = names[i + 1:]
                break
    else:
        results = await asyncio.gather(*(run(s) for s in sids))
    for sid, r in zip(sids, results):
        details.append({"name": rows[sid], **r})
        if r.get("error"):
            failed.append(rows[sid])
    out = {"ok": not failed, "targets": names, "failed": failed, "details": details}
    if seq:
        out["sequential"] = True
    if skipped:
        out["skipped"] = skipped
    return out


# ── registracija: restart i gasenje ───────────────────────────────────────────
def _norm_seq(a: dict):
    t = a.get("targets")
    if a.get("sequential") and isinstance(t, list) and len(t) > 1:
        a["sequential"] = True
    else:
        a.pop("sequential", None)


async def _validate_power(tid: str, a: dict, ev_def: dict):
    _norm_seq(a)
    m = a.get("vmTimeoutMin", VM_TIMEOUT_MIN)
    if not isinstance(m, int) or isinstance(m, bool) or not (1 <= m <= 60):
        raise ValueError("Rok za gasenje VM-ova mora biti od 1 do 60 min")
    a["vmTimeoutMin"] = m
    for sid in a["targets"] if isinstance(a.get("targets"), list) else []:
        why = await _self_reason(sid)
        if why:
            raise ValueError(why)


async def _power_busy(tid: str, a: dict, ev: dict) -> str | None:
    from app.services.event_catalog import server_busy
    for sid in step_targets(a, ev):
        for s in await _related(sid):
            why = await server_busy(s)
            if why:
                return why
    return None


async def _describe_power(tid: str, a: dict) -> dict:
    out = {"sequential": True} if a.get("sequential") else {}
    t = a.get("targets")
    if isinstance(t, list) and t:
        n = await fetchrow("""SELECT count(*) FILTER (WHERE os_type = ANY($2::text[])) AS hv,
                                     (SELECT count(*) FROM virtual_machines v WHERE v.hypervisor_id = ANY($1::uuid[])
                                         AND v.vm_type <> 'container' AND v.power_state='running') AS vms
                                FROM servers WHERE id = ANY($1::uuid[])""", t, list(HV_API))
        if n["hv"]:
            out["hv"], out["vms"], out["vmTimeoutMin"] = n["hv"], n["vms"], a.get("vmTimeoutMin") or VM_TIMEOUT_MIN
    return out


def _power(restart: bool):
    async def run(rule: dict, a: dict, ev: dict) -> dict:
        return await _each(rule, a, ev, lambda sid: _power_one(rule, a, ev, sid, restart))
    return run


register_action("server_restart", "Restart servera", _power(True), _validate_power, busy=_power_busy,
                targets="server", destructive=True, describe=_describe_power)
register_action("server_shutdown", "Gašenje servera", _power(False), _validate_power, busy=_power_busy,
                targets="server", destructive=True, describe=_describe_power)


# ── restart Docker kontejnera ─────────────────────────────────────────────────
async def _server_busy_any(tid: str, a: dict, ev: dict) -> str | None:
    from app.services.event_catalog import server_busy
    for sid in step_targets(a, ev):
        why = await server_busy(sid)
        if why:
            return why
    return None


async def _validate_docker(tid: str, a: dict, ev_def: dict):
    if a.get("containers") == "event":
        if not ev_def["type"].startswith("container."):
            raise ValueError("Dogadjaj nije na kontejneru -- izaberi kontejnere")
        a["targets"] = "event"
        return
    t, names = a.get("targets"), list(dict.fromkeys(a.get("containers") or []))
    if not isinstance(t, list) or len(t) != 1:
        raise ValueError("Izaberi jedan Docker host")
    if not names or len(names) > 50 or any(not CONTAINER.match(str(n)) for n in names):
        raise ValueError("Izaberi bar jedan kontejner")
    known = {r["name"] for r in await fetch(
        """SELECT v.name FROM virtual_machines v JOIN servers s ON s.id = v.hypervisor_id
            WHERE s.id=$1 AND s.tenant_id=$2 AND s.is_docker_host AND v.vm_type='container'""", t[0], tid)}
    if not set(names) <= known:
        raise ValueError("Izabrani kontejner ne postoji na tom hostu")
    a["containers"] = names


async def _describe_docker(tid: str, a: dict) -> dict:
    c = a.get("containers")
    return {"containers": c}


async def _run_docker(rule: dict, a: dict, ev: dict) -> dict:
    from app.services.audit import log_event
    from app.services.ssh import docker_restart
    names = [str((ev.get("data") or {}).get("container") or "")] if a.get("containers") == "event" else a["containers"]
    if any(not CONTAINER.match(n) for n in names):
        return {"ok": False, "error": "Događaj ne sadrži kontejner"}

    async def one(sid):
        srv = await _load(sid)
        if not srv.get("is_docker_host"):
            raise StepError("Server nije Docker host")
        try:
            res = await docker_restart(srv, names)
        except Exception as e:
            res = {n: str(e)[:300] for n in names}
        for n, err in res.items():
            await log_event("container.auto_restart", username=f"automatizacija: {rule['name']}", tenant_id=ev["tenant_id"],
                            resource_type="server", resource_id=sid, success=err is None, error_message=err,
                            details={"container": n, "rule": rule["name"], **({"error": err} if err else {})})
        bad = {n: e for n, e in res.items() if e}
        if bad:
            raise StepError(" | ".join(f"{n}: {e}" for n, e in bad.items()))
    return {**await _each(rule, a, ev, one), "containers": names}


register_action("docker_restart", "Restart Docker kontejnera", _run_docker, _validate_docker, busy=_server_busy_any,
                targets="server", describe=_describe_docker)


# ── provera patchinga ─────────────────────────────────────────────────────────
async def _validate_check(tid: str, a: dict, ev_def: dict):
    from app.services.patching import PATCHABLE_OS
    _norm_seq(a)
    if isinstance(a.get("targets"), list) and await fetchrow(
            "SELECT 1 FROM servers WHERE id = ANY($1::uuid[]) AND NOT (os_type = ANY($2::text[]))",
            a["targets"], list(PATCHABLE_OS)):
        raise ValueError("Patching nije podrzan za ovaj tip servera")


async def _describe_check(tid: str, a: dict) -> dict:
    return {"sequential": True} if a.get("sequential") else {}


async def _run_check(rule: dict, a: dict, ev: dict) -> dict:
    from app.services import patching as svc

    async def one(sid):
        s = await fetchrow("SELECT os_type FROM servers WHERE id=$1", sid)
        if s["os_type"] not in svc.PATCHABLE_OS:
            raise StepError("Patching nije podrzan za ovaj tip servera")
        # rucni zahtev koji ceka superadmina se ne ponistava (nova provera bi ga otkazala)
        if await fetchrow("""SELECT 1 FROM patch_runs WHERE server_id=$1 AND (status='pending_approval'
                              OR reboot_status IN ('rebooting', 'pending_approval'))""", sid):
            raise StepError("Ažuriranje ili restart čeka odobrenje ili je u toku")
        try:
            row = await fetchrow(
                """INSERT INTO patch_runs (tenant_id, server_id, status, checked_by_name, triggered_by)
                   VALUES ($1, $2, 'checking', $3, 'automation') RETURNING id""",
                ev["tenant_id"], sid, f"automatizacija: {rule['name']}")
        except asyncpg.UniqueViolationError:
            raise StepError("Za ovaj server vec traje provera ili azuriranje")
        rid = str(row["id"])
        await execute("""UPDATE patch_runs SET status='cancelled', completed_at=NOW()
                          WHERE server_id=$1 AND id<>$2 AND status='available'""", sid, row["id"])
        await svc._update(rid)
        await svc.run_check(rid)
        r = await fetchrow("SELECT status, error, packages FROM patch_runs WHERE id=$1", rid)
        if r["status"] not in ("available", "up_to_date"):
            raise StepError(r["error"] or "Provera nije uspela (vidi izlaz)")
        return {"updates": len(r["packages"] or [])}
    return await _each(rule, a, ev, one)


register_action("patch_check", "Provera ažuriranja", _run_check, _validate_check, busy=_server_busy_any,
                targets="server", describe=_describe_check)
