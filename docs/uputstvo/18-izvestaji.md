# 18. Izveštaji

U meniju **Izveštaji** su izveštaj za klijenta, sačuvani izveštaji i evidencija prekida od koje se izveštaj pravi.

## Izveštaj za klijenta

PDF za izabranog tenanta: dostupnost sistema, dostupnost po vrsti opreme i po danima, značajni prekidi sa opisom, planirani prekidi, održavanje, intervencije, preporuke i napomene.

1. Izaberi **period** i **jezik izveštaja**. Period je mesec, **cela godina** ili **Poslednje 2 nedelje**, tačno 14 dana do trenutka kad preuzmeš PDF (dvonedeljni izveštaj; preporuke i napomene se za njega ne pamte). Ponuđen je poslednji ceo mesec za koji ima podataka. Ako mesec još traje, izveštaj pokriva period do sada.
2. Pregledaj **preporuke**. Aplikacija ih predlaže iz trenutnog stanja opreme, a ti ih menjaš, brišeš ili dodaješ.
3. Pogledaj **značajne prekide**. Ako znaš šta je bilo, upiši razlog **olovkom** u redu: upiše se svim uređajima iz tog prekida. U istom prozoru štikla **Planirani prekid** prebacuje ceo prekid u planirane prekide. Inače ide automatski opis. Ako klijent treba da vidi i manje prekide, uključi **Dodaj spisak svih prekida u PDF**.
4. Upiši **intervencije**, na lokaciji i daljinske: datum i šta je urađeno. Čuvaju se odmah i vezane su za datum, pa možeš da ih upisuješ tokom meseca, a isti unos važi za svaki izveštaj koji taj datum pokriva.
5. Po želji dodaj **napomene**, slobodan tekst na kraju izveštaja. Prazni delovi se ne vide u PDF-u.
6. **Preuzmi PDF**. Preporuke i napomene se tada zapamte, a PDF ostaje u **Sačuvanim izveštajima**.

**Uzastopni događaji su jedan red.** Značajni prekidi na istoj lokaciji sa istim razlogom (ili bez upisanog razloga), sa pauzom do 12 sati, spajaju se, uz oznaku koliko ih je bilo, npr. „u 3 navrata“. Trajanje je zbir. Isto važi i za planirane prekide, samo je kod njih trajanje od početka do kraja, a broj se ne piše. U Prekidima ostaju odvojeni.

**Planirani prekidi** su u PDF-u posebna tabela, ispod značajnih prekida: od kada do kada, šta se radilo i na kojoj opremi, i trajanje. Ažuriranja i restarti servera nisu u njoj, jer ih je previše; vide se samo na stranici, osim ako im upišeš razlog. U godišnjem je najviše 10 najdužih, a svi idu uz spisak svih prekida.

**TeamViewer daljinska podrška.** U izveštaju su broj konekcija i ukupno trajanje na prvoj strani, a lista (datum, vreme, računar) na kraju. Lista se isključuje štiklom **Dodaj listu konekcija u PDF**, što se pamti u pregledaču za svakog tenanta. U godišnjem izveštaju je isključena dok je ne uključiš. Ko se povezivao vidi se samo na stranici, ne u PDF-u.

- Podešava superadmin, dugmetom **Podesi** u tom delu stranice. Prvi put se unosi **script token**: u TeamViewer konzoli, u administraciji firme pod Apps, sa pravom da čita konekcije. Važi za sve tenante.
- Za svakog tenanta se biraju **korisnici** i **grupe**. Grupe koje se zovu kao tenant predlože se same, a može da ih bude više, i stare i **managed**. Izbor se pamti i važi i za ranije periode.
- Računa se svaka konekcija, ma koliko kratka, a trajanje je zbir svih. Konekcije na računare **bez grupe** se ne računaju.
- Konekcije se preuzimaju na sat i čuvaju u aplikaciji tri godine, prvi put od početka prošle godine ili koliko TeamViewer ima. **Preuzmi sada** u istom prozoru služi kad ti trebaju poslednje.
- TeamViewer beleži samo konekcije ostvarene dok je korisnik prijavljen na svoj nalog.

**Zammad tiketi.** Na prvoj strani je koliko je tiketa primljeno i koliko rešeno u periodu, a štikla **Dodaj spisak tiketa u PDF** dodaje i spisak: datum, broj, naslov i stanje, bez imena.

- Superadmin jednom unosi adresu i token (u Zammad-u, u profilu pod Token Access, sa pravom `ticket.agent`), a za svakog tenanta bira **organizacije**. Predlažu se one koje se zovu kao tenant.
- **Okom** u redu izbacuješ tiket iz izveštaja, i iz brojeva i iz spiska. Tiketi spojeni sa drugim se ne broje.
- Tiket koji je ponovo otvoren pa zatvoren računa se kao rešen po poslednjem zatvaranju. Stanje u spisku je sadašnje, i za ranije periode.
- Preuzimaju se na sat i čuvaju tri godine, kao i TeamViewer konekcije.

**Uključivanje i isključivanje.** Prekidač u delu **TeamViewer daljinska podrška** i **Zammad tiketi** uključuje ili isključuje ceo taj deo u izveštaju izabranog tenanta. Kad je isključen, u PDF-u ga nema, a izbor korisnika, grupa i organizacija ostaje sačuvan.

**Godišnji izveštaj** pokriva kalendarsku godinu, od 1. januara do 31. decembra. Dok godina traje, pokriva period do sada. Umesto dostupnosti po danima ima pregled po mesecima: dostupnost, broj značajnih prekida i broj
intervencija. Po imenu navodi najviše 10 najdužih značajnih prekida, a svi prekidi i cele intervencije idu uz **Dodaj spisak svih prekida u PDF**. Dostupnost se računa od kada postoji evidencija prekida, i taj datum
piše u izveštaju. Intervencije mogu da se upišu i za ranije mesece.

**Kako se računa**

- **Dostupnost** je vreme bez prekida u odnosu na vreme kad je nadzor radio, za opremu koja je sada pod nadzorom. Planirani prekidi je ne spuštaju. Zaokružuje se naniže, pa 100,00 % znači da prekida
  stvarno nije bilo.
- **Uptime odlučuje da li se prekid računa.** Kad se uređaj vrati, proveri se koliko dugo radi. Ako je radio sve vreme, pukla je samo veza do njega, pa prekid ne spušta dostupnost i ne broji se.
  Uptime javljaju serveri, mrežni uređaji i NAS. UPS ga ne javlja, pa se gleda šta je bilo sa opremom koja je nestala i vratila se zajedno s njim. Sajtovi i servisi se uvek računaju.
  Prekidi veze su na stranici izveštaja ispod ostalih, a u PDF ne idu.
- **Prekid u izveštaju** je jedan događaj. Uređaji koji padnu u razmaku od 5 minuta broje se zajedno, kao i uređaj koji ponovo padne do 10 minuta posle povratka.
  Na istoj lokaciji to je jedan prekid i kad ne padnu zajedno, ako je jedan pao dok je drugi još bio nedostupan, a vratili su se u razmaku do 10 minuta.
- **Planirani prekidi** su padovi koje potvrđuje bar jedno od ovoga: ažuriranje ili restart tog servera, zakazana skripta koja ga restartuje, ili zadatak tog tenanta u Kalendaru u isto vreme. Zadatak za ceo dan važi samo
  ako u naslovu ili napomeni pominje uređaj ili lokaciju. Lični zadaci se ne gledaju. Oznaka ručno promenjena u Prekidima ima prednost, a bez potvrde pad nije planiran. Na stranici izveštaja piše odakle je svaki.
- **Nadzor nije radio:** odjednom (u razmaku do 5 minuta) nestane bar 80 % uređaja tenanta, najmanje 5, a od onih za koje se po uptime-u zna, bar 80 % je radilo sve vreme. To ne spušta dostupnost, ni za uređaje koji su se
  usput pokrenuli, jer se ne zna koliko su stajali. Na stranici izveštaja je u posebnom spisku. Klijent ga vidi samo kad upišeš razlog, i to kao jedan red. Uređaj koji treba da se računa označi u Prekidima sa **Računa se**.
- **Prekid veze kome je upisan razlog** ide klijentu, a dostupnost ostaje ista.
- Ako planirani prekidi potraju duže od planiranog, ostatak se broji kao prekid. To možeš da promeniš u Prekidima.
- **Rad na UPS-u** nije prekid i ne navodi se u izveštaju, jer UPS vidi samo struju na svom mestu. Koristi se za opis „Nestanak struje“.
- **Značajan prekid** traje duže od 15 minuta i pogađa server, NAS, sajt ili servis, ili bar 5 uređaja, ili bilo šta što nije radilo 8 sati. Klijent njih vidi po imenu, a od manjih samo broj.
  Uz značajan prekid su navedeni samo uređaji kojih nije bilo duže od 15 minuta.
- **Ugašen uređaj** se računa do ponovnog pokretanja, i kad se veza do njega vrati tek kasnije.
- **Dostupnost po danima:** visina stupca je dostupnost tog dana, od 0 do 100 %. Žuti su dani sa značajnim prekidom. Kad prekid traje više dana, žuti su svi, a u tabeli pišu oba datuma.

**Opis prekida** se sastavlja iz podataka, a razlog upisan u Prekidima ima prednost:

- „Nestanak struje“: UPS na istoj lokaciji je u to vreme radio na bateriji. Zato lokacija UPS-a treba da počinje isto kao lokacija opreme, npr. „Uprava“ i „Uprava server soba“.
- „Oprema je bila bez napajanja“: bar tri uređaja na istoj lokaciji su ugašena zajedno, duže od 15 minuta.
- „Uređaj je bio isključen ili restartovan“: to se vidi po uptime-u.
- „Uređaj nije bio dostupan“: ne zna se da li je radio.

**Kad se nešto preporučuje:** disk servera od 85 %, prostor na NAS-u od 80 %, UPS koji javlja lošu bateriju ili baterija od 4 godine i starija (datum se upisuje u izmeni UPS-a), domen koji ističe za 60 dana.

**Logo** tvoje firme dodaje superadmin, dugmetom **Logo** na istoj stranici. Važi za izveštaje svih tenanata.

## Sačuvani izveštaji

Svaki preuzet PDF se čuva godinu dana i vezan je za tenanta. Klik na red ga otvara, a može i da se preuzme ili obriše. Za svaki period i jezik čuva se poslednji: ako isti izveštaj napraviš ponovo, novi zamenjuje stari.
Uz izveštaj napravljen pre kraja meseca ili godine piše do kada su podaci.

## Prekidi

Stranica **Prekidi** pamti šta je palo, kada i koliko je trajalo: serveri, mrežni uređaji, NAS, UPS, sajtovi i
servisi. Za UPS se beleži i rad na bateriji. Evidencija se ne briše posle 30 dana kao Logovi, a prekid
ostaje u njoj i kad se uređaj obriše.

- **Grupiši:** prekidi sa iste lokacije koji su se desili zajedno (u razmaku do 5 minuta, ili su se preklapali i vratili zajedno) stoje u jednom redu. Klik na red pokazuje pojedinačne uređaje, a razlog upisan u redu ide
  svima iz grupe. Štikliranjem se grupisanje isključuje, i to se pamti u pregledaču.
- **Period, vrsta uređaja i pretraga** su iznad liste. Vide se i prekidi koji su počeli ranije, a trajali su u tom periodu.
- **Početak** je poslednja uspešna provera pre pada. Upozorenja (npr. pun disk) nisu prekid.
- **Planirano:** pad tokom patchinga ili restarta sam dobija tu oznaku. Ako uređaj ostane nedostupan i
  posle toga, oznaka je žuta i na njoj piše do kada je bilo planirano. Može da se uključi i isključi ručno.
- **Šta je bilo:** „bez veze“ (po uptime-u je uređaj radio, samo se nije video), „ugašen“ (stvarno je bio isključen ili restartovan) ili „nedostupan“ (ne zna se).
- **U mesečnom izveštaju:** u istom prozoru gde se upisuje razlog možeš ručno da odlučiš da li se prekid računa, npr. kad je pad linka klijentu stvarno zaustavio rad.
- **Razlog** (npr. „nestanak struje“) se upisuje dugmetom u redu. Za više prekida odjednom ih štikliraj, pa izaberi **Upiši razlog**.
- **Nadzor nije radio:** periodi kad je sama aplikacija bila ugašena ili bez interneta, pa se za to vreme o uređajima ne zna.

Pri prvoj nadogradnji preneti su prekidi iz Logova, dakle najviše 30 dana unazad.
