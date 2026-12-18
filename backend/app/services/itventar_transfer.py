# app/services/itventar_transfer.py -- INVENTORY_TRANSFER_V1: salje inventar tenanta u njegov ITventar i tek onda ga povezuje
#
# Dok prenos traje, transakcija drzi bravu inventara tog tenanta, pa niko ne moze da upise izmenu koja ne bi bila preneta.
# ITventar sve upisuje jednom transakcijom i potvrdjuje samo ako mu se otisak svake tabele slaze sa nasim.
# Original ostaje u Server Manageru, sakriven iza veze i zakljucan za izmene (okidac inv_linked u schema.sql).
import json

import httpx

from app.database import get_pool
from app.services import itventar as itv
from app.services.crypto import decrypt, encrypt
from app.services.inventory_transfer import TABLES, digest, live_counts, same_format

NEEDS = "0.10.0"
PART = 8 * 1024 * 1024          # granica jednog zahteva; proxy ITventara prima 25 MB, a racun od 5 MB je u ovom obliku oko 10
ERR = "Inventar se upravo menja -- probaj ponovo za koji trenutak"


async def _lock(conn, tid: str):
    if not await conn.fetchval("SELECT pg_try_advisory_xact_lock(hashtext('inventory:' || $1::uuid::text))", tid):
        raise itv.ItvError(ERR)


async def _name(conn, tid: str) -> str:
    """Isti inventar = isti prenos: ponovljen pokusaj posle prekida ne salje dvaput."""
    rev = max([await conn.fetchval(f"SELECT coalesce(max(rev), 0) FROM {t} WHERE tenant_id=$1", tid) for t in TABLES])
    return f"{str(tid).lower()}:{rev}"


async def has_inventory(tid: str) -> bool:
    return any((await live_counts(await get_pool(), tid)).values())


async def _insert(conn, tid, slug, hostname, firm, token, main):
    await conn.execute("INSERT INTO itventar_links (tenant_id, slug, hostname, remote_tenant_id, token, main) VALUES ($1,$2,$3,$4,$5,$6)", tid, slug, hostname, firm, encrypt(token), main)


async def connect(tid: str, slug: str, hostname: str, token: str, firm: str, version: str, user: str, lang: str, main: bool) -> dict | None:
    """Povezuje tenant sa firmom. Ako tenant vec ima inventar, prvo ga prenosi i vraca broj prenetih stavki."""
    async with (await get_pool()).acquire() as conn, conn.transaction():
        await _lock(conn, tid)
        counts = await live_counts(conn, tid)
        if any(counts.values()):
            if itv.ver(version) < itv.ver(NEEDS):
                raise itv.ItvError("ITventar ovog klijenta je stara verzija -- prvo ga nadogradi")
            await _send(conn, tid, hostname, token, firm, user, lang)
        await _insert(conn, tid, slug, hostname, firm, token, main)
    return counts if any(counts.values()) else None


async def _send(conn, tid, hostname, token, firm, user, lang):
    async def api(method, path="", data=None):
        r = await itv.call(hostname, token, method, f"/api/service/transfer/{firm}{path}", user=user, edit=True, content=data.encode() if data else None,
                           headers={"content-type": "application/json", "accept-language": lang}, timeout=httpx.Timeout(270, connect=5))
        if r.status_code != 200:
            try:
                raise itv.ItvError(str(r.json()["detail"]))
            except (ValueError, KeyError, TypeError):
                raise itv.ItvError("ITventar je vratio neocekivan odgovor")
        return r.json()

    await same_format(conn)
    name = await _name(conn, tid)
    if (await api("POST", "/start", json.dumps({"id": name})))["done"]:
        return
    try:
        seq = 0
        for t, pk in TABLES.items():
            rows, size = [], 0
            async for r in conn.cursor(f"SELECT (to_jsonb(x) - 'tenant_id' - 'rev')::text FROM {t} x WHERE tenant_id=$1 ORDER BY {pk}", tid, prefetch=1 if t == "inv_purchase_files" else 50):
                row = r[0]
                if t == "inv_licenses":
                    d = json.loads(row)
                    d["key"] = decrypt(d.pop("key_enc"))
                    row = json.dumps(d)
                if rows and size + len(row) > PART:
                    await api("POST", f"/part/{seq}", f'{{"table":"{t}","rows":[{",".join(rows)}]}}')
                    rows, size, seq = [], 0, seq + 1
                rows.append(row)
                size += len(row)
            if rows:
                await api("POST", f"/part/{seq}", f'{{"table":"{t}","rows":[{",".join(rows)}]}}')
                seq += 1
        await api("POST", "/finish", json.dumps({"id": name, "parts": seq, "digest": await digest(conn, tid)}))
    except BaseException:
        try:
            await api("DELETE")
        except Exception:
            pass                 # ITventar nedovrsen prenos brise i sam
        raise


async def drop_original(tid: str) -> dict:
    """Trajno brise sakriveni original povezanog tenanta, tek kad ITventar potvrdi da je bas taj inventar primio."""
    async with (await get_pool()).acquire() as conn, conn.transaction():
        l = await conn.fetchrow("SELECT * FROM itventar_links WHERE tenant_id=$1 FOR UPDATE", tid)
        if not l:
            raise itv.ItvError("Tenant nije povezan sa ITventarom")
        await _lock(conn, tid)
        r = await itv.call(l["hostname"], decrypt(l["token"]), "POST", f"/api/service/transfer/{l['remote_tenant_id']}/start", edit=True,
                           headers={"content-type": "application/json"}, content=json.dumps({"id": await _name(conn, tid)}).encode())
        if r.status_code != 200 or not r.json().get("done"):
            raise itv.ItvError("ITventar nema potvrdu ovog prenosa -- stara kopija nije obrisana")
        counts = await live_counts(conn, tid)
        for t in reversed(TABLES):
            await conn.execute(f"DELETE FROM {t} WHERE tenant_id=$1", tid, timeout=120)
    return counts
