# app/services/wd.py
# WD MY CLOUD ADAPTER za nas_poller.py (NAS_WD_V1, 25.12.2026) -- SNMP v2c/v3.
# Potvrdjeno na My Cloud EX2 Ultra, My Cloud OS 5.33.103.
#
# Izvori:
#   - WD MIB 1.3.6.1.4.1.5127.1.1.1.<model>.1: verzija (.2), naziv (.3), temperatura sistema (.7), volumeni (.9.1), diskovi (.10.1).
#     Osnova je sysObjectID + ".1", pa drugi modeli rade bez izmene koda. Vrednosti su tekst: "Centigrade:55 \tFahrenheit:131", "1.8T", "2000 GB."
#   - HOST-RESOURCES hrStorage: tacna velicina i zauzece volumena (WD daje samo jednu decimalu), RAM i uptime
#   - UCD: load
#
# Cega NEMA: stanje RAID-a, SMART i razlog zaustavljenog ventilatora ("fan0: stop" je normalno dok NAS ne treba hladjenje).
# Zato se kvar prepoznaje samo po disku ili volumenu koji NAS prestane da prijavljuje: posle CONFIRM uzastopnih citanja je
# problem (hitan mejl), a ostaje na spisku dok se ne vrati. Red bez id (proba konekcije) nema sa cim da se uporedi.

import json
import re

from pysnmp.hlapi.v3arch.asyncio import ContextData, ObjectIdentity, ObjectType, next_cmd

from app.services.qnap import _get, _int, _qval, _rows, _target
from app.services.snmp import SNMPError, _build_auth, _get_engine, _walk_column

WD = "1.3.6.1.4.1.5127"
BASE = re.compile(r"1\.3\.6\.1\.4\.1\.5127\.1\.1\.1\.(\d+)")
MODELS = {"1": "My Cloud EX4", "6": "My Cloud EX4100", "8": "My Cloud EX2 Ultra"}
SYS = {"descr": "1.3.6.1.2.1.1.1.0", "oid": "1.3.6.1.2.1.1.2.0", "name": "1.3.6.1.2.1.1.5.0", "uptime": "1.3.6.1.2.1.25.1.1.0",
       "ram": "1.3.6.1.2.1.25.2.2.0", "load1": "1.3.6.1.4.1.2021.10.1.3.1", "load5": "1.3.6.1.4.1.2021.10.1.3.2", "load15": "1.3.6.1.4.1.2021.10.1.3.3"}
VOL = {"name": 2, "fs": 3, "level": 4, "size": 5, "free": 6}
DISK = {"vendor": 2, "model": 3, "serial": 4, "temp": 5, "size": 6}
HR = {"mount": 3, "unit": 4, "size": 5, "used": 6}
UNITS = {"K": 1, "M": 2, "G": 3, "T": 4, "P": 5}
CONFIRM = 3                 # uzastopnih citanja bez diska
BOOT_SEC = 900              # posle paljenja NAS neko vreme jos nema sve podatke

_absent: dict[tuple, int] = {}


class WdError(Exception):
    pass


def _temp(v) -> int | None:
    m = re.search(r"centigrade:\s*(-?\d+)", str(v or ""), re.I)
    return int(m.group(1)) if m and int(m.group(1)) > 0 else None


def _bytes(v, step: int) -> int | None:
    """'1.8T' (step 1024) ili '2000 GB.' (step 1000)."""
    m = re.match(r"\s*(\d+(?:\.\d+)?)\s*([KMGTP])", str(v or ""), re.I)
    return int(float(m.group(1)) * step ** UNITS[m.group(2).upper()]) if m else None


def _float(v) -> float | None:
    try:
        return float(str(v))
    except (TypeError, ValueError):
        return None


async def snmp_read(nas: dict) -> tuple[dict, dict]:
    engine, auth, target = _get_engine(), _build_auth(nas), await _target(nas)
    sc = dict(zip(SYS, await _get(engine, auth, target, list(SYS.values()))))
    m = BASE.match(str(sc.get("oid") or ""))
    if not m:
        err, status, _, vb = await next_cmd(engine, auth, target, ContextData(), ObjectType(ObjectIdentity(WD)), lookupMib=False)
        if err:
            raise SNMPError(str(err))
        m = None if status or not vb else BASE.match(str(vb[0][0]))
    if not m:
        raise WdError("Uređaj odgovara na SNMP, ali ne izlaže WD MIB (1.3.6.1.4.1.5127) -- nije WD My Cloud?")
    base = m.group(0) + ".1"
    sc["kind"] = m.group(1)
    sc |= dict(zip(("version", "host", "temp"), await _get(engine, auth, target, [f"{base}.2.0", f"{base}.3.0", f"{base}.7.0"])))
    tb = {}
    for name, root, cols in (("vol", f"{base}.9.1", VOL), ("disk", f"{base}.10.1", DISK), ("hr", "1.3.6.1.2.1.25.2.3.1", HR)):
        # greska se ne guta: prazna tabela bi izgledala kao da su diskovi ispali
        tb[name] = {k: {i: _qval(v) for i, v in (await _walk_column(engine, target, auth, f"{root}.{c}")).items()} for k, c in cols.items()}
    return sc, tb


def _exact(size: int | None, stores: list[dict]) -> dict | None:
    """Mount cija velicina odgovara volumenu; WD zaokruzuje na jednu decimalu. Isti mount se ne koristi dvaput."""
    near = [s for s in stores if size and abs(s["size"] - size) <= size * 0.06]
    if not near:
        return None
    best = min(near, key=lambda s: abs(s["size"] - size))
    stores.remove(best)
    return best


def normalize(sc: dict, tb: dict) -> dict:
    stores = []
    for r in _rows(tb["hr"]):
        size, unit, used = _int(r.get("size")), _int(r.get("unit")), _int(r.get("used"))
        if size and size > 0 and unit and used is not None and used >= 0 and str(r.get("mount") or "").startswith("/mnt/HD/"):
            stores.append({"size": size * unit, "used": used * unit})
    pools = []
    for r in _rows(tb["vol"]):
        size, free = _bytes(r.get("size"), 1024), _bytes(r.get("free"), 1024)
        hit = _exact(size, stores)
        used = hit["used"] if hit else size - free if size and free is not None else None
        size = hit["size"] if hit else size
        level = str(r.get("level") or "").strip()
        bad = re.search(r"degrad|fail|crash|broken", level, re.I)     # nije vidjeno na uredjaju; ako ga neka verzija ipak javi
        pools.append({
            "name": str(r.get("name") or f"volumen {r['idx']}"), "kind": "volumen", "boot": False,
            "status": level if bad else "Mounted", "health": "problem" if bad else "ok",
            "layout": ", ".join(x for x in (re.sub(r"(?i)^raid\s*(\d+)$", r"RAID \1", level), str(r.get("fs") or "").strip()) if x),
            "size": size, "allocated": used, "capacity_pct": round(used * 100 / size, 1) if size and used is not None else None,
        })
    disks = [{
        "name": f"Disk {r['idx']}", "model": str(r["model"]).strip() if r.get("model") else None,
        "serial": str(r["serial"]).strip() if r.get("serial") else None, "size": _bytes(r.get("size"), 1000),
        "status": "PRESENT", "status_text": "NAS ne javlja SMART stanje preko SNMP-a", "health": "ok", "temperature": _temp(r.get("temp")),
    } for r in _rows(tb["disk"])]
    up, ram = _int(sc.get("uptime")), _int(sc.get("ram"))
    return {
        "identity": {"version": str(sc["version"]).split()[0] if sc.get("version") else None, "hostname": sc.get("host") or sc.get("name"),
                     "model": f"WD {MODELS.get(sc.get('kind'), 'My Cloud')}", "physmem": ram * 1024 if ram else None, "sys_temp": _temp(sc.get("temp"))},
        "metrics": {**{k: _float(sc.get(k)) for k in ("load1", "load5", "load15")}, "uptime_sec": up // 100 if up is not None else None},
        "pools": pools, "disks": disks, "alerts": [], "warnings": [],
    }


def keep_absent(nas: dict, r: dict) -> dict:
    """Disk ili volumen koji je ranije prijavljivan, a sada ga nema."""
    nid = nas.get("id")
    if not nid:
        return r
    prev = {k: json.loads(v) if isinstance(v, str) else v or [] for k, v in (("disks", nas.get("disks")), ("pools", nas.get("pools")))}
    # samo vrsta RAID-a: "RAID 1, ext4" -> "raid 1"
    layout = lambda rows: {p["name"]: (re.match(r"raid \d+|\w*", str(p.get("layout") or "").lower()) or [""])[0] for p in rows}
    old, new = layout(prev["pools"]), layout(r["pools"])
    changed = any(new[n] != old[n] for n in new.keys() & old.keys())       # RAID je namerno preuredjen
    up = r["metrics"].get("uptime_sec")
    booting = up is not None and up < BOOT_SEC
    if len(r["disks"]) < len(prev["disks"]) and not changed:       # kad disk ispadne, NAS moze preostale da prenumerise
        by_serial = {d["serial"]: d["name"] for d in prev["disks"] if d.get("serial")}
        for d in r["disks"]:
            d["name"] = by_serial.get(d["serial"], d["name"])
    for key in ("disks", "pools"):
        have = {x["name"] for x in r[key]}
        # preimenovan volumen: jednog nema, ali je tu drugi
        gone = [] if changed or len(have) >= len(prev[key]) else [x for x in prev[key] if x["name"] not in have]
        for k in [k for k in _absent if k[:2] == (nid, key) and k[2] not in {x["name"] for x in gone}]:
            del _absent[k]
        for x in gone:
            seen = CONFIRM if x.get("health") == "problem" else _absent.get((nid, key, x["name"]), 0) + (0 if booting else 1)
            _absent[(nid, key, x["name"])] = seen
            bad = seen >= CONFIRM
            r[key].append({**x, "health": "problem" if bad else "ok", **({"status": "MISSING" if key == "disks" else "Missing"} if bad else {}),
                           **({"temperature": None, "status_text": "NAS ga više ne prijavljuje" if bad else x.get("status_text")} if key == "disks" else {"capacity_pct": None})})
        r[key].sort(key=lambda x: x["name"])
    return r


async def fetch(nas: dict) -> dict:
    """Ugovor adaptera (vidi nas_poller.py)."""
    return keep_absent(nas, normalize(*await snmp_read(nas)))
