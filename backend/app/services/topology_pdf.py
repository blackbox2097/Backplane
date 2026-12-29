# app/services/topology_pdf.py -- MAP_PDF_V1 (29.12.2026): mapa mreze kao PDF, za klijente i saradnike
# Raspored i linije racuna pregledac (layout.js, exportScene.js), a ovde se samo crtaju, na beloj pozadini. Sve je vektorsko, pa tekst ostaje ostar na svakom
# uvecanju i moze da se pretrazuje. Svi tekstovi stizu vec prevedeni. IP adresa i model su tu samo ako su izabrani u dijalogu.
# Kad se menjaju mere strane, promeniti i exportScene.js (pageFit), koji po njima predlaze papir.
import io
import logging
import re
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field

logging.getLogger("fontTools").setLevel(logging.WARNING)
FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
PAPER = {"a4": (297, 210), "a3": (420, 297)}
MARGIN, HEAD, FOOT = 10, 15, 9                 # mm: ivica, zaglavlje, legenda
MAX_K, FIT_K, MAX_PAGE = 0.30, 0.235, 5000     # mm po tacki mape: najvece uvecanje; "prema mapi" (naziv od 8 pt); PDF ne podrzava stranu vecu od 5080 mm
CARD_H = 104

KIND = {"router": "#4f46e5", "switch": "#0284c7", "ap": "#059669", "server": "#9333ea", "hyper": "#c026d3", "nas": "#ea580c", "ups": "#4d7c0f",
        "shared": "#a16207", "exit": "#475569", "internet": "#2563eb", "other": "#6b7280"}
GROUP = {"indigo": "#6366f1", "sky": "#0ea5e9", "teal": "#14b8a6", "amber": "#f59e0b", "rose": "#f43f5e", "gray": "#64748b"}
# lucide (ISC), iste ikonice kao KIND u parts.jsx
_DOT = '<path d="M6 {0}h.01"/>'
ICON = {
    "router": '<rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6.01 18H6"/><path d="M10.01 18H10"/><path d="M15 10v4"/><path d="M17.84 7.17a4 4 0 0 0-5.66 0"/><path d="M20.66 4.34a8 8 0 0 0-11.31 0"/>',
    "switch": '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
    "ap": '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
    "server": '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/>' + _DOT.format(6) + _DOT.format(18),
    "hyper": '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
    "nas": '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M6 16h.01"/><path d="M10 16h.01"/>',
    "ups": '<path d="M15 7h1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-2"/><path d="M6 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h1"/><path d="m11 7-3 5h4l-3 5"/><path d="M22 11v2"/>',
    "shared": '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51 15.42 17.49"/><path d="M15.41 6.51 8.59 10.49"/>',
    "exit": '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    "internet": '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    "other": '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
}
_N = r"-?\d+(?:\.\d+)?(?:e-?\d+)?"
_PART = rf"M{_N} {_N}(?:[VH]{_N}|Q{_N} {_N} {_N} {_N}|C{_N} {_N} {_N} {_N} {_N} {_N})*"
_PATH, _PATHS = f"^{_PART}$", f"^(?:{_PART}){{1,2}}$"

Num = Annotated[float, Field(ge=-1e6, le=1e6, allow_inf_nan=False)]
Size = Annotated[float, Field(gt=0, le=1e6, allow_inf_nan=False)]
Text = Annotated[str, Field(max_length=300)]
Wire = Literal["none", "g1", "g10", "fiber", "dac", "wifi", "vpn"]


class Node(BaseModel):
    x: Num
    y: Num
    w: Size
    kind: Literal["router", "switch", "ap", "server", "hyper", "nas", "ups", "shared", "exit", "internet", "other"]
    name: Text
    short: Text = ""
    sub: Text | None = None
    port: Text | None = None
    note: Text | None = None                    # naziv veze (LINK_NAME_V1), kad je uredjaj u okviru sa jednom linijom
    model: Text | None = None
    ip: Text | None = None
    ext: bool = False
    clients: int = Field(0, ge=0, le=100000)


class Line(BaseModel):
    path: str = Field(max_length=20000, pattern=_PATH)
    wire: Wire = "none"
    fast: bool = False                          # 10G i brze: deblja, i kad boju daje optika ili DAC
    guess: bool = False
    label: Text | None = None
    own: Text | None = None
    a: tuple[Num, Num]
    z: tuple[Num, Num]


class Box(BaseModel):
    x: Num
    y: Num
    w: Size
    h: Size


class Group(Box):
    color: str = Field("indigo", max_length=20)
    name: Text = ""
    nx: Num = 0
    nw: Num = 0


class Tag(Box):
    rows: list[Text] = Field(min_length=1, max_length=2)      # x, y je sredina; mesto, prelom i oblik bira layout.js
    shape: str | None = Field(None, max_length=2000, pattern=_PATHS)     # jezicak koji izrasta iz linije
    over: bool = False                                        # tekst je na samoj liniji, pa je prekida
    wire: Wire = "none"


class Ring(BaseModel):
    """LINK_BUNDLE_V1: prsten oko grupisanih kablova."""
    path: str = Field(max_length=2000, pattern=_PATH)
    wire: Wire = "none"


class LegendItem(BaseModel):
    wire: Wire | Literal["mac", "ext"]
    text: Text


class Scene(BaseModel):
    paper: Literal["a4", "a3", "fit"] = "a4"
    title: Text
    subtitle: Text = ""
    date: Text = ""
    clientsHint: Text = ""
    nodes: list[Node] = Field(min_length=1, max_length=1000)
    lines: list[Line] = Field([], max_length=3000)
    rings: list[Ring] = Field([], max_length=1000)
    tags: list[Tag] = Field([], max_length=3000)
    packs: list[Box] = Field([], max_length=500)
    groups: list[Group] = Field([], max_length=500)
    legend: list[LegendItem] = Field([], max_length=12)


def _rgb(c: str) -> tuple[int, int, int]:
    return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)


def _mix(c: str, part: float) -> str:
    """Boja razblazena belom: 0 = bela, 1 = puna."""
    return "#" + "".join(f"{round(255 - (255 - v) * part):02x}" for v in _rgb(c))


def _pen(wire: str, fast: bool, guess: bool) -> tuple[str, float, str]:
    color = {"none": "#94a3b8", "g1": "#475569", "g10": "#0284c7", "fiber": "#eab308", "dac": "#db2777", "wifi": "#0d9488", "vpn": "#7c3aed"}[wire]
    width = 3 if fast else 2.2 if wire in ("wifi", "vpn", "fiber") else 1.8
    return color, width, "1 7" if wire == "wifi" else "12 5 2 5" if wire == "vpn" else "7 5" if guess else ""


def _stroke(wire, fast, guess) -> str:
    color, width, dash = _pen(wire, fast, guess)
    return (f'fill="none" stroke="{color}" stroke-width="{width}"' + (f' stroke-dasharray="{dash}"' if dash else "")
            + (' stroke-linecap="round"' if wire == "wifi" else ""))


def _rect(x, y, w, h, r, fill, stroke, width=1.0, extra="") -> str:
    r = min(r, w / 2, h / 2)
    return f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" rx="{r:.2f}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" {extra}/>'


def bounds(s: Scene) -> tuple[float, float, float, float]:
    """Sve sto se crta, i linije koje zaobilaze kartice."""
    xs, ys = [], []
    for x, y, w, h in [(n.x, n.y, n.w, CARD_H) for n in s.nodes] + [(b.x, b.y, b.w, b.h) for b in [*s.packs, *s.groups]] + [(g.x - g.w / 2, g.y - g.h / 2, g.w, g.h) for g in s.tags]:
        xs += [x, x + w]
        ys += [y, y + h]
    for ln in s.lines:
        x = y = 0.0
        for c, v in _steps(ln.path):
            if c == "V":
                y = v[0]
            elif c == "H":
                x = v[0]
            else:
                x, y = v[-2:]
            xs.append(x)
            ys.append(y)
    p = 14                                      # oznake portova na ivici i debljina linija
    return min(xs) - p, min(ys) - p, max(xs) - min(xs) + 2 * p, max(ys) - min(ys) + 2 * p


def _steps(path: str):
    for c, rest in re.findall(r"([MVHQC])([^MVHQC]*)", path):
        yield c, [float(v) for v in rest.split()]


def render(s: Scene) -> bytes:
    from fpdf import FPDF

    bx, by, bw, bh = bounds(s)
    if s.paper == "fit":
        k = min(FIT_K, (MAX_PAGE - 2 * MARGIN) / bw, (MAX_PAGE - 2 * MARGIN - HEAD - FOOT) / bh)
        page = max(PAPER["a4"][0], bw * k + 2 * MARGIN), max(PAPER["a4"][1], bh * k + 2 * MARGIN + HEAD + FOOT)
    else:
        page = PAPER[s.paper]
        k = min(MAX_K, (page[0] - 2 * MARGIN) / bw, (page[1] - 2 * MARGIN - HEAD - FOOT) / bh)
    ox = (page[0] - bw * k) / 2 - bx * k
    oy = MARGIN + HEAD + (page[1] - 2 * MARGIN - HEAD - FOOT - bh * k) / 2 - by * k

    # fpdf ocekuje (kraca, duza) strana uz orijentaciju
    pdf = FPDF(orientation="L" if page[0] >= page[1] else "P", unit="mm", format=(min(page), max(page)))
    pdf.add_font("C", "", FONTS / "LiberationSans-Regular.ttf")
    pdf.add_font("C", "B", FONTS / "LiberationSans-Bold.ttf")
    pdf.set_auto_page_break(False)
    pdf.set_margin(0)
    pdf.c_margin = 0
    pdf.set_title(f"{s.title} - {s.subtitle}" if s.subtitle else s.title)
    pdf.add_page()

    def font(px, bold=False):
        pdf.set_font("C", "B" if bold else "", px * k * 72 / 25.4)

    def cut(text, width):
        """Tekst koji ne staje u width mm zavrsava se sa tri tacke."""
        if pdf.get_string_width(text) <= width:
            return text
        while text and pdf.get_string_width(text + "…") > width:
            text = text[:-1]
        return text.rstrip() + "…"

    def put(x, y, w, text, px, color="#111827", bold=False, align="C"):
        """Jedan red teksta, sredinom na visini y (koordinate mape)."""
        font(px, bold)
        pdf.set_text_color(*_rgb(color))
        pdf.set_xy(ox + x * k, oy + (y - px / 2) * k)
        pdf.cell(w * k, px * k, cut(text, w * k), align=align)

    def rows(text, width, px):
        """Prelom po recima u najvise dva reda; None ako ne staje."""
        font(px, True)
        out = []
        for word in text.split():
            if pdf.get_string_width(word) > width * k:
                return None
            if out and pdf.get_string_width(f"{out[-1]} {word}") <= width * k:
                out[-1] += f" {word}"
            else:
                out.append(word)
        return out if len(out) <= 2 else None

    def layer(parts):
        if parts:
            svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{bx:.2f} {by:.2f} {bw:.2f} {bh:.2f}" width="{bw:.2f}" height="{bh:.2f}">{"".join(parts)}</svg>'
            pdf.image(io.BytesIO(svg.encode()), x=ox + bx * k, y=oy + by * k, w=bw * k, h=bh * k)

    # ── pozadine i linije ──
    under = [_rect(g.x, g.y, g.w, g.h, 30, _mix(GROUP.get(g.color, GROUP["indigo"]), .10), _mix(GROUP.get(g.color, GROUP["indigo"]), .55)) for g in s.groups]
    under += [_rect(b.x, b.y, b.w, b.h, 18, "#f8fafc", "#cbd5e1") for b in s.packs]
    under += [f'<path d="{g.shape}" fill="#ffffff" stroke="{_pen(g.wire, False, False)[0]}" stroke-width="1.2"/>' for g in s.tags if g.shape]
    under += [f'<path d="{ln.path}" {_stroke(ln.wire, ln.fast, ln.guess)}/>' for ln in s.lines]
    # prsten preko linija, bez ispune, da se kablovi vide kroz njega
    under += [f'<path d="{r.path}" fill="none" stroke="{_pen(r.wire, False, False)[0]}" stroke-width="1.8"/>' for r in s.rings]
    layer(under)

    # ── kartice ──
    named = [g for g in s.groups if g.name]
    cards = [_rect(g.nx, g.y - 13, g.nw, 26, 13, _mix(GROUP.get(g.color, GROUP["indigo"]), .16), GROUP.get(g.color, GROUP["indigo"])) for g in named]
    texts = []
    for n in s.nodes:
        c = KIND[n.kind]
        dashed = n.ext and n.kind not in ("exit", "internet")
        cards.append(_rect(n.x, n.y, n.w, CARD_H, 46 if n.kind == "internet" else 13, _mix(c, .10) if n.kind == "internet" else "#ffffff" if dashed else _mix(c, .05),
                           "#a16207" if dashed else _mix(c, .6), 1.2, 'stroke-dasharray="5 4"' if dashed else ""))
        inner = n.w - 18
        name = rows(n.name, inner, 12) or rows(n.short, inner, 12) or [n.short or n.name]
        small = [(x, col) for x, col in ((" · ".join(filter(None, (n.port, n.note))), "#4338ca"), (n.sub, "#64748b"), (n.model, "#475569"), (n.ip, "#111827")) if x]
        icon = 34 if len(small) + len(name) <= 2 else 26 if len(small) + len(name) == 3 else 20     # mesta i za oznake portova na ivici
        gap = 6 if icon > 20 else 4
        y = n.y + (CARD_H - (icon + gap + len(name) * 14 + (2 if small else 0) + len(small) * 11.5)) / 2
        cards.append(f'<g transform="translate({n.x + (n.w - icon) / 2:.2f} {y:.2f}) scale({icon / 24:.4f})" fill="none" stroke="{c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ICON[n.kind]}</g>')
        y += icon + gap
        for r in name:
            texts.append((n.x + 9, y + 7, inner, r, 12, "#111827", True))
            y += 14
        y += 2
        for r, col in small:
            texts.append((n.x + 7, y + 5.75, n.w - 14, r, 10, col))
            y += 11.5
        if n.clients:
            t = f"+{n.clients}"
            font(9)
            w = pdf.get_string_width(t) / k + 10
            cards.append(_rect(n.x + 7, n.y + 7, w, 14, 7, "#ffffff", "#94a3b8", .8))
            texts.append((n.x + 7, n.y + 14, w, t, 9, "#475569"))
    layer(cards)
    for g in named:
        put(g.nx + 10, g.y, g.nw - 20, g.name, 13, "#1f2937", True)
    for a in texts:
        put(*a)

    # ── portovi, iznad kartica ──
    chips, labels = [], []
    for ln in s.lines:
        color = _pen(ln.wire, False, False)[0]
        for (x, y), text in ((ln.a, ln.label), (ln.z, ln.own)):
            if not text:
                continue
            font(10)
            w = min(92.0, pdf.get_string_width(text) / k + 14)
            chips.append(_rect(x - w / 2, y - 8, w, 16, 8, "#ffffff", color))
            labels.append((x - w / 2 + 6, y, w - 12, text, 10, "#1f2937"))
    for g in s.tags:
        if g.over:                              # bela podloga prekida liniju ispod teksta
            chips.append(_rect(g.x - g.w / 2 + 1, g.y - g.h / 2 + 1, g.w - 2, g.h - 2, 4, "#ffffff", "#ffffff", 0))
        labels += [(g.x - g.w / 2 + 3, g.y + (i - (len(g.rows) - 1) / 2) * 12, g.w - 6, r, 10, "#111827") for i, r in enumerate(g.rows)]
    layer(chips)
    for a in labels:
        put(*a)

    # ── zaglavlje i legenda, u mm ──
    def write(x, y, w, h, text, pt, color, bold=False, align="L"):
        pdf.set_font("C", "B" if bold else "", pt)
        pdf.set_text_color(*_rgb(color))
        pdf.set_xy(x, y)
        pdf.cell(w, h, cut(text, w), align=align)

    full = page[0] - 2 * MARGIN
    write(MARGIN, MARGIN, full - 40, 6, s.title, 14, "#111827", True)
    write(MARGIN, MARGIN + 6, full - 40, 5, s.subtitle, 10, "#475569")
    write(page[0] - MARGIN - 38, MARGIN, 38, 6, s.date, 10, "#475569", align="R")
    y = page[1] - MARGIN - FOOT / 2 + 1.5
    x = MARGIN
    pdf.set_font("C", "", 8)
    hints = [(i.wire, i.text) for i in s.legend] + ([("clients", s.clientsHint)] if s.clientsHint and any(n.clients for n in s.nodes) else [])
    sum_w = sum(pdf.get_string_width(text) + 14.5 for _, text in hints) - 6
    z = min(1.0, full / sum_w) if hints else 1.0          # svih devet stavki na A4 ne staje u punoj velicini
    for wire, text in hints:
        pdf.set_font("C", "", 8 * z)
        wide = pdf.get_string_width(text)
        if wire == "ext":
            art = _rect(1, 1, 22, 10, 3, "#ffffff", "#a16207", 1.2, 'stroke-dasharray="4 3"')
        elif wire == "clients":
            art = _rect(1, 0.5, 22, 11, 5.5, "#ffffff", "#94a3b8")
        else:
            art = f'<path d="M0 6H24" {_stroke("g1" if wire == "mac" else wire, wire == "g10", wire == "mac")}/>'
        pdf.image(io.BytesIO(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12" width="24" height="12">{art}</svg>'.encode()), x=x, y=y - 1.75 * z, w=7 * z, h=3.5 * z)
        if wire == "clients":
            write(x, y - 1.75 * z, 7 * z, 3.5 * z, "+5", 6 * z, "#475569", align="C")
        write(x + 8.5 * z, y - 2, wide + 1, 4, text, 8 * z, "#374151")
        x += wide + 14.5 * z
    return bytes(pdf.output())
