# 17. Mapa mreže

Stranica **Mapa mreže** pokazuje kako su uređaji povezani: koji je na kom portu, šta radi, a šta ne. Mapu svi vide, a za skeniranje i
izmene potrebna je dozvola „Upravljanje mrežnim uređajima“.

## Skeniranje

**Skeniraj** radi samo za lokaciju koja je otvorena i uvek traži potvrdu. Mrežni uređaji na toj lokaciji se pitaju koga vide na svojim portovima. Oni se samo
čitaju, ništa se na njima ne menja. Posle prvog skeniranja se mapa napravi sama, a mape ostalih lokacija ostaju kakve su bile. Skeniranje ponovi kad se u mreži nešto
promeni; ono se ne pokreće samo.

Prvo skeniranje traje duže, jer se jednom pročitaju i uređaji na ostalim lokacijama. Bez njih ne može da se odredi ko je iza koga.

Kad se lokacija ponovo skenira, **mapa se ne menja sama**. Ako je nađeno nešto drugačije, iznad mape stoji žuta poruka sa brojem promena. Klik na nju pokazuje nove veze, one koje više nisu nađene i
promenjene portove, a ti biraš **Prihvati sve** ili **Odbaci sve**. Uređaj koji je neko vreme ćutao može da nestane iz MAC tabela, pa da se kasnije ponovo pojavi. VLAN-ovi se osveže odmah.

Uređaj van nadzora koji si ručno povezao ostaje tamo gde si ga stavio: skeniranje o njegovom mestu više ne zaključuje.

Obično skeniranje čuva sve što je ručno podešeno. Superadmin u potvrdi može da izabere **Prinudno**: tada se na toj mapi brišu ručno izmenjene veze, ručno dodati
uređaji, sakrivanja i prebacivanja, raspored i početna tačka, pa se mapa pravi iz početka. Ostaju samo grupe. To ne može da se poništi.

Ako neki uređaj nije odgovorio ili nije nađeno gde je povezan, iznad mape 10 minuta posle skeniranja stoji žuto upozorenje. Klik na njega otvara spisak.
Uređaje koji nisu na mapi uvek možeš da dodaš u režimu Uredi, dugmetom **Uređaj**.

## Šta je na mapi

Na mapi su mrežni uređaji, serveri, NAS i UPS. Računari, telefoni i ostalo su samo **broj** u uglu uređaja na koji su povezani.

- **Svaka lokacija ima svoju mapu**, po polju Lokacija na mrežnom uređaju (poglavlje 3). Serveri, NAS i UPS su na mapi uređaja na koji su povezani.
- **Druga lokacija** je jedna siva kartica sa njenim imenom, a ispod piše uređaj na koji veza ide (ako ih je više od dva, samo broj). Isto se vidi i na drugoj strani. Dvoklik
  otvara tu mapu.
- **Internet** je zaobljena svetloplava kartica. Dodaje se dugmetom **+ Uređaj**, vrsta **Internet**.
- **Oznaka na ivici kartice** je port tog uređaja.

| Oznaka | Značenje |
|---|---|
| Puna linija | Potvrđena veza: uređaji su se međusobno prijavili (LLDP) |
| Isprekidana linija | Pretpostavljena veza, izvedena iz MAC tabela |
| Tačkasta linija | Bežična veza |
| Siva linija | Veza sporija od 10 Gb/s; tamnija siva je ispod 1 Gb/s ili nepoznata brzina |
| Plava, deblja linija | Veza od 10 Gb/s ili brža |
| Roze linija | DAC kabl (upisuje se ručno, jer ga uređaji ne prijavljuju) |
| Ljubičasta linija, crta-tačka | VPN |
| Žuta linija | Optika; deblja je od 10 Gb/s ili brža |
| Narandžasta linija, oznaka porta sa uzvičnikom | Upozorenje na portu: greške ili odbačeni paketi |
| Naziv na kartici | Pun naziv, a kad ne staje, bez početka koji je zajednički većini uređaja na mapi (npr. „Zemun“). Pun naziv je uvek u panelu |
| Isprekidan okvir | Uređaj van nadzora |

**Port na uređaju ima samo jednu vezu.** Ako se na istom portu vidi više uređaja, mapa jedan stavlja na port, a ostale iza njega. Kad ne može da se odredi
koji je prvi, svi idu iza kartice **Zajednički port**.

**Optika** se crta samo kad bar jedan od dva uređaja javi da je u portu optički modul. Neki uređaji to ne javljaju, pa obična linija ne znači sigurno bakar.
Tačna brzina i model uređaja su u podacima koji se otvore klikom.

**Svič van nadzora?** znači da se više uređaja vidi međusobno, a između njih nema ničega iz nadzora. Skeniranje tada pretpostavlja da je tu svič.

## Kad uređaj padne

Uređaj koji ne radi je **crven**, a uređaji iza njega koji zbog toga nisu dostupni su **sivi**. Tako se vidi gde je uzrok.

## Protok

Tačke koje se kreću po linijama su stvarni saobraćaj, u oba smera. Što je protok veći, brže su, gušće i krupnije; **narandžaste** su kad je veza opterećena 70% ili više.
Veza bez tačaka nema merljiv saobraćaj ili se na njenom portu ne meri. Vrednost je prosek od poslednjeg merenja, a portovi se mere na oko 5 minuta.

Klik na uređaj pokazuje tačan protok ka njemu (↓) i od njega (↑). Dugme **Protok** isključuje animaciju, a u režimu Uredi je uvek isključena.

## VLAN-ovi

Skeniranje čita i koji VLAN prolazi kroz koji port. Posle nadogradnje skeniraj svaku lokaciju jednom, da se podaci pojave.

- **Prati VLAN** iznad mape ističe putanju izabranog VLAN-a, a ostalo priguši. Puna zelena linija: prolazi. Isprekidana zelena: pretpostavka. Narandžasta: VLAN je dozvoljen samo na jednom kraju
  veze, pa tu staje. Klik na nju pokazuje na kom kraju.
- **Raširen uređaj** pokazuje svoje VLAN-ove, a klik na port njegove: **VLAN** je neoznačen (untagged), a **Označeni** su tagged. Dok se VLAN prati, portovi bez njega izblede.
- **Klik na liniju** pokazuje šta prolazi na oba kraja i šta je dozvoljeno samo na jednom.
- Klik na broj VLAN-a bilo gde počinje praćenje, a drugi klik ga prekida.

Dovoljno je da jedan kraj veze zna svoje VLAN-ove, pa se vide i ka access pointu, serveru ili ruteru koji ih ne javlja, i na samom njegovom portu (npr. trunk na
MikroTik-u). Tačan spisak daju upravljivi svičevi (npr. Aruba, HPE, Allied Telesis).
MikroTik ga ne daje: sa VLAN filterom se vidi samo ono što je u MAC tabeli, a kad ima jedan bridge bez filtera, propušta sve, pa je putanja kroz njega pretpostavka.
Kad ima više bridge-eva (npr. svaki VLAN kao interfejs u svom bridge-u), ne javlja koji port je u kom. Tada se
VLAN porta zaključuje po MAC adresama: svičevi iste adrese vide pod tačnim VLAN-om. Port bez saobraćaja, ili sa adresama koje se ne slažu, ostaje nepoznat. Iza uređaja koji ništa ne javlja veza je bleda, jer
se ne zna. Stanje je sa poslednjeg skeniranja: kad promeniš VLAN-ove na sviču, skeniraj ponovo.

## Kretanje po mapi

- Točkić miša ili dugmad u uglu menjaju uvećanje. Prevlačenje praznog dela pomera mapu.
- Na većim mapama se u donjem desnom uglu pojavi umanjeni prikaz kad cela mapa ne staje na ekran.
- **Pretraga** traži po nazivu i IP adresi, na svim lokacijama.
- Klik na server, NAS ili uređaj van nadzora otvara podatke i ističe put do početne tačke. **Otvori u listi** vodi na njegovu stranicu.
- **Klik na mrežni uređaj u nadzoru ga raširi** u samoj mapi. Vidi se njegova prednja strana sa pravim rasporedom portova, a svaka linija ulazi u svoj port. Povezani uređaji se privremeno
  poređaju oko njega; sačuvan raspored se ne menja. Esc, X ili klik pored vraća mapu kakva je bila, a klik na povezani uređaj prelazi na njega.
- **Boje portova:** zelen radi, siv ne radi, crven je isključen na samom uređaju, a žut okvir je upozorenje. Zelen port bez linije radi, ali mapa ne zna šta je na njemu (npr. računar). Klik na
  port pokazuje stanje, brzinu, opis, protok i greške. Kad je uređaj offline, stanje portova se ne prikazuje.
- Ikonica pored X otvara **detalje i sve veze**: ranije veze, spisak svega što je iza uređaja i **Otvori u listi**.
- Izgled je iz biblioteke modela (Modeli uređaja). Model se prepoznaje sam, ili iz polja Model na mrežnom uređaju (npr. `GWN7605`). Uređaju kog nema u biblioteci raspored je procenjen.
- Veza čiji port nije poznat izlazi sa desne ivice uređaja.
- **Klik na liniju** otvara podatke o vezi: brzinu, medijum, protok i port na oba kraja. Kad više veza deli jednu liniju, prvo se bira koja. Olovka otvara izmenu.
- Strelica na ivici kartice skuplja sve što je iza tog uređaja.

## Mapa u PDF-u

**Preuzmi PDF** iznad mape pravi dokument koji može da se da klijentu ili saradniku: celu mapu otvorene lokacije na beloj pozadini, sa nazivom tenanta i lokacije, datumom, portovima i legendom.
Može da ga preuzme svako ko vidi mapu.

- **Papir:** A4, A3 ili **Prema mapi**, gde je strana onolika koliko treba da nazivi budu čitljivi. Aplikacija sama predloži najmanji papir na kome se nazivi čitaju, a upozori kad će biti sitni.
  Tekst ostaje oštar na svakom uvećanju i može da se pretražuje.
- Bira se da li se vide **proizvođač i model**, **IP adrese** i **nazivi veza**. IP adrese su isključene svaki put kad se prozor otvori.
- Raspored je isti kao na ekranu. Skupljene grane se u dokumentu otvaraju. Status uređaja, protok i VLAN-ovi ne ulaze.
- Nazivi uređaja, grupa i portova i kartice drugih lokacija uvek ulaze, pa pre slanja pogledaj dokument.

## Uređivanje

Klikni **Uredi**. Izmene se čuvaju odmah, a **Poništi** (Ctrl+Z) vraća poslednje pomeranje.

- **Pomeranje:** prevuci uređaj. Shift i prevlačenje po praznom delu bira više uređaja, a Ctrl i klik dodaje još jedan. **Izaberi granu** bira
  uređaj i sve iza njega.
- **Portovi prate raspored:** kad uređaj prevučeš iznad onog na koji je povezan, veza i oznake portova pređu na drugu ivicu. Kad su u istoj visini, prelaze na bočnu.
- **Magnet** poravnava uređaj sa ostalima dok ga pomeraš. Isključuje se dugmetom, a dok držiš Alt ne radi ni kad je uključen.
- **Grupa:** klikni **Grupiši**, zatim na uređaje koje želiš zajedno, pa **Napravi grupu**. Iza njih se pojavi obojena pozadina. Naziv se upisuje u panelu i potvrđuje dugmetom **Sačuvaj**. Klik na pozadinu ili na naziv otvara taj panel, a kad se ona
  prevuče, pomera se cela grupa. Uređaj može da bude samo u jednoj grupi.
- **Jedna linija za celu grupu:** kad su u grupi krajnji uređaji iza istog uređaja, linija ide do ivice grupe ako ih je pet ili više, ili ako im se port ne zna
  (npr. virtuelne mašine). U panelu grupe može da se prebaci na pojedinačne linije i obrnuto.
- **Uređaj u postojeću grupu:** izaberi ga, pa grupu u polju **Grupa** u njegovom panelu. Više njih odjednom: **Dodaj ili ukloni uređaje** u panelu grupe.
- **Naziv uređaja:** klikni na naziv u panelu uređaja. Menja se svuda u aplikaciji, ne samo na mapi. Za uređaje van nadzora koji nisu u Mrežnim uređajima važi samo na mapi.
- **Okvir** sa jednom linijom mapa pravi sama kad je iza istog uređaja pet ili više krajnjih uređaja. Klik na okvir nudi **Razdvoj** i **Pretvori u grupu**.
  Razdvojen okvir se vraća sa **Složi u okvir**, u meniju sa tri tačke u panelu uređaja iza kog su.
- **Početna tačka** je uređaj od kog mapa kreće. Aplikacija ga bira sama, a može da se izabere i drugi. Tada se raspored slaže iz početka.
- **Dugme sa strelicom ukrug** (Složi ponovo) vraća automatski raspored. Grupe ostaju.

### Nazivi veza

Veza može da ima naziv koji kaže čemu služi, npr. „Uplink ka server sali“ ili „Kamere“. Klikni na liniju, pa **Dodaj naziv** (ili olovku, ako naziv već postoji). Prazno polje briše naziv.

- Naziv je u jezičku koji izrasta iz linije: kod uspravne ide u stranu, a kod vodoravne iznad ili ispod nje. Klik na jezičak otvara vezu. Kad više kablova ide između ista dva uređaja, nazivi se sami razmaknu, a srednji stoji na samoj liniji, sa krilcima na obe strane. Kad je mapa mnogo umanjena, sakrije se kao i portovi. Vidi se i u podacima o vezi i o uređaju, i u PDF-u.
- Kad nazivima treba mesta, kablovi se sami razmaknu. Kabl ka uređaju sa strane tada pređe na bok kartice, a ako ni to nije dovoljno, kartica se proširi. Sačuvan položaj se ne menja. Ako je susedni uređaj preblizu, kartica ne može da se širi: razmakni ih.
- Kad više uređaja u okviru deli jednu liniju, naziv veze je na kartici uređaja, pored porta.
- Naziv ne menja vezu: ona koju je našlo skeniranje i dalje prati skeniranje, a naziv ostaje. Važi za par uređaja, pa ostaje i kad se kabl prebaci na drugi port. Ako se veza obriše, briše se i naziv.
- Veza ka pretpostavljenom sviču može da izgubi naziv kad se posle skeniranja taj svič drugačije prepozna. Upiši ga prvo kao uređaj.

### Grupa kablova (LAG)

Kad dva ili više kablova između ista dva uređaja rade kao jedna veza, npr. LAG, klikni na jedan od njih, pa **Grupiši kablove (LAG)**. Izaberi kablove i po želji upiši naziv grupe. Oko njih se pojavi prsten.

- Klik na prsten otvara spisak kablova u grupi, a olovka izmenu. **Rasturi grupu** sklanja samo prsten, a kablovi ostaju.
- Kabl može da bude u jednoj grupi. Kad u grupi ostane samo jedan kabl, grupa nestaje.
- Grupa je samo oznaka na mapi: ne čita se sa uređaja i ništa se na njima ne menja. Grupišu se samo kablovi između ista dva uređaja.

### Veze

- **Izmena:** klikni na liniju. Može da se promeni uređaj na koji vodi, port, medijum (bakar, DAC, optika, bežično, VPN) i brzina. **Automatski** znači da važi ono što
  javljaju uređaji. Kad se pretpostavljena veza sačuva, postaje potvrđena.
- **Nova veza:** pređi mišem preko uređaja i prevuci **+** na drugi uređaj, ili klikni **Dodaj vezu** u podacima uređaja. Uređaj može da ima koliko god veza, svaku na
  svom portu, i više njih ka istom uređaju (npr. dva kabla između dva sviča). Postojeće veze ostaju.
- **Premeštanje:** prevuci **+** kao za novu vezu i u formi uključi **Premesti**, pa se stara veza uklanja. Isto može i izmenom postojeće veze.
- **Veza između lokacija** (npr. L3VPN): u **Dodaj vezu** izaberi uređaj sa druge lokacije, a za medijum **VPN**. Oba uređaja ostaju na svojim mapama. VPN ne zauzima port, pa na
  istom portu može da ostane i kabl ka provajderu. Protok se vidi samo ako VPN ima svoj interfejs.
- **Port** se popuni sam kad skeniranje zna na kom portu se ta dva uređaja vide.
- **Brisanje:** **Obriši vezu** u formi. Obrisana veza se ne vraća ni posle novog skeniranja.
- **Vraćanje:** u panelu uređaja čiju si vezu obrisao ili promenio piše gde ga je skeniranje našlo. **Vrati skeniranu vezu** vraća to stanje.
- **Ručne izmene** iznad mape je spisak svega što je promenjeno. **Vrati** poništava izmenu.

### Istorija veza

Veza koja prestane da važi ostaje zapamćena još 90 dana: oba uređaja, portovi, od kada do kada je važila i zašto je nestala (obrisana, promenjen port, uređaj obrisan ili je skeniranje više ne vidi).

- **Istorija veza** iznad mape je spisak za otvorenu lokaciju, sa pretragom po uređaju i portu. **Sve lokacije** prikazuje i ostale.
- **Ranije veze** u panelu uređaja prikazuje samo njegove. Vidi se kad ih ima.
- **Poveži ponovo** otvara formu veze sa starim portom. Ako je umesto starog uređaja dodat nov sa istom IP adresom ili nazivom, on je već izabran.

Istorija počinje kad se uvede ova verzija, a ranije ručne veze se prenose iz Logova. Virtuelne mašine se ne prate.

### Uređaj na mapi

U režimu Uredi klik na uređaj otvara njegov panel, a u njemu:

- **Olovka** uz naziv menja naziv, a za uređaj van nadzora iz liste ili ručno dodat otvara formu sa nazivom, vrstom i IP adresom.
- **Mapa** ga premešta na drugu lokaciju, samo na mapi. Lokacija na samom uređaju se ne menja, a veza ka njemu postaje izlaz ka toj lokaciji.
- **Grupa** ga dodaje u postojeću grupu ili izdvaja iz nje (**Bez grupe**).
- **Vrsta** (samo uređaj koji je našlo skeniranje, a nije u nadzoru) menja ikonicu i izgled, npr. ruter ili Internet.
- **Veze:** sve veze uređaja osim onih ka uređajima iza njega. Olovka otvara izmenu, a **Dodaj vezu** pravi novu. Uređaji **Iza njega** su ispod, i svaki ima olovku za svoju vezu.

Dugme sa tri tačke otvara ređe akcije:

- **Početna tačka** i **Izaberi granu** (vidi iznad).
- **Sakrij** uklanja uređaj sa mape. Isto može i u upozorenju iznad mape, za uređaje kojima nije nađeno mesto.
- **To je uređaj iz nadzora:** za uređaj koji susedi prijavljuju pod drugim nazivom. Kad izabereš koji je, na mapi ostaje samo uređaj iz nadzora, sa svim vezama.
- **Obriši** (uređaj van nadzora iz liste ili ručno dodat).

Prebacivanje, sakrivanje i prepoznavanje se poništavaju u **Ručne izmene**.

**Lokacije** (dugme sa oznakom mesta pored tabova): dodavanje, naziv, redosled i brisanje, isto kao u Mrežnim uređajima (poglavlje 3). Nova lokacija odmah dobija prazan tab.

### Upis u Mrežne uređaje

Skeniranje nalazi i uređaje koji nisu u nadzoru, npr. svičeve i access pointe koje prijavljuju susedi. Oni su na mapi, ali ne i u listi. **Upiši u Mrežne uređaje**, iznad
mape, otvara spisak takvih uređaja sa otvorene mape: izaberi koje upisuješ i po potrebi ispravi naziv i vrstu. Za jedan uređaj isto dugme je i u njegovom panelu.

Upisani uređaji su bez nadzora i imaju lokaciju ove mape. Na mapi zadržavaju mesto, grupu i veze, a sledeće skeniranje ih prepoznaje. Naziv se od tada menja svuda.

### Uređaji koje skeniranje nije uhvatilo

Dugme **+ Uređaj** otvara formu sa dva dela:

- **Van nadzora:** običan svič, internet, oprema provajdera i slično. Upiši naziv i vrstu, i na koji je uređaj i port povezan. Ako je skeniranje na tom portu našlo
  druge uređaje, oni sami prelaze iza novog.
  Ruter, switch i access point se upisuju i u **Mrežne uređaje**, sa statusom Van nadzora. Važi i obrnuto: uređaj koji je tamo upisan bez nadzora već je na mapi svoje lokacije.
- **Iz nadzora:** serveri, NAS i UPS uređaji koje aplikacija prati, a skeniranje im nije našlo mesto.

Kad je lista uređaja u polju **Povezan na** duga, na vrhu ima pretragu. Traži po nazivu i lokaciji, bez obzira na kvačice.

Kad skeniranje pretpostavi svič, izaberi njegovu karticu i klikni **Upiši uređaj**: pravi uređaj staje na to mesto, sa svim vezama. Ručno dodat uređaj nema
status, jer ga aplikacija ne prati.

Novo skeniranje ne dira ručne izmene, položaje, grupe i početnu tačku. Uređaj koji se prvi put pojavi dobija mesto pored onog na koji je povezan.

Mapa ne menja povezivanje u rackovima (poglavlje 10).
