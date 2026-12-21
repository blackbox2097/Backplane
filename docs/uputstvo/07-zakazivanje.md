# 7. Zakazivanje

Stranica **Operacije → Zakazivanje** objedinjuje sve poslove koji se izvršavaju po rasporedu.
Svaki raspored pripada jednoj kategoriji:

| Kategorija | Šta radi | Potrebna dozvola |
|---|---|---|
| **Skripte** | Pokreće skriptu iz biblioteke na izabranim serverima | Upravljanje skriptama (za „Pokreni odmah“: Pokretanje skripti) |
| **Patching** | Proverava ili primenjuje ažuriranja | Upravljanje serverima |

## Lista

Kolone su Naziv, Kategorija, Raspored (rečima), Status (Aktivno / Pauzirano), Sledeće i Poslednje pokretanje, i akcije.
Filter po statusu i pretraga su gore desno, a dugme **Kalendar** otvara kalendar izabranog tenanta.

### Akcije u listi

- **Pokreni odmah** — radi i kada je raspored pauziran
- **Pauziraj / Aktiviraj** — pauziran raspored se ne izvršava, ali ostaje sačuvan
- **Uredi**, **Obriši**
- **Kopiraj** — otvara formu za novo zakazivanje sa svim podešavanjima kopiranog (naziv dobija
  „(kopija)“); ništa se ne čuva dok se ne klikne „Sačuvaj“. Korisno za isto pravilo sa drugim
  rasporedom ili drugim serverima

## Kalendar

Stranica **Kalendar** u glavnom meniju prikazuje zakazivanja svih tenanata kojima imaš pristup, po mesecu ili nedelji:

![Kalendar po mesecu](slike/kalendar.png)

- u mesecu je svaki raspored kockica; kad se pokazivač zadrži na danu, vide se nazivi, vremena i ishodi
- boja označava tenant (menja se u Admin → Tenanti), a ikonica ishod ili, za buduće termine, vrstu (skripta ili patching)
- klik na tenant iznad kalendara prikazuje samo njega; može da se izabere i više njih
- **×N** znači da se raspored tog dana izvršava N puta; ako ih je više od 12, u nedelji stoji kao jedna stavka iznad satnice
- crveni okvir označava koliziju na istom serveru (vidi „Kolizije“)
- klik na dan otvara termine tog dana. Odatle se raspored menja (**Uredi raspored**) ili pokreće odmah, a kod prošlih termina
  se vidi rezultat
- dugme **Novo** gore desno nudi **Zadatak** ili **Zakazivanje**; isto stoji i u panelu dana, gde je taj datum već popunjen

### Zadaci

Zadatak je plan za ljude, npr. radovi kod klijenta ili zamena diska. Aplikacija ga ne izvršava, samo ga prikazuje.

![Zadatak u panelu dana](slike/kalendar-dan.png)

![Forma zadatka](slike/zadatak.png)

- **Tenant:** zadatak sa tenantom vide svi koji imaju pristup tom tenantu. Zadatak **Samo za mene** ne vidi niko drugi, ni superadmin, i ne
  upisuje se u Logove; u kalendaru je siv.
- **Vreme:** od–do (i preko ponoći) ili **Ceo dan**, jedan ili više dana zaredom. U nedelji su zadaci za ceo dan iznad satnice.
- **Ponavljanje:** dnevno, nedeljno, mesečno ili godišnje, na svakih N, sa krajnjim datumom ili bez njega. Ako mesec nema taj dan (npr.
  31), računa se poslednji dan meseca.
- **Završeno** može da označi svako ko vidi zadatak, i piše ko je to uradio. Nezavršen zadatak kome je prošlo vreme dobija crveni
  uzvičnik.
- **Uredi** i **Obriši** ima onaj ko je zadatak napravio i superadmin. Kod zadatka koji se ponavlja biraš **Samo ovaj termin** ili **Sve
  termine**. „Samo ovaj termin“ ga izdvaja u poseban zadatak. „Sve termine“ menja i prošle, a promena datuma pomera ceo niz.
- **Podsetnik:** jedan ili više, od početka zadatka do nedelju ranije. Za zadatak za ceo dan stiže u 08:00. Dobija ga autor, a uz
  zadatak sa tenantom mogu da se dodaju i drugi korisnici koji vide taj tenant. Stiže mejlom i u **zvonce** gore levo (na telefonu
  gore desno), gde klik otvara taj dan u kalendaru.
  - Adresa se upisuje u korisničkom meniju → **Moj mejl**; bez nje podsetnik stiže samo u zvonce. Za mejl mora biti podešen SMTP.
  - Za završen termin podsetnik se ne šalje. Ako aplikacija nije radila, zakasneli podsetnik stiže najkasnije sat posle početka.

  ![Podsetnici u zvoncetu](slike/podsetnici.png)

- Ako se zadatak sa vremenom poklopi sa zakazanom skriptom ili instaliranjem kod istog tenanta, stoji žuta napomena, i u njegovoj formi i u
  formi za zakazivanje.

## Novo zakazivanje

Zakazivanje ili Kalendar → **Novo zakazivanje**:
- **Kategorija** i **Naziv** — naziv mora biti jedinstven u tenantu.
- **Raspored** (vidi dole).
- Polja kategorije (vidi „Skripte“ i „Patching“).
- **Aktivno** — raspored odmah počinje da se izvršava.
- **Email obaveštenja** za ovaj raspored.

### Raspored

Raspored se bira bez pisanja cron izraza:

| Način | Primer |
|---|---|
| **Jednom** | 15.12. u 22:00 — posle pokretanja raspored se sam pauzira |
| **Dnevno** | svaki dan, radnim danima ili vikendom, u 02:00 |
| **Nedeljno** | ponedeljkom i četvrtkom u 23:30 |
| **Mesečno** | 1. u mesecu, ili npr. „druga sreda“, „poslednja subota“ (meseci bez tog dana se preskaču) |
| **Na svakih…** | na svakih 15 minuta ili na svaka 2 sata |
| **Napredno (cron)** | standardni cron izraz, npr. `0 2 * * 6` (u cronu je 0 nedelja) |

Ispod izbora je rečenica sa opisom rasporeda i sledeća tri pokretanja, da odmah može da se proveri
da li je raspored dobar.

Propušten termin (npr. aplikacija nije radila u to vreme) se ne nadoknađuje naknadno.

## Skripte

- **Skripta** iz biblioteke i **serveri** na kojima se izvršava.
- Skripta se izvršava isto kao ručno pokrenuta (vidi poglavlje „Skripte i izvršavanje“), uključujući
  maksimalno vreme izvršavanja.
- Mejl: **Pošalji alarm ako izvršavanje ne uspe** i/ili **Uvek pošalji izveštaj**.

## Patching

- **Šta radi:**
  - **Samo provera** — ništa ne menja, samo beleži dostupna ažuriranja
  - **Primeni bezbednosna ažuriranja**
  - **Primeni sva ažuriranja**
- **Obuhvat:**
  - **Svi serveri tenanta** — svi, i oni koji se kasnije dodaju
  - **Izabrani serveri** — samo serveri štiklirani u listi. Izabrani serveri su na vrhu liste, numerisani, a **redosled se menja prevlačenjem
    mišem**: to je red čekanja — prvih N (Paralelno servera) kreće odmah, sledeći čim se oslobodi
    mesto. Za strogo jedan po jedan (npr. prvo DC1, pa tek posle njegovog restarta DC2) postavi
    Paralelno servera = 1.
- **Trajanje** — najduže vreme za koje raspored sme da radi (prozor održavanja).
- **Paralelno servera** — koliko servera se ažurira istovremeno (podrazumevano 2; kod izabranih
  servera dostupno kada su izabrana bar dva).
- **Restartuj server ako je potrebno** — samo u okviru trajanja.
- Mejl: **Pošalji alarm ako nešto ne uspe ili bude preskočeno** i/ili **Uvek pošalji izveštaj**.
  Posle svakog izvršavanja ide jedan zbirni mejl za sve servere.

### Pravila

- Svaki raspored radi nad serverima koji u njemu pišu i ne utiče na ostale. Ako više rasporeda obuhvata isti
  server, svi se izvršavaju, jedan za drugim, redom kojim su zakazani. Izvršavanje koje je čekalo duže od svog
  trajanja se preskače.
- Kada se server obriše, uklanja se iz svih rasporeda; raspored kome je to bio jedini server briše se zajedno
  sa njim.
- Server se izuzima iz svih rasporeda patchinga prekidačem **Bez automatskog patchinga** (Patching → server →
  Zakazano).
- Nova primena ne počinje ako do kraja trajanja ostaje manje od 30 minuta, a restart se ne radi
  posle isteka trajanja.
- Na serverima gde primenu odobrava superadmin, raspored koji nije sačuvao superadmin samo
  proverava ažuriranja.
- Rezultati su u **Patching → Izvršavanja** i u kalendaru.

## Kolizije

Kad se dva posla poklope na istom serveru, kalendar ih označi crvenim okvirom, a forma za zakazivanje žutim upozorenjem još dok
biraš vreme. To je samo upozorenje, raspored može da se sačuva.

| Kolizija | Šta se dešava u radu |
|---|---|
| Dve skripte | rade istovremeno |
| Skripta i patching koji instalira | ko krene prvi radi, drugi čeka |
| Dva patchinga | rade jedan za drugim; u kalendaru je to samo žuta napomena u panelu dana, bez crvenog okvira |
| Skripta koja se pokreće veoma često (na 30 min ili češće) i patching | patching nikad ne stigne da instalira; pomeri ili proredi skriptu |

- „Samo provera“ ništa ne menja, pa njeno poklapanje sa skriptom nije kolizija.
- Trajanje se procenjuje iz poslednjih 10 izvršavanja. Dok ih nema, računa se 10 minuta za skriptu i proveru, a 60 za instaliranje.

### Ko koga čeka

- **Patching čeka skriptu:** dok se na serveru izvršava skripta, patching tog servera čeka. Ako je za server skripta zakazana u
  narednih 30 minuta, primena ažuriranja i restart čekaju da ona prođe.
- **Skripta čeka patching:** ako je u vreme zakazane skripte na nekom od njenih servera u toku instaliranje ili restart posle
  njega, skripta čeka najviše 30 minuta. Ako ni tada nije gotovo, pokreće se samo na slobodnim serverima, a za ostale stiže mejl
  (po podešavanju rasporeda). **Pokreni odmah** ne čeka.

## Mejlovi

Mejlovi rasporeda idu primaocima sa stranice **Alarmi**, svakom na jeziku izabranom za tog
primaoca, i samo ako su email alarmi tenanta uključeni (glavni prekidač).
