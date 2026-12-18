# ITventar (inventar za klijente)

**Admin → ITventar** (samo superadmin) pravi i održava ITventar za klijente: svaki klijent ima svoju aplikaciju i svoju bazu na
ITventar serveru, na adresi `klijent.itventar.rs`.

## Povezivanje servera

Potrebno jednom, posle instalacije na ITventar serveru (`itventar/README.md`, deo o Docker-u):

1. Na ITventar serveru pokreni komandu sa stranice (`sudo itventar-ctl authorize …`). Pravi nalog `itventar-sm`, koji preko
   SSH-a može da pokrene samo upravljanje klijentima.
2. Upiši adresu servera, pa **Sačuvaj i proveri**.

Server Manager mora da dođe do portova **22** (SSH) i **443** (HTTPS) na ITventar serveru. Ključ servera se pamti pri prvom
povezivanju; ako se kasnije promeni, veza staje. Posle reinstalacije servera otvori podešavanja i izaberi **Zapamti ključ ponovo**.

## Klijenti

- **Nov klijent**: naziv, poddomen i administrator. Ako izabereš tenant, odmah se i povezuje. Lozinka se prikazuje samo jednom, a
  uz nju i podaci za unos u NPM. Poddomen se posle ne menja.
- **Ugasi / Upali**: podaci ostaju.
- **Backup odmah**: uz noćni, koji radi sam na ITventar serveru (3:10, čuva se 14).
- **Ažuriraj na …**: pojavljuje se kad je uz novu verziju Server Managera stigao i noviji ITventar. Jednim klikom se verzija
  šalje na ITventar server, a zatim se svi klijenti nadograđuju, jedan po jedan. Prva greška zaustavlja ostale.
- **Nadogradi**: pojavljuje se kad je na serveru instalirana novija verzija. Prvo se pravi backup, a ako ne uspe, vraća se
  prethodna verzija. **Nadogradi sve** ide redom i staje na prvoj grešci.
- **Nova lozinka za administratora**: važi za administratora napravljenog uz klijenta. Drugom korisniku: `sudo itventar-ctl password <klijent> <korisnik>`.
  Poništava i prijavu u dva koraka, pa služi i kad administrator izgubi telefon.
- **Prijava u dva koraka**: administrator klijenta je podešava pri prvoj prijavi (kod iz aplikacije na telefonu i 10 rezervnih kodova).
  Ostalima je uključuje sam korisnik ili je administrator propiše svima, na strani Korisnici. Na inventar koji se uređuje iz Server
  Managera ne utiče.
- **Pogrešni pokušaji**: posle 5 sa jedne adrese nalog je sa te adrese blokiran 15 minuta, a posle 20 cela adresa. Ostali sa iste adrese
  rade normalno dok se ne dostigne 20.
- **Arhiviraj**: aplikacija se sklanja, a podaci ostaju u arhivi na ITventar serveru. Vraćanje iz backup-a i trajno brisanje
  rade se samo na tom serveru (`itventar-ctl restore`, `purge`).

## Inventar povezanog tenanta

Tab **Inventar** povezanog tenanta radi direktno nad ITventarom klijenta, a pored naslova stoji oznaka „ITventar“. Kopije nema:
izmena se odmah vidi na obe strane, a tvoje izmene klijent u dnevniku vidi sa oznakom „(Server Manager)“. Dozvole operatera važe kao i do
sada.

- Tenant koji već ima inventar u Server Manageru za sada ne može da se poveže.
- Ako je ITventar klijenta ugašen, inventar tog tenanta nije dostupan; ostatak Server Managera radi normalno.
- **Prekini vezu** ne briše ništa u ITventaru. Inventar tog tenanta u Server Manageru je posle toga prazan.

Sve radnje na ovoj stranici upisuju se u logove.
