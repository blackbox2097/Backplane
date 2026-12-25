# app/services/locations.py -- LOCATIONS_V1 (25.12.2026)
# Spisak lokacija tenanta (network_locations), zajednicki za Mrezne uredjaje i mapu mreze. Na uredjajima lokacija ostaje tekst
# (location), pa se pri promeni naziva menja svuda. Lokacije i rackovi (infra_sites) su za sada odvojeni.
from collections import Counter

from app.database import fetch, fetchrow
from app.services import topology as topo
from app.services.topology_edit import apply

# tabele u kojima je lokacija tekst: (tabela, da li je deo mape)
DEVICES = ("network_devices", "ups_devices", "nas_devices")
MAP = ("topo_maps", "topo_positions", "topo_groups", "topo_devices", "topo_nodes")


async def names(tid: str) -> list[str]:
    """Redom kojim ih je korisnik slozio, a ostale po abecedi."""
    return [r["name"] for r in await fetch("SELECT name FROM network_locations WHERE tenant_id=$1 ORDER BY sort NULLS LAST, lower(name)", tid)]


async def ensure(con, tid: str, name: str | None):
    if name:
        await con.execute("INSERT INTO network_locations (tenant_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING", tid, name)


async def usage(tid: str) -> Counter:
    """Lokacija -> koliko je uredjaja na njoj, u listi ili na mapi."""
    scan = await fetchrow("SELECT graph FROM topo_scans WHERE tenant_id=$1", tid)
    objects, graph, added, rows, over = await topo.sources(tid, scan)
    where = {(n, x) for n, x in topo.place({**objects, **added}, apply(graph["links"], rows), over).items() if not n.startswith("s:")}
    where |= {(n, o["location"]) for n, o in objects.items() if o.get("location")}      # prebacen na drugu mapu, ali po listi je i dalje ovde
    return Counter(x for _n, x in where)


async def rename(con, tid: str, pairs: list[tuple[str, str]]):
    """Vise promena odjednom (i zamena naziva dve lokacije), zato preko privremenog naziva."""
    async def move(old: str, new: str):
        for t in DEVICES:
            await con.execute(f"UPDATE {t} SET location=$3 WHERE tenant_id=$1 AND btrim(location)=$2", tid, old, new)
        for t in MAP:
            await con.execute(f"UPDATE {t} SET location=$3 WHERE tenant_id=$1 AND location=$2", tid, old, new)
        await con.execute("UPDATE topo_link_history SET al=CASE WHEN al=$2 THEN $3 ELSE al END, bl=CASE WHEN bl=$2 THEN $3 ELSE bl END WHERE tenant_id=$1 AND $2 IN (al, bl)", tid, old, new)
        await con.execute("UPDATE topo_positions SET node='e:' || $3 WHERE tenant_id=$1 AND node='e:' || $2", tid, old, new)
        await con.execute("UPDATE network_locations SET name=$3 WHERE tenant_id=$1 AND name=$2", tid, old, new)
    tmp = [(old, f"\x01{i}", new) for i, (old, new) in enumerate(pairs)]
    for old, t, _new in tmp:
        await move(old, t)
    for _old, t, new in tmp:
        # ostaci mape koja se nekad tako zvala
        await con.execute("DELETE FROM topo_maps WHERE tenant_id=$1 AND location=$2", tid, new)
        await con.execute("DELETE FROM topo_positions WHERE tenant_id=$1 AND (location=$2 OR node='e:' || $2)", tid, new)
        await move(t, new)
        await con.execute("UPDATE topo_maps SET title=NULL WHERE tenant_id=$1 AND location=$2", tid, new)      # naziv taba je sada naziv lokacije
