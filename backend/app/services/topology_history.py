# app/services/topology_history.py -- TOPOLOGY_HISTORY_V1 (25.12.2026)
# Ranije veze na mapi mreze (topo_link_history). Tabela drzi i vazece veze (ended IS NULL), pa se posle svake izmene uporedi sa
# onim sto mapa sada prikazuje: ono cega vise nema dobija datum i razlog. Naziv, adresa i lokacija su prepisani u red, da ostanu i
# kad se uredjaj obrise. Ista veza (isti uredjaji i portovi) je uvek jedan red: kad se vrati, red opet postaje vazeci.
#
#   - VM i veze ka pretpostavljenom cvoru (s:) se ne pamte; sto je iza pretpostavljenog svica na portu, pamti se kao da je na tom portu
#   - uredjaj koji promeni oznaku (x: upisan u listu, "to je uredjaj iz nadzora") ostaje isti red, prepoznaje se po nazivu
#   - veza dodata pa obrisana za manje od SHORT je greska u unosu i ne pamti se
import logging
from datetime import datetime, timedelta, timezone

from app.config import get_settings
from app.database import execute, fetch, fetchrow, get_pool
from app.services import topology as topo
from app.services.topology_edit import apply

logger = logging.getLogger(__name__)
SHORT = timedelta(minutes=10)
COLS = ("a", "b", "an", "bn", "aip", "bip", "al", "bl", "pa", "pb", "medium", "proof")
DELETED = ("networkdevice.delete", "nas.delete", "ups.delete", "server.delete", "topology.device_delete")


def _key(name) -> str:
    return " ".join(str(name or "").lower().split())


def flat(links: list[dict], shared: dict) -> list[dict]:
    """Veze izmedju pravih uredjaja; pretpostavljeni svic na portu (s:<uredjaj>:<port>) se preskace."""
    out, hosts = [], {}
    for ln in links:
        ends = ((ln["a"], ln["pa"], ln["b"]), (ln["b"], ln["pb"], ln["a"]))
        for n, p, s in ends:
            if s.startswith("s:") and p and s.startswith(f"s:{n}:") and shared.get(s, {}).get("port"):
                hosts[s] = (n, p)
    for ln in links:
        if ln["proof"] == "vm":
            continue
        a, pa, b, pb = ln["a"], ln["pa"], ln["b"], ln["pb"]
        for s, n, p in ((a, b, pb), (b, a, pa)):
            if s in hosts and n != hosts[s][0]:
                a, pa, b, pb = *hosts[s], n, p
        if a.startswith("s:") or b.startswith("s:"):
            continue
        if a > b:
            a, pa, b, pb = b, pb, a, pa
        out.append({"a": a, "b": b, "pa": pa, "pb": pb, "proof": ln["proof"], "medium": ln.get("medium") or ("wifi" if ln["wifi"] else "fiber" if ln["fiber"] else None)})
    return out


def _turn(c: dict) -> dict:
    return {**c, **{x + s: c[y + s] for x, y in (("a", "b"), ("b", "a")) for s in ("", "n", "ip", "l")}, "pa": c["pb"], "pb": c["pa"]}


def match(rows: list[dict], cur: list[dict]) -> tuple[list[tuple[dict, dict]], list[dict], list[dict]]:
    """-> ([(red, veza)], redovi bez veze, veze bez reda). Veza je okrenuta kao red. Nepoznat port odgovara svakom."""
    ids = lambda r, c: (r["a"], r["b"]) == (c["a"], c["b"])          # red je mozda okrenut drugacije od veze
    named = lambda r, c: r["an"] and r["bn"] and (_key(r["an"]), _key(r["bn"])) == (_key(c["an"]), _key(c["bn"]))
    same = lambda r, c: (r["pa"], r["pb"]) == (c["pa"], c["pb"])
    fits = lambda r, c: all(not x or not y or x == y for x, y in ((r["pa"], c["pa"]), (r["pb"], c["pb"])))
    pairs, rows, cur = [], list(rows), list(cur)
    for who in (ids, named):
        for ports in (same, fits):
            for r in list(rows):
                hit = next(((c, v) for c in cur for v in (c, _turn(c)) if who(r, v) and ports(r, v)), None)
                if hit:
                    pairs.append((r, hit[1]))
                    rows.remove(r)
                    cur.remove(hit[0])
    return pairs, rows, cur


async def _now(tid: str) -> tuple[dict, list[dict], dict]:
    """-> ({id: {name, ip, location}}, vazece veze, {oznaka iz skeniranja: uredjaj iz liste})"""
    objects, graph, added, rows, over = await topo.sources(tid, await fetchrow("SELECT graph FROM topo_scans WHERE tenant_id=$1", tid))
    links = apply(graph["links"], rows)
    loc = topo.place({**objects, **added}, links, over)
    info = {n: {"name": o["name"], "ip": str(o.get("ip") or "").split("/")[0] or None, "location": loc.get(n)} for n, o in {**graph["ext"], **objects, **added}.items()}
    cur = [{**c, **{f"{s}n": info[c[s]]["name"] for s in "ab"}, **{f"{s}ip": info[c[s]]["ip"] for s in "ab"}, **{f"{s}l": info[c[s]]["location"] for s in "ab"}}
           for c in flat(links, graph["shared"]) if c["a"] in info and c["b"] in info]
    return info, cur, {n: o["same"] for n, o in over.items() if o["same"]}


async def sync(tid: str, by: str | None = None, scan: bool = False):
    """Uporedi istoriju sa mapom. by: ko je menjao; scan: razlika je iz skeniranja. Greska ovde ne sme da obori izmenu mape."""
    try:
        async with (await get_pool()).acquire() as con, con.transaction():
            await con.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"topohist:{tid}")
            info, cur, alias = await _now(tid)
            now = datetime.now(timezone.utc)
            rows = [dict(r) for r in await con.fetch("SELECT * FROM topo_link_history WHERE tenant_id=$1 ORDER BY ended DESC NULLS FIRST, id", tid)]
            first = not rows
            was = {r["id"]: (r["a"], r["b"]) for r in rows}
            for r in rows:                      # uredjaj je upisan u listu: ista veza, nova oznaka
                for s in "ab":
                    n = r[s]
                    r[s] = alias.get(n) or (f"n:{n[2:]}" if n.startswith("m:") and n not in info and f"n:{n[2:]}" in info else n)
            pairs, gone, new = match([r for r in rows if r["ended"] is None], cur)
            back, new = _reopen(rows, new)
            for r, c in pairs + back:
                c = {**c, "pa": c["pa"] or r["pa"], "pb": c["pb"] or r["pb"]}
                if r["ended"] is not None or was[r["id"]] != (c["a"], c["b"]) or any(r[k] != c[k] for k in COLS):
                    await con.execute(f"UPDATE topo_link_history SET ended=NULL, reason=NULL, by=NULL, {', '.join(f'{k}=${i}' for i, k in enumerate(COLS, 2))} WHERE id=$1", r["id"], *[c[k] for k in COLS])
            for c in new:
                await con.execute(f"INSERT INTO topo_link_history (tenant_id, since, {', '.join(COLS)}) VALUES ($1, $2, {', '.join(f'${i}' for i in range(3, 3 + len(COLS)))})",
                                  tid, None if first else now, *[c[k] for k in COLS])
            for r in gone:
                if r["since"] and now - r["since"] < SHORT:
                    await con.execute("DELETE FROM topo_link_history WHERE id=$1", r["id"])
                    continue
                lost = any(r[s][:2] in ("n:", "v:", "h:", "u:", "m:") and r[s] not in info for s in "ab")
                moved = any({c["a"], c["b"]} == {r["a"], r["b"]} for c in cur)
                await con.execute("UPDATE topo_link_history SET ended=$2, reason=$3, by=$4 WHERE id=$1", r["id"], now,
                                  "device" if lost else "port" if moved else "scan" if scan else "manual" if by else "other", by)
            if first:
                await _from_log(con, tid, info, cur)
    except Exception:
        logger.exception(f"Mapa mreze: istorija veza nije upisana za {tid}")


def _reopen(rows: list[dict], new: list[dict]) -> tuple[list, list]:
    """Veza koja je vec bila na istim portovima nastavlja svoj red."""
    back, rest = [], []
    old = [r for r in rows if r["ended"] is not None]
    for c in new:
        hit = next(((r, v) for r in old for v in (c, _turn(c)) if (r["a"], r["b"], r["pa"], r["pb"]) == (v["a"], v["b"], v["pa"], v["pb"])), None)
        if hit:
            old.remove(hit[0])
            back.append(hit)
        else:
            rest.append(c)
    return back, rest


async def _from_log(con, tid: str, info: dict, cur: list[dict]):
    """Prvo pokretanje: rucne veze iz Logova koje vise ne vaze. U logu su samo nazivi i portovi."""
    byname = {}
    for n, o in info.items():
        byname.setdefault(_key(o["name"]), []).append(n)
    ident = lambda name: (byname.get(_key(name)) or [""])[0] if len(byname.get(_key(name)) or []) == 1 else ""
    live = {frozenset([(_key(c["an"]), c["pa"]), (_key(c["bn"]), c["pb"])]) for c in cur}
    open_, found = {}, {}

    def end(k, at, reason, by):
        v = open_.pop(k, None)
        if v and frozenset([(_key(v["an"]), v["pa"]), (_key(v["bn"]), v["pb"])]) not in live and (v["pa"] or v["pb"]):
            found[(k, v["pa"], v["pb"])] = {**v, "ended": at, "reason": reason, "by": by}
    for r in await con.fetch("""SELECT occurred_at AS at, action, username, details FROM audit_log WHERE tenant_id=$1 AND success
                                  AND (action IN ('topology.link_set', 'topology.link_delete', 'topology.link_reset') OR action = ANY($2)) ORDER BY occurred_at, id""", tid, list(DELETED)):
        d = r["details"] or {}
        name = str(d.get("name") or "")
        if r["action"] in DELETED:
            for k in [k for k in open_ if _key(name) in k]:
                end(k, r["at"], "device", r["username"])
            continue
        ends = name.split(" – ")
        if len(ends) != 2:
            continue
        k = frozenset(map(_key, ends))
        if r["action"] != "topology.link_set":
            end(k, r["at"], "manual", r["username"])
            continue
        pa, pb = [str(p or "").strip() or None for p in (list(d.get("ports") or []) + [None, None])[:2]]
        old = open_.get(k)
        if old and _key(old["an"]) != _key(ends[0]):
            old = _turn({**old, "aip": None, "bip": None, "al": None, "bl": None})
        if old and (old["pa"], old["pb"]) != (pa, pb):
            end(k, r["at"], "port", r["username"])
        since = old["since"] if old and (old["pa"], old["pb"]) == (pa, pb) else r["at"]
        open_[k] = {"an": ends[0], "bn": ends[1], "pa": pa, "pb": pb, "since": since, "a": ident(ends[0]), "b": ident(ends[1])}
    for k in list(open_):
        end(k, datetime.now(timezone.utc), "other", None)
    for v in found.values():
        if v["ended"] - v["since"] < SHORT and v["reason"] == "manual":
            continue
        await con.execute("""INSERT INTO topo_link_history (tenant_id, a, b, an, bn, al, bl, aip, bip, pa, pb, proof, since, ended, reason, by)
                             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual',$12,$13,$14,$15)""", tid, v["a"], v["b"], v["an"], v["bn"],
                          *[(info.get(v[s]) or {}).get(f) for f in ("location", "ip") for s in "ab"], v["pa"], v["pb"], v["since"], v["ended"], v["reason"], v["by"])


async def past(tid: str, node: str | None = None) -> list[dict]:
    """Ranije veze, najnovije prve. a/b je uredjaj koji je sada na mapi ili u nadzoru: isti, ili drugi sa istom adresom ili nazivom
    (npr. NAS koji je pre bio mrezni uredjaj); None = takvog vise nema."""
    info, _cur, alias = await _now(tid)
    ips, names = {}, {}
    for n, o in info.items():
        ips.setdefault(o["ip"], []).append(n)
        names.setdefault(_key(o["name"]), []).append(n)

    def who(r, s):
        n = alias.get(r[s], r[s])
        if n in info:
            return n
        for table, k in ((ips, r[f"{s}ip"]), (names, _key(r[f"{s}n"]))):
            hit = table.get(k) if k else None
            if hit and len(hit) == 1:
                return hit[0]
        return None
    out = []
    for r in await fetch("SELECT * FROM topo_link_history WHERE tenant_id=$1 AND ended IS NOT NULL ORDER BY ended DESC, id LIMIT 2000", tid):
        r = dict(r)
        a, b = who(r, "a"), who(r, "b")
        if not node or node in (a, b):
            out.append({"id": r["id"], "a": a, "b": b if b != a else None, **{k: r[k] for k in ("an", "bn", "al", "bl", "pa", "pb", "medium", "since", "ended", "reason", "by")}})
    return out


async def current(tid: str, node: str) -> list[dict]:
    """Sta je sada povezano sa uredjajem: [{name, port na drugom, own}]"""
    _info, cur, _alias = await _now(tid)
    return [{"name": v["bn"], "port": v["pb"], "own": v["pa"]} for c in cur for v in (c, _turn(c)) if v["a"] == node]


async def tidy():
    """Uz retention: hvata i izmene napravljene van mape (npr. promenjen naziv) i brise staro."""
    await execute("DELETE FROM topo_link_history WHERE ended < NOW() - make_interval(days => $1)", get_settings().topo_history_days)
    for t in await fetch("SELECT id FROM tenants t WHERE EXISTS (SELECT 1 FROM topo_scans s WHERE s.tenant_id=t.id) OR EXISTS (SELECT 1 FROM topo_links l WHERE l.tenant_id=t.id)"):
        await sync(str(t["id"]))
