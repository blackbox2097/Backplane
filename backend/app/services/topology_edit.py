# app/services/topology_edit.py -- TOPOLOGY_EDIT_V1 (24.12.2026)
# Rucne izmene preko rezultata skeniranja. Bez baze: ulaz su veze iz skeniranja i redovi topo_links, izlaz veze za prikaz.
#
#   - rucna veza zamenjuje skeniranu izmedju istih uredjaja; obrisana (hidden) se ne vraca
#   - jedan zican port = jedan kabl: ako je korisnik rekao sta je na portu, ono sto je skeniranje nalazilo na njemu ide iza tog uredjaja.
#     Zato je dovoljno dodati svic na port 43, pa uredjaji koji su bili na 43 sami predju iza njega
#   - server, NAS ili UPS koji je rucno vezan za opremu ostaje samo tu, osim kad je veza dodatna (extra): ona ne dira skenirane
#   - VPN nije kabl: ne zauzima port, a kao ni druge veze ka drugoj mapi (away) ne odredjuje mesto uredjaja (TOPOLOGY_SITES_V1)
#   - izmedju ista dva uredjaja moze da bude vise kablova (TOPOLOGY_MULTI_V1): n = 0 je glavni, ostali se samo dodaju uz njega
#   - pretpostavljeni cvor (s:) na tom portu nestaje: rucno dodat uredjaj je njegovo pravo ime


def pair(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a < b else (b, a)


def _link(a, b, pa=None, pb=None, **rest) -> dict:
    if a > b:
        a, b, pa, pb = b, a, pb, pa
    return {"a": a, "b": b, "pa": pa, "pb": pb, "proof": "mac", "wifi": False, "fiber": False, **rest}


def _ends(ln):
    return (ln["a"], ln["pa"], ln["b"], ln["pb"]), (ln["b"], ln["pb"], ln["a"], ln["pa"])


def apply(scanned: list[dict], rows: list[dict]) -> list[dict]:
    """scanned: graph["links"]; rows: topo_links ciji oba uredjaja postoje. Ulaz se ne menja."""
    # krajevi uvek istim redom kao u topo_links (skeniranje ih za servere i VM ne uređuje)
    links = {pair(ln["a"], ln["b"]): _link(**ln) for ln in sorted(scanned, key=lambda v: (v["a"], v["b"]))}
    hidden = {(r["a"], r["b"]) for r in rows if r["hidden"]}
    for k in hidden:
        links.pop(k, None)
    manual, more = {}, []                                         # glavne veze po paru; dodatni kablovi izmedju istih uredjaja
    for r in sorted((r for r in rows if not r["hidden"]), key=lambda v: (v["a"], v["b"], v["n"])):
        k = (r["a"], r["b"])
        old = links.get(k) or {}
        med = r["medium"]
        ln = {"a": r["a"], "b": r["b"], "pa": r["pa"], "pb": r["pb"], "proof": "manual", "speedSet": r["speed"],
                     "medium": med, "wifi": med == "wifi" if med else bool(old.get("wifi")), "fiber": med == "fiber" if med else bool(old.get("fiber")), "n": r["n"],
              "vpn": med == "vpn", "away": r["away"] or med == "vpn"}
        if k in manual:
            more.append(ln)
        else:
            links[k] = manual[k] = ln

    holds = {}                                                    # (uredjaj, port) -> ko je rucno stavljen na njega
    for ln in [*manual.values(), *more]:
        if not ln["wifi"] and not ln["vpn"]:
            for up, p, down, _q in _ends(ln):
                if p:
                    holds.setdefault((up, p), down)

    # server, NAS i UPS imaju jedno mesto: kad ga korisnik odredi, skenirano otpada (oznaka pretpostavljenog cvora se menja od skeniranja do skeniranja)
    place = {(r["a"], r["b"]) for r in rows if not r["hidden"] and not r["extra"] and r["medium"] != "vpn"}
    fixed = {n for k in place for n, o in (k, k[::-1]) if n[0] in "vhu" and o[0] in "nmxs"}
    for k in [k for k in links if k not in manual and any(n in fixed and o[0] in "nxs" for n, o in (k, k[::-1]))]:
        del links[k]

    def put(host, n, own):
        """Uredjaj n prelazi iza host-a; svoj port zadrzava."""
        k = pair(host, n)
        if host != n and k not in links and k not in hidden and n not in fixed:
            links[k] = _link(host, n, None, own)

    # pretpostavljeni cvorovi: rucni sused na istom portu preuzima sve sto je iza njih
    for s in sorted({n for k in links for n in k if n.startswith("s:")}):
        around = sorted((e for k, ln in links.items() if s in k and k not in manual for e in _ends(ln) if e[2] == s), key=lambda e: e[0])
        host = next((holds[(n, p)] for n, p, _s, _q in around if (n, p) in holds), None)
        if host is None:
            # port nije poznat: isti uredjaj je sa istim susedima i rucno vezan
            near = [{a if b == n else b for a, b in place if n in (a, b)} for n, *_ in around]
            both = sorted({m for x in near for m in x if m.startswith("m:") and sum(m in y for y in near) > 1})
            host = both[0] if both else None
        if host is None or host == s:
            continue
        for n, p, _s, _q in around:
            links.pop(pair(n, s), None)
            put(host, n, p)

    for k in sorted(links):
        ln = links.get(k)
        if ln is None or k in manual or ln["wifi"]:
            continue
        moves = [(holds[(up, p)], down, q) for up, p, down, q in _ends(ln) if p and (up, p) in holds and holds[(up, p)] != down]
        if not moves:
            continue
        del links[k]
        if len(moves) == 1:                                       # oba kraja rucno zauzeta: kabl izmedju njih ne postoji
            put(*moves[0])

    # pretpostavljeni cvor sa jednim susedom nema smisla
    for s in {n for k in links for n in k if n.startswith("s:")}:
        mine = [k for k in links if s in k]
        if len(mine) < 2 and mine[0] not in manual:
            del links[mine[0]]
    return sorted([*links.values(), *more], key=lambda ln: (ln["a"], ln["b"], ln.get("n", 0)))


def merge(old: dict, new: dict, region: set[str], keep: set[str] = frozenset()) -> dict:
    """Graf posle skeniranja jedne mape: veze koje dodiruju region su iz novog, ostale iz starog.
    keep: uredjaji sa rucnom vezom. Ostaju i kad ih skeniranje nije naslo, jer bi inace nestala i rucna veza."""
    touch = lambda ln: ln["a"] in region or ln["b"] in region
    kept, fresh = [ln for ln in old["links"] if not touch(ln)], [ln for ln in new["links"] if touch(ln)]
    ends = lambda links: {n for ln in links for n in (ln["a"], ln["b"])}
    a, b = ends(kept), ends(fresh)
    pick = lambda k: {n: v for n, v in old[k].items() if n in a or n in keep} | {n: v for n, v in new[k].items() if n in b or n in keep}
    return {"links": sorted(kept + fresh, key=lambda v: (v["a"], v["b"])), "shared": pick("shared"), "ext": pick("ext"),
            "clients": {n: v for n, v in old["clients"].items() if n not in region} | {n: v for n, v in new["clients"].items() if n in region}}
