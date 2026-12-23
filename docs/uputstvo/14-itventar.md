# ITventar (inventar za klijente)

**Admin → ITventar** (samo superadmin) pravi i održava ITventar za klijente: svaki klijent ima svoju aplikaciju i svoju bazu na
ITventar serveru, na adresi `klijent.itventar.rs`.

## Povezivanje servera

Potrebno jednom, posle instalacije na ITventar serveru (`itventar/README.md`, deo o Docker-u):

1. Na ITventar serveru pokreni komandu sa stranice (`sudo itventar-ctl authorize …`). Pravi nalog `itventar-sm`, koji preko
   SSH-a može da pokrene samo upravljanje klijentima.
2. Upiši adresu servera, pa **Sačuvaj i proveri**.

Backplane mora da dođe do portova **22** (SSH) i **443** (HTTPS) na ITventar serveru. Ključ servera se pamti pri prvom
povezivanju; ako se kasnije promeni, veza staje. Posle reinstalacije servera otvori podešavanja i izaberi **Zapamti ključ ponovo**.

## Klijenti

- **Nov klijent**: naziv, poddomen i administrator. Ako izabereš tenant, odmah se i povezuje. Lozinka se prikazuje samo jednom, a
  uz nju i podaci za unos u NPM. Poddomen se posle ne menja.
- **Ugasi / Upali**: podaci ostaju.
- **Backup odmah**: kopija klijenta se čuva u Backplane-u. Automatski se pravi i svake noći; vidi [Backup](11-administracija.md#itventar-klijenti).
- **Ažuriraj na …**: pojavljuje se kad je uz novu verziju Backplane-a stigao i noviji ITventar. Jednim klikom se verzija
  šalje na ITventar server, a zatim se svi klijenti nadograđuju, jedan po jedan. Prva greška zaustavlja ostale.
- **Uputstvo**: klijent ga ima u aplikaciji, dole u meniju iznad svog imena, na srpskom i engleskom. Menja se zajedno sa verzijom, pa ne mora da mu
  se šalje kao fajl. Posle prve prijave prozor ga predlaže i pokazuje gde je.
- **Šta je novo**: posle ažuriranja svaki korisnik klijenta pri sledećem otvaranju aplikacije jednom dobija prozor sa novostima i kratkim uputstvom.
  Ponovo ga otvara iz menija svog naloga.
- **Nadogradi**: pojavljuje se kad je na serveru instalirana novija verzija. Prvo se pravi backup, a ako ne uspe, vraća se
  prethodna verzija. **Nadogradi sve** ide redom i staje na prvoj grešci.
- **Nova lozinka za administratora**: važi za administratora napravljenog uz klijenta. Drugom korisniku: `sudo itventar-ctl password <klijent> <korisnik>`.
  Poništava i prijavu u dva koraka, pa služi i kad administrator izgubi telefon.
- **Prijava u dva koraka**: administrator klijenta je podešava pri prvoj prijavi (kod iz aplikacije na telefonu i 10 rezervnih kodova).
  Ostalima je uključuje sam korisnik ili je administrator propiše svima, na strani Korisnici. Na inventar koji se uređuje iz
  Backplane-a ne utiče.
- **Pogrešni pokušaji**: posle 5 sa jedne adrese nalog je sa te adrese blokiran 15 minuta, a posle 20 cela adresa. Ostali sa iste adrese
  rade normalno dok se ne dostigne 20.
- **Obriši**: trajno briše klijenta sa ITventar servera (aplikaciju, bazu i tamošnje backup-e), uz upis njegovog imena. Pre toga se pravi
  poslednji backup i čuva u Backplane-u; ako on ne uspe, ništa se ne briše. Iz njega klijent može ponovo da se napravi (Admin → Backup).
- **Firme**: spisak firmi klijenta i tenant koji svaku vidi; vidi [Više firmi](#više-firmi).

## Inventar povezanog tenanta

Tab **Inventar** povezanog tenanta radi direktno nad ITventarom klijenta, a pored naslova stoji oznaka „ITventar povezan“. Kopije nema:
izmena se odmah vidi na obe strane, a tvoje izmene klijent u dnevniku vidi sa oznakom „(Backplane)“. Dozvole operatera važe kao i do
sada.

- Ako je ITventar klijenta stariji od verzije koja ide uz Backplane, iznad liste stoji žuto upozorenje. Dok ga ne ažuriraš, neke izmene (npr. nova
  polja) mogu da se ne sačuvaju.
- Ako je ITventar klijenta ugašen, inventar tog tenanta nije dostupan; ostatak Backplane-a radi normalno.
- **Prekini vezu** ne briše ništa u ITventaru. Inventar tog tenanta u Backplane-u je posle toga prazan, a ako je bio prenet i
  stara kopija nije obrisana, ponovo se vidi stanje sa dana prenosa.

### Više firmi

Jedan tenant se povezuje sa celim klijentom. Kad klijent doda još jednu firmu, ona se u tabu Inventar sama pojavljuje u izboru firme.

- **Sve firme** prikazuje uređaje svih firmi u jednoj listi; klik otvara uređaj u njegovoj firmi.
- **Prenesi** seli slobodne uređaje (i one na servisu), rezervne delove po količini i licence bez zauzetih mesta u drugu firmu istog klijenta.
  U staroj firmi ostaje zapis „prenet“ sa istorijom, dokumentima i računom, i više se ne menja; vidi se kroz filter statusa. Ako se uređaj
  kasnije vrati, nastavlja se taj isti zapis. Ako je broj nalepnice u novoj firmi zauzet, dodeljuje se nov. Potrebna je dozvola za izmene u obe.
- Ako neka firma ima svoj tenant, dodeli je njemu: Admin → ITventar → **Firme** → **Dodeli drugom tenantu**. Tada je vidi samo on.

Za poslovnice i magacine iste firme koristi lokacije i odeljenja; zasebna firma je za drugo pravno lice, sa svojim zaglavljem na reversu.

### Prenos postojećeg inventara

Ako izabrani tenant već ima inventar u Backplane-u, on se prenosi automatski, i pri povezivanju i uz novog klijenta.

- Prenosi se sve: uređaji, istorija zaduženja, reversi i razduženja, rezervni delovi sa promenama stanja, licence sa ključevima, nabavke sa
  računima, spiskovi, podaci firme i oznake vrsta. Dnevnik izmena ostaje u logovima Backplane-a.
- Firma u ITventaru mora da bude prazna, a ITventar klijenta bar 0.9.0. Prenos se potvrđuje tek kad se sadržaj na obe strane slaže; u
  suprotnom se ništa ne upisuje i tenant ostaje nepovezan.
- U Backplane-u ostaje stara kopija, sakrivena i zaključana za izmene. Vidi se ispod spiska klijenata, sa dugmetom **Obriši staru
  kopiju**. Briše se tek kad ITventar potvrdi da je primio baš taj inventar.
- Ako prekineš vezu i ponovo povežeš isti tenant, ništa se ne prenosi dvaput.

Sve radnje na ovoj stranici upisuju se u logove.
