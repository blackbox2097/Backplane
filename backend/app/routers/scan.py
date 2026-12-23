# app/routers/scan.py -- SCAN_V1: slikanje dokumenta telefonom za formu otvorenu na racunaru (zajednicko sa ITventarom)
# Racunar napravi skeniranje i prikaze QR kod sa linkom /scan#<token>. Telefon bez prijave posalje jedan PDF, a racunar ga preuzme i
# doda u formu; u inventar ulazi tek kad se nabavka sacuva. Sve je u memoriji (aplikacija ima jedan proces): nista se ne upisuje na disk ni u bazu.
# Token je iza # u adresi i ide u zaglavlju, pa ne ostaje u logovima servera.
import secrets
import time

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response

from app.services.auth import get_current_user

router = APIRouter(prefix="/api/scan", tags=["scan"])
TTL = 600                          # sekundi da se kod skenira, zatim da se slika i posalje, i najzad da racunar preuzme
MAX_FILE = 5 * 1024 * 1024         # isto kao racun u nabavci
MAX_TOTAL = 60 * 1024 * 1024       # poslato a nepreuzeto, za sve korisnike zajedno
GONE = "Link je istekao ili je vec iskoriscen. Na racunaru prikazi nov QR kod."
_scans: dict[str, dict] = {}


def _sweep():
    now = time.monotonic()
    for k in [k for k, s in _scans.items() if s["until"] < now]:
        del _scans[k]


def _mine(sid: str, user: dict) -> dict:
    _sweep()
    s = _scans.get(sid)
    if not s or s["user"] != str(user["id"]):
        raise HTTPException(404, GONE)
    return s


def _by_token(token: str) -> dict:
    _sweep()
    s = next((s for s in _scans.values() if secrets.compare_digest(s["token"].encode(), token.encode())), None)
    if not s or s["data"] is not None:
        raise HTTPException(410, GONE)
    return s


# ── racunar ──────────────────────────────────────────────────────────────────
@router.post("", status_code=201)
async def start(user=Depends(get_current_user)):
    """Nov kod ponistava prethodni istog korisnika."""
    _sweep()
    for k in [k for k, s in _scans.items() if s["user"] == str(user["id"])]:
        del _scans[k]
    sid, token = secrets.token_urlsafe(12), secrets.token_urlsafe(32)
    _scans[sid] = {"user": str(user["id"]), "token": token, "until": time.monotonic() + TTL, "opened": False, "data": None}
    return {"id": sid, "token": token, "seconds": TTL}


@router.get("/phone")
async def opened(x_scan_token: str = Header("")):
    """Telefon je otvorio link. Ne otkriva nista o korisniku ni o nabavci."""
    s = _by_token(x_scan_token)
    if not s["opened"]:            # od otvaranja na telefonu ponovo ima ceo rok, da stigne da slika vise strana
        s["opened"], s["until"] = True, time.monotonic() + TTL
    return {"seconds": int(s["until"] - time.monotonic())}


@router.post("/phone")
async def receive(req: Request, x_scan_token: str = Header("")):
    s = _by_token(x_scan_token)
    data = bytearray()
    async for chunk in req.stream():
        data += chunk
        if len(data) > MAX_FILE:
            raise HTTPException(413, "Fajl je prevelik (najvise 5 MB)")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(400, "Fajl mora biti PDF")
    _by_token(x_scan_token)        # u medjuvremenu istekao ili vec iskoriscen
    if sum(len(x["data"] or b"") for x in _scans.values()) + len(data) > MAX_TOTAL:
        raise HTTPException(503, "Trenutno ima previse skeniranja. Pokusaj ponovo za nekoliko minuta.")
    s["data"], s["until"] = bytes(data), time.monotonic() + TTL
    return {"ok": True}


@router.get("/{sid}")
async def state(sid: str, user=Depends(get_current_user)):
    s = _mine(sid, user)
    return {"state": "done" if s["data"] is not None else "opened" if s["opened"] else "waiting"}


@router.get("/{sid}/file")
async def take(sid: str, user=Depends(get_current_user)):
    s = _mine(sid, user)
    if s["data"] is None:
        raise HTTPException(404, "Fajl nije pronadjen")
    return Response(s["data"], media_type="application/pdf", headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})


@router.delete("/{sid}")
async def drop(sid: str, user=Depends(get_current_user)):
    """Preuzeto ili otkazano."""
    if sid in _scans and _scans[sid]["user"] == str(user["id"]):
        del _scans[sid]
    return {"ok": True}
