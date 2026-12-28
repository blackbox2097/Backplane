# app/services/vlans.py -- MAP_VLAN_V1 (28.12.2026)
# VLAN-ovi po portu, citaju se uz skeniranje mape (topology.read_device) i cuvaju u topo_reads.data["vlans"]. Samo citanje.
#
# Sta uredjaji daju (proba na 93 uredjaja, 28.12.2026):
#   table -- upravljivi svicevi (Aruba, HPE, Allied Telesis) imaju celu Q-BRIDGE tabelu: tacno se zna koji VLAN prolazi kroz koji port i da li je oznacen
#   mac   -- MikroTik sa VLAN filterom nema tabelu, ali MAC tabela kaze na kom je portu koji VLAN vidjen: pretpostavka
#   open  -- MikroTik bez VLAN filtera (sve pod oznakom 0, PVID svuda 1) propusta sve
#   split -- MikroTik sa vise bridge-eva (stari obrazac: svaki VLAN je interfejs vezan u svoj bridge). SNMP kaze da je port u nekom bridge-u, ali ne
#            i u kom (VLAN_SPLIT_V1). VLAN porta se zakljucuje po MAC adresama, koje svicevi vide pod tacnim VLAN-om (guess)
#   None  -- ne javlja nista (Grandstream, UniFi, SwOS)
# VLAN na vezi i putanju racuna frontend (topology/vlans.js), jer zavise od rucnih izmena veza.
Q = "1.3.6.1.2.1.17.7.1.4"
NAME, EGRESS, UNTAGGED = f"{Q}.3.1.1", f"{Q}.3.1.2", f"{Q}.3.1.4"      # dot1qVlanStaticTable; indeks: VLAN
PVID = f"{Q}.5.1.1"                                                    # indeks: port mosta
LAG = "1.2.840.10006.300.43.1.2.1.1.13"                                # dot3adAggPortAttachedAggID: ifIndex clana -> ifIndex grupe


def bits(b: bytes) -> list[int]:
    """PortList: prvi port je najvisi bit prvog bajta."""
    return [i * 8 + n + 1 for i, x in enumerate(b) for n in range(8) if x & (0x80 >> n)]


def _vid(text) -> int | None:
    s = str(text)
    return int(s) if s.isdigit() and 1 <= int(s) <= 4094 else None


def summarize(bports: dict[str, str], seen: dict[str, set[int]], mikrotik: bool, egress: dict[str, bytes], untagged: dict[str, bytes],
              names: dict[str, str], pvid: dict[str, str], lag: dict[str, str]) -> dict | None:
    """bports: port mosta -> ifIndex; seen: ifIndex -> oznake iz MAC tabele; ostalo: sadrzaj tabela po indeksu.
    -> {how, names: {vlan: naziv}, ports: {ifIndex: {u: [neoznaceni], t: [oznaceni]}}} ili None"""
    ports: dict[str, dict[str, list[int]]] = {}
    for key in sorted(egress, key=lambda k: _vid(k) or 0):
        v = _vid(key)
        if v is None:
            continue
        plain = set(bits(untagged.get(key, b"")))
        for p in bits(egress[key]):
            if str(p) in bports:
                ports.setdefault(bports[str(p)], {"u": [], "t": []})["u" if p in plain else "t"].append(v)
    if ports:
        for member, group in lag.items():               # port u LAG grupi nema svoje VLAN-ove, vaze oni sa grupe
            if group not in ("0", member) and group in ports:
                ports[member] = ports[group]
        return {"how": "table", "names": {str(_vid(k)): n for k, n in names.items() if _vid(k) and n}, "ports": ports}
    if not mikrotik or not bports:
        return None
    known = {v for ids in seen.values() for v in ids if v > 0}
    if known - {1}:
        return {"how": "mac", "names": {}, "ports": {i: {"u": [], "t": sorted(v for v in ids if v > 0)} for i, ids in seen.items() if any(v > 0 for v in ids)}}
    if seen and set(pvid.values()) <= {"1"}:            # bez procitane MAC tabele (istekla) ne zna se da li filter postoji
        return {"how": "open", "names": {}, "ports": {}}
    return None


async def read(walk, text, raw, bports: dict[str, str], seen: dict[str, set[int]], mikrotik: bool) -> dict | None:
    """walk(oid) -> {indeks: vrednost}; text i raw su pretvaranja iz topology.py."""
    if not bports:
        return None
    egress = {k: raw(v) for k, v in (await walk(EGRESS)).items()}
    if egress:
        untagged = {k: raw(v) for k, v in (await walk(UNTAGGED)).items()}
        names = {k: text(v)[:64] for k, v in (await walk(NAME)).items()}
        lag = {k: str(v) for k, v in (await walk(LAG)).items()}
        return summarize(bports, seen, mikrotik, egress, untagged, names, {}, lag)
    return summarize(bports, seen, mikrotik, {}, {}, {}, {k: str(v) for k, v in (await walk(PVID)).items()} if mikrotik else {}, {})


def remember(v: dict | None, under: dict[int, set[str]]):
    """Svic: koje MAC adrese vidi pod kojim VLAN-om. Samo ako je oznaka MAC tabele zaista broj VLAN-a."""
    if not v or v["how"] != "table":
        return
    known = {x for p in v["ports"].values() for x in p["u"] + p["t"]}
    if set(under) <= known:
        v["macs"] = {str(i): sorted(m) for i, m in under.items()}


def vlan_of_mac(reads: list[dict]) -> dict[str, int]:
    """MAC -> VLAN prema svim svicevima tenanta. Adresa vidjena u vise VLAN-ova (ruter, hipervizor) ne govori nista."""
    found: dict[str, set[int]] = {}
    for v in reads:
        for vid, macs in (v.get("macs") or {}).items():
            for m in macs:
                found.setdefault(m, set()).add(int(vid))
    return {m: next(iter(s)) for m, s in found.items() if len(s) == 1}


def guess(v: dict, fdb: dict[str, list[str]] | None, by_mac: dict[str, int]) -> dict:
    """VLAN_BY_MAC_V1: port na uredjaju sa vise bridge-eva je u jednom od njih, dakle u jednom VLAN-u. To je onaj pod kojim svicevi vide
    adrese sa tog porta. Kad se adrese ne slazu, ne zakljucuje se nista."""
    if v["how"] != "split":
        return v
    ports = {}
    for i, macs in (fdb or {}).items():
        votes: dict[int, int] = {}
        for m in macs:
            if m in by_mac:
                votes[by_mac[m]] = votes.get(by_mac[m], 0) + 1
        if votes and max(votes.values()) >= 0.8 * sum(votes.values()):
            ports[i] = {"u": [max(votes, key=votes.get)], "t": []}
    return {**v, "ports": ports}


BRIDGE, VLAN_IF = "209", "135"                                        # ifType: bridge, l2vlan


def checked(v: dict, bports: dict[str, str] | None, types: dict[str, str]) -> dict:
    """open vazi samo kad je sigurno da su svi portovi u istom bridge-u. types: ifIndex -> ifType. Racuna se pri citanju, pa ne trazi novo skeniranje."""
    if v["how"] != "open":
        return v
    members, bridges = set((bports or {}).values()), sum(t == BRIDGE for t in types.values())
    one = bridges == 1 or (not bridges and len(members) == 2)
    return v if one and not any(types.get(i) == VLAN_IF for i in members) else {**v, "how": "split"}


def by_name(v: dict | None, ifname) -> dict | None:
    """Zapis iz topo_reads za mapu: portovi po nazivu interfejsa."""
    return v and {"how": v["how"], "ports": {ifname(i): p for i, p in v["ports"].items()}}


def names_of(reads: list[dict]) -> dict[str, str]:
    """Naziv VLAN-a za ceo tenant: onaj koji ima najvise sviceva."""
    count: dict[str, dict[str, int]] = {}
    for r in reads:
        for vid, name in (r.get("names") or {}).items():
            if not (vid == "1" and name.lower().replace(" ", "") in ("default", "defaultvlan")) and name.lower() not in (f"vlan{vid}", f"vlan{int(vid):04d}", vid):
                count.setdefault(vid, {}).setdefault(name, 0)
                count[vid][name] += 1
    return {vid: max(sorted(c), key=c.get) for vid, c in count.items()}
