# app/services/report_pdf.py -- REPORTS_V1 (29.12.2026): crta mesecni izvestaj klijentu (A4). Podatke daje reports.py; ovde se iz baze nista ne cita.
import io
from datetime import timedelta
from pathlib import Path

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
INK, SUB, LINE, SOFT, ACC, BAD, PLAN, OK, NONE = "#111827", "#6b7280", "#e5e7eb", "#f6f7f9", "#4f46e5", "#dc2626", "#94a3b8", "#d1fae5", "#f3f4f6"
LEFT, WIDTH, BOTTOM = 16, 178, 281

T = {
    "sr": {"title": "Mesečni izveštaj", "sofar": "do {d}", "avail": "Dostupnost sistema", "inc": "Incidenata", "total": "Ukupno trajanje", "longest": "najduži: {v}", "none": "bez incidenata", "work": "Planirani radovi",
           "all": "ukupno {v}", "no": "nije ih bilo", "kinds": "Dostupnost po vrsti opreme", "kind": "Vrsta", "watched": "Pod nadzorom", "av": "Dostupnost", "days": "Pregled po danima",
           "l_ok": "bez incidenata", "l_bad": "incident (broj)", "l_work": "planirani radovi", "l_none": "nema podataka", "care": "Održavanje", "srv": "Ažurirano servera", "of": "{a} od {b}", "upd": "Instalirano ispravki",
           "sec": "{n}, od toga bezbednosnih: {s}", "power": "Nestanci struje, rad na UPS-u", "pw": "{n}, najduži {v}", "rec": "Preporuke", "list": "Spisak incidenata", "date": "Datum", "time": "Vreme",
           "lasted": "Trajanje", "what": "Šta", "why": "Razlog", "gear": "Oprema", "about": "Opis", "page": "Strana {a} od {b}", "since": "Podaci postoje od {d}", "ongoing": "još traje",
           "server": "Serveri", "network_device": "Mrežni uređaji", "nas": "NAS uređaji", "ups": "UPS uređaji", "service": "Sajtovi i servisi", "dec": ",", "pct": " %", "devs": "uređaja: {n}",
           "m": "januar februar mart april maj jun jul avgust septembar oktobar novembar decembar"},
    "en": {"title": "Monthly report", "sofar": "until {d}", "avail": "System availability", "inc": "Incidents", "total": "Total duration", "longest": "longest: {v}", "none": "no incidents", "work": "Planned work",
           "all": "{v} in total", "no": "none", "kinds": "Availability by equipment type", "kind": "Type", "watched": "Monitored", "av": "Availability", "days": "Day by day",
           "l_ok": "no incidents", "l_bad": "incident (count)", "l_work": "planned work", "l_none": "no data", "care": "Maintenance", "srv": "Servers updated", "of": "{a} of {b}", "upd": "Updates installed",
           "sec": "{n}, of which security: {s}", "power": "Power failures, running on UPS", "pw": "{n}, longest {v}", "rec": "Recommendations", "list": "Incident list", "date": "Date", "time": "Time",
           "lasted": "Duration", "what": "What", "why": "Reason", "gear": "Equipment", "about": "Description", "page": "Page {a} of {b}", "since": "Data is available from {d}", "ongoing": "still down",
           "server": "Servers", "network_device": "Network devices", "nas": "NAS devices", "ups": "UPS devices", "service": "Websites and services", "dec": ".", "pct": "%", "devs": "devices: {n}",
           "m": "January February March April May June July August September October November December"},
}


def _rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def dur(s: float) -> str:
    m = round(s / 60)
    if s < 60:
        return f"{round(s)} s"
    if m < 60:
        return f"{m} min"
    if m < 1440:
        return f"{m // 60} h" + (f" {m % 60} min" if m % 60 else "")
    return f"{m // 1440} d" + (f" {m % 1440 // 60} h" if m % 1440 // 60 else "")


def render(r: dict, tenant: str, logo: bytes | None, advice: list[dict], full_list: bool, lang: str) -> bytes:
    from fpdf import FPDF
    t = T[lang]
    day = lambda d: d.astimezone().strftime("%d.%m.%Y")
    pct = lambda v: "–" if v is None else f"{v:.2f}".replace(".", t["dec"]) + t["pct"]
    month = t["m"].split()

    class Doc(FPDF):
        def footer(self):
            self.set_draw_color(*_rgb(LINE))
            self.set_line_width(.2)
            self.line(LEFT, 284, LEFT + WIDTH, 284)
            put(LEFT, 285.5, 120, 5, f"{tenant}, {month[r['month'].month - 1]} {r['month'].year}", 8, SUB)
            if self.done:                                   # broj strana se zna tek na kraju
                put(LEFT + 118, 285.5, 60, 5, t["page"].format(a=self.page_no(), b=self.done), 8, SUB, al="R")

    def font(pt, bold=False):
        pdf.set_font("C", "B" if bold else "", pt)

    def put(x, y, w, h, s, pt=10.0, c=INK, bold=False, al="L"):
        font(pt, bold)
        if pdf.get_string_width(s) > w:
            while s and pdf.get_string_width(s + "…") > w:
                s = s[:-1]
            s = s.rstrip() + "…"
        pdf.set_text_color(*_rgb(c))
        pdf.set_xy(x, y)
        pdf.cell(w, h, s, align=al)

    def wrap(s, w, pt, bold=False):
        font(pt, bold)
        return pdf.multi_cell(w, 5, s, align="L", dry_run=True, output="LINES") or [""]

    def box(x, y, w, h, c, rad=1.6):
        pdf.set_fill_color(*_rgb(c))
        pdf.rect(x, y, w, h, style="F", round_corners=True, corner_radius=rad)

    def need(y, h):
        """Nova strana kad sledeci deo ne staje."""
        if y + h <= BOTTOM:
            return y
        pdf.add_page()
        return 16.0

    def h2(y, s, keep=20.0):
        y = need(y, 8.5 + keep)
        put(LEFT, y, WIDTH, 6, s, 12.5, INK, True)
        return y + 8.5

    def table(y, cols, rows, pad=1.3):
        """cols: (naslov, sirina, poravnanje); celija je tekst ili (tekst,) za podebljano. Dugacak tekst se prelama."""
        def head(y):
            x = LEFT
            for lab, w, al in cols:
                put(x, y, w - 2 if al == "L" else w, 6, lab, 8.5, SUB, al=al)
                x += w
            return y + 6.5
        y = head(y)
        for row in rows:
            cells = [(v[0], True) if isinstance(v, tuple) else (v, False) for v in row]
            lines = [wrap(s, w - 2, 10, b) for (s, b), (_, w, _a) in zip(cells, cols)]
            h = max(map(len, lines)) * 5 + 2 * pad
            if y + h > BOTTOM:
                pdf.add_page()
                y = head(16.0)
            pdf.set_draw_color(*_rgb(LINE))
            pdf.set_line_width(.2)
            pdf.line(LEFT, y, LEFT + WIDTH, y)
            x = LEFT
            for (s, b), ls, (_, w, al) in zip(cells, lines, cols):
                for i, s in enumerate(ls):
                    put(x, y + pad + i * 5, w - 2 if al == "L" else w, 5, s, 10, INK, b, al)
                x += w
            y += h
        pdf.line(LEFT, y, LEFT + WIDTH, y)
        return y

    def draw():
        pdf.add_page()
        if logo:
            from app.services.inventory_docs import _trim
            im = _trim(logo)
            k = min(60 / im.width, 18 / im.height)
            pdf.image(im, x=LEFT, y=13 + (18 - im.height * k) / 2, w=im.width * k, h=im.height * k)
        put(94, 13.5, 100, 8, t["title"], 18, INK, True, "R")
        put(94, 22, 100, 5, tenant, 11, INK, al="R")
        last = r["end"] - timedelta(seconds=1) if r["full"] else r["end"]
        put(94, 27, 100, 5, f"{r['start'].strftime('%d.%m')} – {day(last)}.", 10, SUB, al="R")

        y, inc, p = 38, r["incidents"], r["previous"]
        prev = f"{month[p['month'].month - 1]}: " if p else ""
        box(LEFT, y, 62, 31, "#eef2ff")
        put(21, y + 4, 55, 5, t["avail"], 9.5, SUB)
        put(21, y + 10, 55, 11, pct(r["availability"]), 25, INK, True)
        put(21, y + 23, 55, 5, prev + pct(p["availability"]) if p else "", 9, SUB)
        x = 80.0
        for w, lab, val, sub in ((31, t["inc"], str(len(inc)), prev + str(p["incidents"]) if p else ""),
                                 (40, t["total"], dur(r["seconds"]) if inc else "–", t["longest"].format(v=dur(r["longest"])) if inc else t["none"]),
                                 (40, t["work"], str(len(r["works"])), t["all"].format(v=dur(r["workSeconds"])) if r["works"] else t["no"])):
            box(x, y, w, 31, SOFT)
            put(x + 4, y + 4, w - 6, 5, lab, 9.5, SUB)
            put(x + 4, y + 11, w - 5, 9, val, 17, INK, True)
            put(x + 4, y + 23, w - 5, 5, sub, 8.5, SUB)
            x += w + 1.5
        y = 76.0
        if r["late"]:
            put(LEFT, 70.5, WIDTH, 5, t["since"].format(d=day(r["start"])), 8.5, SUB)
            y += 3
        y = h2(y, t["kinds"])
        y = table(y, [(t["kind"], 62, "L"), (t["watched"], 30, "R"), (t["inc"], 28, "R"), (t["av"], 58, "R")],
                  [(t[k["kind"]], str(k["devices"]), str(k["incidents"] or "–"), (pct(k["availability"]),)) for k in r["kinds"]])

        # dani
        y = h2(y + 7, t["days"], 28)
        n = ((r["month"].replace(day=28) + timedelta(days=4)).replace(day=1) - r["month"]).days
        bad, work, during = {}, set(), set()        # during = prekid iz prethodnog dana jos traje
        for i in inc:
            d = i["start"].astimezone().day
            bad[d] = bad.get(d, 0) + 1
            z = (i["end"] - timedelta(seconds=1)).astimezone()
            during.update(range(d + 1, (z.day if (z.year, z.month) == (r["month"].year, r["month"].month) else n) + 1))
        for i in r["works"]:
            work.add(i["start"].astimezone().day)
        first, end = r["start"].astimezone().day, last.astimezone().day
        w = (WIDTH - (n - 1)) / n
        for d in range(1, n + 1):
            x = LEFT + (d - 1) * (w + 1)
            box(x, y, w, 10, BAD if d in bad or d in during else PLAN if d in work else OK if first <= d <= end else NONE, 1)
            if d in bad:
                put(x, y, w, 10, str(bad[d]), 9, "#ffffff", True, "C")
            if d == 1 or d % 5 == 0:
                put(x - 2, y + 10.5, w + 4, 4, str(d), 8, SUB, al="C")
        y += 16.5
        x = LEFT
        for c, lab in ((OK, "l_ok"), (BAD, "l_bad"), (PLAN, "l_work")) + (((NONE, "l_none"),) if first > 1 or end < n else ()):
            box(x, y + .7, 3, 3, c, .6)
            put(x + 4.5, y, 40, 4.4, t[lab], 8.5, SUB)
            x += 36

        care = []
        if r["patching"]["servers"]:
            c = r["patching"]
            care += [(t["srv"], t["of"].format(a=c["servers"], b=c["of"])), (t["upd"], t["sec"].format(n=c["updates"], s=c["security"]) if c["security"] else str(c["updates"]))]
        if r["power"]["count"]:
            care.append((t["power"], t["pw"].format(n=r["power"]["count"], v=dur(r["power"]["longest"]))))
        y += 5
        if care:
            y = h2(y + 6, t["care"], 6.6 * len(care))
            for a, b in care:
                put(LEFT, y, 78, 6.4, a, 10, SUB)
                put(96, y, 98, 6.4, b, 10, INK, True)
                y += 6.6
        if advice:
            y = h2(y + 6, t["rec"], 13)
            for a in advice:
                top, low = wrap(a["title"], 173, 10, True) if a["title"] else [], wrap(a["text"], 173, 9.5) if a["text"] else []
                y = need(y, len(top) * 5.2 + len(low) * 5 + 1)
                pdf.set_fill_color(*_rgb(ACC))
                pdf.ellipse(16.4, y + 2.3, 1.6, 1.6, style="F")
                for s in top:
                    put(21, y, 173, 6, s, 10, INK, True)
                    y += 5.2
                for s in low:
                    put(21, y, 173, 5.5, s, 9.5, SUB)
                    y += 5
                y += 2.1

        if full_list and (inc or r["works"]):
            pdf.add_page()
            y = 16.0
            when = lambda i: (i["start"].astimezone(), i["end"].astimezone())

            def span(i):
                a, b = when(i)
                return f"{a:%H:%M} – " + (t["ongoing"] if i.get("ongoing") else f"{b:%H:%M}" if a.date() == b.date() else f"{b:%d.%m. %H:%M}")
            thing = lambda i: f"{i['location']}, {t['devs'].format(n=i['devices'])}" if i["location"] else i["what"]
            if inc:
                put(LEFT, 14, WIDTH, 8, t["list"], 16, INK, True)
                y = table(28, [(t["date"], 17, "L"), (t["time"], 29, "L"), (t["lasted"], 25, "L"), (t["what"], 52, "L"), (t["why"], 55, "L")],
                          [(f"{when(i)[0]:%d.%m.}", span(i), dur(i["seconds"]), thing(i), i["reason"] or "–") for i in inc], 1.7) + 9
            if r["works"]:
                y = h2(y, t["work"])
                table(y, [(t["date"], 17, "L"), (t["time"], 29, "L"), (t["lasted"], 25, "L"), (t["gear"], 52, "L"), (t["about"], 55, "L")],
                      [(f"{when(i)[0]:%d.%m.}", span(i), dur(i["seconds"]), thing(i), i["reason"]) for i in r["works"]], 1.7)

    pages = 0
    for _ in range(2):                                      # drugi put sa poznatim brojem strana
        pdf = Doc(format="A4")
        pdf.done = pages
        pdf.set_auto_page_break(False)
        pdf.set_margins(0, 0, 0)
        pdf.c_margin = 0
        pdf.add_font("C", "", FONTS / "LiberationSans-Regular.ttf")
        pdf.add_font("C", "B", FONTS / "LiberationSans-Bold.ttf")
        pdf.set_title(f"{t['title']} - {tenant} - {r['month']:%m.%Y}")
        draw()
        pages = pdf.page_no()
    out = io.BytesIO()
    pdf.output(out)
    return out.getvalue()
