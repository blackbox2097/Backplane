# app/services/transfer.py -- INVENTORY_TRANSFER_V1 (0.9.0): prijem inventara iz Server Managera
# Delovi se prvo odlazu u transfer_parts, a finish ih upisuje jednom transakcijom: ili sve, ili nista. Upisuje se samo u praznu
# firmu, sa istim UUID-ovima, a potvrda ide tek kad se otisak svake tabele slaze sa onim koji je poslao Server Manager.
import json
import logging

import asyncpg
from fastapi import HTTPException

from app.database import execute, fetch, fetchrow, get_pool
from app.services.crypto import encrypt
from app.services.inventory_transfer import TABLES, digest, live_counts, same_format

logger = logging.getLogger(__name__)
OLD = "ITventar ovog klijenta je stara verzija -- prvo ga nadogradi"
FULL = "Firma u ITventaru vec ima podatke -- prenos je moguc samo u praznu firmu"


async def _need_empty(conn, firm: str):
    n = await live_counts(conn, firm)
    if any(n.values()) or await conn.fetchval("SELECT EXISTS (SELECT 1 FROM inv_refs WHERE tenant_id=$1 AND deleted_at IS NULL)", firm):
        raise HTTPException(409, FULL)


async def start(firm: str, name: str) -> bool:
    """True = bas ovaj inventar je vec prenet (odgovor je ranije izgubljen ili se veza vraca), pa nema sta da se salje."""
    if await fetchrow("SELECT 1 FROM transfers WHERE tenant_id=$1 AND name=$2", firm, name):
        return True
    async with (await get_pool()).acquire() as conn:
        await _need_empty(conn, firm)
    await cancel(firm)
    return False


async def cancel(firm: str):
    await execute("DELETE FROM transfer_parts WHERE tenant_id=$1", firm)


async def part(firm: str, seq: int, data: dict):
    t, rows = data.get("table"), data.get("rows")
    if t not in TABLES or not isinstance(rows, list) or not rows or not all(isinstance(r, dict) for r in rows):
        raise HTTPException(400, "Neispravan prenos")
    if t == "inv_licenses":
        rows = [{**{k: v for k, v in r.items() if k != "key"}, "key_enc": encrypt(r.get("key"))} for r in rows]
    have = {r[0] for r in await fetch("SELECT attname::text FROM pg_attribute WHERE attrelid=$1::text::regclass AND attnum > 0 AND NOT attisdropped", t)}
    if any(r.keys() != rows[0].keys() for r in rows) or {"tenant_id", "rev"} & rows[0].keys():
        raise HTTPException(400, "Neispravan prenos")
    if not rows[0].keys() <= have:      # Server Manager ima polje koje ova verzija nema
        raise HTTPException(409, OLD)
    await execute("INSERT INTO transfer_parts (tenant_id, seq, tbl, rows) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, seq) DO UPDATE SET tbl=$3, rows=$4", firm, seq, t, json.dumps(rows))


async def finish(firm: str, name: str, parts: int, want: dict) -> dict:
    try:
        async with (await get_pool()).acquire() as conn, conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(hashtext('inventory:' || $1::uuid::text))", firm)
            await _need_empty(conn, firm)
            await same_format(conn)
            if await conn.fetchval("SELECT count(*) FROM transfer_parts WHERE tenant_id=$1", firm) != parts:
                raise HTTPException(409, "Prenos nije potpun -- pokreni ga ponovo")
            before = await conn.fetchval("SELECT nextval('inv_change_seq')")
            sent = {}
            for seq, t in [tuple(r) for r in await conn.fetch("SELECT seq, tbl FROM transfer_parts WHERE tenant_id=$1 ORDER BY seq", firm)]:
                cols = [r[0] for r in await conn.fetch("SELECT jsonb_object_keys(rows::jsonb->0) FROM transfer_parts WHERE tenant_id=$1 AND seq=$2", firm, seq)]
                sent[t] = cols
                names = ", ".join(f'"{c}"' for c in cols)      # proverene u part()
                same = " ON CONFLICT (tenant_id) DO UPDATE SET " + ", ".join(f'"{c}"=EXCLUDED."{c}"' for c in cols) if t == "inv_company" else ""
                await conn.execute(f"""INSERT INTO {t} (tenant_id, {names}) SELECT $1, {', '.join(f'r."{c}"' for c in cols)}
                                       FROM transfer_parts p, jsonb_populate_recordset(NULL::{t}, p.rows::jsonb) r WHERE p.tenant_id=$1 AND p.seq=$2{same}""", firm, seq, timeout=250)
            got = await digest(conn, firm, before, sent)
            bad = [t for t in TABLES if got[t] != want.get(t)]
            if bad:
                logger.error(f"Prenos {name}: ne slaze se {', '.join(f'{t} {got[t]} / {want.get(t)}' for t in bad)}")
                raise HTTPException(409, "Preneti podaci se ne slazu sa originalom -- nista nije upisano")
            counts = await live_counts(conn, firm)
            await conn.execute("INSERT INTO transfers (tenant_id, name, counts) VALUES ($1,$2,$3) ON CONFLICT (tenant_id) DO UPDATE SET name=$2, counts=$3, at=NOW()", firm, name, counts)
            await conn.execute("DELETE FROM transfer_parts WHERE tenant_id=$1", firm)
        return counts
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Ovaj inventar vec postoji u drugoj firmi istog ITventara")
    except asyncpg.PostgresError as e:
        logger.error(f"Prenos {name}: {e}")
        raise HTTPException(409, "Prenos nije uspeo -- nista nije upisano")
