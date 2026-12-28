# Promene — ITventar

## [0.21.0]

- **Prikaz na tabletu:** veća dugmad i polja, uspravno i položeno. Filteri i ređe radnje su iza dugmeta **Filteri**. Kolone koje ne staju prelaze u otvoren red, zajedno sa dugmadima za izmenu i brisanje.
- U svakom dijalogu Enter prihvata, a Esc otkazuje. Esc i klik pored zatvaraju meni. U polju sa više redova Enter je nov red, a prihvata Ctrl+Enter.

## [0.20.3]

- Bezbednosne ispravke: nove verzije biblioteka na kojima aplikacija radi, i druga biblioteka za token prijave. Postojeće prijave ostaju.
- Duga lista u formi ima pretragu na vrhu.

## [0.20.2]

- Poruke, objašnjenja i greške su napisani neutralno, bez ličnog obraćanja.
- Pri promeni taba stara lista kratko izbledi, pa se pojavi nova.

## [0.20.1]

- Promena taba bez zastoja: prvo se pomeri marker, pa se odmah zatim menja lista. Velike liste se crtaju brže.
- Uputstvo i „Šta je novo“ su napisani neutralno, bez ličnog obraćanja.

## [0.20.0]

- **Uputstvo u aplikaciji:** stavka **Uputstvo** dole u meniju, iznad imena korisnika. Na srpskom i engleskom, sa slikama, uvek za verziju koju klijent ima.
- Posle prve prijave prozor predlaže da se pogleda uputstvo i pokazuje gde se nalazi.

## [0.19.3]

- Skeniranje telefonom: posle slanja se strana na telefonu sama zatvara, ako to pregledač dozvoljava.

## [0.19.2]

- Slikanje računa: ivice papira se pouzdanije prepoznaju, i na svetlijem stolu, sa senkom preko papira i kad prst drži ivicu.

## [0.19.1]

- Dodat račun u formi nabavke je pregledniji: naziv, veličina i ikonice su u jednom redu, a dugmad ispod.

## [0.19.0]

- **Slikanje računa:** u nabavci se račun slika telefonom, a aplikacija iseče papir, ispravi ga i napravi PDF (više strana u jednom fajlu).
- **Skeniraj telefonom:** na računaru se prikaže QR kod; telefon ga skenira, bez prijave slika račun, a PDF se sam pojavi u formi. Kod važi 10 minuta i za jedno slanje.
- PDF ili slika mogu i da se prevuku u prozor. Račun može da se pogleda pre čuvanja.

## [0.18.0]

- **Trajanje prijave:** bez uključenog **Ostani prijavljen** korisnik se odjavljuje posle 2 sata bez rada, a najkasnije 12 sati od prijave. Sa njim prijava
  važi 14 dana od prijave i ne produžava se. Posle ove nadogradnje svi se jednom prijavljuju ponovo.
- Više otvorenih kartica više ne može da odjavi jedna drugu, a odjava u jednoj važi za sve.

## [0.17.0]

- **Šta je novo:** posle nove verzije prozor pokazuje šta je promenjeno i kako se koristi, najviše četiri verzije unazad. Otvara se jednom po
  korisniku, a ponovo iz menija naloga ili klikom na broj verzije. Nov korisnik ga pri prvoj prijavi ne dobija.

## [0.16.3]

- Uvoz iz Excela se radi samo iz Backplane-a, pa klijent više nema dugme **Uvezi**. Izvoz ostaje, a dugme sada ima natpis **Excel**.

## [0.16.2]

- Razlog otpisa može da se upiše ili ispravi i naknadno, u izmeni uređaja.

## [0.16.1]

- Nazivi kolona ostaju na vrhu liste dok se redovi skroluju.
- Dugmad za otpis su u otvorenom redu i iznad liste, sa tekstom; ikonice u redu su uklonjene.

## [0.16.0]

- **Otpis u dva koraka:** nov tab **Otpis** sa podtabovima **Za otpis** i **Otpisani**. Razdužen uređaj se prvo stavlja za otpis (dugmetom ili pri
  razduženju), a zatim se otpis potvrđuje, za jedan ili više uređaja, uz datum i razlog. Otpisana oprema više nije u listama po vrsti.
- Potvrđen otpis oslobađa mesta licenci. Pogrešan otpis može da se vrati.
- U Excelu je otpisana oprema na posebnom listu.

## [0.15.3]

- Usklađeno sa Backplane-om; u radu kod klijenta nema promena.

## [0.15.2]

- Server Manager se sada zove **Backplane**; novo ime je i u dnevniku i spisku pristupa. Ostalo radi isto.

## [0.15.1]

- Marker klizi i u izboru jezika i u prozoru sa spiskovima, kao u tabovima.

## [0.15.0]

- Datum je svuda `21.12.2026`, a vreme `14:05` (24 sata), bez obzira na jezik aplikacije i pregledača. Polja za datum imaju svoj prozorčić
  za izbor, a može i da se kuca.

## [0.14.2]

- Usklađeno sa Server Managerom; u radu kod klijenta nema promena.

## [0.14.1]

- Kartice na telefonu: istaknut je ID uređaja, a proizvođač i model su ispod.

## [0.14.0]

- Nova grupa **Telefonija**: IP telefoni (lokal), mobilni telefoni (IMEI) i brojevi telefona (operater, broj SIM kartice, tarifa, ugovor do).
  Broj se zadužuje kao i uređaj, sa istorijom i reversom.
- Tabovi na telefonu: ka strani na kojoj ima još stavki tabovi blede i pojavljuje se strelica.

## [0.13.0]

- Inventar na telefonu: kartice umesto široke tabele, tabovi u jednom redu koji se prevlači, filteri i ređe radnje iza jednog dugmeta, okruglo
  dugme za dodavanje i krupnija dugmad i polja. Na računaru je sve isto.

## [0.12.0]

- Inventar: tabovi su grupisani (Radna mesta, Štampa i skeniranje, Infrastruktura), a vrste opreme su u drugom redu. Grupa pamti poslednju
  otvorenu vrstu, a prazne vrste su blede.
- Lista izranja pri svakoj promeni taba, a marker klizi sa stavke na stavku, u tabovima i u meniju.

## [0.11.0]

- Nema više strane Backup ni noćnog backup-a u aplikaciji: backup i vraćanje rade se iz Server Managera. Raniji fajlovi aplikacije brišu se
  sami kad napune 14 dana.
- Docker: 14 noćnih kopija na serveru sada stvarno pokriva 14 dana. Ranije je svako povlačenje iz Server Managera ostavljalo još jednu.
- Meni za izvoz u Excel na užem prozoru više ne prelazi preko bočne trake.

## [0.10.0]

- Više firmi: prikaz „Sve firme“ i prenos slobodnih uređaja, rezervnih delova i licenci iz firme u firmu. U staroj ostaje zapis sa istorijom.
- Docker: `itventar-ctl delete` trajno briše klijenta. **Poslednja ručna instalacija**: od ove verzije i izmene u `docker/` stižu iz Server Managera.

## [0.9.1]

- Docker: backup klijenta može da povuče i vrati Server Manager (`itventar-ctl export` i `restore <ime> -`). **Menja se i skripta na serveru, pa
  se ova verzija instalira ručno** (`docker/install.sh`).
- Backup iz novije verzije se odbija umesto da se vrati u stariju aplikaciju.

## [0.9.0]

- Prima ceo postojeći inventar iz Server Managera pri povezivanju, sa istorijom, dokumentima, ključevima licenci i računima.

## [0.8.0]

- Prijava u dva koraka: uz lozinku i kod iz aplikacije na telefonu, sa 10 rezervnih kodova. Administratoru je obavezna i podešava je
  pri prvoj sledećoj prijavi; ostali je uključuju sami, ili je administrator propiše svima.
- Pogrešni pokušaji: posle 5 sa jedne adrese nalog je sa te adrese blokiran 15 minuta, a posle 20 cela adresa.
- Izgubljen telefon: administrator poništava drugi korak na strani Korisnici. Nova lozinka sa servera poništava ga i administratoru.
- Posle pogrešne lozinke Enter ponovo šalje prijavu; ranije je samo zatvarao poruku o grešci.

## [0.7.0]

- Sledeće verzije stižu iz Server Managera, bez ručnog kopiranja paketa na ITventar server.
- Mrežni uređaji: nov tab za switch, router, firewall, access point i ostalu mrežnu opremu.
- Excel: izvoz otvorenog taba ili celog inventara u jednom fajlu i uvoz rezervnih delova. Licence sa ključevima izvozi samo
  administrator, uz lozinku.
- Rezervni delovi: filter po kategoriji.
- Forme: dugmad su stalno vidljiva u dnu prozora, a pri promeni sadržaja gornja ivica stoji i visina se menja animirano.

## [0.6.0]

- Veza sa Server Managerom: klijenti se prave i održavaju iz njega, a inventar povezanog klijenta uređuje se na oba mesta.
  Izmene odande u dnevniku imaju oznaku „(Server Manager)“.

## [0.5.0]

- Docker varijanta za više klijenata na jednom serveru (`docker/`): po firmi poseban kontejner, baza i zatvorena mreža,
  interni proxy na jednom portu i skripta `itventar-ctl` za klijente, backup, vraćanje, nadogradnju i arhivu.

## [0.4.0]

- Nabavke: račun u PDF-u (do 5 MB) se čuva jednom, a na njega se vezuju uređaji, licence i rezervni delovi.
  Nov unos ide u dva koraka: podaci, pa nabavka.

## [0.3.0]

- Licence za softver: broj mesta, dobavljač, datumi, automatsko obnavljanje, dodela uređaju ili osobi i šifrovan ključ. Nadogradnja sama dodaje
  `ENCRYPTION_KEY` u `/etc/itventar/itventar.env`; sačuvaj ga, jer nije deo backup-a.

## [0.2.0]

- Rezervni delovi po količini: ulaz, izlaz (sa uređajem u koji je deo ugrađen), popis i neobavezan minimum za upozorenje.
- Pored računara: serveri, monitori, štampači, skeneri, multifunkcijski štampači, UPS i NAS, svaka vrsta u svom tabu i sa svojim
  poljima. U Excelu svaka vrsta ima svoj list; stariji izvoz i dalje može da se uveze.
- Svaka firma može da ima svoje oznake vrsta u ID-u (Spiskovi → Oznake u ID-u).

## [0.1.1]

- Instalacija na svežoj mašini više ne staje na završnoj proveri, a prekinuta instalacija može da se nastavi.

## [0.1.0] — probna verzija

- Inventar, revers i razduženje, uvoz i izvoz Excela — isto kao u Server Manageru.
- Prijava, administrator i korisnici sa pravom pregleda ili izmene po firmi; više firmi u jednoj instalaciji.
- Dnevnik radnji, noćni i ručni backup, vraćanje backup-a, srpski i engleski.
- Instalacija i nadogradnja jednom skriptom na Ubuntu 24.04.
