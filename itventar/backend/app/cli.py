# app/cli.py -- poslovi sa komandne linije (koristi ih install.sh i itventar-password)
#   python -m app.cli init --firm "Naziv"   prva firma i administrator (samo ako nema korisnika)
#   python -m app.cli password <korisnik>   nova nasumicna lozinka; ponistava i drugi korak prijave (izgubljen telefon)
#   python -m app.cli token <ime>           pristup za Server Manager (ponistava prethodni)
import argparse
import asyncio
import secrets
import sys

from app.database import close_db, execute, fetchval, init_db
from app.services.audit import log_event
from app.services.auth import drop_sessions, hash_password, new_service_token
from app.services.mfa import reset

ALPHA = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_password() -> str:
    return "-".join("".join(secrets.choice(ALPHA) for _ in range(5)) for _ in range(3))


async def init(firm: str, admin: str):
    if await fetchval("SELECT 1 FROM users LIMIT 1"):
        return
    pw = new_password()
    if not await fetchval("SELECT 1 FROM tenants LIMIT 1"):
        await execute("INSERT INTO tenants (name) VALUES ($1)", firm)
    await execute("INSERT INTO users (username, password_hash, role) VALUES ($1,$2,'admin')", admin, await hash_password(pw))
    print(pw)


async def password(username: str):
    uid = await fetchval("SELECT id FROM users WHERE lower(username)=lower($1)", username)
    if not uid:
        sys.exit(f"Korisnik '{username}' ne postoji.")
    pw = new_password()
    await execute("UPDATE users SET password_hash=$2, active=TRUE WHERE id=$1", uid, await hash_password(pw))
    await drop_sessions(uid)
    await reset(uid)
    await execute("DELETE FROM login_attempts WHERE username=lower($1)", username)
    await log_event("user.update", username="root (server)", details={"name": username, "passwordChanged": True})
    print(pw)


async def token(name: str):
    t = await new_service_token(name)
    await log_event("service.token", username="root (server)", details={"name": name})
    print(t)


async def main():
    p = argparse.ArgumentParser(prog="itventar")
    s = p.add_subparsers(dest="cmd", required=True)
    a = s.add_parser("init"); a.add_argument("--firm", required=True); a.add_argument("--admin", default="admin")
    a = s.add_parser("password"); a.add_argument("username")
    a = s.add_parser("token"); a.add_argument("name")
    n = p.parse_args()
    await init_db()
    try:
        await (init(n.firm.strip(), n.admin) if n.cmd == "init" else token(n.name) if n.cmd == "token" else password(n.username))
    finally:
        await close_db()


if __name__ == "__main__":
    asyncio.run(main())
