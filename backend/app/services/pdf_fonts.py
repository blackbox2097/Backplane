# app/services/pdf_fonts.py -- PDF_FONT_V1 (31.12.2026): font za PDF-ove koji idu klijentu (izvestaj, mapa mreze). Reversi iz inventara namerno ostaju na obicnom fontu.
from pathlib import Path

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"


def use_fonts(pdf):
    """Outfit kao u aplikaciji, pod imenom C. Slova kojih u njemu nema (npr. cirilica u nazivu ili razlogu) uzimaju se iz Liberation Sans."""
    for style, outfit, plain in (("", "Outfit-Regular", "LiberationSans-Regular"), ("B", "Outfit-SemiBold", "LiberationSans-Bold")):
        pdf.add_font("C", style, FONTS / f"{outfit}.ttf")
        pdf.add_font("L", style, FONTS / f"{plain}.ttf")
    pdf.set_fallback_fonts(["L"])


def set_font(pdf, bold: bool, pt: float):
    """Posle teksta sa rezervnim fontom fpdf2 i dalje misli da je izabran C i ne upisuje ga ponovo, pa bi sledeci tekst bio necitljiv. Zato se izbor uvek upisuje."""
    pdf.font_family = ""
    pdf.set_font("C", "B" if bold else "", pt)
