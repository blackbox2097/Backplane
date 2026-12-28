ITventar čuva spisak opreme firme: šta postoji, kod koga je i gde se nalazi. Iz njega se izdaju reversi i razduženja, a tu su i brojevi telefona, rezervni delovi, licence i računi. Radi u pregledaču, na računaru i telefonu, i ništa se ne instalira.

Slike prikazuju izmišljenu firmu.

## Prijava {#prijava}

Za ulazak su potrebni korisničko ime i lozinka. Dobijenu lozinku treba odmah promeniti: klik na ime korisnika dole levo, pa **Promena lozinke**.

Odjava je automatska posle 2 sata bez rada, a najkasnije 12 sati od prijave. Ako se pri prijavi uključi **Ostani prijavljen**, prijava važi 14 dana. Ta opcija je samo za sopstveni računar ili telefon.

**Prijava u dva koraka** pored lozinke traži i kod sa telefona. Za administratora je obavezna, a ostali mogu da je uključe u istom meniju.

1. QR kod se skenira aplikacijom za kodove: Google Authenticator, Microsoft Authenticator ili Aegis.
2. Upisuje se šestocifreni kod koji aplikacija prikaže.
3. Čuva se 10 rezervnih kodova. Prikazuju se samo tada, a svaki važi jednom, kad telefon nije pri ruci. Ne treba ih držati zajedno sa lozinkom.

![Levo skeniranje QR koda, desno rezervni kodovi](prijava)

Posle pet pogrešnih pokušaja nalog je blokiran 15 minuta.

## Snalaženje na ekranu {#ekran}

Tabovi su u dva reda: gore je grupa, a ispod vrste opreme u njoj. Broj pored naziva pokazuje koliko je uređaja u upotrebi, a vrste bez uređaja su blede.

| Grupa | Šta je u njoj |
|---|---|
| Radna mesta | Računari i monitori |
| Štampa i skeniranje | Štampači, skeneri i multifunkcijski uređaji |
| Infrastruktura | Serveri, mrežni uređaji, NAS i UPS |
| Telefonija | IP telefoni, mobilni telefoni i brojevi telefona |

Rezervni delovi, licence, nabavke, dokumenti i otpis imaju svoje tabove u gornjem redu.

![Glavni ekran: filteri i pretraga gore, ispod grupe i vrste opreme, pa lista uređaja](ekran)

- **Pretraga** traži po svim podacima odjednom: ime, broj nalepnice, model, serijski broj, napomena. Može i više reči, na primer `lenovo finansije`.
- **Filteri** izdvajaju po statusu, vrsti i lokaciji.
- **Klik na red** otvara detalje i istoriju: ko je koristio uređaj i od kada do kada.

![Otvoren red: serijski broj, istorija zaduženja i dugmad za revers, razduženje i otpis](red)

| Status | Značenje |
|---|---|
| Zadužen | Koristi ga osoba, ili stoji na određenom mestu (portirnica, magacin) |
| Slobodan | Nije ni kod koga, može da se izda |
| Na servisu | Trenutno je na popravci |
| Za otpis | Razdužen je i čeka potvrdu otpisa; nalazi se u tabu Otpis |
| Otpisan | Otpis je potvrđen; uređaj je u tabu Otpis |

Posle ažuriranja se jednom otvara prozor **Šta je novo**, sa promenama. Isti prozor se ponovo otvara klikom na ime korisnika dole levo, pa **Šta je novo**.

## Dodavanje uređaja {#dodavanje}

Uređaj se dodaje u dva koraka. Dugme **Dodaj uređaj** otvara formu u koju se unose poznati podaci; ostala polja mogu da ostanu prazna.

**ID** je broj za nalepnicu i predlaže se sam. Na primer, `261218LT-001` znači: unet 18.12.2026, laptop, prvi tog dana. Osobe, lokacije i odeljenja se biraju iz spiska ili samo upišu, pa se dodaju u spisak.

![Prvi korak: podaci o uređaju](dodaj1)

U drugom koraku se bira račun: postojeći, nov ili **Bez računa**. Račun može da se veže i kasnije. Za više istih uređaja služi **Sačuvaj i dodaj sledeći**: podaci ostaju, a menja se samo serijski broj.

![Drugi korak: izbor računa](dodaj2)

Ikonice na kraju reda služe za izmenu, kopiranje i brisanje. Brisanje je samo za pogrešan unos. Uređaj koji se više ne koristi ide u **Otpis**, da mu ostane istorija.

## Revers i razduženje {#revers}

Revers se izdaje kad neko dobija opremu, a razduženje kad je vraća. Dokument sam menja status uređaja i upisuje se u istoriju.

Pre prvog dokumenta treba uneti naziv, adresu i logo firme: tab **Dokumenti**, ikonica zgrade.

1. U tabu **Dokumenti** dugme **Novi revers** otvara formu.
2. Upisuje se korisnik i označava jedan ili više uređaja.
3. **Izdaj dokument** pravi revers, a **Otvori PDF** ga otvara za štampu i potpis.

![Novi revers: korisnik i uređaji](revers)

![Gotov revers u PDF-u](revers-pdf)

**Novo razduženje** radi isto: bira se korisnik, pa uređaji koje vraća. Oba dokumenta mogu da se izdaju i iz liste: klik na red uređaja, pa **Izdaj revers** ili **Razduži**.

Uređaj koji je kod jedne osobe prvo mora da se razduži, pa tek onda da se izda drugoj. U slučaju greške, crvena ikonica u spisku dokumenata poništava dokument i vraća uređaje u prethodno stanje.

## Otpis {#otpis}

Uređaj se otpisuje u dva koraka, da se ništa ne otpiše greškom. Sva otpisana oprema je u tabu **Otpis**, a ne u listama po vrsti.

1. **Za otpis:** klik na red uređaja, pa **Za otpis**. Razlog nije obavezan. Uređaj prvo mora da se razduži. Isto može da se izabere i pri izdavanju razduženja.
2. **Otpiši:** u tabu **Otpis**, pod **Za otpis**, otvara se red ili se označi više uređaja, pa se otpis potvrđuje uz datum. Uređaj prelazi u **Otpisani**, a mesta licenci na njemu se oslobađaju.

![Tab Otpis: uređaji koji čekaju potvrdu, sa razlogom i dugmetom Otpiši](otpis)

Dok otpis nije potvrđen, uređaj se vraća dugmetom **Vrati u slobodne**. Pogrešno otpisan uređaj se prvo vraća dugmetom **Vrati u „Za otpis“**. Razlog može da se upiše ili ispravi i kasnije, u izmeni uređaja.

## Telefoni i brojevi {#telefonija}

U grupi **Telefonija** posebno se vode aparati, a posebno brojevi. Broj telefona se zadužuje kao uređaj: ima svoj ID, status i istoriju. Kad osoba dobije nov aparat, broj ostaje zadužen na nju.

- **IP telefoni:** uz model i serijski broj upisuje se i lokal.
- **Mobilni telefoni:** upisuje se i IMEI.
- **Brojevi telefona:** obavezan je samo broj. Mogu da se dodaju operater, broj SIM kartice, tarifa i datum do kog traje ugovor.

Telefon i broj mogu da se izdaju na istom reversu. ITventar ne šalje upozorenje pred istek ugovora.

![Brojevi telefona: otvoren red sa SIM karticom i istorijom](brojevi)

## Rezervni delovi {#delovi}

Delovi se vode po količini. Strelica nadole upisuje ulaz, a strelica nagore izlaz. Kod izlaza može da se izabere uređaj u koji je deo ugrađen. Ako je upisan minimum, količina ispod njega obeležena je žuto.

![Rezervni delovi; količina ispod minimuma je žuta](delovi)

## Licence {#licence}

Za svaku licencu se vidi koliko je mesta zauzeto i kada ističe ili se obnavlja. Prva ikonica u redu dodeljuje licencu osobi ili uređaju. Ključ je sakriven: prikazuje se klikom na oko, samo korisnicima koji smeju da menjaju inventar, i svaki prikaz ostaje u dnevniku. ITventar ne šalje upozorenja pred istek.

![Licence i broj zauzetih mesta](licence)

## Nabavke i računi {#nabavke}

Račun se čuva jednom, kao PDF do 5 MB, a na njega se vezuje sve što je njime kupljeno. Klik na red pokazuje stavke. Već uneta oprema se vezuje ikonicom lanca u redu nabavke.

![Nabavka sa računom i stavkama](nabavka)

Za papirni račun nije potreban skener, dovoljna je slika telefonom:

1. Na računaru, u nabavci, dugme **Skeniraj telefonom** prikazuje QR kod.
2. Kamera telefona se uperi u kod i otvori se link. Prijava na telefonu nije potrebna.
3. Račun se slika na tamnijoj podlozi, da se vide sva četiri ugla. Po potrebi se tačke prevuku na uglove papira, pa **Dalje**. Može da se doda još strana.
4. Posle **Pošalji** račun se kao PDF sam pojavi u nabavci na računaru, gde nabavku treba sačuvati.

![Levo QR kod na računaru, desno slikanje na telefonu](skeniranje)

Kod važi 10 minuta i za jedno slanje. Kad je ITventar otvoren na telefonu, u nabavci je dugme **Slikaj račun**. PDF ili slika sa računara mogu i da se prevuku u prozor.

## Excel {#excel}

Dugme **Excel** izvozi otvoreni tab ili ceo inventar. Otpisana oprema je na posebnom listu. Izvezeni fajl je kopija: izmene u njemu ne menjaju inventar.

![Dugme Excel i izbor šta se izvozi](excel)

Postojeći spisak opreme u Excelu uvozi IT podrška; dovoljno je poslati joj fajl.

## Na telefonu {#telefon}

Adresa i prijava su iste kao na računaru. Umesto tabele su kartice: na vrhu je ID sa nalepnice, a ispod model, osoba i lokacija.

- **Detalji:** dodir na karticu otvara podatke, istoriju i dugmad za revers, razduženje, izmenu i brisanje.
- **Filteri:** dugme pored pretrage. Tu su i spiskovi, izvoz u Excel i prenos u drugu firmu.
- **Tabovi:** prevlače se prstom, ili dodirom na strelicu na kraju reda.
- **Dodavanje:** okruglo dugme sa znakom plus, dole desno. U tabu **Dokumenti** umesto njega stoje dugmad za revers i razduženje.
- **Meni:** tri crte gore levo. Tu je i ovo uputstvo.

![Na telefonu: lista kartica, otvorena kartica i prozor Filteri](mobilni)

**Na tabletu** ostaje tabela, sa onoliko kolona koliko staje na ekran. Dodir na red otvara ostale podatke i dugmad. Dugme **Filteri** je kao na telefonu, a dodavanje je pored njega.

## Više firmi {#firme}

Kad se vodi više firmi, svaka ima svoj inventar, spiskove i dokumente. Firma se bira u vrhu ekrana. **Sve firme** prikazuje uređaje svih firmi u jednoj listi, a klik otvara uređaj u njegovoj firmi.

Za prenos služi dugme **Prenesi**: bira se firma i označavaju uređaji. Prenose se uređaji koji su slobodni ili na servisu. U staroj firmi ostaje zapis „Prenet“ sa istorijom i računom. Rezervni delovi i licence se prenose ikonicom sa dve strelice u njihovom redu.

![Prenos uređaja u drugu firmu](prenos)

## Za administratora {#admin}

Deo **Administracija** u meniju, kao i ovo poglavlje, vidi samo administrator.

**Korisnici.** Svaka osoba treba da ima svoj nalog. Za svaku firmu se bira **Pregled**, **Izmena** ili **Bez pristupa**. Administrator vidi i menja sve. Prekidač **Dva koraka obavezna za sve** traži kod sa telefona od svih korisnika. Kad neko izgubi telefon i rezervne kodove, prvo treba proveriti da zahtev zaista dolazi od te osobe, pa drugi korak poništiti ikonicom štita u njenom redu.

![Nov korisnik i pristup po firmama](korisnik)

**Firme.** Dodaje se nova firma ili isključuje stara. Isključena se ne vidi u inventaru, a podaci ostaju.

**Dnevnik** pokazuje ko je šta menjao u poslednjih godinu dana. Izmene sa oznakom „(Backplane)“ ili „(Server Manager)“ uradila je IT podrška.

## Česta pitanja {#pitanja}

**Zaboravljena lozinka.** Novu pravi administrator firme, na strani Korisnici. Ako je lozinku zaboravio administrator, novu pravi IT podrška.

**Telefon nije pri ruci.** Na ekranu za kod postoji **Nemam telefon, imam rezervni kod**; tu se upisuje jedan od sačuvanih kodova.

**Kod sa telefona se ne prihvata.** Najčešći uzrok je vreme na telefonu. Kad se uključi automatsko podešavanje vremena, sledeći kod treba da prođe.

**Isto ime je upisano na dva načina.** Spajanje je u spiskovima (ikonica pored pretrage, a na telefonu dugme Filteri). Svi uređaji i istorija prelaze na jedno ime.

**Nema dugmeta za dodavanje ili izmenu.** Nalog ima samo pravo pregleda. Izmenu dodeljuje administrator.

**Uređaj je nestao iz liste.** Najčešće je u tabu **Otpis** ili je prenet u drugu firmu. Pretraga nalazi i otpisane: iznad liste tada piše **Nađeno u otpisu**. Preneti uređaji se vide kad se u filteru statusa izabere **Prenet**.
