# app/services/inventory_docs.py -- INVENTORY_DOCS_V1 (16.12.2026): revers i razduzenje
# Izdavanje dokumenta menja zaduzenja kroz inventory.save(); sadrzaj se cuva u inv_documents.content, pa je
# ponovljena stampa ista i kad se uredjaj ili podaci firme kasnije promene. PDF se pravi pri svakom otvaranju.
import base64
import io
import logging
import re
from datetime import date, timedelta
from pathlib import Path

from app.services import inventory as inv
from app.services.inventory import InvError, clean

logging.getLogger("fontTools").setLevel(logging.WARNING)   # inace ~80 redova u logu po PDF-u
MAX_ITEMS = 200
MAX_LOGO = 2 * 1024 * 1024
FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
T = {
    "sr": {"issue": "Revers br: {}", "return": "Razduženje br: {}", "date": "Datum:", "user": "Podaci o korisniku:",
           "cols": ("R.br.", "Proizvođač", "ITM", "Opis", "Količina"),
           "text_issue": "Ovim potvrđujem da sam zadužio gore navedenu robu u ispravnom stanju i sa svim navedenim delovima zaključno sa rednim brojem {}.",
           "text_return": "Ovim potvrđujem da sam razdužio gore navedenu robu u ispravnom stanju i sa svim navedenim delovima zaključno sa rednim brojem {}.",
           "sign_issue": ("Robu izdao", "Robu preuzeo"), "sign_return": ("Robu razdužio", "Robu preuzeo"),
           "serial": "S/N", "void": "PONIŠTENO", "bays": " ležišta",
           "kind": {"MN": "Monitor", "PR": "Štampač", "SC": "Skener", "MF": "Multifunkcijski štampač", "UP": "UPS", "NS": "NAS",
                    "SW": "Switch", "RT": "Router", "FW": "Firewall", "AP": "Access point", "NT": "Mrežni uređaj",
                    "IP": "IP telefon", "MO": "Mobilni telefon", "BR": "Broj telefona"}, "ext": "lokal "},
    "en": {"issue": "Handover no: {}", "return": "Return no: {}", "date": "Date:", "user": "User:",
           "cols": ("No.", "Manufacturer", "ITM", "Description", "Quantity"),
           "text_issue": "I hereby confirm that I have received the items listed above in working order and with all listed parts, up to and including item {}.",
           "text_return": "I hereby confirm that I have returned the items listed above in working order and with all listed parts, up to and including item {}.",
           "sign_issue": ("Issued by", "Received by"), "sign_return": ("Returned by", "Received by"),
           "serial": "S/N", "void": "VOID", "bays": " bays",
           "kind": {"MN": "Monitor", "PR": "Printer", "SC": "Scanner", "MF": "Multifunction printer", "UP": "UPS", "NS": "NAS",
                    "SW": "Switch", "RT": "Router", "FW": "Firewall", "AP": "Access point", "NT": "Network device",
                    "IP": "IP phone", "MO": "Mobile phone", "BR": "Phone number"}, "ext": "extension "},
}


# ── podaci firme ─────────────────────────────────────────────────────────────
def clean_logo(raw: bytes) -> bytes:
    """Proverava sliku i svodi je na PNG do 600 px (providna pozadina ostaje)."""
    from PIL import Image
    if len(raw) > MAX_LOGO:
        raise InvError("Logo je prevelik (najvise 2 MB)")
    try:
        im = Image.open(io.BytesIO(raw), formats=("PNG", "JPEG"))
        if im.width * im.height > 40_000_000:
            raise ValueError
        im = im.convert("RGBA")
        im.thumbnail((600, 600))
        out = io.BytesIO()
        im.save(out, "PNG", optimize=True)
        return out.getvalue()
    except Exception:
        raise InvError("Logo mora biti PNG ili JPEG slika")


async def company(conn, tid: str) -> dict:
    r = await conn.fetchrow(
        """SELECT COALESCE(c.name, t.name) AS name, c.address, c.logo, COALESCE(c.language, 'sr') AS language,
                  c.name IS NOT NULL AS saved
           FROM tenants t LEFT JOIN inv_company c ON c.tenant_id = t.id WHERE t.id=$1""", tid)
    return {**dict(r), "logo": base64.b64encode(r["logo"]).decode() if r["logo"] else None, "codes": await inv.codes(conn, tid)}


async def save_company(conn, tid: str, name, address, language, logo: str | None, keep_logo: bool):
    name = clean(name)
    address = "\n".join(x for x in (clean(l) for l in str(address or "").split("\n")) if x)
    if not name or len(name) > 200:
        raise InvError("Naziv je obavezan")
    if len(address) > 300 or address.count("\n") > 2:
        raise InvError("Adresa moze imati najvise tri reda")
    if language not in T:
        raise InvError("Nepoznat jezik")
    data = None
    if logo:
        try:
            data = clean_logo(base64.b64decode(logo.split(",")[-1], validate=True))
        except ValueError as e:
            raise e if isinstance(e, InvError) else InvError("Logo mora biti PNG ili JPEG slika")
    await conn.execute(
        """INSERT INTO inv_company (tenant_id, name, address, language, logo) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (tenant_id) DO UPDATE SET name=$2, address=$3, language=$4,
               logo = CASE WHEN $6 THEN inv_company.logo ELSE $5 END, updated_at=NOW()""",
        tid, name, address or None, language, data, keep_logo)


# ── izdavanje ────────────────────────────────────────────────────────────────
def _label(d: dict) -> str:
    return d["assetId"] or " ".join(x for x in (d["manufacturer"], d["model"]) if x) or "bez ID-a"


def _desc(d: dict, lang: str) -> str:
    """Racunar: model i konfiguracija. Ostala oprema: i naziv vrste, jer se iz modela cesto ne vidi sta je."""
    unit = {"screenSize": '"', "power": " VA", "bays": T[lang]["bays"]}   # samo uz go broj
    pre = {"toner": "toner ", "imei": "IMEI ", "extension": T[lang]["ext"]}
    specs = (f"{d[k]}{unit[k]}" if k in unit and re.fullmatch(r"[\d.,]+", d[k] or "") else pre[k] + d[k] if k in pre and d[k] else d[k]
             for k in inv.SPECS[d["kind"]] if k not in inv.DATES)
    return ", ".join(x for x in (T[lang]["kind"].get(d["kind"]), d["model"], *specs) if x)


def _item(d: dict, lang: str) -> dict:
    return {"deviceId": str(d["id"]), "assetId": d["assetId"], "manufacturer": d["manufacturer"], "model": d["model"],
            "serialNumber": d["serialNumber"], "sim": d["kind"] == "BR", "desc": _desc(d, lang)}


async def _next_number(conn, tid: str, day: date) -> str:
    """Zajednicki niz za oba dokumenta; ponisten broj se ne koristi ponovo. Niz stiti inventory.lock()."""
    pre = f"{day:%y%m%d}-"
    n = await conn.fetchval(
        "SELECT MAX(substr(number, 8)::int) FROM inv_documents WHERE tenant_id=$1 AND number LIKE $2", tid, pre + "%")
    return f"{pre}{(n or 0) + 1}"


async def create(conn, tid: str, body: dict, username: str | None) -> dict:
    """body: kind, date, holder, holderKind, deviceIds, location?, department? (revers), after: free|service (razduzenje)."""
    kind = body.get("kind")
    if kind not in ("issue", "return"):
        raise InvError("Nepoznata vrsta dokumenta")
    base = inv.normalize({k: body.get(k) for k in ("holder", "holderKind", "location", "department")})
    if not base["holder"]:
        raise InvError("Izaberi osobu ili mesto")
    day = inv.normalize({"enteredOn": body.get("date")})["enteredOn"] or date.today()
    if day > date.today() + timedelta(days=1):
        raise InvError("Datum ne moze biti u buducnosti")
    ids = list(dict.fromkeys(str(x) for x in body.get("deviceIds") or []))
    if not ids or len(ids) > MAX_ITEMS:
        raise InvError("Izaberi bar jedan uredjaj" if not ids else "Previse uredjaja na jednom dokumentu")
    after = body.get("after") or "free"
    if after not in ("free", "service", "writeoff"):
        raise InvError("Nepoznat status uredjaja")

    number = await _next_number(conn, tid, day)
    holder = await inv.ref_id(conn, tid, base["holderKind"], base["holder"])
    doc = await conn.fetchval(
        "INSERT INTO inv_documents (tenant_id, kind, number, doc_date, holder_id, content, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        tid, kind, number, day, holder, {}, username)
    c = await company(conn, tid)
    items = []
    for did in sorted(ids):   # isti redosled zakljucavanja za istovremene dokumente
        d = await inv.get(conn, tid, did, lock=True)
        if not d:
            raise InvError("Uredjaj nije pronadjen")
        mine = (d["holder"] or "").lower() == base["holder"].lower() and d["holderKind"] == base["holderKind"]
        it = {**_item(d, c["language"]), "prev": {k: d[k] for k in ("status", "location", "department")}}
        if kind == "issue":
            if d["status"] == "moved":
                raise InvError(inv.MOVED)
            if d["status"] == "retired":
                raise InvError(f"Uredjaj {_label(d)} je otpisan")
            if d["status"] == "writeoff":
                raise InvError(f"Uredjaj {_label(d)} je za otpis")
            if d["holder"] and not mine:
                raise InvError(f"Uredjaj {_label(d)} je zaduzen na drugog korisnika -- prvo ga razduzi")
            it["created"] = not mine   # vec zaduzen na istu osobu (npr. iz uvoza): dokument se samo vezuje za zaduzenje
            await inv.save(conn, tid, {"status": "assigned", "holder": base["holder"], "holderKind": base["holderKind"],
                                       **{k: base[k] for k in ("location", "department") if base[k]}}, did, on=day)
            await conn.execute("UPDATE inv_assignments SET issue_doc_id=$2, from_on=COALESCE(from_on, $3), updated_at=NOW() WHERE device_id=$1 AND open", did, doc, day)
        else:
            if not mine:
                raise InvError(f"Uredjaj {_label(d)} nije zaduzen na ovog korisnika")
            start = await conn.fetchval("SELECT from_on FROM inv_assignments WHERE device_id=$1 AND open", did)
            if start and day < start:
                raise InvError(f"Uredjaj {_label(d)} je zaduzen posle datuma razduzenja")
            await conn.execute("UPDATE inv_assignments SET return_doc_id=$2 WHERE device_id=$1 AND open", did, doc)
            await inv.save(conn, tid, {"status": after, "holder": None}, did, on=day, writeoff=after == "writeoff")
            it["after"] = after
        items.append(it)
    order = {x: i for i, x in enumerate(ids)}
    items.sort(key=lambda x: order[x["deviceId"]])
    content = {"company": {k: c[k] for k in ("name", "address", "logo")}, "language": c["language"],
               "holder": base["holder"], "holderKind": base["holderKind"], "items": items}
    await conn.execute("UPDATE inv_documents SET content=$2 WHERE id=$1", doc, content)
    return {"id": str(doc), "number": number, "kind": kind, "holder": base["holder"], "count": len(items)}


async def void(conn, tid: str, doc_id: str, username: str | None) -> dict:
    """Ponistava dokument i vraca uredjaje u stanje pre njega. Odbija ako je neki uredjaj u medjuvremenu menjao korisnika ili status."""
    doc = await conn.fetchrow("SELECT * FROM inv_documents WHERE tenant_id=$1 AND id=$2 FOR UPDATE", tid, doc_id)
    if not doc:
        raise InvError("Dokument nije pronadjen")
    if doc["voided_at"]:
        raise InvError("Dokument je vec ponisten")
    c = doc["content"]
    for it in sorted(c["items"], key=lambda x: x["deviceId"]):
        did, prev = it["deviceId"], it["prev"]
        d = await inv.get(conn, tid, did, lock=True)
        a = await conn.fetchrow("SELECT id, issue_doc_id FROM inv_assignments WHERE device_id=$1 AND open", did)
        moved = InvError(f"Uredjaj {it['assetId'] or it['model'] or 'bez ID-a'} je menjan posle ovog dokumenta -- prvo ponisti noviji dokument ili vrati uredjaj")
        if doc["kind"] == "issue":
            if not d or not a or a["issue_doc_id"] != doc["id"]:
                raise moved
            if not it["created"]:
                await conn.execute("UPDATE inv_assignments SET issue_doc_id=NULL, updated_at=NOW() WHERE id=$1", a["id"])
                await inv.save(conn, tid, {**prev}, did)
                continue
            await conn.execute("UPDATE inv_assignments SET open=false, deleted_at=NOW(), updated_at=NOW() WHERE id=$1", a["id"])   # zaduzenje se nije ni desilo
            await inv.save(conn, tid, {**prev, "holder": None}, did)
        else:
            old = await conn.fetchrow("SELECT id FROM inv_assignments WHERE device_id=$1 AND return_doc_id=$2 AND NOT open AND deleted_at IS NULL", did, doc["id"])
            if not d or a or not old or d["status"] != it["after"]:
                raise moved
            await conn.execute("UPDATE inv_assignments SET open=true, to_on=NULL, return_doc_id=NULL, updated_at=NOW() WHERE id=$1", old["id"])
            name = await conn.fetchrow("SELECT r.name, r.kind FROM inv_assignments a JOIN inv_refs r ON r.id=a.holder_id WHERE a.id=$1", old["id"])
            await inv.save(conn, tid, {**prev, "holder": name["name"], "holderKind": name["kind"]}, did, writeoff=True)
    await conn.execute("UPDATE inv_documents SET voided_at=NOW(), voided_by=$2, updated_at=NOW() WHERE id=$1", doc["id"], username)
    return {"number": doc["number"], "kind": doc["kind"], "holder": c["holder"]}


# ── PDF (raspored kao u dosadasnjem Excel obrascu, A4) ──────────────────────────
def _trim(raw: bytes):
    """Logo bez praznog (providnog ili belog) prostora oko znaka."""
    from PIL import Image, ImageChops
    im = Image.open(io.BytesIO(raw)).convert("RGBA")
    flat = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("L")
    box = ImageChops.invert(flat).point(lambda v: 255 if v > 12 else 0).getbbox()
    return im.crop(box) if box else im


def render_pdf(doc: dict) -> bytes:
    from fpdf import FPDF
    c = doc["content"]
    t = T[c.get("language") or "sr"]
    kind = doc["kind"]

    class Pdf(FPDF):
        def footer(self):
            if self.pages_count > 1 or self.page_no() > 1:
                self.set_y(-12)
                self.set_font("C", "", 8)
                self.cell(0, 5, f"{doc['number']}  ·  {self.page_no()}", align="R")

    pdf = Pdf(format="A4")
    pdf.add_font("C", "", FONTS / "LiberationSans-Regular.ttf")
    pdf.add_font("C", "B", FONTS / "LiberationSans-Bold.ttf")
    pdf.set_margins(18, 19, 18)
    pdf.set_auto_page_break(True, 18)
    title = t[kind].format(doc["number"])
    pdf.set_title(title)
    pdf.add_page()
    W = pdf.epw

    # logo je visok kao tekst pored njega: od vrha velikih slova prvog reda do dna poslednjeg (najmanje tri reda)
    lines = list(filter(None, [c["company"]["name"], *(c["company"].get("address") or "").split("\n")]))
    logo = _trim(base64.b64decode(c["company"]["logo"])) if c["company"].get("logo") else None
    pdf.set_font("C", "B", 12)
    LH, TOP = 5.5, 19.0
    x, n = pdf.l_margin, len(lines)
    if logo:
        for _ in range(3):   # sirina logoa zavisi od broja redova, a prelom teksta od sirine logoa
            lh = LH * (max(n, 3) - 1) + 3.03
            lw = min(lh * logo.width / logo.height, 50)
            x = pdf.l_margin + lw + 4
            n = sum(len(pdf.multi_cell(W - 62 - (x - pdf.l_margin), LH, l, align="L", dry_run=True, output="LINES")) for l in lines)
        lh2 = lw * logo.height / logo.width
        pdf.image(logo, x=pdf.l_margin, y=TOP + 0.99 + (lh - lh2) / 2, w=lw, h=lh2)
    y = TOP
    for line in lines:
        pdf.set_xy(x, y)
        pdf.multi_cell(W - 62 - (x - pdf.l_margin), LH, line, align="L")
        y = pdf.get_y()
    pdf.set_xy(pdf.l_margin + W - 60, 19)
    pdf.set_font("C", "B", 14)
    pdf.cell(60, 6, title, align="R")

    y = max(y, 38) + 10
    pdf.set_font("C", "B", 10)
    pdf.set_xy(pdf.l_margin, y)
    pdf.cell(W / 2, 5, t["date"])
    pdf.cell(W / 2, 5, t["user"], align="R")
    pdf.set_xy(pdf.l_margin, y + 7)
    pdf.set_font("C", "", 14)
    d = doc["doc_date"]
    pdf.cell(40, 8, f"{d:%d.%m.%Y}")
    pdf.set_font("C", "", 16)
    pdf.multi_cell(W - 40, 8, c["holder"], align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(8)

    # zaglavlje tabele bez okvira, redovi sa okvirom; ponavlja se na svakoj strani
    widths = (14, 27, 33, W - 92, 18)

    def head():
        pdf.set_font("C", "B", 11)
        for w, h in zip(widths, t["cols"]):
            pdf.cell(w, 6, h, align="C")
        pdf.ln(6)

    head()
    for i, it in enumerate(c["items"], 1):
        desc = it["desc"] + (f", {'SIM' if it.get('sim') else t['serial']}: {it['serialNumber']}" if it.get("serialNumber") else "")
        cells = [str(i), it["manufacturer"] or "", it["assetId"] or "", desc, "1"]
        pdf.set_font("C", "", 11)
        rows = [pdf.multi_cell(w - 2, 5, s, align="C", dry_run=True, output="LINES") if s else [""] for w, s in zip(widths, cells)]
        h = max(8, 5 * max(len(r) for r in rows) + 3)
        if pdf.get_y() + h > pdf.h - 18:
            pdf.add_page()
            head()
            pdf.set_font("C", "", 11)
        y0, x0 = pdf.get_y(), pdf.l_margin
        for w, r in zip(widths, rows):
            pdf.rect(x0, y0, w, h)
            for n, line in enumerate(r):
                pdf.set_xy(x0, y0 + (h - 5 * len(r)) / 2 + 5 * n)
                pdf.cell(w, 5, line, align="C")
            x0 += w
        pdf.set_xy(pdf.l_margin, y0 + h)

    if pdf.get_y() + 62 > pdf.h - 18:   # izjava i potpisi se ne odvajaju
        pdf.add_page()
    pdf.ln(14)
    pdf.set_font("C", "", 8)
    pdf.multi_cell(W, 4.5, t["text_" + kind].format(len(c["items"])), align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(18)
    pdf.set_font("C", "B", 11)
    half = W / 2
    for s in t["sign_" + kind]:
        pdf.cell(half, 6, s, align="C")
    y = pdf.get_y() + 18
    for i in (0, 1):
        x = pdf.l_margin + half * i + half / 2
        pdf.line(x - 22, y, x + 22, y)

    if doc.get("voided_at"):
        for p in range(1, pdf.pages_count + 1):
            pdf.page = p
            pdf.set_font("C", "B", 60)
            pdf.set_text_color(200, 0, 0)
            with pdf.local_context(fill_opacity=0.25), pdf.rotation(35, pdf.w / 2, 110):
                pdf.set_xy(0, 95)
                pdf.cell(pdf.w, 30, t["void"], align="C")
            pdf.set_text_color(0)
        pdf.page = pdf.pages_count
    return bytes(pdf.output())
