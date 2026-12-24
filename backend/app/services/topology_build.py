# app/services/topology_build.py -- TOPOLOGY_V1 (24.12.2026)
# Mapa mreze: iz onoga sto uredjaji vide (MAC tabele, LLDP, susedi) izdvaja direktne veze. Bez baze i bez mreze.
#
# Osnovno pravilo: A i B su direktno povezani ako ih nijedan treci uredjaj ne vidi na RAZLICITIM portovima (inace je on izmedju).
# LLDP je dokaz samo kad na portu postoji tacno jedan prepoznat sused: MikroTik kao susede prijavljuje celu L2 mrezu.
# Vise uredjaja koji se medjusobno vide na istom portu = deljeni segment: sektorska antena (zvezda oko AP-a) ili svic van nadzora.
# Redosled obrade je uvek sortiran -- isti podaci moraju da daju istu mapu.
from collections import defaultdict
from dataclasses import dataclass, field
from itertools import combinations

BRIDGING = ("router", "switch", "ap")
MAX_SHARED = 3                 # toliko mogucih naziva se nudi za svic koji se ne predstavlja


@dataclass
class Facts:
    nodes: dict[str, dict]                                         # id -> {kind, ext, hub}; ext = van nadzora, hub = predstavlja se kao svic
    sees: dict[str, dict[str, str]] = field(default_factory=dict)  # uredjaj -> {drugi: port na kom ga vidi}
    lldp: dict[tuple[str, str], str] = field(default_factory=dict) # (uredjaj, sused) -> port, samo jednoznacni
    radio: set[tuple[str, str]] = field(default_factory=set)       # (uredjaj, port) koji je bezicni
    ap: set[str] = field(default_factory=set)                      # radio radi kao AP (centar sektorske antene)
    vm: dict[str, str] = field(default_factory=dict)               # virtuelna masina -> hipervizor (veza iz forme servera)


def _cliques(adj: dict[str, set[str]], nodes: set[str]) -> list[list[str]]:
    out: list[list[str]] = []

    def go(r: set[str], p: set[str], x: set[str]):
        if not p and not x:
            if len(r) > 1:
                out.append(sorted(r))
            return
        pivot = max(sorted(p | x), key=lambda v: len(adj[v] & p))
        for v in sorted(p - adj[pivot]):
            go(r | {v}, p & adj[v], x & adj[v])
            p, x = p - {v}, x | {v}
    go(set(), set(nodes), set())
    return sorted(out)


def build(f: Facts) -> dict:
    """-> {"links": [{a, b, pa, pb, proof, wifi}], "shared": {id: {names}}}. proof: lldp | mac | vm."""
    vms = {v for v, h in f.vm.items() if v in f.nodes and h in f.nodes and v != h}
    nodes = set(f.nodes) - vms
    sees = {a: {b: p for b, p in f.sees.get(a, {}).items() if b in nodes and b != a} for a in nodes}
    lldp = {(a, b): p for (a, b), p in f.lldp.items() if a in nodes and b in nodes and a != b}
    ext = {n for n in nodes if f.nodes[n].get("ext")}
    hub = {n for n in ext if f.nodes[n].get("hub")}
    bridge = {n for n in nodes if sees[n]}
    proven = {frozenset(k) for k in lldp}

    def port(a, b):
        return lldp.get((a, b)) or sees[a].get(b)

    def between(a, b) -> bool:
        return any(z not in (a, b) and a in sees[z] and b in sees[z] and sees[z][a] != sees[z][b] for z in bridge)

    adj: dict[str, set[str]] = defaultdict(set)

    def join(a, b):
        adj[a].add(b)
        adj[b].add(a)

    def cut(a, b):
        adj[a].discard(b)
        adj[b].discard(a)

    for a, b in combinations(sorted(nodes), 2):
        if frozenset((a, b)) in proven or ((b in sees[a] or a in sees[b]) and not between(a, b)):
            join(a, b)

    # na portu sa potvrdjenim susedom svi ostali su iza njega
    for a, z in sorted({k for q in lldp for k in (q, q[::-1])}):
        for b in sorted(adj[a]):
            if b != z and (b in bridge or b in ext) and z in bridge and frozenset((a, b)) not in proven \
                    and sees[a].get(b) is not None and sees[a].get(b) == port(a, z):
                cut(a, b)

    # svic se ne moze videti "u vazduhu": ako je vidjen kroz radio, on je iza uredjaja na drugom kraju linka
    for h in sorted(hub):
        for a in sorted(adj[h]):
            p = sees[a].get(h)
            if (a, p) in f.radio and any(sees[a].get(b) == p for b in adj[a] if b != h and b not in ext):
                cut(a, h)

    # uredjaj van nadzora: clan segmenta je i onaj ko ga sam ne vidi, a ostale clanove gleda kroz isti port
    changed = True
    while changed:
        changed = False
        for z in sorted(ext):
            for w in sorted(nodes - {z} - adj[z]):
                common = {y for y in adj[z] & adj[w] if y not in ext}
                if len(common) < 2 or z in sees[w] or len({sees[w].get(y) for y in common}) != 1 or between(z, w):
                    continue
                way = next(iter({sees[w].get(y) for y in common}))
                if way is not None and any(sees[w].get(y) == way for y in nodes if frozenset((w, y)) in proven):
                    continue
                join(z, w)
                changed = True

    # vise uredjaja van nadzora u istom segmentu: centar je onaj koji je svic, ostali vise na njemu
    for h in sorted(hub):
        for z in sorted(ext - hub):
            if len((adj[h] | {h}) & adj[z]) > 1:
                for y in sorted(adj[z]):
                    cut(z, y)
                join(h, z)

    links: dict[tuple[str, str], dict] = {}
    shared: dict[str, dict] = {}

    def add(a, b, proof=None):
        if a > b:
            a, b = b, a
        pa, pb = (port(a, b), port(b, a)) if a in nodes and b in nodes else (None, None)
        links[(a, b)] = {"a": a, "b": b, "pa": pa, "pb": pb, "proof": proof or ("lldp" if frozenset((a, b)) in proven else "mac"),
                         "wifi": (a, pa) in f.radio or (b, pb) in f.radio}

    segments = []
    for c in _cliques(adj, nodes):
        if len(c) == 2:
            add(*c)
        else:
            segments.append(c)

    near = defaultdict(int)
    for a, b in links:
        near[a] += 1
        near[b] += 1
    for s in segments:
        radio = [n for n in s if any((n, port(n, y)) in f.radio for y in s if y != n)]
        blind = [n for n in s if n in ext] or [n for n in s if not sees[n] and f.nodes[n].get("kind") in ("router", "switch")]
        if len(radio) == len([n for n in s if sees[n]]) and radio:
            center = min(radio, key=lambda n: (n not in f.ap, -near[n], n))
        elif len(blind) == 1 or any(n in hub for n in blind):
            center = min(blind, key=lambda n: (n not in hub, n))
        else:
            center = None
        if center:
            for n in s:
                if n != center:
                    add(center, n)
            continue
        sid = "s:" + s[0]
        while sid in shared:
            sid += "'"
        shared[sid] = {"names": sorted(n for n in s if n in ext)[:MAX_SHARED]}
        for n in s:
            p = next((port(n, y) for y in s if y != n and port(n, y)), None)
            links[(n, sid)] = {"a": n, "b": sid, "pa": p, "pb": None, "proof": "mac", "wifi": (n, p) in f.radio}

    # Jedan port = jedan kabl. Kad na istom zicanom portu ostane vise suseda, jedan je prvi, a ostali su iza njega. Desava se kad prvi
    # ume da prosledi saobracaj, ali u trenutku skeniranja nije imao adresu drugog u svojoj tabeli.
    def first(up, p, near_) -> str | None:
        tests = (lambda n: n in shared, lambda n: frozenset((up, n)) in proven, lambda n: n in hub,
                 lambda n: n in bridge and (f.nodes[n].get("kind") in ("router", "switch") or any(q != sees[n].get(up) for q in sees[n].values())),
                 lambda n: n in nodes and f.nodes[n].get("kind") == "hyper")
        for ok in tests:
            hit = [n for n in near_ if ok(n)]
            if hit:
                return hit[0] if len(hit) == 1 else None
        return None

    for _ in range(4 * len(links) + 1):
        by_port = defaultdict(set)
        for (a, b), ln in links.items():
            if ln["wifi"]:
                continue
            for up, down, p in ((a, b, ln["pa"]), (b, a, ln["pb"])):
                if p and up in bridge and (up, p) not in f.radio:
                    by_port[(up, p)].add(down)
        many = sorted(k for k, v in by_port.items() if len(v) > 1)
        if not many:
            break
        up, p = many[0]
        down = sorted(by_port[(up, p)])
        host = first(up, p, down)
        if host is None:
            host = f"s:{up}:{p}"                      # ne zna se ko je prvi: verovatno svic van nadzora
            shared[host] = {"names": [], "port": True}
            links[(up, host)] = {"a": up, "b": host, "pa": p, "pb": None, "proof": "mac", "wifi": False}
        for n in down:
            if n == host:
                continue
            old = links.pop((up, n), None) or links.pop((n, up))
            own = old["pb"] if old["a"] == up else old["pa"]
            if (host, n) in links or (n, host) in links:
                continue
            mine = port(host, n) if host in nodes and n in nodes else None
            a, b, pa, pb = (n, host, own, mine) if host in shared or n < host else (host, n, mine, own)
            links[(a, b)] = {"a": a, "b": b, "pa": pa, "pb": pb, "proof": "mac", "wifi": False}

    for v in sorted(vms):
        links[(f.vm[v], v)] = {"a": f.vm[v], "b": v, "pa": None, "pb": None, "proof": "vm", "wifi": False}
    return {"links": [links[k] for k in sorted(links)], "shared": shared}
