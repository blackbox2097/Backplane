# app/services/itventar_backup.py -- ITVENTAR_BACKUP_V1 (18.12.2026): backup-i ITventar klijenata cuvaju se u Server Manageru
#
# Server Manager ih povlaci preko SSH-a (itventar-ctl export) i vraca istim putem (itventar-ctl restore <klijent> -).
# Fajl *.itvbak = tar: manifest.json (klijent, verzija, otisak kljuca, povezani tenanti), firma.json, baza.dump,
#   kljuc.enc -- ENCRYPTION_KEY klijenta (njegove licence, kodovi za prijavu), sifrovan kljucem Server Managera
#   key.json  -- kljuc Server Managera zasticen backup lozinkom (kao u *.smbak), da fajl vredi i na drugoj instalaciji
import asyncio
import hashlib
import io
import json
import logging
import os
import re
import tarfile
from datetime import datetime, timedelta
from pathlib import Path

from app.config import get_settings
from app.database import execute, fetch
from app.services import itventar as itv
from app.services import itventar_transfer as move
from app.services.audit import log_event
from app.services.backup import get_backup_settings, key_fingerprint, unwrap_key
from app.services.crypto import decrypt, encrypt
from app.services.notify import send_email
from app.version import APP_NAME

logger = logging.getLogger(__name__)
FORMAT = "itvbak/1"
NAME = re.compile(r"([a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?)_(\d{8}_\d{6})_(auto|manual|pre|final)\.itvbak")
KEEP = {"auto": 14, "manual": 10, "pre": 5}     # po klijentu; pre = stanje neposredno pre vracanja. final = pred brisanje klijenta, ne cisti se
NIGHT = (2, 30)                                 # posle ovog vremena svaki klijent treba da ima danasnji backup
TRIES = 3                                       # na pola sata; alarm tek posle treceg neuspeha
PARTS = ("baza.dump", "firma.json", "kljuc.env")
_lock = asyncio.Lock()                          # jedan prenos u jednom trenutku


def folder() -> Path:
    p = Path(get_settings().backup_dir) / "itventar"
    try:
        p.mkdir(mode=0o750, parents=True, exist_ok=True)
    except OSError as e:
        raise itv.ItvError(f"Backup nije sacuvan u {APP_NAME}-u: {e.strerror or e}")
    return p


def path_of(name: str) -> Path:
    p = folder() / name
    if not NAME.fullmatch(name) or not p.is_file():
        raise itv.ItvError("Backup fajl nije pronadjen")
    return p


def _manifest(p: Path) -> dict:
    with tarfile.open(p) as t:
        m = json.load(t.extractfile("manifest.json"))
        names = set(t.getnames())
    if m.get("format") != FORMAT or not {"firma.json", "baza.dump", "kljuc.enc"} <= names:
        raise ValueError("format")
    return {**m, "hasKey": "key.json" in names}


def files() -> list[dict]:
    out = []
    for p in folder().glob("*.itvbak"):
        m = NAME.fullmatch(p.name)
        if not m:
            continue
        item = {"file": p.name, "slug": m[1], "kind": m[3], "createdAt": datetime.strptime(m[2], "%Y%m%d_%H%M%S").astimezone().isoformat(), "size": p.stat().st_size}
        try:
            d = _manifest(p)
            item |= {"name": d["name"], "version": d["version"], "keyMatches": d["keyFp"] == key_fingerprint(), "hasKey": d["hasKey"]}
        except Exception:
            item["invalid"] = True
        out.append(item)
    return sorted(out, key=lambda x: x["createdAt"], reverse=True)


def last_ok() -> dict[str, str]:
    """{klijent: vreme poslednjeg ispravnog backup-a}"""
    out: dict[str, str] = {}
    for f in files():
        if not f.get("invalid"):
            out.setdefault(f["slug"], f["createdAt"])
    return out


def _prune(slug: str):
    for kind, n in KEEP.items():
        for p in sorted((p for p in folder().glob(f"{slug}_*_{kind}.itvbak") if (m := NAME.fullmatch(p.name)) and m[1] == slug), reverse=True)[n:]:
            p.unlink()


def _add(t: tarfile.TarFile, name: str, data: bytes):
    i = tarfile.TarInfo(name)
    i.size, i.mtime = len(data), int(datetime.now().timestamp())
    t.addfile(i, io.BytesIO(data))


def _pack(src: Path, dest: Path, slug: str, links: list[dict], wrapped: dict | None) -> dict:
    with tarfile.open(src) as a:
        if not set(PARTS) <= set(a.getnames()):
            raise itv.ItvError("Backup sa ITventar servera nije potpun")
        meta = json.load(a.extractfile("firma.json"))
        key = dict(x.split("=", 1) for x in a.extractfile("kljuc.env").read().decode().splitlines() if "=" in x)["ENCRYPTION_KEY"]
        man = {"format": FORMAT, "slug": slug, "name": meta.get("name") or slug, "version": meta.get("version"), "createdAt": datetime.now().astimezone().isoformat(timespec="seconds"),
               "keyFp": key_fingerprint(), "links": links}
        with tarfile.open(dest, "w") as t:
            _add(t, "manifest.json", json.dumps(man, ensure_ascii=False, indent=1).encode())
            _add(t, "firma.json", json.dumps(meta, ensure_ascii=False).encode())
            _add(t, "kljuc.enc", encrypt(key).encode())
            if wrapped:
                _add(t, "key.json", json.dumps(wrapped).encode())
            t.addfile(a.getmember("baza.dump"), a.extractfile("baza.dump"))
    os.chmod(dest, 0o640)
    return man


async def pull(slug: str, kind: str, source: str | None = None) -> dict:
    """Nov backup klijenta (ili arhiviranog: source = ime u arhivi), povucen u Server Manager. Fajl dobija pravo ime tek kad je ceo i proveren."""
    async with _lock:
        links = [{"tenant": str(r["tenant_id"]), "firm": str(r["remote_tenant_id"]), "main": r["main"]} for r in await fetch("SELECT tenant_id, remote_tenant_id, main FROM itventar_links WHERE slug=$1", slug)]
        st = await get_backup_settings()
        wrapped = json.loads(st["wrapped_key"]) if st and isinstance(st["wrapped_key"], str) else st["wrapped_key"] if st else None
        if wrapped and wrapped.get("keyFp") != key_fingerprint():
            wrapped = None
        name = f"{slug}_{datetime.now():%Y%m%d_%H%M%S}_{kind}.itvbak"
        raw, tmp = folder() / f".{name}.tar", folder() / f".{name}.novo"
        try:
            sent = await itv.download(raw, "export", source or slug)
            if sent.get("sha256") != await asyncio.to_thread(_sha, raw):
                raise itv.ItvError("Backup sa ITventar servera nije stigao ceo")
            try:
                man = await asyncio.to_thread(_pack, raw, tmp, slug, links, wrapped)
            except (tarfile.TarError, KeyError, ValueError) as e:
                raise itv.ItvError("Backup sa ITventar servera nije potpun") from e
            tmp.rename(folder() / name)
        except OSError as e:
            raise itv.ItvError(f"Backup nije sacuvan u {APP_NAME}-u: {e.strerror or e}")
        finally:
            raw.unlink(missing_ok=True)
            tmp.unlink(missing_ok=True)
        _prune(slug)
        return {"file": name, "slug": slug, "name": man["name"], "size": (folder() / name).stat().st_size}


def _sha(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while b := f.read(1 << 20):
            h.update(b)
    return h.hexdigest()


def _unpack(src: Path, dest: Path, passphrase: str | None):
    """Vraca fajl u oblik koji itventar-ctl ume da procita; kljuc klijenta se otkljucava tek ovde."""
    with tarfile.open(src) as a:
        enc = a.extractfile("kljuc.enc").read().decode()
        if json.load(a.extractfile("manifest.json"))["keyFp"] == key_fingerprint():
            key = decrypt(enc)
        else:
            if "key.json" not in a.getnames():
                raise itv.ItvError("Ovaj backup je sa druge instalacije i ne sadrzi njen kljuc, pa ne moze da se vrati ovde")
            if not passphrase:
                raise itv.ItvError("Upisi backup lozinku koja je vazila kad je backup napravljen")
            try:
                key = decrypt(enc, unwrap_key(json.load(a.extractfile("key.json")), passphrase))
            except ValueError as e:
                raise itv.ItvError(str(e))
        with tarfile.open(dest, "w") as t:
            t.addfile(a.getmember("baza.dump"), a.extractfile("baza.dump"))
            t.addfile(a.getmember("firma.json"), a.extractfile("firma.json"))
            _add(t, "kljuc.env", f"ENCRYPTION_KEY={key}\n".encode())
    os.chmod(dest, 0o600)


async def restore(name: str, passphrase: str | None, user: str, lang: str) -> dict:
    """Vraca klijenta na stanje iz backup-a; ako ga na serveru nema, pravi ga. Trenutno stanje se pre toga cuva (pre)."""
    p = path_of(name)
    try:
        man = await asyncio.to_thread(_manifest, p)
    except Exception:
        raise itv.ItvError("Backup fajl nije ispravan")
    slug = NAME.fullmatch(name)[1]
    tmp = folder() / f".{name}.vracanje"
    try:
        await asyncio.to_thread(_unpack, p, tmp, passphrase)         # pre bilo kakve izmene: da li kljuc moze da se procita
        here = [f["slug"] for f in (await itv.ctl("list"))["firms"]]
        before = (await pull(slug, "pre"))["file"] if slug in here else None
        async with _lock:
            with open(tmp, "rb") as f:
                r = await itv.ctl("restore", slug, "-", timeout=290, data=f)
    finally:
        tmp.unlink(missing_ok=True)
    return {"slug": slug, "name": man["name"], "created": r["created"], "before": before, "problem": await _relink(slug, man, r["created"], user, lang)}


async def _relink(slug: str, man: dict, created: bool, user: str, lang: str) -> str | None:
    """Pristup Server Managera je deo baze klijenta, pa posle vracanja vise ne vazi: pravi se nov. Klijentu koji je ponovo
    napravljen vracaju se i tenanti iz vremena backup-a. Podaci su tada vec vraceni, pa je greska ovde samo upozorenje."""
    try:
        have = {str(r["tenant_id"]): str(r["remote_tenant_id"]) for r in await fetch("SELECT tenant_id, remote_tenant_id FROM itventar_links WHERE slug=$1", slug)}
        saved = man.get("links") or [] if created else []
        want = {**{x["tenant"]: x["firm"] for x in saved}, **have}
        main = next((x["tenant"] for x in saved if x.get("main", True)), None)
        if not want:
            return None
        t = await itv.ctl("token", slug)
        await execute("UPDATE itventar_links SET token=$2, hostname=$3 WHERE slug=$1", slug, encrypt(t["token"]), t["host"])
        d = await itv.info(t["host"], t["token"])
        firms = {f["id"] for f in d["firms"]}
        known = {str(r["id"]) for r in await fetch("SELECT id FROM tenants WHERE active AND id NOT IN (SELECT tenant_id FROM itventar_links WHERE slug<>$1)", slug)}
        for tenant, firm in sorted(want.items(), key=lambda x: x[0] != main):      # prvo glavni tenant
            if firm not in firms:
                raise itv.ItvError("Firma nije pronadjena u ITventaru")
            if tenant not in have and tenant in known:
                await move.connect(tenant, slug, t["host"], t["token"], firm, d["version"], user, lang, tenant == main)
        return None
    except itv.ItvError as e:
        logger.warning(f"ITventar {slug}: posle vracanja veza nije obnovljena: {e}")
        return str(e)


async def delete_client(slug: str, confirm: str) -> dict:
    """ITVENTAR_DELETE_V1: trajno brise klijenta sa ITventar servera, posle poslednjeg backup-a. slug moze biti i ime iz arhive
    (klijent_datum_vreme). Bez backup-a nema brisanja."""
    base = slug.split("_")[0]
    if confirm.strip() != base:
        raise itv.ItvError("Upisano ime se ne poklapa")
    st = await itv.ctl("list")
    if (st.get("hostApi") or 0) < itv.SELF_API:
        raise itv.ItvError(itv.MANUAL.format(v=(itv.package() or ("",))[0]))
    if slug not in [f["slug"] for f in st["firms"]] + st["archived"]:
        raise itv.ItvError("Klijent vise ne postoji na ITventar serveru")
    b = await pull(base, "final", slug)
    await itv.ctl("delete", slug, "--confirm", base, timeout=120)
    if slug == base:
        for r in await fetch("DELETE FROM itventar_links WHERE slug=$1 RETURNING tenant_id", slug):
            await itv.ws_manager.broadcast("inventory", {"tenantId": str(r["tenant_id"])}, tenant_id=str(r["tenant_id"]))
    return {"file": b["file"], "name": b["name"]}


async def save_upload(up) -> dict:
    """Ranije preuzet fajl, ili fajl sa druge instalacije Server Managera."""
    tmp = folder() / f".otpremanje_{datetime.now():%Y%m%d_%H%M%S_%f}"
    try:
        with open(tmp, "wb") as o:
            while b := await up.read(1 << 20):
                await asyncio.to_thread(o.write, b)
        try:
            man = await asyncio.to_thread(_manifest, tmp)
            name = f"{man['slug']}_{datetime.fromisoformat(man['createdAt']).astimezone():%Y%m%d_%H%M%S}_manual.itvbak"
        except Exception:
            raise itv.ItvError("Backup fajl nije ispravan")
        if not NAME.fullmatch(name):
            raise itv.ItvError("Backup fajl nije ispravan")
        os.chmod(tmp, 0o640)
        tmp.rename(folder() / name)
        return {"file": name, "slug": man["slug"], "name": man["name"]}
    finally:
        tmp.unlink(missing_ok=True)


# ── svake noci ────────────────────────────────────────────────────────────────
_fails: dict[str, tuple[str, int, str]] = {}      # klijent ('*' = ceo server) -> (dan, broj neuspeha, razlog)
_done: str = ""


def problems() -> dict[str, str]:
    return {k: why for k, (_, n, why) in _fails.items() if n >= TRIES}


async def nightly():
    """Na pola sata: ko posle 2:30 nema danasnji automatski backup, dobija ga. Zato prezivi i restart bilo koje strane."""
    global _done
    now = datetime.now().astimezone()
    since, day = now.replace(hour=NIGHT[0], minute=NIGHT[1], second=0, microsecond=0), f"{now:%Y-%m-%d}"
    if now < since or _done == day or not (await itv.host_row())["host"]:
        return
    tries = lambda k: _fails[k][1] if k in _fails and _fails[k][0] == day else 0
    try:
        st = await itv.ctl("list")
    except Exception as e:
        if tries("*") < TRIES:
            await _failed("*", "ITventar server", day, tries("*") + 1, e)
        return
    _fails.pop("*", None)
    if (st.get("hostApi") or 0) < itv.BACKUP_API:
        return
    left = False
    have = {f["slug"] for f in files() if f["kind"] == "auto" and not f.get("invalid") and datetime.fromisoformat(f["createdAt"]) >= since}
    for f in st["firms"]:
        if f["slug"] in have or tries(f["slug"]) >= TRIES:
            continue
        try:
            await pull(f["slug"], "auto")
            _fails.pop(f["slug"], None)
            logger.info(f"ITventar backup: {f['slug']}")
        except Exception as e:
            left = True
            await _failed(f["slug"], f["name"] or f["slug"], day, tries(f["slug"]) + 1, e)
    for k in set(_fails) - {"*"} - {f["slug"] for f in st["firms"]}:     # klijent je u medjuvremenu sklonjen
        _fails.pop(k)
    if not left:
        _done = day


async def _failed(key: str, name: str, day: str, n: int, e: Exception):
    why = str(e) or type(e).__name__
    _fails[key] = (day, n, why)
    logger.warning(f"ITventar backup {key}, pokusaj {n}: {why}")
    if n < TRIES:
        return
    await log_event("itventar.backup", username="system", resource_type="itventar", details={"name": name}, success=False, error_message=why[:300])
    # superadmini sa upisanim mejlom; ako ih nema, primaoci alarma povezanih tenanata
    to = {r["email"]: r["language"] for r in await fetch("SELECT email, language FROM users WHERE role='superadmin' AND active AND coalesce(email,'')<>''")}
    if not to:
        to = {r["email"]: r["language"] for r in await fetch(
            "SELECT DISTINCT a.email, a.language FROM alert_recipients a JOIN itventar_links l ON l.tenant_id=a.tenant_id WHERE a.active AND ($1='*' OR l.slug=$1)", key)}
    from html import escape
    for lang in set(to.values()):
        text = itv.translate(why, lang)
        subject, body = (f"[{APP_NAME}] ITventar backup failed: {name}", "The nightly backup failed after three attempts. The previous backups are still available under Admin → Backup → ITventar clients.") if lang == "en" else \
                        (f"[{APP_NAME}] Backup ITventara nije uspeo: {name}", "Noćni backup nije uspeo ni iz trećeg pokušaja. Raniji backup-i su i dalje dostupni: Admin → Backup → ITventar klijenti.")
        await send_email([m for m, l in to.items() if l == lang], subject, f"<p><b>{escape(name)}</b>: {escape(text)}</p><p>{body}</p>")


def start():
    from app.services.monitor import scheduler
    scheduler.add_job(nightly, "interval", minutes=30, id="itventar_backup", next_run_time=datetime.now(scheduler.timezone) + timedelta(minutes=2), max_instances=1, coalesce=True)
