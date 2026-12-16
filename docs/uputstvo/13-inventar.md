# 13. Inventar

**Infrastruktura → Inventar**: računari firme (laptop, desktop, server), ko ih koristi i gde se nalaze.
Svaki tenant ima svoj inventar. Pregled ima svako ko vidi tenant, a izmena traži dozvolu **Upravljanje
inventarom**.

## Lista

- Kolone: ID, Zadužen, Status, Lokacija (ispod nje odeljenje), Model (ispod njega vrsta), Konfiguracija
  (procesor, RAM, disk) i OS.
- Filteri: status, vrsta, lokacija i pretraga po svim podacima (može više reči, npr. `vostro finansije`).
  Otpisani uređaji su sakriveni dok ih ne izabereš u filteru statusa.
- **Klik na red** otvara serijski broj, datum unosa, napomenu i **istoriju zaduženja**: ko je imao uređaj, od
  kada do kada. Istorija se čuva trajno. „Nepoznato“ znači da je podatak došao iz uvoza bez datuma.

## Statusi

| Status | Značenje |
|---|---|
| **Zadužen** | ima korisnika: osobu ili mesto (vaga, portir, laboratorija…) |
| **Slobodan** | nema korisnika |
| **Na servisu** | može i sa korisnikom i bez njega |
| **Otpisan** | više se ne koristi, nema korisnika |

Kad uređaj postane slobodan ili otpisan, zaduženje se zatvara i ostaje u istoriji.

## Dodavanje i izmena

- **ID** se predlaže sam: datum unosa, vrsta (`LT`, `DT`, `SR`) i sledeći broj tog dana, npr. `261216LT-001`.
  Može da se upiše i drugi, ali mora biti jedinstven u tenantu.
- Osoba, mesto, lokacija i odeljenje biraju se iz spiska ili se upisuju; nov naziv se sam dodaje u spisak.
- **Kopiraj** otvara nov uređaj sa istom konfiguracijom, bez korisnika i serijskog broja.
- **Obriši** je za pogrešan unos. Uređaj koji više nije u upotrebi označi kao Otpisan.

- Lista i dokumenti se sami osvežavaju kad neko drugi nešto promeni.
- **Ako neko drugi snimi isti uređaj dok ti je forma otvorena**, forma to odmah javi, prikaže šta je promenjeno i učita nove
  vrednosti, a tvoje izmene zadrži. Proveri i sačuvaj ponovo.

## Spiskovi

Dugme pored pretrage otvara spiskove osoba, mesta, lokacija i odeljenja. Osobe su samo spisak i nisu nalozi
aplikacije. **Spoji** prebacuje sve uređaje i istoriju na drugu stavku, npr. kad je isto ime upisano na dva
načina. Osoba može da se spoji i sa mestom. Stavka koja se koristi ne može da se obriše.

## Revers i razduženje

Tab **Dokumenti** pokazuje sve izdate dokumente. Dugme sa zgradom otvara **podatke firme** (naziv, adresa, logo i
jezik dokumenata); unose se jednom po tenantu i važe za nove dokumente.

- **Novi revers:** izaberi osobu ili mesto, datum i jedan ili više uređaja. Nude se uređaji bez korisnika i oni koji
  su već zaduženi na tu osobu (npr. iz uvoza), pa revers može da se izda i naknadno. Uređaji postaju Zadužen.
  Lokacija i odeljenje su neobavezni; prazno polje ostavlja ono što je na uređaju.
- **Novo razduženje:** izaberi korisnika, pa uređaje koje vraća. Posle razduženja su Slobodan ili Na servisu.
- Isto može i iz liste uređaja: klik na red, pa **Izdaj revers** ili **Razduži**.
- Uređaj koji je kod druge osobe prvo mora da se razduži.
- **Broj** je datum dokumenta i redni broj tog dana (`261216-1`), u zajedničkom nizu za reverse i razduženja.
- **PDF** se otvara iz spiska ili iz istorije uređaja. Sadržaj ostaje kakav je bio pri izdavanju, i kad se uređaj ili
  podaci firme kasnije promene.
- **Poništi** (crvena ikonica) vraća uređaje u stanje pre dokumenta. Dokument ostaje u spisku kao poništen, a broj se
  ne koristi ponovo. Ako je uređaj posle toga menjan, prvo se poništava noviji dokument.

## Excel

**Izvoz** snima prikazane uređaje (prema filterima). Dok je inventar prazan, isto dugme daje praznu tabelu za
popunjavanje. Fajl ima dva lista:

- **Inventar** — jedan uređaj po redu, sa padajućim listama. Sakrivena poslednja kolona „Oznaka“ povezuje red sa
  uređajem i ne treba je menjati.
- **Spiskovi** — nazivi iz kojih se liste pune.

**Uvoz** čita izvezen ili popunjen fajl, kao i stari popis računara (kolone „Ime Prezime / Lokacija“, „ID
Računara“…). Prvo prikazuje pregled; ništa se ne upisuje dok ne potvrdiš:

- **Novo**, **Izmena** (šta je bilo i šta će biti), **Bez izmene** i **Greška**. Red bez kvačice se preskače.
- Žuta upozorenja su redovi koje treba proveriti: nema ID, neuobičajen ID, nije sigurno ko koristi uređaj…
- Prazna ćelija briše taj podatak. Kolona koje nema u fajlu ne menja ništa. Uređaj kog nema u fajlu ostaje.
- Uređaj se prepoznaje po oznaci, pa po ID-u. ID sme da se promeni u izvezenom fajlu.

Kod starog popisa se spojeni podaci razdvajaju sami: „slobodan“ iz imena postaje status, a ime uz njega raniji
korisnik; „Centrala Finansije“ postaje lokacija i odeljenje; crveni redovi postaju Otpisan.
