# app/services/trust.py -- SERVER_TRUST_V1 (28.12.2026)
# Da li je server na drugom kraju isti onaj kome lozinka pripada. Pri prvoj uspesnoj vezi se pamti cime se server predstavio,
# a posle toga se lozinka salje samo ako se predstavi isto. Cuva se u servers.trust, po nacinu veze:
#   ssh    -- SSH kljuc servera ("vrsta base64")
#   api    -- otisak sertifikata za ESXi/Proxmox, kad je provera sertifikata iskljucena (ukljucena vec potvrdjuje server)
#   winrm  -- otisak sertifikata za WinRM preko HTTPS-a (obican HTTP nema cime da se predstavi)
# {"ssh": {"key": ..., "at": "adresa:port na kojoj je potvrdjen", "new": sta je poslednji put ponudjeno, ako je drugacije}}
#
# Promena adrese: potvrdjen server zadrzava otisak, pa preseljen server radi bez ponovnog unosa. Ako otiska nema, ili se
# otisak na novoj adresi ne slaze, sacuvana lozinka se tamo ne salje dok je korisnik ne unese ponovo.
import asyncio
import base64
import hashlib
import ipaddress
import logging
import ssl

import paramiko

from app.database import execute, fetchrow

logger = logging.getLogger(__name__)

CHANGED = "Server nije potvrdjen: predstavlja se drugacije nego ranije. Lozinka nije poslata."
_SQL_AT = {"ssh": "host(ip_address) || ':' || ssh_port",
           "winrm": "host(ip_address) || ':' || winrm_port",
           "api": "hv_api_host || ':' || COALESCE(hv_api_port, CASE os_type WHEN 'proxmox' THEN 8006 ELSE 443 END)"}
_loop: asyncio.AbstractEventLoop | None = None
_known: dict[tuple[str, str], dict] = {}    # upravo zapamceno, dok upis u bazu ne stigne do svih
edit_lock = asyncio.Lock()                  # provera i izmena servera idu kao jedna celina (aplikacija ima jedan proces)


class IdentityError(Exception):
    """Namerno NIJE SSHConnectionError: posle nje se ne sme preci na WinRM, jer bi lozinka otisla istom nepoznatom serveru."""

    def __init__(self):
        super().__init__(CHANGED)


class _TlsIdentityError(ssl.SSLError):
    def __str__(self):
        return CHANGED


def start():
    global _loop
    _loop = asyncio.get_running_loop()


def at(server: dict, kind: str) -> str:
    if kind == "api":
        return f"{server['hv_api_host']}:{server.get('hv_api_port') or (8006 if server['os_type'] == 'proxmox' else 443)}"
    return f"{ipaddress.ip_interface(str(server['ip_address'])).ip}:{server.get('ssh_port' if kind == 'ssh' else 'winrm_port') or (22 if kind == 'ssh' else 5985)}"


def fingerprint(kind: str, key: str | None) -> str | None:
    if not key or kind != "ssh":
        return key
    name, b64 = key.split()
    return f"SHA256:{base64.b64encode(hashlib.sha256(base64.b64decode(b64)).digest()).decode().rstrip('=')} ({name})"


# ── provera pri povezivanju (poziva se i iz radnih niti) ──────────────────────
def _record(server: dict, kind: str) -> dict | None:
    rec = (server.get("trust") or {}).get(kind)
    if rec:
        return rec
    k = _known.get((str(server["id"]), kind))
    return k if k and k["at"] == at(server, kind) else None


async def _write(sql: str, *args):
    try:
        await execute(sql, *args)
    except Exception:
        logger.exception("Upis potvrde servera nije uspeo")


def _soon(sql: str, *args):
    if _loop and not _loop.is_closed():
        asyncio.run_coroutine_threadsafe(_write(sql, *args), _loop)


def accept(server: dict, kind: str, key: str) -> bool:
    """Server se predstavio sa key. False = drugaciji nego ranije."""
    sid, here, rec = str(server["id"]), at(server, kind), _record(server, kind)
    if rec is None:
        first = _known.setdefault((sid, kind), {"key": key, "at": here})
        if first["at"] != here:
            first = _known[(sid, kind)] = {"key": key, "at": here}
        _soon(f"""UPDATE servers SET trust = trust || jsonb_build_object($2::text, $3::jsonb)
                   WHERE id=$1 AND NOT trust ? $2 AND {_SQL_AT[kind]} = $4""", server["id"], kind, {"key": first["key"], "at": here}, here)
        return first["key"] == key
    if rec["key"] == key:
        if rec.get("new") or rec["at"] != here:
            _soon(f"""UPDATE servers SET trust = trust || jsonb_build_object($2::text, $3::jsonb)
                       WHERE id=$1 AND trust->$2->>'key' = $5 AND {_SQL_AT[kind]} = $4""", server["id"], kind, {"key": key, "at": here}, here, key)
        return True
    if rec.get("new") != key:
        logger.warning("Server %s (%s) se predstavlja drugacije nego ranije: %s", server.get("name"), here, fingerprint(kind, key))
        _soon(f"""UPDATE servers SET trust = jsonb_set(trust, ARRAY[$2::text, 'new'], $3::jsonb)
                   WHERE id=$1 AND trust->$2->>'key' = $5 AND {_SQL_AT[kind]} = $4""", server["id"], kind, key, here, rec["key"])
    return False


class _First(paramiko.MissingHostKeyPolicy):
    key = None

    def missing_host_key(self, client, hostname, key):
        self.key = key


def _text(key: paramiko.PKey) -> str:
    return f"{key.get_name()} {key.get_base64()}"


def ssh_connect(client: paramiko.SSHClient, server: dict, **kw):
    """client.connect() sa proverom kljuca servera; provera je pre prijave, pa nepoznat server ne dobija nista."""
    rec, first = _record(server, "ssh"), _First()
    if rec:
        name, b64 = rec["key"].split()
        host = kw["hostname"] if kw["port"] == 22 else f"[{kw['hostname']}]:{kw['port']}"
        client.get_host_keys().add(host, name, paramiko.PKey.from_type_string(name, base64.b64decode(b64)))
        client.set_missing_host_key_policy(paramiko.RejectPolicy())
    else:
        client.set_missing_host_key_policy(first)
    try:
        client.connect(**kw)
    except paramiko.BadHostKeyException as e:
        client.close()
        accept(server, "ssh", _text(e.key))
        raise IdentityError() from None
    if not accept(server, "ssh", _text(first.key) if first.key else rec["key"]):
        client.close()
        raise IdentityError()


def tls_context(server: dict, kind: str) -> ssl.SSLContext:
    """TLS bez provere izdavaoca, ali veza puca odmah posle rukovanja ako sertifikat nije onaj zapamceni."""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    ctx.refused = False

    def check(sock):
        der = sock.getpeercert(True)
        h = hashlib.sha256(der or b"").hexdigest().upper()
        if not der or not accept(server, kind, "SHA256:" + ":".join(h[i:i + 2] for i in range(0, 64, 2))):
            ctx.refused = True
            raise _TlsIdentityError(1, CHANGED)

    class Sock(ssl.SSLSocket):
        def do_handshake(self, *a, **k):
            super().do_handshake(*a, **k)
            check(self)

    class Obj(ssl.SSLObject):
        def do_handshake(self):
            super().do_handshake()
            check(self)

    ctx.sslsocket_class, ctx.sslobject_class = Sock, Obj
    return ctx


# ── izmena servera ───────────────────────────────────────────────────────────
KINDS = {"linux": ("ssh",), "windows": ("ssh", "winrm"), "hyperv": ("ssh", "winrm"), "proxmox": ("api",), "esxi": ("api",)}
AGAIN = {"ssh": "Adresa je promenjena, a server na njoj nije potvrdjen. Unesi ponovo SSH i sudo lozinku.",
         "winrm": "Adresa je promenjena, a server na njoj nije potvrdjen. Unesi ponovo WinRM lozinku.",
         "api": "Adresa je promenjena, a server na njoj nije potvrdjen. Unesi ponovo lozinku ili token za API."}


def _secrets(s: dict, kind: str) -> list[str]:
    """Kolone sa sacuvanim lozinkama koje bi ovom vezom otisle na server."""
    cols = {"ssh": ["sudo_password"] + (["ssh_password"] if s.get("ssh_auth_type") != "key" else []),
            "winrm": ["winrm_password"], "api": ["hv_secret_enc"]}[kind]
    return [c for c in cols if s.get(c)]


def plan_update(old: dict, new: dict, given: set[str]) -> tuple[list[str], bool]:
    """old/new = red pre i posle izmene, given = kolone lozinki koje je korisnik sada uneo.
    -> (veze ciji se otisak zaboravlja, da li se brise SSH lozinka koja se ne koristi). ValueError = lozinka mora ponovo."""
    drop, wipe = [], False
    for kind in KINDS[old["os_type"]]:
        moved = at(old, kind) != at(new, kind) or (kind == "winrm" and old["winrm_https"] and not new["winrm_https"])
        rec = (old.get("trust") or {}).get(kind)
        stored = _secrets(new, kind)
        fresh = bool(stored) and all(c in given for c in stored)
        if fresh and (moved or (rec or {}).get("new")):
            drop.append(kind)
        elif moved and stored and not (rec and (kind == "ssh" or (kind == "winrm" and new["winrm_https"]) or (kind == "api" and not new["hv_verify_tls"]))):
            raise ValueError(AGAIN[kind])
        if kind == "ssh" and moved and new.get("ssh_auth_type") == "key" and "ssh_password" not in given:
            wipe = True      # zaostala lozinka: inace bi otisla na novu adresu cim se vrati prijava lozinkom
    return drop, wipe


def forget(sid, kinds):
    for k in kinds:
        _known.pop((str(sid), k), None)


def describe(s: dict) -> list[dict]:
    out = []
    for kind in KINDS[s["os_type"]]:
        rec = (s.get("trust") or {}).get(kind)
        if rec:
            moved = rec["at"] != at(s, kind)
            out.append({"kind": kind, "at": rec["at"], "now": at(s, kind), "fingerprint": fingerprint(kind, rec["key"]),
                        "offered": fingerprint(kind, rec.get("new")), "needSecrets": moved and bool(_secrets(s, kind))})
    return out


async def confirm(tid: str, sid: str, kind: str, offered: str) -> dict:
    """Korisnik prihvata ono sto je video (offered). ValueError = poruka za korisnika."""
    s = await fetchrow("SELECT * FROM servers WHERE id=$1 AND tenant_id=$2 AND active", sid, tid)
    if not s:
        raise LookupError
    s = dict(s)
    d = next((x for x in describe(s) if x["kind"] == kind), None)
    if not d or not d["offered"] or d["offered"] != offered:
        raise ValueError("Stanje se u medjuvremenu promenilo -- osvezi")
    if d["needSecrets"]:
        raise ValueError(AGAIN[kind])
    rec = s["trust"][kind]
    r = await fetchrow(f"""UPDATE servers SET trust = trust || jsonb_build_object($2::text, $3::jsonb),
                                  ssh_password = CASE WHEN $2 = 'ssh' AND ssh_auth_type = 'key' THEN NULL ELSE ssh_password END
                            WHERE id=$1 AND trust->$2->>'new' = $4 AND {_SQL_AT[kind]} = $5 RETURNING id""",
                       s["id"], kind, {"key": rec["new"], "at": d["now"]}, rec["new"], d["now"])
    if not r:
        raise ValueError("Stanje se u medjuvremenu promenilo -- osvezi")
    forget(sid, [kind])
    return {"name": s["name"], "old": d["fingerprint"], "new": d["offered"]}
