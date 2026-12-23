#!/usr/bin/env python3
"""Slike za uputstvo u aplikaciji (frontend/src/guide/img), na oba jezika, sa izmisljenom firmom. ITVENTAR_GUIDE_V1

Pokretanje, kad se izgled promeni:
  1. prazna baza sa schema.sql, pa `python -m app.cli init --firm "Primer d.o.o."` (ispisuje lozinku za admin)
  2. aplikacija na portu 80 (FRONTEND_DIR = sklopljen frontend), da u slici sa QR kodom pise adresa kao kod klijenta
  3. python3 itventar/guide_shots.py LOZINKA
Treba: playwright, pillow, httpx, pdftoppm i Chrome. Baza se koristi samo jednom (prijava u dva koraka se podesava ispocetka).
"""
import base64, hashlib, hmac, io, json, re, struct, subprocess, sys, tempfile, time
from pathlib import Path

import httpx
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

PW, HOST = sys.argv[1], "primer.itventar.rs"
OUT = Path(__file__).resolve().parent / "frontend/src/guide/img"
TMP = Path(tempfile.mkdtemp())
L = {"sr": dict(cont="Dalje", take="Slikaj", photo="Skeniraj telefonom", filt="Filteri", tr="Prenesi", add="Dodaj uređaj", user="Dodaj korisnika", newdoc="Novi revers", nxt="Dalje",
                tab=dict(off="Otpis", ph="Telefonija", num="Brojevi telefona", parts="Rezervni delovi", lic="Licence", buy="Nabavke", docs="Dokumenti")),
     "en": dict(cont="Next", take="Take photo", photo="Scan with phone", filt="Filters", tr="Transfer", add="Add device", user="Add user", newdoc="New handover", nxt="Next",
                tab=dict(off="Write-off", ph="Telephony", num="Phone numbers", parts="Spare parts", lic="Licenses", buy="Purchases", docs="Documents"))}


def otp(secret, off=0):
    s = secret.replace(" ", ""); k = base64.b32decode(s + "=" * (-len(s) % 8))
    h = hmac.new(k, struct.pack(">Q", int(time.time()) // 30 + off), hashlib.sha1).digest(); i = h[-1] & 15
    return str((struct.unpack(">I", h[i:i + 4])[0] & 0x7FFFFFFF) % 10**6).zfill(6)


def save(name, *imgs, width=1500, gap=24):
    """Jedna slika, ili vise njih jedna pored druge na istoj visini."""
    ims = [Image.open(io.BytesIO(b)).convert("RGB") for b in imgs]
    if len(ims) > 1:
        h = min(i.height for i in ims); ims = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]
        o = Image.new("RGB", (sum(i.width for i in ims) + gap * (len(ims) - 1), h), (3, 7, 18)); x = 0
        for i in ims: o.paste(i, (x, 0)); x += i.width + gap
    else: o = ims[0]
    if o.width > width: o = o.resize((width, round(o.height * width / o.width)), Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True); o.save(OUT / f"{name}.webp", quality=80, method=6); print(name, o.size, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")


def invoice_photo():
    f = lambda s: ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", s)
    p = Image.new("RGB", (1240, 1754), (236, 234, 230)); d = ImageDraw.Draw(p); d.text((90, 90), "Računari Plus d.o.o.", font=f(46), fill=(20, 20, 90)); d.text((90, 220), "Račun br. 2026-1184", font=f(38), fill=(20, 20, 20))
    for i, (n, c) in enumerate([("Lenovo ThinkPad E16", "104.990,00"), ("Lenovo ThinkPad E16", "104.990,00"), ("Dell P2425H", "24.990,00"), ("Torba za laptop", "3.490,00")]):
        d.text((90, 360 + i * 80), f"{i + 1}. {n}", font=f(30), fill=(40, 40, 40)); d.text((880, 360 + i * 80), c, font=f(30), fill=(40, 40, 40)); d.line((90, 415 + i * 80, 1150, 415 + i * 80), fill=(150, 150, 150), width=2)
    d.text((720, 760), "Ukupno  238.460,00", font=f(36), fill=(20, 20, 20)); d.ellipse((760, 1200, 1040, 1480), outline=(40, 70, 190), width=8); d.text((812, 1318), "PLAĆENO", font=f(36), fill=(40, 70, 190))
    p = p.convert("RGBA").rotate(-5, expand=True, resample=Image.BICUBIC); bg = Image.new("RGB", (1700, 2260), (92, 72, 56)); bg.paste(p, (150, 170), p)
    bg.save(TMP / "racun.jpg", quality=90); return str(TMP / "racun.jpg")


def seed(c, T, T2):
    B = f"/tenants/{T}/inventory"

    def P(u, **k):
        r = c.post(B + u, json=k); assert r.status_code < 300, (u, r.text, k); return r.json()
    c.put(B + "/company", json={"name": "Primer d.o.o.", "address": "Bulevar oslobođenja 1, Novi Sad"}).raise_for_status()
    D, today = {}, time.strftime("%Y-%m-%d")

    def dev(i, k, m, mo, sn, loc, dp=None, **x):
        pc = dict(cpu="Core i5-1340P" if k == "LT" else "Core i5-14500", ram="16 GB", disk="512 GB NVMe", os="Windows 11 Pro") if k in ("LT", "DT") else {}
        D[i] = P("/devices", assetId=i, kind=k, manufacturer=m, model=mo, serialNumber=sn, location=loc, department=dp, enteredOn=f"20{i[:2]}-{i[2:4]}-{i[4:6]}", **pc, **x)
    e16, g9, d70 = ("Lenovo", "ThinkPad E16"), ("HP", "ProDesk 400 G9"), ("Dell", "OptiPlex 7020")
    dev("261104LT-001", "LT", *e16, "PF4X10A1", "Novi Sad", "Prodaja"); dev("261104LT-002", "LT", *e16, "PF4X10A2", "Novi Sad", "Finansije")
    dev("240318DT-001", "DT", *g9, "CZC4120A1", "Beograd", "Finansije"); dev("240318DT-002", "DT", *g9, "CZC4120A2", "Beograd", "Prodaja")
    dev("250612DT-001", "DT", *d70, "7XK2P93", "Novi Sad", "Magacin"); dev("250612DT-002", "DT", *d70, "7XK2P94", "Novi Sad"); dev("250612DT-003", "DT", *d70, "7XK2P95", "Beograd")
    dev("180905DT-001", "DT", "HP", "ProDesk 400 G4", "CZC8361K7", "Novi Sad", "Magacin"); dev("190220LT-001", "LT", "Lenovo", "ThinkPad E580", "PF1A77QX", "Novi Sad", "Prodaja"); dev("170411DT-001", "DT", "Dell", "OptiPlex 3050", "4HN8K22", "Beograd", "Finansije")
    dev("250110MN-001", "MN", "Dell", "P2425H", "CN0A1", "Novi Sad"); dev("250110MN-002", "MN", "Dell", "P2425H", "CN0A2", "Beograd"); dev("230905PR-001", "PR", "HP", "LaserJet Pro M404dn", "PHB1K9", "Novi Sad")
    dev("240701RT-001", "RT", "MikroTik", "CCR2004-16G-2S+", "HF109A", "Novi Sad"); dev("251103IP-001", "IP", "Yealink", "T43U", "8010A1", "Novi Sad", extension="101"); dev("251103MO-001", "MO", "Samsung", "Galaxy A55", "R5CX10A1", "Novi Sad", imei="350000000000001")
    for n, who in ((1, "064 000 0001"), (2, "064 000 0002"), (3, "064 000 0003")): dev(f"251103BR-00{n}", "BR", "Operater", who, f"893810000000000000{n}", None, plan="Poslovna 20 GB", contractOn="2027-11-03")
    for h, ids in (("Nikola Savić", ["250612DT-001"]), ("Marko Petrović", ["261104LT-001", "250110MN-001", "251103MO-001", "251103BR-001"]), ("Jelena Ilić", ["240318DT-002", "251103BR-002"]), ("Ivana Kostić", ["240318DT-001"]), ("Ana Jovanović", ["261104LT-002"])):
        d = D[ids[0]]; P("/documents", kind="issue", holder=h, holderKind="person", location=d["location"], department=d["department"], date=today, deviceIds=[D[i]["id"] for i in ids])
    b = P("/purchases", vendor="Računari Plus", number="2026-1184", purchasedOn="2026-11-04"); P("/purchases", vendor="Mreža i oprema", number="311/25", purchasedOn="2025-06-12")
    Image.open(invoice_photo()).save(TMP / "r.pdf"); c.put(f"{B}/purchases/{b['id']}/file", content=(TMP / "r.pdf").read_bytes(), headers={"Content-Type": "application/pdf", "X-File-Name": "racun-2026-1184.pdf"}).raise_for_status()
    P(f"/purchases/{b['id']}/items", items=[{"type": "device", "id": D[i]["id"]} for i in ("261104LT-001", "261104LT-002")])
    for n, cat, m, q, mn in (("Toner HP 59A", "Toner", "HP", 1, 2), ("SSD 1 TB NVMe", "Disk", "Samsung", 4, 2), ("RAM 16 GB DDR4", "Memorija", "Kingston", 6, None), ("Mrežni kabl 2 m", "Kabl", None, 25, 10)): P("/parts", name=n, category=cat, manufacturer=m, quantity=q, minQty=mn, location="Novi Sad")
    l = P("/licenses", name="Microsoft 365 Business", manufacturer="Microsoft", seats=10, renewal="month", expiresOn="2027-01-15", key="AAAAA-BBBBB-CCCCC"); P("/licenses", name="Antivirus", manufacturer="ESET", seats=20, expiresOn="2027-09-30")
    for h in ("Ana Jovanović", "Marko Petrović", "Jelena Ilić"): P(f"/licenses/{l['id']}/assignments", holder=h, holderKind="person")
    for i, n in (("180905DT-001", "neispravna matična ploča"), ("190220LT-001", "neisplativa popravka"), ("170411DT-001", "zastareo")): P("/writeoff", ids=[D[i]["id"]], to="writeoff", note=n)
    P("/writeoff", ids=[D["170411DT-001"]["id"]], to="retired", note="zastareo"); return B, D


with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", f"--host-resolver-rules=MAP {HOST} 127.0.0.1", f"--unsafely-treat-insecure-origin-as-secure=http://{HOST}"])
    U = f"http://{HOST}"; desk = dict(viewport={"width": 1420, "height": 800}, device_scale_factor=1.5); phone = dict(viewport={"width": 390, "height": 800}, device_scale_factor=2, has_touch=True, is_mobile=True)
    # prva prijava administratora: QR kod i rezervni kodovi, na oba jezika
    x = b.new_context(viewport={"width": 480, "height": 900}, device_scale_factor=2); g = x.new_page(); got = {}
    g.on("response", lambda r: got.update(r.json()) if "/login/setup" in r.url and r.ok else None)
    g.goto(U + "/login"); g.fill("input >> nth=0", "admin"); g.fill("input[type=password]", PW); g.keyboard.press("Enter"); g.wait_for_selector("form img"); g.wait_for_timeout(500)
    lang = lambda l: (g.locator(f'button[title="{dict(sr="Srpski", en="English")[l]}"]').click(), g.wait_for_timeout(500)); first = {}
    for l in L: lang(l); first[l] = g.locator("form").screenshot()
    secret = next(v for v in got.values() if isinstance(v, str) and re.fullmatch(r"[A-Z2-7 ]{16,60}", v)); g.locator("form input").last.fill(otp(secret)); g.keyboard.press("Enter"); g.wait_for_timeout(2000)
    for l in L: lang(l); save(f"{l}-prijava", first[l], g.locator("form").screenshot(), width=1100)
    g.locator("form button.btn-primary").click(); g.wait_for_timeout(2500); st = x.storage_state(); tok = g.evaluate("()=>JSON.parse(localStorage['sm-auth']).state.accessToken"); x.close()
    c = httpx.Client(base_url="http://127.0.0.1/api", timeout=60, headers={"Authorization": f"Bearer {tok}", "Accept-Language": "sr"})
    c.put("/account/welcome"); c.put("/account/news"); c.post("/admin/firms", json={"name": "Primer Trade d.o.o."}).raise_for_status()
    fs = {f["name"]: f["id"] for f in c.get("/auth/me").json()["tenants"]}; B, D = seed(c, fs["Primer d.o.o."], fs["Primer Trade d.o.o."])

    for l, W in L.items():
        c.put("/auth/language", json={"language": l}); T = W["tab"]

        def page(k, path="/"):
            q = b.new_context(storage_state=st, **k).new_page(); q.set_default_timeout(15000); q.goto(U + path); q.wait_for_timeout(2500); q.reload(); q.wait_for_timeout(1800); return q
        a = page(desk); row = lambda s: a.locator("tr[data-row-id]", has_text=s).first; tab = lambda n: (a.locator(f'main button:text-matches("^{n}( ?\\\\d+)?$")').first.click(), a.wait_for_timeout(900))
        modal = lambda q=a: q.locator("div.fixed.inset-0 > div.relative").last.screenshot()
        close = lambda: (a.keyboard.press("Escape"), a.locator("div.fixed.inset-0 > div.absolute").last.click(position={"x": 5, "y": 5}), a.wait_for_timeout(400))
        table = lambda: a.screenshot(clip={"x": 224, "y": 0, "width": 1196, "height": min(800, max(a.locator("tr[data-row-id]").last.bounding_box()["y"] + 90, 420))})
        save(f"{l}-ekran", a.screenshot())
        a.click('button:has-text("Excel")'); a.wait_for_timeout(500); save(f"{l}-excel", a.screenshot(clip={"x": 224, "y": 60, "width": 1196, "height": 330})); a.mouse.click(1300, 30); a.wait_for_timeout(300)
        a.set_viewport_size({"width": 1420, "height": 1300}); a.wait_for_timeout(500); r = row("250612DT-001"); r.click(); a.wait_for_timeout(1000); y = r.bounding_box()["y"]; z = a.locator('main tr button.btn-secondary').last.bounding_box()
        save(f"{l}-red", a.screenshot(clip={"x": 224, "y": y - 1, "width": 1196, "height": z["y"] + z["height"] - y + 16})); r.click(); a.set_viewport_size({"width": 1420, "height": 900}); a.wait_for_timeout(500)
        # dodavanje u dva koraka
        a.click(f'button:has-text("{W["add"]}")'); a.wait_for_timeout(900); inp = a.locator("div.fixed input.input")
        a.evaluate("""()=>{}"""); m = a.locator('div.fixed label:text-matches("Model")').locator("xpath=..").locator("input").first; m.fill("ThinkPad E16"); mf = a.locator('div.fixed label:text-matches("Proizvođač|Manufacturer")').locator("xpath=..").locator("input").first; mf.fill("Lenovo"); a.locator('div.fixed label:text-matches("Serijski|Serial")').locator("xpath=..").locator("input").first.fill("PF4X10A3"); a.wait_for_timeout(300)
        save(f"{l}-dodaj1", modal(), width=1100); a.click(f'div.fixed button:text-is("{W["nxt"]}")'); a.wait_for_timeout(1200); save(f"{l}-dodaj2", modal(), width=1100); close()
        if a.locator("div.fixed.inset-0").count(): a.reload(); a.wait_for_timeout(1500)
        tab(T["off"]); a.locator("tr[data-row-id]").first.click(); a.wait_for_timeout(900); save(f"{l}-otpis", table())
        tab(T["ph"]); tab(T["num"]); a.locator("tr[data-row-id]", has_text="064 000 0001").click(); a.wait_for_timeout(900); save(f"{l}-brojevi", table())
        tab(T["parts"]); save(f"{l}-delovi", table()); tab(T["lic"]); save(f"{l}-licence", table())
        tab(T["buy"]); a.locator("tr[data-row-id]", has_text="2026-1184").click(); a.wait_for_timeout(900); save(f"{l}-nabavka", table())
        tab(T["docs"]); a.click(f'button:has-text("{W["newdoc"]}")'); a.wait_for_timeout(900); a.locator("div.fixed input.input").first.fill("Petar Lukić"); a.wait_for_timeout(300); a.locator("div.fixed", has_text="250612DT-002").locator('input[type=checkbox]').first.check(); a.wait_for_timeout(400); save(f"{l}-revers", modal(), width=1200); a.reload(); a.wait_for_timeout(1500)
        a.click(f'button:has-text("{W["tr"]}")'); a.wait_for_timeout(1000); a.locator("div.fixed input[type=checkbox]").first.check(); a.wait_for_timeout(300); save(f"{l}-prenos", modal(), width=1100); a.reload(); a.wait_for_timeout(1500)
        # QR kod i telefon
        tab(T["buy"]); a.locator("main button.btn-primary, header button.btn-primary").last.click(); a.wait_for_timeout(700); a.click(f'button:has-text("{W["photo"]}")'); a.wait_for_selector("svg[data-qr]"); a.wait_for_timeout(700); qr = modal()
        with a.expect_response(lambda r: r.url.endswith("/api/scan")) as resp: a.reload(); a.wait_for_timeout(1200); tab(T["buy"]); a.locator("main button.btn-primary").last.click(); a.wait_for_timeout(500); a.click(f'button:has-text("{W["photo"]}")')
        ph = b.new_context(**phone).new_page(); ph.goto(f"{U}/scan#{resp.value.json()['token']}.{l}"); ph.wait_for_selector(f"text={W['take']}"); ph.set_input_files("input[capture]", str(TMP / "racun.jpg")); ph.wait_for_selector(f'button:text-is("{W["cont"]}")'); ph.wait_for_timeout(600)
        save(f"{l}-skeniranje", qr, ph.screenshot(clip={"x": 0, "y": 0, "width": 390, "height": 660}), width=1100); a.reload(); a.wait_for_timeout(1200)
        a.goto(U + "/admin/users"); a.wait_for_timeout(1500); a.click(f'button:has-text("{W["user"]}")'); a.wait_for_timeout(800); u = a.locator("div.fixed input.input"); u.nth(0).fill("petar"); u.nth(1).fill("Petar Lukić"); a.wait_for_timeout(300); save(f"{l}-korisnik", modal(), width=1100)
        q = page(phone); s1 = q.screenshot(); q.locator("text=Ana Jovanović").first.click(); q.wait_for_timeout(900); s2 = q.screenshot(); q.locator(f'button:has-text("{W["filt"]}")').first.click(); q.wait_for_timeout(700); save(f"{l}-mobilni", s1, s2, q.screenshot(), width=1400)
        # revers u PDF-u, na jeziku slike
        c.put(B + "/company", json={"name": "Primer d.o.o.", "address": "Bulevar oslobođenja 1, Novi Sad", "language": l}).raise_for_status()
        d = c.post(B + "/documents", json=dict(kind="issue", holder="Petar Lukić", holderKind="person", location="Novi Sad", date=time.strftime("%Y-%m-%d"), deviceIds=[D["250612DT-002"]["id"], D["250110MN-002"]["id"]])).json()
        (TMP / "d.pdf").write_bytes(c.get(f"{B}/documents/{d['id']}/pdf").content); subprocess.run(["pdftoppm", "-r", "110", "-png", "-singlefile", str(TMP / "d.pdf"), str(TMP / "d")], check=True); save(f"{l}-revers-pdf", (TMP / "d.png").read_bytes(), width=900)
        c.post(f"{B}/documents/{d['id']}/void").raise_for_status(); a.context.close(); q.context.close(); ph.context.close()
    b.close()
# velicine slika: strana unapred ostavi mesto, da klik na poglavlje ne promasi dok se slike ucitavaju
(OUT.parent / "sizes.json").write_text(json.dumps({f.stem: Image.open(f).size for f in sorted(OUT.glob("*.webp"))}, indent=0))
