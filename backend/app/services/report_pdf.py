# app/services/report_pdf.py -- REPORTS_V1 (29.12.2026): crta mesecni izvestaj klijentu (A4). Podatke daje reports.py; ovde se iz baze nista ne cita.
import io
from datetime import timedelta

from app.services.pdf_fonts import set_font, use_fonts

INK, SUB, LINE, SOFT, ACC, OK, NONE = "#111827", "#6b7280", "#e5e7eb", "#f6f7f9", "#4f46e5", "#6ee7b7", "#f3f4f6"
MID, REST = "#fbbf24", "#e5e7eb"             # REPORT_EVENTS_V1: dan sa znacajnim prekidom; deo dana koji nije bio dostupan
LEFT, WIDTH, BOTTOM = 16, 178, 281
TOP = 10                                      # REPORT_YEAR_V1: koliko znacajnih prekida ide po imenu u godisnji izvestaj

T = {
    "sr": {"title": "Mesečni izveštaj", "title2": "Dvonedeljni izveštaj", "title3": "Godišnji izveštaj", "bymonth": "Pregled po mesecima", "mon": "Mesec", "maj": "Značajnih prekida", "onsite": "Intervencije na lokaciji", "remote": "Daljinske intervencije",
           "c_on": "Na lokaciji", "c_rem": "Daljinski", "done": "Šta je urađeno", "notes": "Napomene", "tv": "Daljinska podrška", "tv_n": "Broj konekcija", "tv_t": "Ukupno trajanje", "tv_list": "Daljinska podrška, lista konekcija", "pc": "Računar", "noname": "bez naziva", "c_tv": "Konekcija", "c_tvt": "Trajanje", "zm": "Tiketi", "zm_in": "Primljeno", "zm_out": "Rešeno", "zm_no": "Broj", "zm_title": "Naslov", "zm_state": "Stanje", "z_new": "nov", "z_open": "u radu", "z_closed": "rešen {d}", "top": "Najduži značajni prekidi", "rest": "Ostalih značajnih prekida: {n}. ", "wtop": "Najduži planirani prekidi", "wrest": "Ostalih planiranih prekida: {n}.", "avail": "Dostupnost sistema", "longest": "najduži: {v}", "work": "Planirani prekidi",
           "all": "ukupno {v}", "no": "nije ih bilo", "kinds": "Dostupnost po vrsti opreme", "kind": "Vrsta", "watched": "Pod nadzorom", "av": "Dostupnost", "days": "Dostupnost po danima",
           "l_ok": "bez značajnih prekida", "l_mid": "dan sa značajnim prekidom", "scale": "visina stupca = dostupnost tog dana", "calm": "Bez značajnih prekida", "dd": "dana", "majors": "Značajnih prekida",
           "events": "Značajni prekidi", "quiet": "U ovom periodu nije bilo značajnih prekida.", "minor": "Manjih prekida: {n}. Kratki ili na pojedinačnim uređajima, uračunati u dostupnost.",
           "care": "Održavanje", "of": "{a} od {b}", "upd": "Instalirano ispravki na serverima",
           "sec": "{n}, od toga bezbednosnih: {s}", "rec": "Preporuke", "list": "Svi prekidi", "date": "Datum", "time": "Vreme",
           "lasted": "Trajanje", "what": "Šta", "why": "Opis", "gear": "Oprema", "about": "Opis", "page": "Strana {a} od {b}", "since": "Podaci postoje od {d}", "ongoing": "još traje",
           "server": "Serveri", "network_device": "Mrežni uređaji", "nas": "NAS uređaji", "ups": "UPS uređaji", "service": "Sajtovi i servisi", "dec": ",", "pct": " %", "devs": "uređaja: {n}", "times": "{n} puta", "turns": "u {n} navrata", "when": "Kada", "event": "Šta se desilo", "job": "Šta se radilo", "dev1": "uređaj", "devn": "uređaja",
           "m": "januar februar mart april maj jun jul avgust septembar oktobar novembar decembar"},
    "en": {"title": "Monthly report", "title2": "Two-week report", "title3": "Annual report", "bymonth": "Overview by month", "mon": "Month", "maj": "Major outages", "onsite": "On-site interventions", "remote": "Remote interventions",
           "c_on": "On-site", "c_rem": "Remote", "done": "What was done", "notes": "Notes", "tv": "Remote support", "tv_n": "Connections", "tv_t": "Total duration", "tv_list": "Remote support, list of connections", "pc": "Computer", "noname": "unnamed", "c_tv": "Connections", "c_tvt": "Duration", "zm": "Tickets", "zm_in": "Received", "zm_out": "Resolved", "zm_no": "Number", "zm_title": "Title", "zm_state": "Status", "z_new": "new", "z_open": "in progress", "z_closed": "resolved {d}", "top": "Longest major outages", "rest": "Other major outages: {n}. ", "wtop": "Longest planned outages", "wrest": "Other planned outages: {n}.", "avail": "System availability", "longest": "longest: {v}", "work": "Planned outages",
           "all": "{v} in total", "no": "none", "kinds": "Availability by equipment type", "kind": "Type", "watched": "Monitored", "av": "Availability", "days": "Availability by day",
           "l_ok": "no major outages", "l_mid": "day with a major outage", "scale": "bar height = availability that day", "calm": "No major outages", "dd": "days", "majors": "Major outages",
           "events": "Major outages", "quiet": "There were no major outages in this period.", "minor": "Minor outages: {n}. Brief or on single devices, included in availability.",
           "care": "Maintenance", "of": "{a} of {b}", "upd": "Updates installed on servers",
           "sec": "{n}, of which security: {s}", "rec": "Recommendations", "list": "All outages", "date": "Date", "time": "Time",
           "lasted": "Duration", "what": "What", "why": "Description", "gear": "Equipment", "about": "Description", "page": "Page {a} of {b}", "since": "Data is available from {d}", "ongoing": "still down",
           "server": "Servers", "network_device": "Network devices", "nas": "NAS devices", "ups": "UPS devices", "service": "Websites and services", "dec": ".", "pct": "%", "devs": "devices: {n}", "times": "{n} times", "turns": "{n} separate times", "when": "When", "event": "What happened", "job": "What was done", "dev1": "device", "devn": "devices",
           "m": "January February March April May June July August September October November December"},
}


def _rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


class _Quiet:
    """PDF u koji se nista ne crta: sluzi da se unapred izmeri visina sekcije (keep)."""
    SKIP = {"cell", "line", "rect", "ellipse", "set_draw_color", "set_fill_color", "set_text_color", "set_line_width", "set_xy"}

    def __init__(self, pdf):
        self._pdf = pdf

    def __getattr__(self, name):
        return (lambda *a, **k: None) if name in self.SKIP else getattr(self._pdf, name)


def dur(s: float, lang: str) -> str:
    m = round(s / 60)
    if s < 60:
        return f"{round(s)} s"
    if m < 60:
        return f"{m} min"
    if m < 1440:
        return f"{m // 60} h" + (f" {m % 60} min" if m % 60 else "")
    d, h = m // 1440, m % 1440 // 60
    day = ("dan" if d % 10 == 1 and d % 100 != 11 else "dana") if lang == "sr" else "day" if d == 1 else "days"
    return f"{d} {day}" + (f" {h} h" if h else "")


def hours(s: float) -> str:
    """Radno vreme se sabira u satima, bez dana."""
    m = round(s / 60)
    return f"{m // 60} h {m % 60} min" if m >= 60 else f"{m} min"


def render(r: dict, tenant: str, logo: bytes | None, advice: list[dict], full_list: bool, lang: str, notes: str = "", calls_list: bool = True, tickets_list: bool = True) -> bytes:
    from fpdf import FPDF
    t = T[lang]
    day = lambda d: d.astimezone().strftime("%d.%m.%Y")
    pct = lambda v: "–" if v is None else f"{v:.2f}".replace(".", t["dec"]) + t["pct"]
    month = t["m"].split()
    two = r["month"] == "2w"                                # REPORT_2W_V1: poslednje dve nedelje umesto meseca
    year = isinstance(r["month"], int)                      # REPORT_YEAR_V1
    title = t["title2"] if two else t["title3"] if year else t["title"]
    did = [[w for w in r.get("interventions", []) if w["remote"] == x] for x in (False, True)]          # REPORT_WORK_V1: na lokaciji, daljinske
    tv = r.get("support") if (r.get("support") or {}).get("count") else None      # TV_REPORT_V1
    zm = r.get("tickets")                                  # ZM_REPORT_V1; izbacen tiket ne ulazi nigde
    zm = zm if zm and (zm["received"] or zm["resolved"]) else None
    thing = lambda i: (f"{i['location']}, {t['devs'].format(n=i['devices'])}" if i["location"] else i["what"]) + (f" ({t['times'].format(n=i['times'])})" if i.get("times", 1) > 1 else "")

    class Doc(FPDF):
        def footer(self):
            self.set_draw_color(*_rgb(LINE))
            self.set_line_width(.2)
            self.line(LEFT, 284, LEFT + WIDTH, 284)
            put(LEFT, 285.5, 120, 5, f"{tenant}, " + (f"{r['start']:%d.%m} – {r['end']:%d.%m.%Y}." if two else str(r["month"]) if year else f"{month[r['month'].month - 1]} {r['month'].year}"), 8, SUB)
            if self.done:                                   # broj strana se zna tek na kraju
                put(LEFT + 118, 285.5, 60, 5, t["page"].format(a=self.page_no(), b=self.done), 8, SUB, al="R")

    def font(pt, bold=False):
        set_font(pdf, bold, pt)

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
        if y + h <= limit:
            return y
        pdf.add_page()
        return 16.0

    def keep(y, section):
        """PAGE_BREAK_V1: section(y) crta celu sekciju i vraca njen kraj. Sekcija koja staje na jednu stranu ne sece se, nego cela prelazi na sledecu.
        Duza od strane pocinje ovde samo ako ima mesta za naslov i nekoliko redova."""
        nonlocal pdf, limit
        real, pdf, limit = pdf, _Quiet(pdf), 1e9
        try:
            high = section(0.0)
        finally:
            pdf, limit = real, BOTTOM
        if y + high > BOTTOM and (high <= BOTTOM - 10 or BOTTOM - y < 70):
            pdf.add_page()
            y = 10.0                                        # sekcija sama dodaje razmak iznad naslova
        return section(y)

    def fits(y, hs, n):
        """Da li red n staje na stranu. Poslednji red spiska ne ostaje sam na sledecoj strani: pretposlednji ide s njim."""
        return y + hs[n] + (hs[n + 1] if n == len(hs) - 2 else 0) <= limit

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
        ready = []
        for row in rows:
            cells = [(v[0], True) if isinstance(v, tuple) else (v, False) for v in row]
            ready.append((cells, [wrap(s, w - 2, 10, b) for (s, b), (_, w, _a) in zip(cells, cols)]))
        hs = [max(map(len, lines)) * 5 + 2 * pad for _, lines in ready]
        for n, ((cells, lines), h) in enumerate(zip(ready, hs)):
            if not fits(y, hs, n):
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

    def scope(i):
        """Gde i na cemu: do tri uredjaja po imenu (bez ponavljanja lokacije), inace broj."""
        loc, names = i["location"], i.get("names") or []
        if not 0 < len(names) <= 3:
            n = i["devices"]
            return f"{loc or i['what']}, {n} {t['dev1'] if n % 10 == 1 and n % 100 != 11 and lang == 'sr' or n == 1 else t['devn']}" if loc else i["what"]
        short = [n[len(loc):].strip(" -_") or n if loc and n.lower().startswith(loc.lower()) else n for n in names]
        return (f"{loc}: " if loc else "") + ", ".join(short)

    def clock(i):
        a, b = i["start"].astimezone(), i["end"].astimezone()
        till = "" if i["ongoing"] else f" – {b:%H:%M}" if a.date() == b.date() else f" –\n{b:%d.%m. %H:%M}"
        return f"{a:%d.%m. %H:%M}{till}"

    def events(y, rows, head, repeats):
        """REPORT_ROW_V1: prvo sta se desilo, ispod toga gde, pa od kada do kada. repeats: da li pise u koliko navrata."""
        W1, W2, W3 = 38, 108, 32
        def titles(y):
            for x, w, s in ((LEFT, W1, t["when"]), (LEFT + W1, W2, head), (LEFT + W1 + W2, W3, t["lasted"])):
                put(x, y, w, 6, s, 8.5, SUB)
            return y + 6.5
        y = titles(y)
        ready = []
        for i in rows:
            when = clock(i).split("\n")
            why, where = wrap(i["reason"] or i.get("auto") or "", W2 - 5, 10, True), wrap(scope(i), W2 - 5, 9)
            took = [dur(i["seconds"], lang)] + ([t["ongoing"]] if i["ongoing"] else [t["turns"].format(n=i["times"])] if repeats and i.get("times", 1) > 1 else [])
            ready.append((when, why, where, took))
        hs = [max(len(a) * 5, len(b) * 5 + len(c) * 4.6, len(d) * 5) + 3.2 for a, b, c, d in ready]
        for k, ((when, why, where, took), h) in enumerate(zip(ready, hs)):
            if not fits(y, hs, k):
                pdf.add_page()
                y = titles(16.0)
            pdf.set_draw_color(*_rgb(LINE))
            pdf.set_line_width(.2)
            pdf.line(LEFT, y, LEFT + WIDTH, y)
            for n, s in enumerate(when):
                put(LEFT, y + 1.6 + n * 5, W1 - 2, 5, s, 10, INK)
            for n, s in enumerate(why):
                put(LEFT + W1, y + 1.6 + n * 5, W2 - 4, 5, s, 10, INK, True)
            for n, s in enumerate(where):
                put(LEFT + W1, y + 1.6 + len(why) * 5 + n * 4.6, W2 - 4, 4.6, s, 9, SUB)
            for n, s in enumerate(took):
                put(LEFT + W1 + W2, y + 1.6 + n * 5, W3, 5, s, 9 if n else 10, SUB if n else INK)
            y += h
        pdf.line(LEFT, y, LEFT + WIDTH, y)
        return y

    def longest(rows):
        return sorted(sorted(rows, key=lambda i: -i["seconds"])[:TOP], key=lambda i: i["start"]) if year else rows

    def work_lists(y):
        for lab, ws in zip(("onsite", "remote"), did):
            if ws:
                y = keep(y, lambda y: table(h2(y + 6, t[lab]), [(t["date"], 18, "L"), (t["done"], 160, "L")], [(f"{w['day']:%d.%m.}", w["text"]) for w in ws]) + 1)
        return y

    def bars(y, hit):
        # dani: visina stupca je dostupnost tog dana, od 0 do 100 %
        y = h2(y + 7, t["days"], 28)
        share = {d["date"]: d["availability"] for d in r["days"]}
        if two:
            dates = list(share)
        else:
            n = ((r["month"].replace(day=28) + timedelta(days=4)).replace(day=1) - r["month"]).days
            dates = [r["month"] + timedelta(days=i) for i in range(n)]
        w, H = (WIDTH - (len(dates) - 1) * 1.4) / len(dates), 16
        for k, d in enumerate(dates):
            x = LEFT + k * (w + 1.4)
            box(x, y, w, H, NONE if share.get(d) is None else REST, .8)
            if share.get(d) is not None:
                h = H * share[d] / 100
                if h > .1:
                    box(x, y + H - h, w, h, MID if d in hit else OK, min(.8, h / 2))
            if two or d.day == 1 or d.day % 5 == 0:
                put(x - 2, y + H + .5, w + 4, 4, f"{d:%d.%m.}" if two else str(d.day), 8, SUB, al="C")
        y += H + 6.5
        x = LEFT
        for c, lab, lw in ((OK, "l_ok", 48), (MID, "l_mid", 50)):
            box(x, y + .7, 3, 3, c, .6)
            put(x + 4.5, y, lw - 5, 4.4, t[lab], 8.5, SUB)
            x += lw
        put(x, y, 80, 4.4, t["scale"], 8.5, SUB)
        y += 4
        return y

    def draw():
        pdf.add_page()
        if logo:
            from app.services.inventory_docs import _trim
            im = _trim(logo)
            k = min(60 / im.width, 18 / im.height)
            pdf.image(im, x=LEFT, y=13 + (18 - im.height * k) / 2, w=im.width * k, h=im.height * k)
        put(94, 13.5, 100, 8, title, 18, INK, True, "R")
        put(94, 22, 100, 5, tenant, 11, INK, al="R")
        last = r["end"] - timedelta(seconds=1) if r["full"] else r["end"]
        put(94, 27, 100, 5, f"{r['from'] if year else r['start']:%d.%m} – {day(last)}.", 10, SUB, al="R")

        y, inc, p = 38, r["incidents"], None if two else r["previous"]          # dvonedeljni je bez poredjenja (Ivan, 31.12.2026)
        prev = (f"{p['month']}: " if year else f"{month[p['month'].month - 1]}: ") if p else ""
        box(LEFT, y, 62, 31, "#eef2ff")
        put(21, y + 4, 55, 5, t["avail"], 9.5, SUB)
        put(21, y + 10, 55, 11, pct(r["availability"]), 25, INK, True)
        put(21, y + 23, 55, 5, prev + pct(p["availability"]) if p else "", 9, SUB)
        x = 80.0
        major = [i for i in inc if i["major"]]
        hit = set()
        for i in major:
            a, z = i["start"].astimezone().date(), (i["end"] - timedelta(seconds=1)).astimezone().date()
            while a <= z:
                hit.add(a)
                a += timedelta(days=1)
        total = len(r["days"])
        for w, lab, val, sub in ((44, t["calm"], t["of"].format(a=total - len(hit), b=total), t["dd"]),
                                 (34, t["majors"], str(len(major)), prev + str(p["majors"]) if p else t["longest"].format(v=dur(max(i["seconds"] for i in major), lang)) if major else t["no"]),
                                 (33, t["work"], str(len(r["works"])), t["all"].format(v=dur(r["workSeconds"], lang)) if r["works"] else t["no"])):
            box(x, y, w, 31, SOFT)
            put(x + 4, y + 4, w - 6, 5, lab, 9.5, SUB)
            put(x + 4, y + 11, w - 5, 9, val, 17, INK, True)
            put(x + 4, y + 23, w - 5, 5, sub, 8.5, SUB)
            x += w + 1.5
        y = 76.0
        if r["late"]:
            put(LEFT, 70.5, WIDTH, 5, t["since"].format(d=day(r["start"])), 8.5, SUB)
            y += 3
        strips = ([(t["tv"], ((80, "tv_n", str(tv["count"])), (126, "tv_t", hours(tv["seconds"]))))] if tv else []) + ([(t["zm"], ((80, "zm_in", str(zm["received"])), (126, "zm_out", str(zm["resolved"]))))] if zm else [])
        top = y - 4 if not r["late"] else y - 1
        for name, vals in strips:
            box(LEFT, top, WIDTH, 13, SOFT)
            put(21, top, 60, 13, name, 10, INK, True)
            for x, lab, val in vals:
                font(9.5)
                w = pdf.get_string_width(t[lab] + ":") + 2
                put(x, top, w + 1, 13, t[lab] + ":", 9.5, SUB)
                put(x + w, top, 40, 13, val, 11, INK, True)
            y = top + 18
            top += 14.5
        def kinds(y):
            return table(h2(y, t["kinds"]), [(t["kind"], 62, "L"), (t["watched"], 30, "R"), (t["av"], 86, "R")],
                         [(t[k["kind"]], str(k["devices"]), (pct(k["availability"]),)) for k in r["kinds"]])

        def by_month(y):
            y = h2(y + 7, t["bymonth"])
            has = {m["month"].month: m for m in r["byMonth"]}
            count = lambda ws, m: str(sum(w["day"].month == m for w in ws))
            some = any(did)
            calls = {m["month"].month: m for m in tv["byMonth"]} if tv else {}
            asked = {m["month"].month: m for m in zm["byMonth"]} if zm else {}
            cols = [(t["mon"], 30, "L"), (t["av"], 24, "R"), (t["maj"], 34, "R")] + ([(t["c_on"], 24, "R"), (t["c_rem"], 20, "R")] if some else []) + ([(t["c_tv"], 22, "R"), (t["c_tvt"], 24, "R")] if tv else []) + ([(t["zm"], 16, "R"), (t["zm_out"], 16, "R")] if zm else [])
            wide = WIDTH / sum(c[1] for c in cols)          # uvek do ivice, koliko god kolona da ima
            cols = [(a, w * wide, al) for a, w, al in cols]
            return table(y, cols, [(month[m - 1].capitalize(), pct(has[m]["availability"]) if m in has else "–", str(has[m]["majors"]) if m in has else "–") + ((count(did[0], m), count(did[1], m)) if some else ()) + ((str(calls[m]["count"]) if m in calls else "0", hours(calls[m]["seconds"]) if m in calls else "–") if tv else ()) + ((str(asked[m]["received"]) if m in asked else "0", str(asked[m]["resolved"]) if m in asked else "0") if zm else ())
                                   for m in range(1, 13) if m in has or m in calls or m in asked or any(w["day"].month == m for ws in did for w in ws)]) + 1

        def note(y, s):
            y = need(y + 1.5, 5)
            put(LEFT, y, WIDTH, 5, s, 9, SUB)
            return y + 5

        def outages(y):
            named = longest(major)
            left = len(major) - len(named)
            y = h2(y + 6, t["top" if left else "events"])
            if major:
                y = events(y, named, t["event"], True)
            else:
                put(LEFT, y, WIDTH, 5, t["quiet"], 10, INK)
                y += 5
            if len(inc) > len(named):
                y = note(y, (t["rest"].format(n=left) if left else "") + (t["minor"].format(n=len(inc) - len(major)) if len(inc) > len(major) else ""))
            return y

        def planned(y):                                     # REPORT_WORKS_V1: planirani prekidi po imenu, a ne samo kao broj
            some = longest(r["works"])
            left = len(r["works"]) - len(some)
            y = events(h2(y + 6, t["wtop" if left else "work"]), some, t["job"], False)
            return note(y, t["wrest"].format(n=left)) if left else y

        care = []
        c = r["patching"]
        if c["updates"]:                                    # bez broja azuriranih servera: klijentu bi samo otvorio pitanje zasto neki nije
            care.append((t["upd"], t["sec"].format(n=c["updates"], s=c["security"]) if c["security"] else str(c["updates"])))

        def upkeep(y):
            y = h2(y + 6, t["care"])
            for a, b in care:
                put(LEFT, y, 78, 6.4, a, 10, SUB)
                put(96, y, 98, 6.4, b, 10, INK, True)
                y += 6.6
            return y

        def tips(y):
            y = h2(y + 6, t["rec"])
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
            return y

        def remarks(y):
            y = h2(y + 6, t["notes"], 6)
            for s in notes.split("\n"):
                for line in wrap(s, WIDTH, 10):
                    y = need(y, 5)
                    put(LEFT, y, WIDTH, 5, line, 10, INK)
                    y += 5
            return y

        def tickets(y):
            state = lambda k: t["z_closed"].format(d=f"{k['closed'].astimezone():%d.%m.}") if k["closed"] else t["z_new"] if k["state"] == "new" else t["z_open"]
            return table(h2(y + 6, t["zm"]), [(t["date"], 18, "L"), (t["zm_no"], 24, "L"), (t["zm_title"], 104, "L"), (t["zm_state"], 32, "L")],
                         [(f"{k['opened'].astimezone():%d.%m.}", k["number"], k["title"], state(k)) for k in zm["list"] if not k["hidden"]]) + 1

        y = kinds(y)
        y = keep(y, by_month if year else lambda y: bars(y, hit))
        if r["days"]:
            y = keep(y, outages)
            if r["works"]:
                y = keep(y, planned)
        if care:
            y = keep(y, upkeep)
        if not year:                                        # godisnji ima broj po mesecima, a ceo spisak uz spisak svih prekida
            y = work_lists(y)
        if zm and tickets_list:
            y = keep(y, tickets)
        if advice:
            y = keep(y, tips)
        if notes:
            y = keep(y, remarks)

        if full_list and (inc or year and (r["works"] or any(did))):
            pdf.add_page()
            y = 16.0
            when = lambda i: (i["start"].astimezone(), i["end"].astimezone())

            def span(i):
                a, b = when(i)
                return f"{a:%H:%M} – " + (t["ongoing"] if i.get("ongoing") else f"{b:%H:%M}" if a.date() == b.date() else f"{b:%d.%m. %H:%M}")
            if inc:
                put(LEFT, 14, WIDTH, 8, t["list"], 16, INK, True)
                y = table(28, [(t["date"], 17, "L"), (t["time"], 29, "L"), (t["lasted"], 25, "L"), (t["what"], 52, "L"), (t["why"], 55, "L")],
                          [(f"{when(i)[0]:%d.%m.}", span(i), dur(i["seconds"], lang), thing(i), i["reason"] or i["auto"]) for i in inc], 1.7) + 9
            if year and r["works"]:                         # u ostalima su vec svi navedeni gore
                y = keep(y - 6, lambda y: table(h2(y + 6, t["work"]), [(t["date"], 17, "L"), (t["time"], 29, "L"), (t["lasted"], 25, "L"), (t["gear"], 52, "L"), (t["about"], 55, "L")],
                      [(f"{when(i)[0]:%d.%m.}", span(i), dur(i["seconds"], lang), thing(i), i["reason"]) for i in r["works"]], 1.7)) + 9
            if year:
                work_lists(y - 11)

        if tv and calls_list:                  # ne pise ko se povezivao
            pdf.add_page()
            put(LEFT, 14, WIDTH, 8, t["tv_list"], 16, INK, True)
            at = lambda c: c["start"].astimezone()
            table(28, [(t["date"], 24, "L"), (t["time"], 24, "L"), (t["pc"], 130, "L")], [(f"{at(c):%d.%m.}", f"{at(c):%H:%M}", c["device"] or t["noname"]) for c in tv["list"]], .5)

    pages, limit = 0, BOTTOM
    pdf = None
    for _ in range(2):                                      # drugi put sa poznatim brojem strana
        pdf = Doc(format="A4")
        pdf.done = pages
        pdf.set_auto_page_break(False)
        pdf.set_margins(0, 0, 0)
        pdf.c_margin = 0
        use_fonts(pdf)
        pdf.set_title(f"{title} - {tenant} - " + (f"{r['end']:%d.%m.%Y}" if two else str(r['month']) if year else f"{r['month']:%m.%Y}"))
        draw()
        pages = pdf.page_no()
    out = io.BytesIO()
    pdf.output(out)
    return out.getvalue()
