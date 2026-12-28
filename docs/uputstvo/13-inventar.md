# 13. Inventar

**Infrastruktura → Inventar**: oprema firme, ko je koristi i gde se nalazi.
Svaki tenant ima svoj inventar. Pregled ima svako ko vidi tenant, a izmena traži dozvolu **Upravljanje
inventarom**.

## Vrste opreme

Svaka vrsta ima svoj tab, sa brojem uređaja u upotrebi. Otpisana oprema je u posebnom tabu **Otpis**. Tabovi su u dva reda: gore je grupa, a ispod vrste u njoj. **Radna mesta** su
računari i monitori, **Štampa i skeniranje** štampači, skeneri i multifunkcijski, a **Infrastruktura** serveri, mrežni uređaji, NAS i UPS.
**Telefonija** su IP telefoni, mobilni telefoni i brojevi telefona.
Grupa pamti poslednju otvorenu vrstu, a vrste bez uređaja su blede.

Na telefonu su uređaji kartice: dodir otvara detalje i dugmad. Tabovi se prevlače prstom, filteri, uvoz i izvoz su iza dugmeta **Filteri**, a nov
unos je na okruglom dugmetu dole desno. Na tabletu ostaje tabela, sa onoliko kolona koliko staje; dodir na red otvara ostale podatke i dugmad.

| Tab | Oznaka u ID-u | Posebna polja |
|---|---|---|
| **Računari** (laptop, desktop) | `LT`, `DT` | CPU, RAM, disk, OS |
| **Serveri** | `SR` | CPU, RAM, disk, OS |
| **Monitori** | `MN` | dijagonala, rezolucija |
| **Štampači** | `PR` | tehnologija, boja, format, toner |
| **Skeneri** | `SC` | tip skenera (flatbed, brzi document scanner…), format |
| **Multifunkcijski** | `MF` | kao štampač |
| **UPS** | `UP` | snaga, tip baterije, datum zamene baterije |
| **NAS** | `NS` | broj ležišta, diskovi |
| **Mrežni uređaji** (switch, router, firewall, access point, ostalo) | `SW`, `RT`, `FW`, `AP`, `NT` | nema, samo zajednička |
| **IP telefoni** | `IP` | lokal |
| **Mobilni telefoni** | `MO` | IMEI |
| **Brojevi telefona** | `BR` | broj, operater, broj SIM kartice, tarifa, ugovor do |

Broj telefona se zadužuje kao i uređaj: ima istoriju i može na revers, zajedno sa telefonom. Broj je obavezan; kad se telefon zameni, broj ostaje
na istoj osobi. „Ugovor do“ je samo podatak i ne šalje upozorenja.

Za rezoluciju, tehnologiju, boju, format i tip skenera nude se uobičajene vrednosti, ali može da se upiše bilo šta.
Ako je uređaj unet u pogrešan tab, promeni mu **Vrstu** u formi. Polja koja nova vrsta nema se brišu, a postojeći ID
ostaje.

## Lista

- Kolone: ID, Zadužen, Status, Lokacija (ispod nje odeljenje), Model i posebna polja te vrste.
- Filteri (važe za sve tabove): status, lokacija, kod računara i mrežnih uređaja i vrsta, i pretraga po svim podacima (može više
  reči, npr. `vostro finansije`).
  Ako je traženi uređaj u otpisu, iznad liste piše **Nađeno u otpisu**, sa vezom ka njemu.
- **Klik na red** otvara serijski broj, datum unosa, napomenu i **istoriju zaduženja**: ko je imao uređaj, od
  kada do kada. Istorija se čuva trajno. „Nepoznato“ znači da je podatak došao iz uvoza bez datuma.

## Statusi

| Status | Značenje |
|---|---|
| **Zadužen** | ima korisnika: osobu ili mesto (vaga, portir, laboratorija…) |
| **Slobodan** | nema korisnika |
| **Na servisu** | može i sa korisnikom i bez njega |
| **Za otpis** | razdužen, čeka potvrdu otpisa; u tabu Otpis |
| **Otpisan** | otpis je potvrđen; u tabu Otpis |

Kad uređaj postane slobodan, zaduženje se zatvara i ostaje u istoriji. „Za otpis“ i „Otpisan“ se ne biraju u formi.

## Otpis

Otpis ide u dva koraka, a otpisana oprema nije u listama po vrsti, nego u tabu **Otpis**, sve vrste zajedno.

1. **Za otpis** — dugme u otvorenom redu uređaja (klik na red). Uređaj prvo mora da se razduži; dok ima korisnika, dugme je ugašeno.
   Može da se upiše i razlog. Ishod „Za otpis“ može da se izabere i pri izdavanju razduženja.
2. **Otpiši** — u podtabu **Za otpis**, u otvorenom redu, ili iznad liste za sve označene uređaje. Upisuje se datum otpisa. Mesta licenci na tom uređaju se
   oslobađaju.

**Vrati u slobodne** vraća uređaj iz podtaba Za otpis među opremu u upotrebi. Pogrešno otpisan uređaj se dugmetom **Vrati u „Za otpis“** vraća
korak nazad; licence se tada dodeljuju ponovo ručno.

Razlog može da se upiše ili ispravi i naknadno, u izmeni uređaja (olovka), i kad je već otpisan.

Uređaj u otpisu ne može da se zaduži ni da se prenese u drugu firmu, a istorija zaduženja ostaje. Uređaji otpisani pre ove verzije su u podtabu
**Otpisani**, bez datuma.

## Dodavanje i izmena

Nov uređaj se unosi u **dva koraka**, a isto važi za licencu i za ulaz rezervnih delova:

1. **Podaci** — **Dalje** odmah proverava sve, npr. da li je ID zauzet. Ništa se još ne upisuje.
2. **Nabavka** — mora da se izabere jedno: **Postojeća nabavka**, **Nova nabavka** (sa računom u PDF-u) ili **Bez računa**.

**Sačuvaj i dodaj sledeći** ostavlja formu otvorenu sa istim podacima i istom nabavkom, a nudi nov ID i prazan serijski broj,
za više istih uređaja sa jednog računa. Kod izmene postojećeg uređaja i kod uvoza iz Excela ovih koraka nema.

- **ID** se predlaže sam: datum unosa, oznaka vrste i sledeći broj tog dana, npr. `261216LT-001`.
  Može da se upiše i drugi, ali mora biti jedinstven u tenantu. Svaka firma može da ima svoje oznake: dugme
  Spiskovi, pa **Oznake u ID-u** (do 6 slova). Promena važi za nove ID-jeve.
- Osoba, mesto, lokacija i odeljenje biraju se iz spiska ili se upisuju; nov naziv se sam dodaje u spisak.
- **Kopiraj** otvara nov uređaj sa istom konfiguracijom, bez korisnika i serijskog broja.
- **Obriši** je za pogrešan unos. Uređaj koji više nije u upotrebi ide u Otpis.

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

- **Novi revers:** izaberi osobu ili mesto, datum i jedan ili više uređaja. Na istom reversu mogu biti različite vrste opreme. Nude se uređaji bez korisnika i oni koji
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

## Rezervni delovi

Tab **Rezervni delovi** vodi delove po količini: naziv, kategorija, proizvođač i njegova oznaka, mesto i stanje.

- Strelice u redu upisuju **Ulaz** i **Izlaz**. Kod izlaza može da se izabere uređaj u koji je deo ugrađen; tada se deo
  vidi i u otvorenom redu tog uređaja, pod „Ugrađeni delovi“.
- **Popis** (u istoj formi, polje Promena) upisuje prebrojano stanje kad se ne slaže sa evidencijom.
- Klik na red pokazuje sve promene stanja: datum, količinu, uređaj, napomenu i ko je upisao. Promena se ne briše;
  greška se ispravlja suprotnom promenom ili popisom.
- **Minimum** je neobavezan. Kad je upisan, količina manja od njega je obeležena žuto, a dugme „Ispod minimuma“ izdvaja
  te delove. Prazan minimum znači da nema upozorenja. Mejl se ne šalje.
- Deo koji se prati po serijskom broju unesi kao zasebnu stavku sa količinom 1.

- **Filteri:** kategorija, lokacija i pretraga. „Ispod minimuma“ je neaktivno dok nijedan deo nije ispod svog minimuma.

Rezervni delovi ulaze u izvoz i uvoz u Excel, a ne idu na revers.

## Licence

Tab **Licence** je evidencija softvera: naziv, proizvođač, dobavljač, broj mesta, datum kupovine i isteka, ključ i napomena.
Upozorenja na istek nema.

- **Obnavljanje:** za pretplatu izaberi Mesečno ili Godišnje i upiši datum obnavljanja. Sledeći datum se dalje računa sam, pa
  takva licenca nikad ne stoji kao istekla. Kad otkažeš pretplatu, izaberi „Ne obnavlja se sama“ i upiši do kada važi. Prazan
  datum kod licence koja se ne obnavlja znači da je trajna.
- **Dodeli** (ikonica u redu) vezuje licencu za uređaj, osobu ili mesto, ili oboje. Jedna dodela zauzima jedno mesto.
- Kolona „Zauzeto / mesta“ je crvena kad je dodela više nego mesta; dodela se ne sprečava, da evidencija prati stvarno stanje.
- Klik na red pokazuje dodele, i ranije. **X** oslobađa mesto. Licence uređaja vide se i u otvorenom redu tog uređaja.
- Brisanjem uređaja mesto se samo oslobađa. Potvrđen otpis takođe oslobađa mesta. Kod uređaja otpisanih pre ove verzije dodela je ostala i obeležena je, pa je oslobodi ručno.
- **Ključ** je u bazi šifrovan. Vidi ga samo ko ima dozvolu Upravljanje inventarom, klikom na oko, i svaki prikaz se upisuje u
  logove. Brisanjem licence ključ se trajno briše.

Licence mogu da se izvezu u Excel, ali ne i da se uvezu, i ne idu na revers.

## Nabavke

Tab **Nabavke** čuva račune: dobavljač, broj računa, datum, napomena i jedan PDF do 5 MB. Račun se čuva jednom, bez obzira na to
koliko je stavki na njemu.

- Stavka se vezuje za nabavku pri unosu (drugi korak). Za ono što je već uneto, u redu nabavke klikni **Veži stavke**. Nude se
  samo stavke koje još nisu vezane, a pretragom možeš da izabereš sve prikazane odjednom (npr. 20 istih monitora).
- Dugme **Bez nabavke** u tabovima opreme i licenci izdvaja ono što nije vezano ni za jednu nabavku.
- Klik na red pokazuje vezane stavke; **X** odvezuje stavku. Nabavka se vidi i u otvorenom redu uređaja i licence.
- **Papirni račun** se slika telefonom, a aplikacija iseče papir, ispravi ga i napravi PDF. Više strana ide u jedan PDF:
  - na računaru: **Skeniraj telefonom**, pa uperi kameru telefona u QR kod. Prijava na telefonu nije potrebna, a PDF se sam pojavi u formi. Kod važi 10
    minuta i za jedno slanje, a telefon mora da može da otvori adresu aplikacije (ista mreža ili VPN).
  - na telefonu: **Slikaj račun**.
- PDF ili slika (JPG, PNG) mogu i da se prevuku u prozor. Ikonica oka otvara račun pre čuvanja.
- Isti PDF ne može da se sačuva uz dve nabavke, kao ni isti broj računa istog dobavljača u istoj godini.
- Račun otvara samo ko ima dozvolu Upravljanje inventarom, jer su na njemu cene.
- Brisanjem nabavke se briše i račun, a stavke ostaju u inventaru.

Računi su u bazi, pa ulaze u svaki backup. Koliko ukupno zauzimaju piše u vrhu taba.

## Excel

**Izvoz** (dugme **Excel**) nudi dve mogućnosti:

- **Samo ovaj tab** — ono što se trenutno vidi, prema filterima i pretrazi.
- **Ceo inventar** — sve u jednom fajlu, po listovima: oprema, rezervni delovi, licence, nabavke i dokumenti. Filteri ne važe, pa
  ulaze i uređaji u otpisu, na svom listu **Otpis**.

U tabu Licence superadmin (u ITventaru administrator) ima i **Licence sa ključevima**. Potrebno je da potvrdi i upiše lozinku svog
naloga, a izvoz ostaje u logovima. U ostalim izvozima ključeva nema. Dok je inventar prazan, izvoz daje prazne tabele za
popunjavanje. Fajl ima:

- **po jedan list za svaku vrstu** (Računari, Monitori…) — jedan uređaj po redu, sa padajućim listama. Sakrivena poslednja kolona „Oznaka“ povezuje red sa
  uređajem i ne treba je menjati.
- **Rezervni delovi** — jedan deo po redu, sa trenutnim stanjem i istom sakrivenom oznakom.
- **Licence, Nabavke, Dokumenti** — samo za pregled; uvoz ih preskače.
- **Spiskovi** — nazivi iz kojih se liste pune.

**Uvoz** postoji samo u Backplane-u; klijent u ITventaru ima samo izvoz. Čita izvezen ili popunjen fajl (i izvoz iz ranije verzije, sa jednim listom), kao i stari popis računara (kolone „Ime Prezime / Lokacija“, „ID
Računara“…). Prvo prikazuje pregled; ništa se ne upisuje dok ne potvrdiš:

- **Novo**, **Izmena** (šta je bilo i šta će biti), **Bez izmene** i **Greška**. Red bez kvačice se preskače.
- Žuta upozorenja su redovi koje treba proveriti: nema ID, neuobičajen ID, nije sigurno ko koristi uređaj…
- Vrsta se uzima po nazivu lista, pa ne menjaj nazive listova. U listovima Računari i Mrežni uređaji je u koloni „Vrsta“.
- Prazna ćelija briše taj podatak. Kolona koje nema u fajlu ne menja ništa. Uređaj kog nema u fajlu ostaje.
- **Rezervni delovi:** količina novog dela je početno stanje. Ako je kod postojećeg dela drugačija, upisuje se **Popis**, pa se u
  istoriji vidi ko je i kada promenio stanje. Prazna količina ne menja ništa. Za popis magacina izvezi tabelu, upiši prebrojano i
  uvezi je nazad; ako je u međuvremenu bilo ulaza ili izlaza, prvo napravi nov izvoz.
- Uređaj se prepoznaje po oznaci, pa po ID-u. ID sme da se promeni u izvezenom fajlu.

Kod starog popisa se spojeni podaci razdvajaju sami: „slobodan“ iz imena postaje status, a ime uz njega raniji
korisnik; „Centrala Finansije“ postaje lokacija i odeljenje; crveni redovi postaju Otpisan.
