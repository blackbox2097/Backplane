# app/services/itventar.py -- ITVENTAR_HOST_V1 (17.12.2026): ITventar server i tenanti ciji inventar vodi ITventar
#
# Dva kanala ka ITventar serveru, oba od Backplane-a ka njemu:
#   SSH   -- upravljanje klijentima; nalog itventar-sm sme da pokrene samo itventar-ctl (itventar/docker/itventar-ctl, REMOTE)
#   HTTPS -- inventar povezanog tenanta. Kopije podataka nema: ItventarForward prosledjuje /api/tenants/<id>/inventory/*
#            istom ruteru u ITventaru, sa imenom korisnika i pravom izmene. Dozvole i dalje proverava Backplane.
# Kljuc SSH servera pamti se pri prvom povezivanju, a HTTPS sertifikat stize kroz SSH i veruje se samo njemu.
import asyncio
import base64
import io
import json
import logging
import os
import re
import time
import shlex
import ssl
import uuid
from pathlib import Path
from urllib.parse import quote

import httpx
import paramiko
from cryptography.hazmat.primitives import serialization as ser
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.database import execute, fetch, fetchrow, fetchval
from app.services.auth import check_tenant_perm, confirm_admin, get_current_user
from app.services.bgtasks import create_bg_task
from app.services.crypto import decrypt, encrypt
from app.services.i18n import lang_of, translate
from app.services.ws_manager import ws_manager
from app.version import APP_NAME

logger = logging.getLogger(__name__)
USER = "itventar-sm"
MIN_VERSION = "0.6.0"          # najstariji ITventar ciji inventar ova verzija Backplane-a ume da prikaze
PERM = "perm_inventory_manage"
MAX_BODY = 26 * 1024 * 1024
BACKUP_API = 2                 # najstarija koja ume backup i vracanje odavde
SELF_API = 3                   # od ove verzije skripta stize uz paket, pa rucna instalacija vise nije potrebna
PACKAGES = Path(__file__).resolve().parents[3] / "itventar"   # /opt/backplane/itventar; puni ga itventar/build.py --publish


MANUAL = "Na ITventar serveru jednom instaliraj {v} rucno (docker/install.sh); posle toga verzije stizu odavde"


class ItvError(Exception):
    pass


def ver(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", v or "0")[:3])


def package() -> tuple[str, Path] | None:
    """ITVENTAR_PUSH_V1: najnoviji paket ITventara napravljen uz ovaj Backplane."""
    have = [(p.stem[9:], p) for p in PACKAGES.glob("itventar-*.tgz") if re.fullmatch(r"itventar-\d+\.\d+\.\d+", p.stem)]
    return max(have, key=lambda x: ver(x[0])) if have else None


# ── SSH: upravljanje klijentima ───────────────────────────────────────────────
async def host_row() -> dict:
    """Podesavanja; par kljuceva se pravi pri prvom citanju."""
    r = await fetchrow("SELECT * FROM itventar_host")
    if not r:
        k = Ed25519PrivateKey.generate()
        priv = k.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.OpenSSH, ser.NoEncryption()).decode()
        pub = k.public_key().public_bytes(ser.Encoding.OpenSSH, ser.PublicFormat.OpenSSH).decode()
        await execute("INSERT INTO itventar_host (private_key, public_key) VALUES ($1,$2) ON CONFLICT DO NOTHING", encrypt(priv), pub)
        r = await fetchrow("SELECT * FROM itventar_host")
    return dict(r)


class _Remember(paramiko.MissingHostKeyPolicy):
    key = None

    def missing_host_key(self, client, hostname, key):
        self.key = f"{key.get_name()} {key.get_base64()}"


def _ssh(h: dict, cmd: str, timeout: int, data=None, save: Path | None = None) -> tuple[str, str | None]:
    """data = bajtovi ili otvoren fajl za ulaz komande. save = izlaz komande ide u taj fajl, a odgovor je tada na stderr."""
    c = paramiko.SSHClient()
    seen = _Remember()
    if h["host_key"]:
        kind, b64 = h["host_key"].split()
        name = h["host"] if h["ssh_port"] == 22 else f"[{h['host']}]:{h['ssh_port']}"
        c.get_host_keys().add(name, kind, paramiko.PKey.from_type_string(kind, base64.b64decode(b64)))
        c.set_missing_host_key_policy(paramiko.RejectPolicy())
    else:
        c.set_missing_host_key_policy(seen)
    try:
        c.connect(h["host"], port=h["ssh_port"], username=USER, pkey=paramiko.Ed25519Key.from_private_key(io.StringIO(decrypt(h["private_key"]))),
                  timeout=10, banner_timeout=15, auth_timeout=15, look_for_keys=False, allow_agent=False)
        inp, out, err = c.exec_command(cmd, timeout=timeout)
        if data is not None:
            try:
                if isinstance(data, bytes):
                    inp.write(data)
                else:
                    while b := data.read(1 << 18):
                        inp.channel.sendall(b)
                inp.channel.shutdown_write()
            except TimeoutError:
                raise
            except OSError:
                pass      # druga strana je odbila pre kraja; razlog je u odgovoru
        if save:
            with open(os.open(save, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f:
                while b := out.read(1 << 18):
                    f.write(b)
            if out.channel.recv_exit_status() == 0:
                return err.read().decode(errors="replace"), seen.key
            with open(save, "rb") as f:             # neuspela komanda na izlaz pise samo razlog
                text = f.read(4096).decode(errors="replace")
        else:
            text = out.read().decode(errors="replace")
        if not text.strip():
            text = json.dumps({"ok": False, "error": err.read().decode(errors="replace").strip()[-400:] or "prazan odgovor"})
        return text, seen.key
    except paramiko.BadHostKeyException:
        raise ItvError("Kljuc ITventar servera se promenio. Ako si ga reinstalirao, ponovo sacuvaj adresu, pa proveri vezu.")
    except paramiko.AuthenticationException:
        raise ItvError("ITventar server ne prihvata kljuc -- pokreni na njemu prikazanu komandu")
    except TimeoutError:
        raise ItvError("ITventar server nije odgovorio na vreme. Ako je posao jos u toku, osvezi stranicu za koji minut.")
    except (paramiko.SSHException, OSError, EOFError) as e:
        raise ItvError(f"ITventar server nije dostupan: {e or type(e).__name__}")
    finally:
        c.close()


async def ctl(*args: str, timeout: int = 60, data=None, save: Path | None = None) -> dict:
    h = await host_row()
    if not h["host"]:
        raise ItvError("ITventar server nije podesen")
    text, key = await asyncio.get_running_loop().run_in_executor(None, _ssh, h, shlex.join(args), timeout, data, save)
    try:
        r = json.loads(text.strip().splitlines()[-1])
    except ValueError:
        raise ItvError(f"Neocekivan odgovor ITventar servera: {text.strip()[-300:]}")
    if key:
        await execute("UPDATE itventar_host SET host_key=$1 WHERE host_key IS NULL AND host=$2", key, h["host"])
    if not r.get("ok"):
        raise ItvError(r.get("error") or "Nepoznata greska na ITventar serveru")
    if args[0] == "list" and (r.get("cert"), r.get("smPort")) != (h["cert"], h["https_port"]):
        await execute("UPDATE itventar_host SET cert=$1, https_port=$2", r.get("cert"), r.get("smPort"))
    return r


async def download(dest: Path, *args: str) -> dict:
    """Komanda ciji je izlaz fajl (export)."""
    try:
        return await ctl(*args, timeout=290, save=dest)
    except ItvError as e:
        raise ItvError(MANUAL.format(v=(package() or ("",))[0])) if str(e) == "nedozvoljena komanda" else e


async def push() -> dict:
    """Salje paket ITventar serveru, koji od njega pravi novu sliku. Klijenti ostaju na svojoj verziji do nadogradnje."""
    p = package()
    if not p:
        raise ItvError(f"Uz ovaj {APP_NAME} nema paketa ITventara")
    if ((await ctl("list")).get("hostApi") or 0) < SELF_API:
        raise ItvError(MANUAL.format(v=p[0]))
    return await ctl("install", timeout=290, data=await asyncio.to_thread(p[1].read_bytes))


# ── HTTPS: inventar ───────────────────────────────────────────────────────────
_client: tuple | None = None      # (host, port, cert), httpx.AsyncClient


async def _http() -> tuple[str, httpx.AsyncClient]:
    global _client
    h = await fetchrow("SELECT host, https_port, cert FROM itventar_host")
    if not h or not h["host"] or not h["cert"]:
        raise ItvError("ITventar server nije podesen")
    key = tuple(h)
    if not _client or _client[0] != key:
        ctx = ssl.create_default_context(cadata=h["cert"])   # veruje samo tom sertifikatu
        ctx.check_hostname = False
        ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
        old, _client = _client, (key, httpx.AsyncClient(verify=ctx, trust_env=False, timeout=httpx.Timeout(60, connect=5)))
        if old:
            await old[1].aclose()
    return f"https://{h['host']}:{h['https_port']}", _client[1]


async def call(hostname: str, token: str, method: str, path: str, *, user: str = "", edit: bool = False, confirmed: bool = False, headers: dict | None = None, content: bytes | None = None, timeout=httpx.USE_CLIENT_DEFAULT) -> httpx.Response:
    base, c = await _http()
    try:
        r = await c.request(method, base + path, content=content, timeout=timeout, headers={**(headers or {}), "Host": hostname, "Authorization": f"Bearer {token}",
                                                                           "X-Acting-User": quote(user), "X-Can-Edit": "1" if edit else "0", "X-Confirmed": "1" if confirmed else "0"})
    except httpx.HTTPError as e:
        logger.warning(f"ITventar {hostname}: {type(e).__name__} {e}")
        raise ItvError("ITventar nije dostupan")
    if r.status_code == 401:
        raise ItvError(f"ITventar ne prihvata pristup {APP_NAME}-a -- povezi klijenta ponovo")
    if r.status_code in (502, 503, 504):
        raise ItvError("ITventar ovog klijenta je ugasen ili se jos pokrece")
    return r


async def info(hostname: str, token: str) -> dict:
    r = await call(hostname, token, "GET", "/api/service/info")
    if r.status_code != 200:
        raise ItvError("ITventar ovog klijenta je stara verzija -- prvo ga nadogradi")
    d = r.json()
    if ver(d["version"]) < ver(MIN_VERSION):
        raise ItvError("ITventar ovog klijenta je stara verzija -- prvo ga nadogradi")
    return d


_seen: dict[str, tuple[float, str]] = {}      # adresa klijenta -> (kad je procitano, verzija)


async def outdated(hostname: str, token: str) -> dict:
    """ITVENTAR_OLD_V1: zaglavlja za upozorenje kad je ITventar klijenta stariji od paketa uz ovaj Backplane: starija verzija
    precuti polja koja ne poznaje, pa izgleda kao da je sacuvano. Tekuca verzija se pamti minut; greska = bez upozorenja."""
    pkg = package()
    if not pkg:
        return {}
    at, have = _seen.get(hostname, (float("-inf"), ""))
    if time.monotonic() - at > 60 or (have and ver(have) < ver(pkg[0])):      # posle azuriranja upozorenje nestaje odmah
        try:
            r = await call(hostname, token, "GET", "/api/service/info", timeout=5)
            have = str(r.json()["version"]) if r.status_code == 200 else ""
        except (ItvError, ValueError, KeyError, TypeError):
            have = ""
        _seen[hostname] = (time.monotonic(), have)
    return {"X-ITventar-Old": have, "X-ITventar-New": pkg[0]} if re.fullmatch(r"[\d.]{1,20}", have) and ver(have) < ver(pkg[0]) else {}


async def access(slug: str) -> tuple[str, str]:
    """(adresa, token) klijenta: od postojece veze, ili nov token ako klijent jos nije povezan."""
    old = await fetchrow("SELECT hostname, token FROM itventar_links WHERE slug=$1 LIMIT 1", slug)
    if old:
        return old["hostname"], decrypt(old["token"])
    try:
        r = await ctl("token", slug)
    except ItvError as e:
        raise ItvError("ITventar ovog klijenta je stara verzija -- prvo ga nadogradi") if "invalid choice" in str(e) else e
    return r["host"], r["token"]


async def companies(slug: str) -> list[dict]:
    """INVENTORY_FIRMS_V1: firme klijenta i tenant koji svaku vidi."""
    links = await fetch("SELECT l.tenant_id, l.remote_tenant_id, l.main, t.name, t.color FROM itventar_links l JOIN tenants t ON t.id=l.tenant_id WHERE l.slug=$1", slug)
    main, own = next((l for l in links if l["main"]), None), {str(l["remote_tenant_id"]): l for l in links if not l["main"]}
    out = []
    for f in (await info(*await access(slug)))["firms"]:
        l = own.get(f["id"]) or main
        out.append({**f, "tenant": {"id": str(l["tenant_id"]), "name": l["name"], "color": l["color"]} if l else None, "own": f["id"] in own, "first": bool(main) and str(main["remote_tenant_id"]) == f["id"]})
    return out


async def link(tid: str, slug: str, remote: str | None = None, *, user: str = "", lang: str = "sr") -> dict:
    """Prvi tenant klijenta dobija sve njegove firme (main); svaki sledeci samo izabranu firmu (remote). Ako tenant vec ima inventar,
    prvo ga prenosi (itventar_transfer.py). Vraca {linked, moved} ili {choose: [...]} kad treba izabrati firmu u koju ide prenos."""
    from app.services import itventar_transfer as move      # ono koristi ovaj modul
    if not await fetchval("SELECT 1 FROM tenants WHERE id=$1", tid):
        raise ItvError("Tenant nije pronadjen")
    if await fetchval("SELECT 1 FROM itventar_links WHERE tenant_id=$1", tid):
        raise ItvError("Tenant je vec povezan sa ITventarom")
    hostname, token = await access(slug)
    d = await info(hostname, token)
    links = await fetch("SELECT remote_tenant_id, main FROM itventar_links WHERE slug=$1", slug)
    main = not any(l["main"] for l in links)
    taken = {str(l["remote_tenant_id"]) for l in links}
    free = [f for f in d["firms"] if f["id"] not in taken]
    if not free:
        raise ItvError("Sve firme ovog klijenta su vec povezane")
    if not remote and len(free) > 1 and (not main or await move.has_inventory(tid)):
        return {"choose": free}
    pick = next((f for f in free if f["id"] == (remote or free[0]["id"])), None)
    if not pick or (not main and not remote):
        raise ItvError("Firma nije pronadjena u ITventaru")
    moved = await move.connect(tid, slug, hostname, token, pick["id"], d["version"], user, lang, main)
    for (x,) in [(tid,), *await fetch("SELECT tenant_id FROM itventar_links WHERE slug=$1 AND tenant_id<>$2", slug, tid)]:
        create_bg_task(ws_manager.broadcast("inventory", {"tenantId": str(x)}, tenant_id=str(x)))
    return {"linked": pick, "moved": moved, "main": main}


class ItventarForward:
    """ASGI sloj ispred aplikacije: inventar povezanog tenanta ide u ITventar, sve ostalo prolazi nedirnuto."""
    # /firms/<id> = firma klijenta (INVENTORY_FIRMS_V1); bez toga firma koja se prva otvara
    PATH = re.compile(r"/api/tenants/([0-9a-fA-F-]{36})(?:/firms/([0-9a-fA-F-]{36}))?/inventory(/.*)?")
    # ITventar je dostupan sa interneta: sve osim podataka i PDF-a se odbija, da HTML ne bi dospeo u sesiju Backplane-a
    TYPES = {"application/json", "application/pdf"}
    KEEP = ("content-type", "content-disposition", "cache-control", "x-content-type-options")

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        m = self.PATH.fullmatch(scope["path"]) if scope["type"] == "http" else None
        row = None
        if m:
            try:
                row = await fetchrow("SELECT * FROM itventar_links WHERE tenant_id=$1", m[1])
            except Exception:         # neispravan UUID ili nedostupna baza: odgovor daje sama aplikacija
                row = None
        if not row:
            return await self.app(scope, receive, send)
        req = Request(scope, receive)
        try:
            res = await self.forward(req, m[1], (m[2] or "").lower(), m[3] or "", row)
        except HTTPException as e:
            res = JSONResponse({"detail": translate(e.detail, lang_of(req))}, e.status_code)
        except ItvError as e:         # ne 502/503: to frontend cita kao pad samog Backplane-a
            res = JSONResponse({"detail": translate(str(e), lang_of(req))}, 424)
        await res(scope, receive, send)

    async def owner(self, slug: str, firm: str):
        """Tenant koji vidi tu firmu: onaj kome je dodeljena, inace glavni tenant klijenta."""
        return await fetchval("SELECT tenant_id FROM itventar_links WHERE slug=$1 AND (main OR remote_tenant_id=$2) ORDER BY main LIMIT 1", slug, firm)

    async def may_edit(self, tid, user) -> bool:
        try:
            await check_tenant_perm(str(tid), user, PERM)
            return True
        except HTTPException:
            return False

    async def firms(self, tid: str, user, row) -> Response:
        """Firme koje ovaj tenant vidi (mine), i ostale u koje korisnik sme da prenosi."""
        out = []
        for f in (await info(row["hostname"], decrypt(row["token"])))["firms"]:
            o = await self.owner(row["slug"], f["id"])
            mine, edit = str(o) == tid.lower(), o is not None and await self.may_edit(o, user)
            if mine or edit:
                out.append({"id": f["id"], "name": f["name"], "mine": mine, "edit": edit, "first": f["id"] == str(row["remote_tenant_id"])})
        return JSONResponse(out, headers={"X-ITventar": row["hostname"]})

    async def forward(self, req: Request, tid: str, firm: str, rest: str, row) -> Response:
        kind, _, token = req.headers.get("authorization", "").partition(" ")
        if kind.lower() != "bearer" or not token:
            raise HTTPException(403, "Not authenticated")
        user = await get_current_user(req, HTTPAuthorizationCredentials(scheme=kind, credentials=token))
        await check_tenant_perm(tid, user)
        edit = await self.may_edit(tid, user)
        if rest == "/firms" and req.method == "GET":
            return await self.firms(tid, user, row)
        if firm and firm != str(row["remote_tenant_id"]) and str(await self.owner(row["slug"], firm)) != tid.lower():
            raise HTTPException(403, "Nemate pristup ovoj firmi")
        firm = firm or str(row["remote_tenant_id"])
        body = bytearray()
        async for part in req.stream():
            body += part
            if len(body) > MAX_BODY:
                raise HTTPException(413, "Fajl je prevelik (najvise 5 MB)")
        confirmed = False
        if rest == "/licenses/keys":     # INVENTORY_EXCEL_V2: lozinku proverava Backplane i ne salje je dalje
            try:
                data = json.loads(bytes(body))
                password = data.pop("password", "")
            except (ValueError, AttributeError, TypeError):
                raise HTTPException(400, "Lozinka tvog naloga nije ispravna")
            await confirm_admin(user, password if isinstance(password, str) else "")
            confirmed, body = True, json.dumps(data).encode()
        others = []
        if rest == "/move" and req.method == "POST":     # i u firmi u koju se prenosi korisnik mora da ima dozvolu
            try:
                to = str(uuid.UUID(str(json.loads(bytes(body)).get("to"))))
            except (ValueError, AttributeError, TypeError):
                raise HTTPException(400, "Izaberi drugu firmu")
            o = await self.owner(row["slug"], to)
            if not o or not await self.may_edit(o, user):
                raise HTTPException(403, "Nemate dozvolu za izmene u toj firmi")
            others = [str(o)]
        raw = req.scope.get("raw_path", b"").split(b"?")[0].decode("latin-1")
        tail = raw.split("/inventory", 1)[1] if "/inventory" in raw else quote(rest)
        path = f"/api/tenants/{firm}/inventory{tail}" + (f"?{req.url.query}" if req.url.query else "")
        r = await call(row["hostname"], decrypt(row["token"]), req.method, path, user=user["username"], edit=edit, confirmed=confirmed, content=bytes(body) or None,
                       headers={k: req.headers[k] for k in ("content-type", "accept-language", "x-file-name") if k in req.headers})
        if r.status_code in (404, 405) and r.text in ('{"detail":"Not Found"}', '{"detail":"Method Not Allowed"}'):   # ruta ne postoji
            raise ItvError("ITventar ovog klijenta je stara verzija -- prvo ga nadogradi")
        if r.content and r.headers.get("content-type", "").split(";")[0].strip().lower() not in self.TYPES:
            raise ItvError("ITventar je vratio neocekivan odgovor")
        if req.method != "GET" and r.is_success and req.query_params.get("check") != "true":
            for x in {tid, *others}:
                create_bg_task(ws_manager.broadcast("inventory", {"tenantId": x}, tenant_id=x))
        old = await outdated(row["hostname"], decrypt(row["token"])) if rest == "/company" and req.method == "GET" else {}
        return Response(r.content, r.status_code, headers={**{k: r.headers[k] for k in self.KEEP if k in r.headers}, "X-ITventar": row["hostname"], **old})
