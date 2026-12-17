# app/services/inventory_messages.py -- prevodi poruka inventara (srpski sa kvacicama, engleski)
# Zajednicki za Server Manager i ITventar (itventar/shared.txt). Oblik je isti kao u services/i18n.py.
EXACT: dict[str, tuple[str | None, str]] = {
    "Uredjaj nije pronadjen": ("Uređaj nije pronađen", "Device not found"),
    "Naziv je obavezan": (None, "The name is required"),
    "Tekst je predugacak": ("Tekst je predugačak", "The text is too long"),
    "Neispravan datum": (None, "Invalid date"),
    "Nepoznat jezik": (None, "Unknown language"),
    # -- inventar (INVENTORY_V1)
    "Nepoznata vrsta uredjaja": ("Nepoznata vrsta uređaja", "Unknown device type"),
    "Nepoznat status uredjaja": ("Nepoznat status uređaja", "Unknown device status"),
    "Zaduzen uredjaj mora da ima osobu ili mesto": ("Zadužen uređaj mora da ima osobu ili mesto", "An assigned device must have a person or a place"),
    "Isti ID postoji vise puta u fajlu": ("Isti ID postoji više puta u fajlu", "The same ID appears more than once in the file"),
    "Isti uredjaj postoji vise puta u fajlu": ("Isti uređaj postoji više puta u fajlu", "The same device appears more than once in the file"),
    "ID vec ima drugi uredjaj": ("ID već ima drugi uređaj", "Another device already has this ID"),
    "Naziv vec postoji u spisku": ("Naziv već postoji u spisku", "The name already exists in the list"),
    "Stavka nije pronadjena": ("Stavka nije pronađena", "Item not found"),
    "Stavka se koristi -- spoji je sa drugom": ("Stavka se koristi — spoji je sa drugom", "The item is in use — merge it with another one"),
    "Stavka moze da se spoji samo sa drugom stavkom istog spiska": ("Stavka može da se spoji samo sa drugom stavkom istog spiska", "An item can only be merged with another item of the same list"),
    "Fajl nema redova za uvoz": (None, "The file has no rows to import"),
    "Fajl ima previse redova": ("Fajl ima previše redova", "The file has too many rows"),
    "Uvoz nije uradjen: neki redovi imaju gresku. Ponovo otvori fajl": ("Uvoz nije urađen: neki redovi imaju grešku. Ponovo otvori fajl", "Nothing was imported: some rows have an error. Open the file again"),
    "Uredjaj je u medjuvremenu promenjen": ("Uređaj je u međuvremenu promenjen", "The device has been changed in the meantime"),
    "Uredjaj je promenjen posle pregleda": ("Uređaj je promenjen posle pregleda", "The device was changed after the preview"),
    "Oznaka moze imati samo slova A-Z, najvise 6": ("Oznaka može imati samo slova A–Z, najviše 6", "A code can contain only the letters A–Z, 6 at most"),
    "Dve vrste ne mogu imati istu oznaku": (None, "Two types cannot have the same code"),
    # -- rezervni delovi (INVENTORY_PARTS_V1)
    "Deo nije pronadjen": ("Deo nije pronađen", "Part not found"),
    "Deo je u medjuvremenu promenjen -- otvori ga ponovo": ("Deo je u međuvremenu promenjen — otvori ga ponovo", "The part was changed in the meantime — open it again"),
    "Kolicina mora biti ceo broj": ("Količina mora biti ceo broj, veći od nule", "The quantity must be a whole number greater than zero"),
    "Nepoznata vrsta promene": (None, "Unknown kind of change"),
    # -- licence (INVENTORY_LICENSES_V1)
    "Licenca nije pronadjena": ("Licenca nije pronađena", "License not found"),
    "Dodela nije pronadjena": ("Dodela nije pronađena", "Assignment not found"),
    "Licenca je u medjuvremenu promenjena -- otvori je ponovo": ("Licenca je u međuvremenu promenjena — otvori je ponovo", "The license was changed in the meantime — open it again"),
    "Broj mesta mora biti ceo broj, veci od nule": ("Broj mesta mora biti ceo broj, veći od nule", "The number of seats must be a whole number greater than zero"),
    "Nepoznat nacin obnavljanja": ("Nepoznat način obnavljanja", "Unknown renewal type"),
    "Izaberi uredjaj, osobu ili mesto": ("Izaberi uređaj, osobu ili mesto", "Choose a device, a person or a place"),
    "Licenca je vec dodeljena tom uredjaju ili osobi": ("Licenca je već dodeljena tom uređaju ili osobi", "The license is already assigned to that device or person"),
    "Kljuc ne moze da se procita: sifrovan je na drugoj instalaciji (drugi ENCRYPTION_KEY)": ("Ključ ne može da se pročita: šifrovan je na drugoj instalaciji (drugi ENCRYPTION_KEY)", "The key cannot be read: it was encrypted on another installation (a different ENCRYPTION_KEY)"),
    # -- revers i razduzenje (INVENTORY_DOCS_V1)
    "Dokument nije pronadjen": ("Dokument nije pronađen", "Document not found"),
    "Dokument je vec ponisten": ("Dokument je već poništen", "The document is already void"),
    "Nepoznata vrsta dokumenta": (None, "Unknown document type"),
    "Izaberi osobu ili mesto": (None, "Choose a person or a place"),
    "Datum ne moze biti u buducnosti": ("Datum ne može biti u budućnosti", "The date cannot be in the future"),
    "Izaberi bar jedan uredjaj": ("Izaberi bar jedan uređaj", "Choose at least one device"),
    "Previse uredjaja na jednom dokumentu": ("Previše uređaja na jednom dokumentu", "Too many devices on one document"),
    "Logo je prevelik (najvise 2 MB)": ("Logo je prevelik (najviše 2 MB)", "The logo is too large (2 MB at most)"),
    "Logo mora biti PNG ili JPEG slika": (None, "The logo must be a PNG or JPEG image"),
    "Adresa moze imati najvise tri reda": ("Adresa može imati najviše tri reda", "The address can have at most three lines"),
}

PATTERNS = [
    (r"Na stanju je samo (\d+)", "Na stanju je samo {0}", "Only {0} in stock"),
    # INVENTORY_DOCS_V1
    (r"Uredjaj (.+) je otpisan", "Uređaj {0} je otpisan", "Device {0} is retired"),
    (r"Uredjaj (.+) je zaduzen na drugog korisnika -- prvo ga razduzi", "Uređaj {0} je zadužen na drugog korisnika — prvo ga razduži", "Device {0} is assigned to another user — return it first"),
    (r"Uredjaj (.+) nije zaduzen na ovog korisnika", "Uređaj {0} nije zadužen na ovog korisnika", "Device {0} is not assigned to this user"),
    (r"Uredjaj (.+) je zaduzen posle datuma razduzenja", "Uređaj {0} je zadužen posle datuma razduženja", "Device {0} was assigned after the return date"),
    (r"Uredjaj (.+) je menjan posle ovog dokumenta -- prvo ponisti noviji dokument ili vrati uredjaj", "Uređaj {0} je menjan posle ovog dokumenta — prvo poništi noviji dokument ili vrati uređaj", "Device {0} was changed after this document — void the newer document first or restore the device"),
]
