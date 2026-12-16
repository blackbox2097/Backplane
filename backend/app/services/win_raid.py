# app/services/win_raid.py -- SYSINFO_RAID_V1 (16.12.2026)
# Windows softverski RAID za sysinfo.py: dinamicki diskovi (mirror, stripe, spanned, RAID-5 -- iz
# diskpart-a, jer ih PowerShell Storage modul ne prikazuje) i Storage Spaces (Get-VirtualDisk).
# diskpart se cita kroz stdin (interaktivno), pa greska na jednom volumenu (npr. prazan DVD) ne prekida
# ostale. Kolone se seku po redu sa crticama, ne po razmacima. Podrzan je samo engleski Windows --
# na drugom jeziku se RAID ne prepoznaje, a ostali podaci se i dalje prikazuju.
import re

RAID_TYPES = {"Mirror": "RAID1", "RAID-5": "RAID5", "Stripe": "RAID0", "Spanned": "JBOD"}     # tip volumena -> RAID nivo


def spaces_level(s: dict) -> str | None:
    """Storage Spaces: Simple / Mirror / Parity -> RAID nivo (Parity sa dve rezerve = RAID6)."""
    r = s.get("r")
    if r == "Simple":
        return "RAID0" if len(s.get("d") or []) > 1 else None
    if r == "Parity":
        return "RAID6" if str(s.get("p")) == "2" else "RAID5"
    return {"Mirror": "RAID1"}.get(r, r)
STATUS = {"Failed Rd": "Failed Redundancy", "Rebuild": "Rebuilding"}     # diskpart skracuje na 9 znakova
BUSY = ("Rebuild", "Rebuilding", "Regenerating", "Resynching", "Formatting")
DISK_OK = ("Online", "Offline")       # Offline: namerno odvojen disk (npr. prosledjen VM-u)


def _tables(lines: list[str]):
    """Tabele diskpart-a -> liste recnika {zaglavlje: vrednost}."""
    i = 0
    while i < len(lines):
        if i and re.fullmatch(r"\s*-{2,}(\s+-{2,})+\s*", lines[i]):
            spans = [m.span() for m in re.finditer(r"-+", lines[i])]
            cut = lambda s: [s[a:b].strip() for a, b in spans]
            head, rows = cut(lines[i - 1]), []
            i += 1
            while i < len(lines) and lines[i].strip() and not lines[i].startswith("DISKPART>"):
                rows.append(dict(zip(head, cut(lines[i]))))
                i += 1
            yield rows
        else:
            i += 1


def parse_diskpart(text: str) -> dict:
    """-> {"disks": {"0": {"status", "dynamic"}}, "volumes": [{"name", "type", "status", "disks": ["0", "1"]}]}"""
    lines = [x.rstrip() for x in (text or "").replace("\r", "").split("\n")]
    # delovi: spisak, pa po jedan deo za svaki uspesno izabran volumen
    parts, cur = [(None, [])], None
    for ln in lines:
        m = re.search(r"Volume (\d+) is the selected volume", ln)
        if m:
            parts.append((m.group(1), []))
        else:
            parts[-1][1].append(ln)
    disks, vols = {}, {}
    for rows in _tables(parts[0][1]):
        for r in rows:
            if r.get("Disk ###", "").startswith("Disk "):
                disks[r["Disk ###"][5:].strip()] = {"status": r.get("Status"), "dynamic": r.get("Dyn") == "*"}
            elif r.get("Volume ###", "").startswith("Volume "):
                n = r["Volume ###"][7:].strip()
                ltr = r.get("Ltr")
                vols[n] = {"name": f"{ltr}:" if ltr else r.get("Label") or f"Volume {n}",
                           "type": r.get("Type"), "status": r.get("Status"), "disks": []}
    for n, part in parts[1:]:
        for rows in _tables(part):
            for r in rows:
                d = r.get("Disk ###", "")
                if n in vols and d.startswith("Disk ") and d[5:].strip() not in vols[n]["disks"]:
                    vols[n]["disks"].append(d[5:].strip())
    return {"disks": disks, "volumes": [vols[k] for k in vols]}


def unread_reason(text: str) -> str | None:
    """Zasto RAID nije proveren (None = proveren, ili nema dinamickih diskova). Zvezdica u koloni Dyn (peta) je
    na istom mestu na svakom jeziku, pa se dinamicki disk prepoznaje i kad se reci ne prepoznaju."""
    tables = list(_tables([x.rstrip() for x in (text or "").replace("\r", "").split("\n")]))
    if not tables:
        return "diskpart nije vratio podatke"
    if "Disk ###" in (tables[0][0] if tables[0] else {}) and len(tables) > 1 and "Status" in (tables[1][0] if tables[1] else {}):
        return None
    if any(len(r) > 5 and list(r.values())[4] == "*" for r in tables[0]):
        return "jezik Windows-a nije engleski"
    return None


def attach(info: dict, dp: dict, spaces: list, phys: dict):
    """Upisuje RAID u info (menja u mestu): disks[].pool/raid/state/level, volumes[].state/level, pools."""
    by = {d["name"]: d for d in info["disks"]}

    def disk(num: str) -> dict:
        d = by.get(f"Disk {num}")
        if d is None:          # nestao clan RAID-a (diskpart: "Disk M0") ili clan Storage Spaces pool-a
            p = phys.get(num) or {}
            d = by[f"Disk {num}"] = {"name": f"Disk {num}", "type": p.get("type"), "size": p.get("size")}
            info["disks"].append(d)
        return d

    def member(num: str, pool: str, raid: str | None):
        d = disk(num)
        d["pool"] = f"{d['pool']}, {pool}" if d.get("pool") and pool not in d["pool"].split(", ") else pool
        if raid and raid not in (d.get("raid") or "").split(", "):
            d["raid"] = f"{d['raid']}, {raid}" if d.get("raid") else raid

    for v in dp["volumes"]:
        if v["type"] not in RAID_TYPES:
            continue
        raw = v["status"] or "Unknown"
        level = "ok" if raw == "Healthy" else "warn" if raw in BUSY or raw == "At Risk" else "bad"
        state = STATUS.get(raw, raw)
        bad = []
        for num in v["disks"]:
            member(num, v["name"], RAID_TYPES[v["type"]])
            st = (dp["disks"].get(num) or {}).get("status")
            if st and st not in DISK_OK:
                disk(num).update(state=st, level="bad")
                bad.append(f"Disk {num} {st}")
        info["pools"].append({"name": v["name"], "kind": "dynamic", "layout": RAID_TYPES[v["type"]], "state": state,
                              "level": level, "busy": raw in BUSY, "detail": " · ".join(bad)})
        for x in info["volumes"]:
            if x["name"] == v["name"]:
                x.update(state=state, level=level)
    for s in spaces:
        health = s.get("h") or "Unknown"
        op = s.get("o") or ""
        busy = any(b in op for b in ("Rebuild", "Regenerat", "InService", "In Service"))
        level = "ok" if health == "Healthy" else "warn" if busy else "bad"
        for num in s.get("d") or []:
            member(str(num), s["n"], spaces_level(s))
        info["pools"].append({"name": s["n"], "kind": "spaces", "layout": spaces_level(s), "state": health, "level": level,
                              "busy": busy, "detail": op if op not in ("", "OK") else ""})
    for num, p in phys.items():          # zdravlje fizickog diska (SMART predvidjanje kvara)
        if p.get("health") in ("Warning", "Unhealthy") and f"Disk {num}" in by:
            d = by[f"Disk {num}"]
            d.setdefault("state", p["health"])
            d.setdefault("level", "warn" if p["health"] == "Warning" else "bad")
