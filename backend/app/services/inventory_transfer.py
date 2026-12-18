# app/services/inventory_transfer.py -- INVENTORY_TRANSFER_V1: prenos celog inventara jednog tenanta u ITventar
# Zajednicki deo obe strane (itventar/shared.txt): redosled tabela i otisak sadrzaja. Nova inv_ tabela mora u TABLES,
# posle onih na koje se poziva. Salje: services/itventar_transfer.py; prima: itventar/backend/app/services/transfer.py.

# tabela -> kljuc
TABLES = {
    "inv_company": "tenant_id", "inv_refs": "id", "inv_purchases": "id", "inv_purchase_files": "purchase_id", "inv_devices": "id",
    "inv_documents": "id", "inv_assignments": "id", "inv_parts": "id", "inv_part_moves": "id", "inv_licenses": "id", "inv_license_assignments": "id",
}
# sta se ne prenosi kao takvo: tenant i redni broj izmene su drugi, a kljuc licence se sifruje kljucem prijemne strane
LOCAL = ["tenant_id", "rev", "key_enc"]
COUNTED = {"devices": "inv_devices", "parts": "inv_parts", "licenses": "inv_licenses", "purchases": "inv_purchases", "documents": "inv_documents"}


async def same_format(conn):
    """Isti tekst za isti podatak na obe strane, bez obzira na podesavanja baze."""
    await conn.execute("SET LOCAL timezone = 'UTC'; SET LOCAL bytea_output = 'hex'; SET LOCAL extra_float_digits = 1")


async def digest(conn, tenant_id, after_rev: int = -1, columns: dict | None = None) -> dict:
    """{tabela: [broj redova, broj kljuceva licenci, otisak]} za redove izmenjene posle after_rev. columns = poslate kolone po tabeli."""
    out = {}
    for t, pk in TABLES.items():
        keys = "count(key_enc)" if t == "inv_licenses" else "0"
        args = [tenant_id, after_rev, LOCAL]
        if columns is not None:         # prijemna strana moze da ima i novije kolone
            have = [r[0] for r in await conn.fetch("SELECT attname::text FROM pg_attribute WHERE attrelid=$1::text::regclass AND attnum > 0 AND NOT attisdropped", t)]
            args[2] = LOCAL + [c for c in have if c not in columns.get(t, have)]
        r = await conn.fetchrow(f"""SELECT count(*) AS n, {keys} AS k, md5(coalesce(string_agg(md5((to_jsonb(x) - $3::text[])::text), '' ORDER BY {pk}), '')) AS h
                                    FROM {t} x WHERE tenant_id=$1 AND rev > $2""", *args, timeout=250)
        out[t] = [r["n"], r["k"], r["h"]]
    return out


async def live_counts(conn, tenant_id) -> dict:
    return {k: await conn.fetchval(f"SELECT count(*) FROM {t} WHERE tenant_id=$1" + ("" if k == "documents" else " AND deleted_at IS NULL"), tenant_id) for k, t in COUNTED.items()}
