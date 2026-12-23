# app/services/domain_check.py -- DOMAINS_V1 (23.12.2026)
# Jedna provera domena, bez baze: registracija (WHOIS/RDAP) i DNS zapisi (NS, MX, SPF, DKIM, DMARC).
#   base_domain()  -> "firma.rs" iz adrese servisa (www.firma.rs, mail.firma.rs:443), None za IP i interna imena
#   registration() -> registrar, datumi, status; dize LookupFail
#   records()      -> trenutni zapisi; None = upit nije uspeo (ne sme da se tumaci kao "nema zapisa")
#   mail_state()   -> ocena mejl zapisa (kodovi, tekst je u interfejsu: domains.mail.*)
import asyncio
import ipaddress
import re
from datetime import date, datetime, timezone
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from app.services import service_check as sc
from app.version import APP_NAME, __version__

SUFFIXES = Path(__file__).resolve().parent.parent / "assets" / "public_suffixes.txt"
# selektori najcescih provajdera; ostali se upisuju uz domen
SELECTORS = ("selector1", "selector2", "google", "default", "dkim", "mail", "k1", "k2", "s1", "s2", "smtp", "zoho", "mx", "key1", "x")
WHOIS_SERVERS = {"rs": "whois.rnids.rs", "xn--90a3ac": "whois.rnids.rs"}
RDAP_BOOTSTRAP = "https://data.iana.org/rdap/dns.json"
SPF_LIMIT = 10                   # RFC 7208: najvise 10 DNS upita, preko toga primaoci odbijaju SPF


class LookupFail(Exception):
    """Razlog neuspeha (tekst iz status_messages.json)."""


# ── ime domena ────────────────────────────────────────────────────────────────
@lru_cache(maxsize=1)
def _suffixes() -> frozenset[str]:
    return frozenset(x for x in SUFFIXES.read_text().splitlines() if x and not x.startswith("#"))


def _ascii(host: str) -> str:
    host = host.strip().rstrip(".").lower()
    if host.isascii():
        return host
    try:
        return host.encode("idna").decode("ascii")
    except UnicodeError:
        return ""


@lru_cache(maxsize=4096)
def registrable(host: str) -> str | None:
    """Deo koji se registruje: a.b.firma.co.rs -> firma.co.rs. None za IP, interna imena i sam nastavak."""
    host = _ascii(host)
    try:
        ipaddress.ip_address(host.strip("[]"))
        return None
    except ValueError:
        pass
    parts, rules = host.split("."), _suffixes()
    if len(parts) < 2 or not all(parts) or not ({parts[-1], "*." + parts[-1]} & rules):
        return None
    n = 1                                                 # broj delova nastavka
    for i in range(len(parts)):
        tail = ".".join(parts[i:])
        if "!" + tail in rules:
            n = len(parts) - i - 1
            break
        if tail in rules or ".".join(["*"] + parts[i + 1:]) in rules:
            n = len(parts) - i
            break
    name = ".".join(parts[-n - 1:])
    if len(parts) <= n or not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", parts[-n - 1]):
        return None
    return name


def base_domain(kind: str, target: str) -> str | None:
    host = target
    if kind == "http":
        try:
            host = urlsplit(target).hostname or ""
        except ValueError:
            return None
    return registrable(host)


# ── registracija ──────────────────────────────────────────────────────────────
_DATE = [(re.compile(r"^(\d{4})[-./](\d\d)[-./](\d\d)"), (1, 2, 3)), (re.compile(r"^(\d\d)[./-](\d\d)[./-](\d{4})"), (3, 2, 1))]
_MON = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_K_EXP = ("registry expiry date", "registrar registration expiration date", "expiration date", "expiry date", "expiration time", "expire date", "expires on",
          "expires", "expire", "paid-till", "renewal date", "valid until", "validity")
_K_REG = ("registration date", "creation date", "created on", "created", "registered on", "registered", "domain registered")
_NOT_FOUND = re.compile(r"not (?:been )?registered|no match|not found|no entries found|no data found|no object found|status:\s*(?:free|available)", re.I)


def parse_date(v: str) -> date | None:
    v = v.strip()
    for rx, (y, m, d) in _DATE:
        g = rx.match(v)
        if g:
            try:
                return date(int(g[y]), int(g[m]), int(g[d]))
            except ValueError:
                return None
    g = re.match(r"^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ](\d{4})", v)
    if g and g[2].lower() in _MON:
        try:
            return date(int(g[3]), _MON[g[2].lower()], int(g[1]))
        except ValueError:
            pass
    return None


def parse_whois(text: str) -> dict:
    """Samo tehnicki podaci. Vlasnik i kontakti (licni podaci) se namerno ne citaju."""
    kv: dict[str, list[str]] = {}
    lines = [x.rstrip() for x in text.splitlines()]
    for i, line in enumerate(lines):
        if line.lstrip().startswith(("%", "#", ">>>")) or ":" not in line:
            continue
        k, v = line.split(":", 1)
        k, v = k.strip(" .\t").lower(), v.strip()
        if not v and i + 1 < len(lines) and lines[i + 1].startswith((" ", "\t")) and ":" not in lines[i + 1]:
            v = lines[i + 1].strip()                      # npr. .uk: vrednost je u sledecem redu
        if v:
            kv.setdefault(k, []).append(v)

    def first(keys):
        for k in keys:
            for v in kv.get(k, []):
                d = parse_date(v)
                if d:
                    return d
        return None
    exp, reg = first(_K_EXP), first(_K_REG)
    registrar = next((kv[k][0] for k in ("registrar", "registrar name", "sponsoring registrar") if k in kv), None)
    status = []
    for k in ("domain status", "status"):
        for v in kv.get(k, []):
            s = re.split(r"\s+\(?https?://", v)[0].strip()
            if s and s not in status:
                status.append(s[:60])
    if not exp and not registrar and not reg:
        if _NOT_FOUND.search(text):
            return {"registered": False, "expires": None, "created": None, "registrar": None, "status": []}
        raise LookupFail("WHOIS: neocekivan odgovor")
    return {"registered": True, "expires": exp, "created": reg, "registrar": registrar[:200] if registrar else None, "status": status[:8]}


async def _whois(server: str, query: str, timeout: float = 15) -> str:
    async def talk():
        r, w = await asyncio.open_connection(server, 43)
        try:
            w.write(query.encode() + b"\r\n")
            await w.drain()
            buf = b""
            while len(buf) < 256 * 1024:
                x = await r.read(8192)
                if not x:
                    break
                buf += x
            return buf.decode("utf-8", "replace")
        finally:
            w.close()
    try:
        return await asyncio.wait_for(talk(), timeout)
    except (OSError, asyncio.TimeoutError, UnicodeError):
        raise LookupFail("WHOIS server ne odgovara")


_rdap: dict = {"at": None, "map": {}}


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=15, follow_redirects=True, max_redirects=4, headers={"User-Agent": f"{APP_NAME}/{__version__} (monitoring)"})


async def _rdap_base(tld: str) -> str | None:
    now = datetime.now(timezone.utc)
    if not _rdap["at"] or (now - _rdap["at"]).total_seconds() > 7 * 86400:
        async with _client() as c:
            r = await c.get(RDAP_BOOTSTRAP)
            r.raise_for_status()
            m = {}
            for tlds, urls in r.json()["services"]:
                url = next((u for u in urls if u.startswith("https://")), None)
                if url:
                    m.update({t.lower(): url for t in tlds})
        _rdap.update(at=now, map=m)
    return _rdap["map"].get(tld)


def parse_rdap(d: dict) -> dict:
    ev = {e.get("eventAction"): parse_date(str(e.get("eventDate") or "")) for e in d.get("events") or []}
    registrar = None
    for e in d.get("entities") or []:
        if "registrar" in (e.get("roles") or []):
            for item in (e.get("vcardArray") or [None, []])[1]:
                if item[0] == "fn":
                    registrar = str(item[3])[:200]
    return {"registered": True, "expires": ev.get("expiration"), "created": ev.get("registration"), "registrar": registrar,
            "status": [str(x)[:60] for x in (d.get("status") or [])][:8]}


async def _try_rdap(name: str) -> dict | None:
    """None = nastavak nema RDAP ili nije uspeo, pa ide WHOIS."""
    try:
        base = await _rdap_base(name.rsplit(".", 1)[1])
        if not base:
            return None
        async with _client() as c:
            r = await c.get(f"{base.rstrip('/')}/domain/{name}")
        if r.status_code == 404:
            return {"registered": False, "expires": None, "created": None, "registrar": None, "status": []}
        r.raise_for_status()
        return parse_rdap(r.json())
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, KeyError, TypeError, IndexError):
        return None


async def registration(name: str) -> dict:
    tld = name.rsplit(".", 1)[1]
    server = WHOIS_SERVERS.get(tld)
    if not server:
        got = await _try_rdap(name)
        if got:
            return got
        m = re.search(r"^whois:\s*(\S+)", await _whois("whois.iana.org", tld), re.M)
        if not m:
            raise LookupFail("Registar ovog nastavka ne objavljuje podatke")
        server = m[1]
    return parse_whois(await _whois(server, name))


# ── DNS ───────────────────────────────────────────────────────────────────────
async def _q(name: str, rtype: str) -> list[str] | None:
    """Uvek javni DNS: interni cesto ima svoju kopiju zone. [] = zapisa nema, None = upit nije uspeo."""
    try:
        return await sc._query(name, rtype, "public", 8)
    except sc.CheckFail as e:
        return [] if "ne postoji" in str(e) or "nema" in str(e) else None


def _only(vals: list[str] | None, prefix: str) -> list[str] | None:
    return None if vals is None else [v for v in vals if re.match(prefix + r"(?:[\s;]|$)", v.strip(), re.I)]


async def _dkim(name: str, own: list[str]) -> dict:
    sels = list(dict.fromkeys(own + ([] if own else list(SELECTORS))))
    ans = await asyncio.gather(*(_q(f"{s}._domainkey.{name}", "TXT") for s in sels))
    ok, bad = [], []
    for s, a in zip(sels, ans):
        if a and any(re.search(r"(?:^|;)\s*p=\s*[A-Za-z0-9+/]", v) for v in a):
            ok.append(s)
        elif s in own and a is not None:
            bad.append(s)
    return {"found": ok, "missing": bad, "failed": all(a is None for a in ans)}


async def _spf_lookups(rec: str, seen: set[str]) -> int:
    n = 0
    for part in rec.split()[1:]:
        m = re.match(r"^[+?~-]?(include|a|mx|ptr|exists)(?:[:/]|$)|^(redirect)=", part, re.I)
        if not m:
            continue
        n += 1
        kind = (m[1] or m[2]).lower()
        if kind in ("include", "redirect") and len(seen) < 20:
            host = re.split(r"[:=]", part, maxsplit=1)[1].rstrip(".").lower()
            if host not in seen and "%" not in host:
                seen.add(host)
                sub = _only(await _q(host, "TXT"), "v=spf1")
                if sub:
                    n += await _spf_lookups(sub[0], seen)
    return n


async def records(name: str, selectors: list[str]) -> dict:
    ns, mx, txt, dmarc, dkim = await asyncio.gather(_q(name, "NS"), _q(name, "MX"), _q(name, "TXT"), _q(f"_dmarc.{name}", "TXT"), _dkim(name, selectors))
    low = lambda v: None if v is None else sorted(x.lower() for x in v)
    spf = _only(txt, "v=spf1")
    return {"ns": low(ns), "mx": low(mx), "spf": spf, "dmarc": _only(dmarc, "v=DMARC1"), "dkim": dkim,
            "spf_lookups": await _spf_lookups(spf[0], {name}) if spf and len(spf) == 1 else None}


def mail_state(r: dict) -> dict:
    """{mx|spf|dkim|dmarc: {s: ok|warn|bad|none|unknown, c: kod objasnjenja, ...}}"""
    mx = r.get("mx")
    out = {}
    if mx is None:
        out["mx"] = {"s": "unknown", "c": "unknown"}
    elif not mx or mx == ["0 "] or mx == ["0"]:           # "0 ." = domen izricito ne prima mejl
        out["mx"] = {"s": "none", "c": "nomail"}
    else:
        out["mx"] = {"s": "ok", "c": "ok"}
    mails = out["mx"]["s"] != "none"                       # domen bez mejla: zapisi koji fale nisu problem

    spf = r.get("spf")
    if spf is None:
        out["spf"] = {"s": "unknown", "c": "unknown"}
    elif not spf:
        out["spf"] = {"s": "bad" if mails else "none", "c": "missing"}
    elif len(spf) > 1:
        out["spf"] = {"s": "bad", "c": "multiple", "n": len(spf)}
    else:
        rec, n = spf[0].lower(), r.get("spf_lookups") or 0
        if re.search(r"(?:^|\s)\+?all(?:\s|$)", rec):
            out["spf"] = {"s": "bad", "c": "open"}
        elif n > SPF_LIMIT:
            out["spf"] = {"s": "bad", "c": "lookups", "n": n}
        elif not re.search(r"(?:^|\s)[~-]all(?:\s|$)|(?:^|\s)redirect=", rec):
            out["spf"] = {"s": "warn", "c": "weak"}
        else:
            out["spf"] = {"s": "ok", "c": "ok"}

    dk = r.get("dkim") or {}
    if dk.get("failed", True):
        out["dkim"] = {"s": "unknown", "c": "unknown"}
    elif dk["missing"]:
        out["dkim"] = {"s": "bad", "c": "missing", "sel": dk["missing"]}
    elif dk["found"]:
        out["dkim"] = {"s": "ok", "c": "ok", "sel": dk["found"]}
    else:                                                  # selektor ne moze da se pogodi, pa ovo nije dokaz da ga nema
        out["dkim"] = {"s": "unknown", "c": "notfound"} if mails else {"s": "none", "c": "nomail"}

    dm = r.get("dmarc")
    if dm is None:
        out["dmarc"] = {"s": "unknown", "c": "unknown"}
    elif not dm:
        out["dmarc"] = {"s": "bad" if mails else "none", "c": "missing"}
    elif len(dm) > 1:
        out["dmarc"] = {"s": "bad", "c": "multiple", "n": len(dm)}
    else:
        m = re.search(r";\s*p\s*=\s*(\w+)", dm[0], re.I)
        p = m[1].lower() if m else ""
        out["dmarc"] = {"s": "ok", "c": p} if p in ("quarantine", "reject") else {"s": "warn", "c": "monitor"} if p == "none" else {"s": "bad", "c": "invalid"}
    return out


def days_left(expires: date | None) -> int | None:
    return None if expires is None else (expires - date.today()).days
