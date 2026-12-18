# app/services/i18n.py -- prevod poruka API-ja (Accept-Language). Isti princip kao u Server Manageru.
import re

from app.services.inventory_messages import EXACT as _INV, PATTERNS as _INV_P

EXACT = {
    **_INV,
    # -- prenos iz Server Managera
    "ITventar ovog klijenta je stara verzija -- prvo ga nadogradi": ("ITventar ovog klijenta je stara verzija — prvo ga nadogradi", "This client's ITventar is an old version — upgrade it first"),
    "Firma u ITventaru vec ima podatke -- prenos je moguc samo u praznu firmu": ("Firma u ITventaru već ima podatke — prenos je moguć samo u praznu firmu", "The company in ITventar already has data — the transfer is only possible into an empty company"),
    "Neispravan prenos": (None, "Invalid transfer"),
    "Prenos nije potpun -- pokreni ga ponovo": ("Prenos nije potpun — pokreni ga ponovo", "The transfer is incomplete — run it again"),
    "Preneti podaci se ne slazu sa originalom -- nista nije upisano": ("Preneti podaci se ne slažu sa originalom — ništa nije upisano", "The transferred data does not match the original — nothing was written"),
    "Ovaj inventar vec postoji u drugoj firmi istog ITventara": ("Ovaj inventar već postoji u drugoj firmi istog ITventara", "This inventory already exists in another company of the same ITventar"),
    "Prenos nije uspeo -- nista nije upisano": ("Prenos nije uspeo — ništa nije upisano", "The transfer failed — nothing was written"),
    "Prijava je istekla": (None, "The session has expired"),
    "Pogresno korisnicko ime ili lozinka": ("Pogrešno korisničko ime ili lozinka", "Wrong username or password"),
    "Previse neuspesnih pokusaja. Pokusaj ponovo za 15 minuta.":
        ("Previše neuspešnih pokušaja. Pokušaj ponovo za 15 minuta.", "Too many failed attempts. Try again in 15 minutes."),
    "Kod nije ispravan": (None, "The code is not correct"),
    "Prijava je istekla, pocni ponovo": ("Prijava je istekla, počni ponovo", "The sign-in has expired, start again"),
    "Podesavanje je isteklo, pocni ponovo": ("Podešavanje je isteklo, počni ponovo", "The setup has expired, start again"),
    "Prijava u dva koraka nije ukljucena": ("Prijava u dva koraka nije uključena", "Two-step sign-in is not turned on"),
    "Prijava u dva koraka je obavezna za tvoj nalog": (None, "Two-step sign-in is required for your account"),
    "Svoj drugi korak menjas u meniju svog naloga": ("Svoj drugi korak menjaš u meniju svog naloga", "Change your own second step in your account menu"),
    "Lozinka mora imati najmanje 10 karaktera": (None, "The password must have at least 10 characters"),
    "Lozinka je predugacka (najvise 72 bajta)": ("Lozinka je predugačka (najviše 72 bajta)", "The password is too long (72 bytes at most)"),
    "Trenutna lozinka nije ispravna": (None, "The current password is not correct"),
    "Lozinka tvog naloga nije ispravna": (None, "Your account password is not correct"),
    "Samo administrator moze ovo": ("Samo administrator može ovo", "Only an administrator can do this"),
    "Nemate pristup ovoj firmi": (None, "You do not have access to this company"),
    "Nemate dozvolu za izmene": (None, "You do not have permission to make changes"),
    "Firma nije pronadjena": ("Firma nije pronađena", "Company not found"),
    "Firma sa tim nazivom vec postoji": ("Firma sa tim nazivom već postoji", "A company with this name already exists"),
    "Firma ima inventar i ne moze da se obrise -- iskljuci je": ("Firma ima inventar i ne može da se obriše — isključi je", "The company has an inventory and cannot be deleted — turn it off"),
    "Korisnik nije pronadjen": ("Korisnik nije pronađen", "User not found"),
    "Korisnicko ime vec postoji": ("Korisničko ime već postoji", "The username already exists"),
    "Korisnicko ime: 3-50 znakova, slova, brojevi i . _ - @": ("Korisničko ime: 3–50 znakova, slova, brojevi i . _ - @", "Username: 3–50 characters, letters, digits and . _ - @"),
    "Nepoznata uloga": (None, "Unknown role"),
    "Ne mozes da obrises ili iskljucis svoj nalog": ("Ne možeš da obrišeš ili isključiš svoj nalog", "You cannot delete or turn off your own account"),
    "Mora da ostane bar jedan aktivan administrator": (None, "At least one active administrator must remain"),
    "Backup nije pronadjen": ("Backup nije pronađen", "Backup not found"),
    "Backup nije uspeo -- proveri prostor na disku i logove": (None, "The backup failed — check the disk space and the logs"),
}
PATTERNS = [(re.compile(rx, re.S), sr, en) for rx, sr, en in _INV_P]


def lang_of(request) -> str:
    h = (request.headers.get("accept-language") or "").strip().lower()
    return "sr" if h.startswith("sr") else "en"


def translate(msg, lang: str):
    if not isinstance(msg, str) or not msg:
        return msg
    if msg in EXACT:
        sr, en = EXACT[msg]
        return en if lang == "en" else (sr or msg)
    for rx, sr, en in PATTERNS:
        m = rx.fullmatch(msg)
        if m:
            return (en if lang == "en" else sr).format(*m.groups())
    return msg
