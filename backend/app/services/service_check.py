# app/services/service_check.py -- SERVICES_V1 (22.12.2026)
# Jedna provera sajta ili servisa, bez baze: run(svc) -> dict, a na gresku dize CheckFail sa razlogom.
# Vrste: http (odgovor, kod, ocekivani tekst, sertifikat), tcp (port), dns (zapis i ocekivana vrednost).
# dns_server: None = DNS servera na kom radi aplikacija, "public" = javni, inace IP adresa -- interni DNS cesto
# za isto ime vraca drugu adresu nego javni.
import asyncio
import ipaddress
import re
import socket
import ssl
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

import dns.asyncresolver
import dns.exception
import dns.resolver
import httpcore
import httpx
from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.serialization import pkcs7
from cryptography.x509.oid import AuthorityInformationAccessOID, NameOID

from app.version import APP_NAME, __version__

KINDS = ("http", "tcp", "dns")
RECORDS = ("A", "AAAA", "CNAME", "MX", "TXT", "NS")
PUBLIC_DNS = ["1.1.1.1", "8.8.8.8"]
MAX_BODY = 2 * 1024 * 1024
MAX_REDIRECTS = 5


class CheckFail(Exception):
    """Razlog neuspeha (tekst iz status_messages.json); ip = adresa do koje se stiglo, ako je poznata."""
    def __init__(self, msg: str, ip: str | None = None, chain: bool = False):
        super().__init__(msg)
        self.ip = ip
        self.last = None
        self.chain = chain       # nedostaje izdavac: mozda server samo ne salje medjusertifikat


# ── adresa ────────────────────────────────────────────────────────────────────
def norm_url(v: str) -> str:
    v = (v or "").strip()
    if "://" not in v:
        v = "https://" + v
    try:
        u = httpx.URL(v)
        parts = urlsplit(v)
        parts.port          # neispravan port dize ValueError
    except (httpx.InvalidURL, ValueError):
        raise ValueError("Neispravna adresa sajta")
    if u.scheme not in ("http", "https") or not u.host or re.search(r"\s", v):
        raise ValueError("Neispravna adresa sajta")
    if u.userinfo:
        raise ValueError("Adresa ne sme da sadrzi korisnicko ime i lozinku")
    return v


def norm_host(v: str) -> str:
    v = (v or "").strip().rstrip(".").strip("[]")
    try:
        return str(ipaddress.ip_address(v))
    except ValueError:
        pass
    try:
        a = v.encode("idna").decode("ascii")
    except UnicodeError:
        a = v if v.isascii() else ""      # npr. _dmarc.firma.rs: idna odbija samo neispravna ne-ASCII imena
    if not a or len(a) > 253 or not re.fullmatch(r"[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)*", a):
        raise ValueError("Neispravno ime ili adresa")
    return v


def is_private(ip: str | None) -> bool:
    try:
        return bool(ip) and not ipaddress.ip_address(ip).is_global
    except ValueError:
        return False


# ── DNS ───────────────────────────────────────────────────────────────────────
def _resolver(server: str | None, timeout: float) -> dns.asyncresolver.Resolver:
    if server:
        r = dns.asyncresolver.Resolver(configure=False)
        r.nameservers = PUBLIC_DNS if server == "public" else [server]
    else:
        r = dns.asyncresolver.Resolver()
    r.timeout = max(1.0, min(3.0, timeout / 2))
    r.lifetime = timeout
    return r


async def _query(name: str, rtype: str, server: str | None, timeout: float) -> list[str]:
    try:
        ans = await _resolver(server, timeout).resolve(name, rtype, search=False)
    except dns.resolver.NXDOMAIN:
        raise CheckFail("DNS: ime ne postoji")
    except dns.resolver.NoAnswer:
        raise CheckFail(f"DNS: nema {rtype} zapisa")
    except (dns.exception.Timeout, dns.resolver.NoNameservers, OSError):
        raise CheckFail("DNS server ne odgovara")
    except dns.exception.DNSException as e:
        raise CheckFail(f"DNS: {type(e).__name__}")
    out = []
    for r in ans:
        if rtype == "TXT":
            out.append(b"".join(r.strings).decode("utf-8", "replace"))
        elif rtype == "MX":
            out.append(f"{r.preference} {str(r.exchange).rstrip('.')}")
        else:
            out.append(str(r).rstrip("."))
    return sorted(out)


async def resolve(host: str, port: int, server: str | None, timeout: float) -> list[str]:
    """Adrese za povezivanje, IPv4 prve."""
    try:
        return [str(ipaddress.ip_address(host.strip("[]")))]
    except ValueError:
        pass
    if server:
        found, fail = [], None
        name = host if host.isascii() else host.encode("idna").decode()
        for rtype in ("A", "AAAA"):
            try:
                found += await _query(name, rtype, server, timeout)
            except CheckFail as e:
                fail = fail or e
                if "nema" not in str(e):
                    break
        if found:
            return found
        raise fail
    try:
        infos = await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM), timeout)
    except socket.gaierror as e:
        raise CheckFail("DNS server ne odgovara" if e.errno == socket.EAI_AGAIN else "DNS: ime ne postoji")
    except UnicodeError:
        raise CheckFail("DNS: ime ne postoji")
    ips = list(dict.fromkeys(i[4][0] for i in infos))
    return sorted(ips, key=lambda x: ":" in x)


def _conn_fail(e: Exception, ip: str | None) -> CheckFail:
    seen, x = [], e
    while x is not None and len(seen) < 6:
        seen.append(x)
        x = x.__cause__ or x.__context__
    if any(isinstance(x, ConnectionRefusedError) for x in seen):
        return CheckFail("Veza odbijena", ip)
    if any(isinstance(x, (ConnectionResetError, BrokenPipeError)) for x in seen):
        return CheckFail("Veza prekinuta", ip)
    if any(isinstance(x, OSError) and x.errno in (101, 113) for x in seen):
        return CheckFail("Adresa nije dostupna", ip)
    return CheckFail("Povezivanje nije uspelo", ip)


# ── HTTP ──────────────────────────────────────────────────────────────────────
class _Backend(httpcore.AsyncNetworkBackend):
    """Povezivanje preko izabranog DNS-a; ime sajta ostaje u SNI-ju i Host zaglavlju. Pamti adresu."""
    def __init__(self, server, timeout):
        self.server, self.limit, self.ip = server, timeout, None
        self.last = None                  # (ime, port, adresa) poslednje veze
        self.fixed = None                 # vec proverene adrese (AIA)
        self.real = httpcore.AnyIOBackend()

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        ips = self.fixed or await resolve(host, port, self.server, self.limit)
        last = None
        for ip in ips[:3]:
            self.ip = ip
            self.last = (host, port, ip)
            try:
                return await self.real.connect_tcp(ip, port, timeout=timeout, local_address=local_address, socket_options=socket_options)
            except (httpcore.ConnectError, httpcore.ConnectTimeout) as e:
                last = e
        if isinstance(last, httpcore.ConnectTimeout):
            raise last
        raise _conn_fail(last, self.ip)

    async def sleep(self, seconds):
        await self.real.sleep(seconds)


_ctx: dict[bool, ssl.SSLContext] = {}


def _ssl(verify: bool) -> ssl.SSLContext:
    if verify not in _ctx:
        c = ssl.create_default_context()
        if not verify:                    # uredjaji i stari servisi: samo da li radi
            c.check_hostname = False
            c.verify_mode = ssl.CERT_NONE
            c.minimum_version = ssl.TLSVersion.TLSv1
            c.set_ciphers("DEFAULT@SECLEVEL=0")
        _ctx[verify] = c
    return _ctx[verify]


def _cert(der: bytes) -> dict:
    c = x509.load_der_x509_certificate(der)
    issuer = c.issuer.get_attributes_for_oid(NameOID.ORGANIZATION_NAME) or c.issuer.get_attributes_for_oid(NameOID.COMMON_NAME)
    return {"expires": c.not_valid_after_utc, "issuer": str(issuer[0].value) if issuer else None}


def _tls_fail(e: Exception, ip) -> CheckFail | None:
    s = str(e)
    if "CERTIFICATE_VERIFY_FAILED" in s or "certificate verify failed" in s:
        if "expired" in s:
            return CheckFail("SSL sertifikat je istekao", ip)
        if "mismatch" in s or "not valid for" in s:
            return CheckFail("SSL sertifikat nije izdat za ovu adresu", ip)
        if "not yet valid" in s:
            return CheckFail("SSL sertifikat jos ne vazi", ip)
        # OpenSSL kodovi 20 i 21; samopotpisani imaju svoju poruku i tu nema sta da se dopuni
        return CheckFail("SSL sertifikat nije od poznatog izdavaca", ip, chain="local issuer" in s or "first certificate" in s)
    if "SSL" in s or "TLS" in s:
        return CheckFail("SSL veza nije uspela", ip)
    return None


# ── nepotpun lanac ────────────────────────────────────────────────────────────
# Server koji ne salje medjusertifikat radi u pregledacima, jer ga oni preuzmu sa adrese iz samog sertifikata (AIA). Isto
# radimo i ovde, pa takav sajt dobija upozorenje, a ne offline. Preuzeti sertifikat sluzi samo da popuni lanac: lanac i dalje mora
# da se zavrsi u CA kome sistem veruje, pa se samopotpisani (root) nikad ne dodaje.
AIA_MAX, AIA_TTL, AIA_DEPTH = 64 * 1024, 24 * 3600, 3
_aia: dict[str, tuple[float, x509.Certificate]] = {}


def _aia_url(cert: x509.Certificate) -> str | None:
    try:
        ext = cert.extensions.get_extension_for_class(x509.AuthorityInformationAccess).value
    except (x509.ExtensionNotFound, ValueError):
        return None
    for d in ext:
        if d.access_method == AuthorityInformationAccessOID.CA_ISSUERS and isinstance(d.access_location, x509.UniformResourceIdentifier):
            if d.access_location.value.lower().startswith("http://"):
                return d.access_location.value
    return None


def _parse_cert(data: bytes, issuer: x509.Name) -> x509.Certificate | None:
    for load in (lambda: [x509.load_der_x509_certificate(data)], lambda: pkcs7.load_der_pkcs7_certificates(data), lambda: x509.load_pem_x509_certificates(data)):
        try:
            return next((c for c in load() if c.subject == issuer), None)
        except Exception:
            continue
    return None


def _aia_allowed(ip: str) -> bool:
    return not is_private(ip)        # adresu upisuje onaj ko je napravio sertifikat -- ne sme da vodi u internu mrezu


async def _issuer_of(cert: x509.Certificate, timeout: float) -> x509.Certificate | None:
    url = _aia_url(cert)
    if not url:
        return None
    hit = _aia.get(url)
    if hit and time.monotonic() - hit[0] < AIA_TTL and hit[1].subject == cert.issuer:
        return hit[1]
    try:
        u = httpx.URL(url)
        ips = await resolve(u.host, u.port or 80, None, timeout)
        if not all(_aia_allowed(ip) for ip in ips):
            return None
        transport = httpx.AsyncHTTPTransport(trust_env=False)
        backend = _Backend(None, timeout)
        backend.fixed = ips
        transport._pool = httpcore.AsyncConnectionPool(network_backend=backend, max_connections=1)
        buf = b""
        async with httpx.AsyncClient(transport=transport, timeout=timeout, trust_env=False) as c:
            async with c.stream("GET", url) as r:
                if r.status_code != 200:
                    return None
                async for chunk in r.aiter_bytes():
                    buf += chunk
                    if len(buf) > AIA_MAX:
                        return None
    except (CheckFail, httpx.HTTPError, httpx.InvalidURL):
        return None
    got = _parse_cert(buf, cert.issuer)
    if got:
        if len(_aia) > 200:
            _aia.clear()
        _aia[url] = (time.monotonic(), got)
    return got


async def _leaf(host: str, port: int, ip: str, timeout: float) -> x509.Certificate | None:
    try:
        _, w = await asyncio.wait_for(asyncio.open_connection(ip, port, ssl=_ssl(False), server_hostname=host), timeout)
    except (OSError, asyncio.TimeoutError, ValueError):
        return None
    try:
        return x509.load_der_x509_certificate(w.get_extra_info("ssl_object").getpeercert(binary_form=True))
    except (TypeError, ValueError):
        return None
    finally:
        w.close()


async def _chain_context(last: tuple, timeout: float) -> tuple[ssl.SSLContext, str] | None:
    """Kontekst sa medjusertifikatima koje server nije poslao, i ime prvog koji nedostaje."""
    cert, extra = await _leaf(*last, timeout), []
    while cert is not None and len(extra) < AIA_DEPTH:
        cert = await _issuer_of(cert, timeout)
        if cert is None or cert.subject == cert.issuer:
            break
        extra.append(cert)
    if not extra:
        return None
    c = ssl.create_default_context(cadata="".join(x.public_bytes(serialization.Encoding.PEM).decode() for x in extra))
    c.load_default_certs()           # uz cadata se sistemski CA ne ucitavaju sami
    c.verify_flags &= ~ssl.VERIFY_X509_PARTIAL_CHAIN     # medjusertifikat sam po sebi nije dovoljan (od Pythona 3.13 je podrazumevano ukljuceno)
    cn = extra[0].subject.get_attributes_for_oid(NameOID.COMMON_NAME)
    return c, str(cn[0].value) if cn else extra[0].subject.rfc4514_string()


async def _http(svc: dict, timeout: float) -> dict:
    verify = svc.get("verify_tls") is not False
    fail = None
    try:
        return await _http_once(svc, timeout, _ssl(verify))
    except CheckFail as e:
        if not (verify and e.chain and e.last):
            raise
        fail = e
    full = await _chain_context(fail.last, timeout)
    if not full:
        raise fail
    try:
        return {**await _http_once(svc, timeout, full[0]), "chain_missing": full[1]}
    except CheckFail as e:
        e.chain = False
        raise


def status_ok(code: int, expected: str | None) -> bool:
    if not expected:
        return 200 <= code < 400
    return code in {int(x) for x in re.findall(r"\d{3}", expected)}


async def _http_once(svc: dict, timeout: float, ctx: ssl.SSLContext) -> dict:
    backend, certs = _Backend(svc.get("dns_server"), timeout), []

    async def on_response(r: httpx.Response):       # i preusmerenja: bitan je sertifikat koji prvi istice
        st = r.extensions.get("network_stream")
        so = st.get_extra_info("ssl_object") if st else None
        der = so.getpeercert(binary_form=True) if so else None
        if der:
            try:
                certs.append(_cert(der))
            except ValueError:
                pass

    transport = httpx.AsyncHTTPTransport(verify=ctx, trust_env=False)
    transport._pool = httpcore.AsyncConnectionPool(ssl_context=ctx, network_backend=backend, max_connections=4)
    t0 = time.monotonic()
    try:
        async with httpx.AsyncClient(transport=transport, timeout=timeout, follow_redirects=True, max_redirects=MAX_REDIRECTS, trust_env=False,
                                     headers={"User-Agent": f"{APP_NAME}/{__version__} (monitoring)"},
                                     event_hooks={"response": [on_response]}) as c:
            async with c.stream("GET", norm_url(svc["target"])) as r:
                ms = round((time.monotonic() - t0) * 1000)
                code = r.status_code
                base = {"http_status": code, "ip": backend.ip, "final_url": str(r.url)}
                if not status_ok(code, svc.get("expected_status")):
                    raise CheckFail(f"HTTP {code}", backend.ip)
                if svc.get("keyword"):
                    buf = b""
                    async for chunk in r.aiter_bytes():
                        buf += chunk
                        if len(buf) >= MAX_BODY:
                            break
                    text = buf[:MAX_BODY].decode(r.charset_encoding or "utf-8", "replace")
                    if svc["keyword"].casefold() not in text.casefold():
                        raise CheckFail("Stranica ne sadrzi ocekivani tekst", backend.ip)
    except CheckFail as e:
        e.ip = e.ip or backend.ip
        raise
    except httpx.TooManyRedirects:
        raise CheckFail("Previse preusmeravanja", backend.ip)
    except httpx.TimeoutException:
        raise CheckFail(f"Ne odgovara u roku od {round(timeout)} s", backend.ip)
    except (httpx.UnsupportedProtocol, httpx.InvalidURL, LookupError):
        raise CheckFail("Neispravan odgovor servera", backend.ip)
    except httpx.TransportError as e:
        fail = _tls_fail(e, backend.ip) or (CheckFail("Neispravan odgovor servera", backend.ip) if isinstance(e, httpx.ProtocolError)
                                            else _conn_fail(e, backend.ip))
        fail.last = backend.last
        raise fail
    first = min(certs, key=lambda x: x["expires"]) if certs else {}
    return {**base, "ms": ms, "cert_expires_at": first.get("expires"), "cert_issuer": first.get("issuer")}


# ── TCP i DNS ─────────────────────────────────────────────────────────────────
async def _tcp(svc: dict, timeout: float) -> dict:
    t0 = time.monotonic()
    ips = await resolve(svc["target"], svc["port"], svc.get("dns_server"), timeout)
    try:
        _, w = await asyncio.wait_for(asyncio.open_connection(ips[0], svc["port"]), timeout)
    except asyncio.TimeoutError:
        raise CheckFail(f"Ne odgovara u roku od {round(timeout)} s", ips[0])
    except OSError as e:
        raise _conn_fail(e, ips[0])
    ms = round((time.monotonic() - t0) * 1000)
    w.close()
    return {"ms": ms, "ip": ips[0]}


async def _dns(svc: dict, timeout: float) -> dict:
    t0 = time.monotonic()
    name = svc["target"] if svc["target"].isascii() else svc["target"].encode("idna").decode()
    vals = await _query(name, svc.get("record_type") or "A", svc.get("dns_server"), timeout)
    ms = round((time.monotonic() - t0) * 1000)
    want = (svc.get("keyword") or "").strip().rstrip(".").casefold()
    if want and not any(want in v.casefold() for v in vals):
        raise CheckFail(f"DNS: neocekivana vrednost ({'; '.join(vals)[:150]})")
    return {"ms": ms, "answers": vals[:20]}


async def run(svc: dict) -> dict:
    timeout = float(svc.get("timeout_sec") or 10)
    fn = {"http": _http, "tcp": _tcp, "dns": _dns}[svc["kind"]]
    try:
        # svaki korak ima svoj limit, a ovo je granica za sve zajedno (npr. sajt koji salje bajt po bajt)
        return await asyncio.wait_for(fn(svc, timeout), timeout * 3 + 1)
    except asyncio.TimeoutError:
        raise CheckFail(f"Ne odgovara u roku od {round(timeout)} s")


def cert_days(expires: datetime | None) -> int | None:
    return None if expires is None else (expires - datetime.now(timezone.utc)).days


# ── internet Backplane servera ────────────────────────────────────────────────
PROBES = (("1.1.1.1", 443), ("8.8.8.8", 443), ("9.9.9.9", 443))


async def probe_internet(timeout: float = 4) -> bool:
    async def one(ip, port):
        _, w = await asyncio.open_connection(ip, port)
        w.close()
        return True
    tasks = [asyncio.create_task(one(*p)) for p in PROBES]
    try:
        for f in asyncio.as_completed(tasks, timeout=timeout):
            try:
                if await f:
                    return True
            except OSError:
                continue
    except asyncio.TimeoutError:
        pass
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
    return False
