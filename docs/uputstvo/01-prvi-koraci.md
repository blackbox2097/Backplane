# 1. Prvi koraci

## Prijava

Aplikacija se otvara u browseru na adresi servera na kome je instalirana (npr.
`http://192.168.1.10`). Prijava ide korisničkim imenom i lozinkom.

- Posle **5 neuspešnih pokušaja u 15 minuta** prijava za to korisničko ime je blokirana 15 minuta, ali samo sa te adrese. Posle 20 neuspešnih pokušaja
  blokirana je cela adresa.
- Odjavljuješ se posle **2 sata bez rada** (miš, tastatura), a najkasnije **12 sati** od prijave, i kad je otvoren terminal.
- Uz **Ostani prijavljen** prijava važi **30 dana** i nema odjave zbog neaktivnosti. Koristi ga samo na svom računaru, ili na ekranu na kom stalno stoji Dashboard.
- Lozinka se menja u korisničkom meniju (gore desno) → „Promeni lozinku“.
- Posle instalacije postoji samo nalog `superadmin` sa lozinkom `ChangeMe123!`. Lozinku treba
  promeniti odmah.

## Jezik

Interfejs je na **engleskom** (podrazumevano) i **srpskom**. Jezik se bira u korisničkom meniju
(EN / SR) ili na stranici za prijavu. Pamti se po korisniku, pa važi na svakom računaru. Superadmin
može da podesi i jezik operatera (Admin → Operateri).

- Datum je svuda `21.12.2026`, a vreme `14:05` (24 sata), bez obzira na jezik aplikacije i pregledača. Po
  jeziku se menjaju samo nazivi dana i meseci.
- Datum i vreme se kucaju (može i `2112` ili `930`) ili biraju iz prozorčića. Strelice gore i dole menjaju dan,
  odnosno sat ili minut.
- Poruke o greškama, razlozi upozorenja (npr. „CPU 95% (prag 90%)“) i dijagnoze patchinga
  prikazuju se na jeziku korisnika, i za starije zapise.
- Mejlovi se šalju na jeziku izabranom za svakog primaoca (poglavlje „Alarmi, mejlovi i logovi“).

## Tenanti

Tenant je jedan klijent ili jedna celina (firma, lokacija). Serveri, mrežni uređaji, UPS-ovi, NAS-ovi,
skripte, rasporedi i primaoci mejlova pripadaju tenantu.

- Aktivni tenant se bira u vrhu stranice. Skoro sve stranice prikazuju podatke samo za izabrani
  tenant; promena tenanta odmah osvežava stranicu.
- Dashboard je izuzetak: prikazuje sve tenante kojima korisnik ima pristup.
- Dok ne postoji nijedan tenant, strane koje ga traže (Serveri, Inventar i ostale) superadminu odmah otvaraju
  formu za prvi, a operateru javljaju da mu nijedan nije dodeljen.
- Tenante pravi superadmin (Admin → Tenanti). Svaki tenant ima boju, koja se vidi kao tačka uz
  naziv.

## Dashboard

Dashboard daje pregled stanja kroz sve dostupne tenante.

- **CPU, RAM i Disk (app)**, gore desno: opterećenje servera na kom radi sama aplikacija. Disk je najpunija
  particija koju aplikacija koristi (sistem, podaci, logovi, backup, baza); prelaz mišem pokazuje svaku i
  koliko je na njoj slobodno. Mrežni diskovi se ne prikazuju.
- **Oprema (semafori):** po jedan red za servere, mrežne uređaje, UPS-ove i NAS-ove, sa brojem uređaja po statusu
  (online, upozorenje, offline). Klik na broj otvara listu tih uređaja; ukupan broj stoji uz naziv
  (klik otvara celu listu, prelaz mišem pokazuje raspodelu po tipu).
- **Servisi:** isti takav red za sajtove i servise (poglavlje 15) i domene (poglavlje 16); vidi se kad je dodat bar jedan.
- **Problemi:** jedna lista svih uređaja koji su trenutno u upozorenju ili offline (serveri, mrežni
  uređaji, UPS, NAS, sajtovi i servisi, domeni), grupisana po tenantu, najozbiljniji prvi, sa razlogom i vremenom od kada traje.
  Dugmad iznad liste prikazuju samo jednu vrstu. Klik na red otvara listu u tom tenantu, tačno na tom
  uređaju: red kratko zasvetli, a mrežni uređaj, UPS i NAS se i razmotaju. Kad problema ima više nego
  što staje, **Prikaži sve** širi karticu nadole.
- **Sakrivanje problema:** dugme X uklanja uređaj sa liste samo za tebe. Uređaj se ponovo pojavljuje
  pri sledećoj promeni statusa.
- **Zakazano:** jedna lista svega što sledi u svim tenantima, po vremenu: skripte, patching i zadaci iz Kalendara.
  Dugmad iznad liste prikazuju samo jednu vrstu. Za skripte i patching stoji i ishod poslednjeg pokretanja, a iznad liste
  broj servera koji čekaju odobrenje ili restart.
  - Zadatak koji nije označen kao završen, a rok mu je prošao, stoji na vrhu, crveno. Kod ponavljanja se računa samo
    poslednji termin. Lične zadatke vidi samo onaj ko ih je napravio.
  - Klik na skriptu ili patching otvara to zakazivanje, a klik na zadatak njegov dan u Kalendaru. Klik na naslov
    otvara Kalendar (kad je izabrana vrsta, listu zakazivanja te vrste).
  - **Prikaži sve** širi karticu nadole, do dna ekrana (vidi se kad ima više nego što staje).
- **Događaji:** poslednji zapisi iz Logova, uvek na dnu ekrana. **Izvuci** podiže tabelu preko cele stranice (nazad:
  **Smanji**, Esc ili klik van nje); klik na red pokazuje detalje. Uz izvršenu skriptu stoji dugme za
  slanje izveštaja mejlom.
- Stanja i brojevi se osvežavaju sami čim se nešto promeni.
- Opterećenje samog Backplane servera (CPU i RAM).

## Statusi

| Status | Značenje |
|---|---|
| **Online** | Uređaj odgovara i sve je u granicama |
| **Upozorenje** | Uređaj odgovara, ali nešto nije u redu: server je preko praga za CPU, RAM ili disk; mrežni uređaj ima greške na portu; UPS je u stanju upozorenja; NAS ima problem sa pool-om, diskom, popunjenošću ili temperaturom. Razlog se vidi uz status |
| **Offline** | Uređaj ne odgovara, ili prijava na njega ne uspeva |
| **Nepoznato** | Uređaj je tek dodat i još nije proveren |

Status se ne menja na prvi znak problema. Promena se potvrđuje tek kada se ponovi u dve uzastopne
provere, da kratak zastoj ne bi pravio lažne alarme. Zato se pad uređaja u aplikaciji vidi sa
kašnjenjem od jednog do dva intervala provere (za servere podrazumevano 30 s).

Svaka potvrđena promena statusa:
- upisuje se u logove
- šalje se mejlom, u zbirnom mejlu tenanta (vidi poglavlje „Alarmi, mejlovi i logovi“)
- može da pokrene pravilo automatizacije

## Rad sa listama

Sve liste imaju isti raspored:

- Naslov i broj stavki su gore levo. Kada je uključen filter, broj glasi „X od Y“.
- Filteri, pretraga i dugme za dodavanje su gore desno.
- Klik na naslov kolone sortira listu; drugi klik obrće redosled.
- Širina kolone se menja prevlačenjem desne ivice njenog naslova; dupli klik na ivicu je sužava
  na najmanju širinu u koju sadržaj staje. Kolona ne može biti uža od najšireg sadržaja. Širine
  se pamte u pregledaču; dugme sa ikonicom kolona (u traci iznad liste ili u zaglavlju poslednje
  kolone) vraća podrazumevane.
- Akcije za svaku stavku su ikonice na kraju reda; opis se vidi kada se pokazivač zadrži na
  ikonici.
- Na tabletu se široka tabela prevlači u stranu, a ikonice akcija stoje uz desnu ivicu.
- Brisanje uvek traži potvrdu.
- Podaci o stanju uređaja osvežavaju se sami, bez ponovnog učitavanja stranice.

## Tastatura

- **Enter** u dijalogu prihvata (isto što i glavno dugme), a **Esc** otkazuje. Važi i za potvrde brisanja.
- U polju sa više redova Enter je nov red, a prihvata **Ctrl+Enter**.
- **Esc** ili klik pored zatvara otvoren meni. Kad je meni u dijalogu, prvi Esc zatvara meni, a drugi dijalog.
