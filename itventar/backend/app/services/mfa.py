# app/services/mfa.py -- LOGIN_MFA_V1 (0.8.0): drugi korak prijave (TOTP, RFC 6238), rezervni kodovi i blokada pogresnih pokusaja
import base64
import hashlib
import hmac
import logging
import re
import secrets
import struct
import time
from urllib.parse import quote

import segno
from fastapi import HTTPException

from app.database import execute, fetchrow, fetchval, get_pool
from app.services.crypto import decrypt, encrypt

logger = logging.getLogger(__name__)
STEP, DIGITS = 30, 6
WINDOW = 15                      # minuta
# (vrsta, kljuc) -> najvise pokusaja u WINDOW. Nalog se blokira po adresi, da niko sa strane ne moze da zakljuca tudji nalog;
# cela adresa tek posle 20, jer iza nje moze biti cela kancelarija. Ukupno po nalogu je zastita od napada sa vise adresa.
PER_USER_IP, PER_IP, PER_USER, PER_CODE = 5, 20, 50, 5
BLOCKED = "Previse neuspesnih pokusaja. Pokusaj ponovo za 15 minuta."
ALPHA = "abcdefghjkmnpqrstuvwxyz23456789"


# ── blokada ──────────────────────────────────────────────────────────────────
async def attempt(kind: str, username: str, ip: str | None) -> int:
    """Upisuje pokusaj PRE provere (istovremeni zahtevi ne mogu da prodju mimo broja); uspeh ga brise kroz clear()."""
    name, ip = username.lower(), ip or ""
    pool = await get_pool()
    async with pool.acquire() as c, c.transaction():
        await c.execute("SELECT pg_advisory_xact_lock(730801)")
        n = await c.fetchrow(
            """SELECT COUNT(*) FILTER (WHERE username=$2 AND ip=$3) AS pair, COUNT(*) FILTER (WHERE ip=$3) AS addr, COUNT(*) FILTER (WHERE username=$2) AS name
               FROM login_attempts WHERE kind=$1 AND at > NOW() - make_interval(mins => $4) AND (username=$2 OR ip=$3)""", kind, name, ip, WINDOW)
        if n["name"] >= PER_CODE if kind == "code" else n["pair"] >= PER_USER_IP or n["addr"] >= PER_IP or n["name"] >= PER_USER:
            raise HTTPException(429, BLOCKED)
        return await c.fetchval("INSERT INTO login_attempts (kind, username, ip) VALUES ($1,$2,$3) RETURNING id", kind, name, ip)


async def clear(kind: str, username: str, ip: str | None):
    """Uspeh: brisu se pokusaji tog naloga sa te adrese (za kod: svi pokusaji naloga)."""
    await execute("DELETE FROM login_attempts WHERE kind=$1 AND username=$2 AND ($1='code' OR ip=$3)", kind, username.lower(), ip or "")


# ── TOTP ─────────────────────────────────────────────────────────────────────
def hotp(secret: str, counter: int) -> str:
    h = hmac.new(base64.b32decode(secret), struct.pack(">Q", counter), hashlib.sha1).digest()
    o = h[-1] & 15
    return str((struct.unpack(">I", h[o:o + 4])[0] & 0x7FFFFFFF) % 10 ** DIGITS).zfill(DIGITS)


def match(secret: str, code: str, now: float | None = None) -> int | None:
    """Vremenski korak kome kod pripada (dozvoljen je jedan korak razlike u satu) ili None."""
    t = int((time.time() if now is None else now) // STEP)
    return next((s for s in (t, t - 1, t + 1) if hmac.compare_digest(hotp(secret, s), code)), None)


def qr(username: str, secret: str, host: str) -> str:
    label = quote(f"ITventar ({host}):{username}")
    uri = f"otpauth://totp/{label}?secret={secret}&issuer={quote(f'ITventar ({host})')}"
    return segno.make(uri, error="m").svg_data_uri(scale=5, border=3, dark="#000", light="#fff")


def _h(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def clean(code: str) -> str:
    return re.sub(r"[\s-]", "", code or "").lower()[:40]


# ── stanje naloga ────────────────────────────────────────────────────────────
async def required(role: str) -> bool:
    return role == "admin" or bool(await fetchval("SELECT mfa_all FROM app_policy"))


async def check(user_id, code: str) -> str | None:
    """'totp', 'recovery' ili None. Svaki kod vazi samo jednom."""
    code = clean(code)
    r = await fetchrow("SELECT totp_secret FROM users WHERE id=$1", user_id)
    if not r or not r["totp_secret"] or not code:
        return None
    if re.fullmatch(r"\d{6}", code):
        try:
            secret = decrypt(r["totp_secret"])
        except Exception:      # baza vracena uz drugi ENCRYPTION_KEY
            logger.error("Drugi korak ne moze da se procita (drugi ENCRYPTION_KEY) -- na serveru: nova lozinka za korisnika")
            return None
        step = match(secret, code)
        if step is None:
            return None
        return "totp" if await fetchval("UPDATE users SET totp_last=$2 WHERE id=$1 AND totp_last < $2 RETURNING 1", user_id, step) else None
    return "recovery" if await fetchval("DELETE FROM user_recovery WHERE user_id=$1 AND code_hash=$2 RETURNING 1", user_id, _h(code)) else None


async def start(user_id, username: str, host: str) -> dict:
    """Nova tajna ceka prvi kod; dotle vazi stara (ako postoji)."""
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    await execute("UPDATE users SET totp_pending=$2, totp_pending_at=NOW() WHERE id=$1", user_id, encrypt(secret))
    return {"secret": " ".join(secret[i:i + 4] for i in range(0, len(secret), 4)), "qr": qr(username, secret, host)}


async def enable(user_id, code: str) -> list[str] | None:
    """Prvi ispravan kod ukljucuje drugi korak -> rezervni kodovi. None = kod nije dobar."""
    r = await fetchrow("SELECT totp_pending FROM users WHERE id=$1 AND totp_pending_at > NOW() - INTERVAL '15 minutes'", user_id)
    if not r or not r["totp_pending"]:
        raise HTTPException(400, "Podesavanje je isteklo, pocni ponovo")
    step = match(decrypt(r["totp_pending"]), clean(code))
    if step is None:
        return None
    done = await fetchval("""UPDATE users SET totp_secret=totp_pending, totp_last=$2, totp_pending=NULL, totp_pending_at=NULL
                             WHERE id=$1 AND totp_pending=$3 RETURNING 1""", user_id, step, r["totp_pending"])
    return await new_codes(user_id) if done else None


async def new_codes(user_id) -> list[str]:
    codes = ["".join(secrets.choice(ALPHA) for _ in range(10)) for _ in range(10)]
    pool = await get_pool()
    async with pool.acquire() as c, c.transaction():
        await c.execute("DELETE FROM user_recovery WHERE user_id=$1", user_id)
        await c.executemany("INSERT INTO user_recovery (user_id, code_hash) VALUES ($1,$2)", [(user_id, _h(x)) for x in codes])
    return [f"{x[:5]}-{x[5:]}" for x in codes]


async def reset(user_id):
    await execute("""WITH d AS (DELETE FROM user_recovery WHERE user_id=$1)
                     UPDATE users SET totp_secret=NULL, totp_last=0, totp_pending=NULL, totp_pending_at=NULL WHERE id=$1""", user_id)
