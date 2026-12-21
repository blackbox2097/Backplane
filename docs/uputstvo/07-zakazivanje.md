# 7. Zakazivanje

Stranica **Operacije → Zakazivanje** objedinjuje sve poslove koji se izvršavaju po rasporedu.
Svaki raspored pripada jednoj kategoriji:

| Kategorija | Šta radi | Potrebna dozvola |
|---|---|---|
| **Skripte** | Pokreće skriptu iz biblioteke na izabranim serverima | Upravljanje skriptama (za „Pokreni odmah“: Pokretanje skripti) |
| **Patching** | Proverava ili primenjuje ažuriranja | Upravljanje serverima |

## Lista i kalendar

- **Lista:** Naziv, Kategorija, Raspored (rečima), Status (Aktivno / Pauzirano), Sledeće i
  Poslednje pokretanje, akcije. Filter po statusu i pretraga su gore desno.
- **Kalendar** (prekidač Lista / Kalendar), prikaz po mesecu ili nedelji:
  - tačkice u boji kategorije označavaju dane sa terminima
  - kada se pokazivač zadrži na danu, vide se termini tog dana
  - prošli termini imaju ishod (uspešno, greška, u toku, otkazano), budući su „zakazano“
  - klik na prošli termin otvara rezultat tog izvršavanja
  - raspored koji se izvršava više od 12 puta dnevno prikazan je kao jedna stavka (npr. ×48), u nedelji iznad satnice

### Kalendar svih tenanata

Stranica **Kalendar** u glavnom meniju prikazuje zakazivanja svih tenanata kojima imaš pristup, bez obzira na
izabrani tenant:
- u mesecu je svaki raspored kockica; kad se pokazivač zadrži na danu, vide se nazivi, vremena i ishodi
- boja označava tenant (menja se u Admin → Tenanti), a ikonica ishod ili, za buduće termine, vrstu (skripta ili patching)
- klik na tenant iznad kalendara prikazuje samo njega; može da se izabere i više njih
- **×N** znači da se raspored tog dana izvršava N puta
- crveni okvir označava preklapanje skripte i patchinga na istom serveru
- klik na dan otvara termine tog dana, a **Otvori zakazivanje** vodi do rasporeda u njegovom tenantu

### Akcije u listi

- **Pokreni odmah** — radi i kada je raspored pauziran
- **Pauziraj / Aktiviraj** — pauziran raspored se ne izvršava, ali ostaje sačuvan
- **Uredi**, **Obriši**
- **Kopiraj** — otvara formu za novo zakazivanje sa svim podešavanjima kopiranog (naziv dobija
  „(kopija)“); ništa se ne čuva dok se ne klikne „Sačuvaj“. Korisno za isto pravilo sa drugim
  rasporedom ili drugim serverima

## Novo zakazivanje

Zakazivanje → **Novo zakazivanje**:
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

## Skripte imaju prednost

Dok se na serveru izvršava skripta, patching tog servera čeka. Ako je za server skripta zakazana u
narednih 30 minuta, primena ažuriranja i restart čekaju da ona prođe.

## Mejlovi

Mejlovi rasporeda idu primaocima sa stranice **Alarmi**, svakom na jeziku izabranom za tog
primaoca, i samo ako su email alarmi tenanta uključeni (glavni prekidač).
