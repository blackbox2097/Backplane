# Promene

Sve značajne promene Backplane-a (do 1.2.0: Server Manager) beleže se u ovom fajlu. Format prati
[Keep a Changelog](https://keepachangelog.com/), a verzije [semantičko verzionisanje](https://semver.org/):
`MAJOR.MINOR.PATCH` — MAJOR za nekompatibilne promene, MINOR za nove funkcije, PATCH za ispravke.

Pri izdavanju nove verzije: promeniti `backend/app/version.py`, dodati odeljak u ovaj fajl i
napraviti git tag `vX.Y.Z`.

## [Neobjavljeno]

- **Logovi grešaka:** nova stavka pod Serverima. Na 5 minuta se sa Linux i Windows servera čitaju greške, upozorenja i neuspele prijave, a na Docker hostovima i greške iz kontejnera. Iste poruke su jedan red sa brojem
  ponavljanja, kategorijom i hitnošću, uz savet i ceo log oko tog vremena. Poznata buka je sklonjena, a hitnost može da se promeni ili utiša za server, tenant ili sve. <!-- ERRORLOG_V1 -->
- **Izveštaji, dopuna:** u izveštaj se upisuju **intervencije na lokaciji**, **daljinske intervencije** i **napomene**. Intervencije su vezane za datum, pa isti unos važi za svaki izveštaj koji ga pokriva. Novi su
  **godišnji izveštaj** za kalendarsku godinu, sa pregledom po mesecima, i **Sačuvani izveštaji**: svaki preuzet PDF se čuva godinu dana.
  **Planirani prekidi** su posebna tabela, a prekid može da se označi kao planiran i na stranici izveštaja. Prekid koji traje više dana ima oba datuma, a uzastopni na istoj lokaciji sa istim razlogom su jedan red.
  Izveštaj i PDF mape mreže su u fontu Outfit.
  **Daljinska podrška:** broj, ukupno trajanje i lista TeamViewer konekcija, za korisnike i grupe izabrane po tenantu.
  **Zammad tiketi:** primljeni i rešeni u periodu, po želji i spisak. TeamViewer i Zammad mogu da se isključe za svakog tenanta. <!-- REPORT_WORK_V1, REPORT_YEAR_V1, REPORT_ARCHIVE_V1, REPORT_PLAN_V1, REPORT_SPAN_V1, REPORT_MERGE_V1, REPORT_ROW_V1, PAGE_BREAK_V1, PDF_FONT_V1, TV_REPORT_V1, ZM_REPORT_V1, REPORT_MODULE_V1 -->
- **Izveštaji:** nova grupa u meniju sa **mesečnim izveštajem za klijenta** u PDF-u: dostupnost ukupno i po danima, značajni prekidi, planirani prekidi, održavanje i preporuke, na srpskom ili engleskom, sa logom naše
  firme. Opis prekida se sam sastavlja (npr. „Nestanak struje“ kad je UPS bio na bateriji), a upisan razlog ima prednost i upisuje se na stranici izveštaja, jednom za sve uređaje iz prekida. Spisak svih prekida ide samo kad se izabere. Preporuke se predlažu iz stanja opreme i menjaju pre pravljenja. Kad odjednom nestane skoro sve, a oprema je radila, to se vodi kao
  pad nadzora, a ne opreme. Osim za mesec, može i za poslednje dve nedelje. Planirani prekidi su samo oni
  koje potvrđuje zadatak u Kalendaru ili ažuriranje i restart servera. <!-- REPORTS_V1, REPORT_EVENTS_V1, PLANNED_PROOF_V1, REPORT_2W_V1, REPORT_NOTE_V1, BLIND_V1 -->
- **Prekid veze nije pad opreme:** kad se uređaj vrati, po uptime-u se utvrdi da li je radio sve vreme. Ako jeste, prekid se vodi kao „bez veze“ i ne ulazi u dostupnost ni u broj prekida. Raniji
  prekidi su provereni unazad, a odluka može i ručno da se promeni. Ugašen uređaj se računa do ponovnog pokretanja,
  a ne do povratka veze. <!-- OUTAGE_UPTIME_V1, OUTAGE_BOOT_V1 -->
- **UPS:** može da se upiše kad je baterija zamenjena, pa se vidi njena starost, a posle 4 godine zamena se predlaže u izveštaju. <!-- UPS_BATTERY_V1 -->
- **Prekidi:** nova stranica sa trajnom evidencijom: šta je palo, kada i koliko je trajalo, za servere, mrežne uređaje, NAS, UPS (i rad na bateriji), sajtove i servise. Ostaje i kad se
  uređaj obriše ili Logovi očiste. Pad tokom patchinga ili restarta sam dobija oznaku „planirano“, a razlog može da se upiše za jedan ili više prekida odjednom. Prekidi iz poslednjih 30 dana
  su preneti iz Logova. Beleži se i kad sam nadzor nije radio. Prekidi sa iste lokacije koji su se desili zajedno
  stoje u jednom redu, a razlog se upisuje za celu grupu. Ovo je osnova za izveštaje. <!-- OUTAGES_V1, OUTAGE_GROUPS_V1 -->

## [1.6.0] — 2026-12-29

Portovi, VLAN-ovi, nazivi veza, grupe kablova i PDF na mapi mreže; bezbednosne popravke posle pregleda celog koda; prikaz za tablet.
Nadogradnja sa 1.5.0: `git pull`, pa `sudo bash install.sh` (baza i biblioteke se dopunjuju same). VLAN-ovi se pojave kad se lokacija ponovo skenira. Uz ovo izdanje ide
ITventar 0.21.0: posle nadogradnje ažuriraj klijente u Admin → ITventar.

- **Mapa mreže:** klik na mrežni uređaj ga raširi u samoj mapi, sa pravim rasporedom portova, i svaka veza ide do svog porta. Klik na port pokazuje stanje, brzinu, protok, greške i šta je na
  njemu, a klik na suseda prelazi na njega. Klik na liniju otvara podatke o vezi i portovima na oba kraja. U biblioteku modela je dodat Grandstream GWN7625. <!-- MAP_FOCUS_V1, MAP_PORTS_V1 -->
- **VLAN-ovi na mapi mreže:** skeniranje čita i VLAN-ove po portu. Vide se na portu, na uređaju i na vezi, sa upozorenjem kad je VLAN dozvoljen samo na jednom kraju. **Prati VLAN** iznad mape
  ističe kuda VLAN prolazi i gde staje. Podaci se pojave posle prvog skeniranja lokacije. <!-- MAP_VLAN_V1 -->
- **Nazivi veza na mapi mreže:** veza može da dobije naziv, npr. čemu služi. Vidi se u jezičku koji izrasta iz linije, u podacima o vezi i uređaju i u PDF-u, gde može i da se isključi. Upisuje se klikom na liniju, a naziv ostaje i
  posle novog skeniranja. Kablovi se razmaknu, a uređaj proširi koliko treba da svi nazivi stanu. <!-- LINK_NAME_V1, NAME_FLAG_V1, NAME_ROOM_V1 -->
- **Grupe kablova na mapi mreže:** kablovi između ista dva uređaja koji rade kao jedna veza (npr. LAG) mogu da se grupišu. Na mapi i u PDF-u dobijaju zajednički prsten i naziv. <!-- LINK_BUNDLE_V1 -->
- **Mapa mreže u PDF-u:** **Preuzmi PDF** iznad mape pravi dokument za klijente i saradnike: cela mapa jedne lokacije na beloj pozadini, sa portovima i legendom, na A4, A3 ili strani po meri mape. Bira se da li se
  vide proizvođač i model, a posebno IP adrese (podrazumevano isključene). Status uređaja, protok i VLAN-ovi ne ulaze. <!-- MAP_PDF_V1 -->
- **Mapa mreže:** ponovno skeniranje više ne menja mapu samo. Nađene promene čekaju potvrdu, pa se prihvataju ili odbacuju, a VLAN-ovi se osveže odmah. Ručno povezan uređaj van nadzora skeniranje više ne
  premešta i ne pravi oko njega nepostojeće svičeve, a ručna veza ne nestaje kad skeniranje ne nađe njen drugi kraj. <!-- SCAN_REVIEW_V1 -->
- **Istorija veza na mapi mreže:** obrisana ili promenjena veza se pamti 90 dana, sa portovima, i kad se uređaj obriše. Spisak je iznad mape i u panelu uređaja, a **Poveži ponovo** je vraća. Pre brisanja mrežnog uređaja piše na šta je povezan. <!-- TOPOLOGY_HISTORY_V1 -->
- **Mapa mreže:** panel uređaja je pregledniji. Mapa, grupa i vrsta su polja, svaka veza ima svoju olovku, a ređe akcije i brisanje su u meniju sa tri tačke. <!-- MAP_PANEL_V1 -->
- Mapa mreže: duga lista uređaja u formama (**Povezan na** i sl.) ima pretragu na vrhu, po nazivu i lokaciji. <!-- SELECT_SEARCH_V1 -->
- Mapa mreže: na kartici je pun naziv uređaja. Zajednički početak naziva (npr. „Zemun“) se izostavlja samo kad pun naziv ne staje. <!-- CARD_NAME_V1 -->
- Mapa mreže: upozorenje o uređajima koji nisu odgovorili ili nisu na mapi stoji samo 10 minuta posle skeniranja. <!-- SCAN_REVIEW_V1 -->
- **Bezbednost:** operater više ne može da pokrene proveru servera iz tuđeg tenanta, niti da serveru dodeli tuđi SSH ključ. Token prijave se u bazi čuva samo kao otisak.
  Blokada prijave važi po adresi, pa niko ne može da zaključa tuđ nalog. Otvoren terminal se zatvara najkasnije minut posle odjave ili ukidanja dozvole. Privremeni fajl
  sa sudo lozinkom na serveru od početka može da čita samo njegov vlasnik. Web proxy ne otvara servise samog Backplane servera. <!-- SECURITY_V1 -->
- **Bezbednost:** pri prvoj vezi se pamti otisak servera (SSH ključ, a za ESXi, Proxmox i WinRM preko HTTPS-a sertifikat). Ako se na istoj adresi javi drugi server, veza se
  prekida pre slanja lozinke, a u listi piše **Server nije potvrđen**; klikom se vidi stari i novi otisak i prihvata nov. Kad se promeni adresa, sačuvana lozinka ne ide na nju dok
  server nije potvrđen: isti server radi odmah, a za drugi se lozinka unosi ponovo. Važi i za API ključ TrueNAS-a i lozinku UPS-a. <!-- SERVER_TRUST_V1 -->
- Docker host koji se prijavljuje SSH ključem ponovo osvežava spisak kontejnera. <!-- SERVER_TRUST_V1 -->
- **Bezbednost:** backup i restore skripte, koje rade kao root, sada su u `/usr/local/lib/backplane` i aplikacija ne može da ih izmeni. Log restore-a je u
  `/var/lib/backplane-restore/restore.log`. Token prijave se više ne upisuje u Nginx log. <!-- ROOT_SCRIPTS_V1 -->
- **Bezbednost:** nove verzije svih biblioteka sa poznatim ranjivostima. Token prijave sada pravi PyJWT umesto napuštene biblioteke python-jose; postojeće prijave ostaju.
  Uklonjeno je 15-ak biblioteka koje kod ne koristi. Uz ovo ide ITventar 0.20.3 ili noviji: ažuriraj klijente u Admin → ITventar. <!-- DEPS_V1 -->
- **Tablet:** dugmad, polja i kalendar su veličine za prst, uspravno i položeno. U širokim tabelama dugmad stoje uz desnu ivicu, a sadržaj otvorenog reda staje na ekran. U inventaru su filteri iza
  dugmeta **Filteri**, a kolone koje ne staju prelaze u otvoren red. Isto važi i za ITventar 0.21.0: ažuriraj klijente u Admin → ITventar. <!-- TABLET_V1 -->
- **Tastatura:** u svakom dijalogu Enter prihvata, a Esc otkazuje. Esc i klik pored zatvaraju svaki meni, i na mapi mreže. U polju sa više redova Enter je nov red, a prihvata Ctrl+Enter.
  Dugme koje je u fokusu radi svoje, pa Enter na **Otkaži** otkazuje. <!-- KEYS_V1 -->
- Četvrti izvor za NAS: **WD My Cloud** preko SNMP-a (volumeni, diskovi, temperature, istorija, web interfejs). WD ne javlja stanje RAID-a, pa se kvar vidi kad NAS prestane da prijavljuje disk ili volumen. <!-- NAS_WD_V1 -->
- Kalendar zauzima ceo slobodan prostor na ekranu, i mesec i nedelja; u veći dan staje više zakazivanja. <!-- CAL_FILL_V1 -->
- Backup veće baze više ne prijavljuje neuspeh posle 30 sekundi iako je backup uspeo. Ni preuzimanje i otpremanje velikog fajla se više ne prekida. <!-- BACKUP_WAIT_V1 -->
- Patching se više ne prikazuje kao prazna stranica kad se otvori pre nego što je izabran tenant. Windows skripta se i preko WinRM-a uvek izvršava kao PowerShell, isto kao
  preko SSH-a (skripte koje počinju sa `@echo off` su tuda išle u cmd i nisu radile). Neispravan podatak u zahtevu daje poruku umesto greške servera. Uklonjen je kod koji se ne koristi. <!-- CLEANUP_V1 -->
- Otvorena strana je u meniju uvek u vidnom polju, a ikonica lupe se vidi u svakoj pretrazi. <!-- TABLET_V1 -->

## [1.5.0] — 2026-12-25

Mapa mreže, zajednička lista lokacija, mrežni uređaji bez nadzora, nadzor domena i utišavanje sajtova tokom patchinga.
Nadogradnja sa 1.4.0: `git pull`, pa `sudo bash install.sh` (baza se dopunjuje sama). Ruteri, svičevi i AP-ovi koji su dodati samo na mapi prelaze u
Mrežne uređaje, bez nadzora. Uz ovo izdanje ide ITventar 0.20.2: posle nadogradnje ažuriraj klijente u Admin → ITventar.

- **Mapa mreže** (nova stranica): skeniranje samo prepoznaje kako su mrežni uređaji, serveri, NAS i UPS povezani i crta mapu za svaku lokaciju, sa portovima,
  brzinom veze, optikom, protokom (tačke koje se kreću u smeru saobraćaja) i stanjem iz nadzora. Skenira se jedna po jedna lokacija, uz potvrdu. Kad uređaj
  padne, vidi se šta je iza njega. <!-- TOPOLOGY_V1 -->
- **Uređivanje mape:** uređaji se pomeraju i grupišu, a veze se dodaju, menjaju i brišu. Uređaj može da ima više veza, i više kablova ka istom uređaju, a linije same
  izbegavaju međusobno ukrštanje. Dodaju se i uređaji koje skeniranje nije uhvatilo, npr. običan svič ili internet. Ručne izmene ostaju i posle novog
  skeniranja. <!-- TOPOLOGY_EDIT_V1, TOPOLOGY_MULTI_V1 -->
- **Veze između lokacija** (npr. L3VPN): druga lokacija je jedna kartica, a uređaji ostaju na svojim mapama. Medijum veze može da bude i DAC ili VPN. <!-- TOPOLOGY_SITES_V1 -->
- **Lokacije:** zajednička lista se uređuje dugmetom **Lokacije** u Mrežnim uređajima, na mapi i u listi tenanata. Promena naziva važi svuda, a prazna lokacija ima svoju
  karticu i svoj tab na mapi. Lokacije i rackovi i dalje imaju svoju listu. <!-- LOCATIONS_V1 -->
- **Mrežni uređaj bez nadzora:** samo u listi i na mapi, bez provera, mejlova i obavezne IP adrese. <!-- LOCATIONS_V1 -->
- **Upiši u Mrežne uređaje** (mapa mreže): uređaji van nadzora koje je našlo skeniranje upisuju se u listu odjednom ili pojedinačno, a na mapi zadržavaju mesto i veze. <!-- TOPOLOGY_LIST_V1 -->
- **Isti naziv mrežnog uređaja** može da postoji na različitim lokacijama. Tada u mejlovima, Logovima i na Dashboard-u uz naziv piše i lokacija. <!-- DEVICE_NAME_V2 -->
- Protok na portovima mrežnih uređaja više ne pada na nulu posle restarta aplikacije ili uređaja: merenje koje nema sa čim da se uporedi ostaje prazno. <!-- IFACE_NULL_V1 -->
- **Sajtovi i servisi se utišavaju tokom patchinga:** u formi servisa je novo polje **Radi na serverima**. Dok se neki od izabranih servera ažurira ili
  restartuje, mejl za taj servis ne stiže, a merenja ne ulaze u dostupnost. <!-- PATCH_MUTE_V2 -->
- **Problem koji ostane posle patchinga se javlja:** server ili servis koji ne radi ni kad utišavanje istekne sada šalje mejl i pokreće pravila automatizacije.
  Do sada se takav pad video samo u aplikaciji.
- **Domeni** (nova stranica, grupa **Servisi**): istek registracije (30, 14, 7 i 1 dan ranije), DNS serveri i mejl zapisi (MX, SPF, DKIM, DMARC) sa
  objašnjenjem šta nije u redu, i obaveštenje kad ih neko promeni. Lista se sama pravi iz Sajtova i servisa; uz domen može da se upiše drugi
  mejl za obaveštenja. Datum isteka je i u Kalendaru, a problemi na Dashboard-u. Server aplikacije mora da ima izlaz na port 43. <!-- DOMAINS_V1 -->
- Nabavke: dodat račun u formi je pregledniji; naziv, veličina i ikonice su u jednom redu, a dugmad ispod.
- Slikanje računa: ivice papira se pouzdanije prepoznaju, i na svetlijem stolu, sa senkom preko papira i kad prst drži ivicu.
- Skeniranje telefonom: posle slanja se strana na telefonu sama zatvara, ako to pregledač dozvoljava.
- **Uputstvo u ITventaru:** klijent ima celo uputstvo sa slikama u meniju, na oba jezika, za svoju verziju. Posle prve prijave prozor ga predlaže i pokazuje gde je.
  Tekst je neutralan, bez ličnog obraćanja. <!-- ITVENTAR_GUIDE_V1 -->
- Inventar: promena taba više ne zastaje. Prvo se pomeri marker, pa se odmah zatim menja lista, uz kratko nestajanje stare, a velike liste se crtaju brže. <!-- TAB_FIRST_V1 -->
- ITventar i Inventar: poruke, objašnjenja i greške su neutralne, bez ličnog obraćanja. ITventar 0.20.2.

## [1.4.0] — 2026-12-23

Nadzor sajtova i servisa, nov Dashboard, otpis u dva koraka, web interfejs NAS-ova i pouzdaniji status servera.
Nadogradnja sa 1.3.0: `git pull`, pa `sudo bash install.sh` (baza se dopunjuje sama). Uz ovo izdanje ide ITventar 0.19.0: posle nadogradnje
ažuriraj klijente u Admin → ITventar.

- **Računi u nabavci** (Inventar i ITventar): slikaju se telefonom, a aplikacija iseče i ispravi papir i napravi PDF. Sa računara: **Skeniraj telefonom** prikaže
  QR kod, telefon bez prijave pošalje slike, a PDF se pojavi u formi. PDF ili slika mogu i da se prevuku u prozor. <!-- SCAN_V1 -->
- **Trajanje prijave** (Backplane i ITventar): do sada se produžavala bez kraja. Sada se bez **Ostani prijavljen** odjavljuješ posle 2 sata bez rada, a
  najkasnije 12 sati od prijave; sa njim prijava važi 30 dana (ITventar 14), bez produžavanja. Osvežavanje u pozadini se ne računa kao rad. Odjava i nova
  lozinka važe odmah, i za već otvorene strane. Posle nadogradnje svi se jednom prijavljuju ponovo. <!-- SESSION_LIMIT_V1 -->
- ITventar 0.19.0: klijenti posle nove verzije dobijaju prozor **Šta je novo**. Posle nadogradnje ažuriraj klijente u Admin → ITventar. <!-- ITVENTAR_NEWS_V1 -->
- Uvoz inventara iz Excela radi se samo iz Backplane-a; klijenti u ITventaru imaju samo izvoz. Dugme za izvoz ima natpis **Excel**.
- Kad je ITventar klijenta stariji od verzije koja ide uz Backplane, u njegovom inventaru stoji **upozorenje**; do sada se neka izmena mogla
  prećutno izgubiti. <!-- ITVENTAR_OLD_V1 -->
- Inventar tenanta koji je povezan sa ITventarom ima oznaku **ITventar povezan** (ranije samo „ITventar“).
- Liste u **Inventaru**: zaglavlje sa nazivima kolona stoji, a redovi se skroluju ispod njega. <!-- TABLE_FILL_V1 -->
- **Otpis u dva koraka** (Inventar i ITventar): nov tab **Otpis** sa podtabovima **Za otpis** i **Otpisani**. Otpisana oprema više nije
  u listama po vrsti. Uređaj mora prvo da se razduži; razduženje može odmah da ga pošalje u „Za otpis“. Otpis se potvrđuje za jedan ili više
  uređaja, uz datum i razlog (može da se dopuni i kasnije), i oslobađa mesta licenci. U Excelu je otpis na svom listu, a uvoz ne može da preskoči korake.  <!-- INVENTORY_WRITEOFF_V1 -->
- **Web interfejs NAS-a** se otvara kroz Backplane, dugmetom sa globusom u listi NAS-ova, kao kod mrežnih uređaja i servera. Adresa se
  nalazi sama (Synology 5001/5000, QNAP 443/8080, TrueNAS isto kao API), a drugi port se upisuje u formi NAS-a. <!-- NASWEB_V1 -->
- **Status servera više ne „skače“ nazad na offline.** Provera koja je krenula dok je server još bio ugašen mogla je da završi posle
  novije i upiše stari rezultat. Sada važi samo najnovija provera, i kod mrežnih uređaja, UPS-ova i NAS-ova. <!-- POLL_ORDER_V1 -->
- Server ili mrežni uređaj koji je bio offline, a odgovori na ručno osvežavanje, odmah je online (redovne provere i dalje traže dve uspešne).
  **Test** u listi servera osvežava i status u redu. Posle dodavanja i izmene provera kreće odmah. <!-- POLL_ORDER_V1 -->
- Liste servera, mrežnih uređaja, UPS-ova i NAS-ova i Monitoring osvežavaju se na 60 s, kad se veza sa aplikacijom ponovo uspostavi i
  kad se vratiš na karticu pregledača. <!-- LIVE_LIST_V1 -->
- Ispravka: obrisan opis, hostname ili korisnik servera se sada zaista briše; ranije je ostajala stara vrednost. <!-- SRV_CLEAR_V1 -->
- **Sajtovi i servisi** (nova stranica, grupa **Servisi** u meniju): nadzor sajtova (odgovor, HTTP kod, očekivani tekst, istek SSL sertifikata),
  portova i DNS zapisa, sa izborom DNS servera po servisu. Offline posle 3 neuspele provere zaredom; upozorenje 14 dana pre isteka sertifikata.
  Uz svaki servis stoje odziv, dostupnost za 24 h i 30 dana i istorija do godinu dana. Alarmi, Logovi, Automatizacija i Dashboard
  (kartica **Servisi**, Problemi) rade kao za ostale vrste. Nova dozvola **Upravljanje sajtovima i servisima**. <!-- SERVICES_V1 -->
- Sajt čiji server ne šalje međusertifikat dobija **upozorenje** sa nazivom sertifikata koji nedostaje, a ne offline: u pregledačima radi, ali
  u drugim programima ne mora. <!-- SERVICES_CHAIN_V1 -->
- Kad server aplikacije ostane bez interneta, provere javnih adresa se pauziraju, a po povratku veze stiže jedan mejl za ceo prekid. <!-- SERVICES_V1 -->
- **Dashboard:** brojevi u semaforima više nemaju okvire, nego tanke linije između, a iz kartice Zakazano je uklonjen broj servera sa
  dostupnim ažuriranjima (ostaju „čeka odobrenje“ i „za restart“). <!-- DASH_V4 -->
- Dok ne postoji nijedan tenant, strane vezane za tenanta (Inventar, Serveri, Mrežni uređaji i ostale) odmah nude pravljenje prvog.
  Do sada je Inventar bio prazan, a ostale su tražile izbor iz praznog spiska. Operater bez tenanta dobija poruku. <!-- TENANT_GATE_V1 -->
- **Nov raspored Dashboard-a:** levo su semafori u kartici **Oprema** (serveri, mrežni uređaji, UPS, NAS), sa mestom za sledeće grupe,
  a desno Problemi i ispod njih jedna lista **Zakazano**. <!-- DASH_V3 -->
- **Zakazano** spaja skripte, patching i zadatke iz Kalendara, po vremenu, sa izborom vrste. Nezavršen zadatak kom je prošao rok stoji
  na vrhu, crveno; klik na zadatak otvara njegov dan u Kalendaru. <!-- DASH_V3 -->
- **Dashboard:** uz CPU i RAM servera na kom radi aplikacija stoji i **Disk**. Prikazuje se najpunija particija koju aplikacija koristi,
  a prelaz mišem daje slobodan prostor na svakoj. <!-- HOST_DISK_V1 -->
- Izmena tenanata u Admin delu odmah se vidi u izboru tenanta na vrhu strane.

## [1.3.0] — 2026-12-22

Aplikacija se od ovog izdanja zove **Backplane** (do sada Server Manager). Funkcije su iste kao u 1.2.0.
Nadogradnja postojeće instalacije: `git pull`, pa `sudo bash scripts/rename_to_backplane.sh` (preimenuje i pokrene novu verziju;
folder repoa posle toga se zove `backplane`). Nova instalacija: `sudo bash install.sh`, kao i do sada. Uz ovo izdanje ide ITventar 0.15.3.

- **Server Manager se sada zove Backplane.** Novo ime je u interfejsu, mejlovima (naslov počinje sa `[Backplane]`, pa treba prilagoditi
  filtere u pošti), porukama, uputstvu i u nazivu CA fajla za preuzimanje. Podrazumevano ime pošiljaoca mejla se menja samo; ručno
  upisano ostaje. <!-- APP_NAME_V1 -->
- **Novo ime i u sistemu**: `/opt/backplane`, `/etc/backplane`, `/var/{lib,log,backups}/backplane`, baza, njena uloga, sistemski korisnik,
  PM2 proces, Nginx, sudoers i logrotate. Postojeća instalacija se prebacuje sa `sudo bash scripts/rename_to_backplane.sh`: skripta
  napravi kopiju, preimenuje, proveri i na grešku sama vrati staro. Kasniji povratak: `vrati.sh` u folderu koji ispiše. <!-- RENAME_V1 -->
- Stari backup-i (`servermanager_*.smbak`) se i dalje vide i vraćaju; novi se zovu `backplane_*.smbak`. Već uvezen CA sertifikat i
  Proxmox tokeni važe i dalje.
- Bezbednost: `.env` (lozinka baze i ključ za šifrovanje) posle prebacivanja može da čita samo aplikacija; na nekim instalacijama ga je
  mogao čitati svaki korisnik servera.

## [1.2.0] — 2026-12-21

Kalendar svih tenanata sa zadacima i podsetnicima, upozorenja na poklapanje poslova i nezavisni rasporedi patchinga.
Nadogradnja sa 1.1.0: `git pull`, pa `sudo bash install.sh` (baza se dopunjuje sama). Posle nadogradnje pogledaj rasporede patchinga
(vidi „Zakazivanje patchinga“). Uz ovo izdanje ide ITventar 0.15.1.

### Kalendar (nova stranica)
- **Kalendar** u glavnom meniju: zakazane skripte i patching svih tenanata kojima korisnik ima pristup, po mesecu ili nedelji,
  sa izborom tenanata i vrste. Boja označava tenant. <!-- GLOBAL_CAL_V1 -->
- Iz kalendara se zakazivanje dodaje (i za izabrani dan) i menja. Kalendar u Zakazivanju je zato uklonjen, a dugme **Kalendar** otvara
  ovaj, samo za izabrani tenant. <!-- ONE_CAL_V1 -->
- **Zadaci** (planer): plan za ekipu ili „Samo za mene“, sa vremenom ili za ceo dan, uz ponavljanje, napomenu i oznaku „Završeno“.
  Kod ponavljanja se menja ili briše samo jedan termin ili svi. <!-- PLANNER_V1 -->
- **Podsetnici** za zadatke, mejlom i u zvoncetu u aplikaciji, autoru i izabranim korisnicima. Svoj mejl svako upisuje u
  korisničkom meniju → **Moj mejl** (do sada superadmin nije mogao da ga upiše). <!-- REMINDERS_V1 -->

### Kolizije
- Kalendar i forma za zakazivanje upozoravaju kad se poslovi poklope na istom serveru: dve skripte, skripta i patching koji instalira
  (i preko ponoći), ili skripta toliko česta da ažuriranja nikad ne stignu na red. Trajanje se procenjuje iz ranijih izvršavanja.
  Za dva patchinga u isto vreme stoji napomena, jer rade jedan za drugim. „Samo provera“ i skripta nisu kolizija. <!-- COLLISIONS_V1 -->
- Zakazana skripta više ne kreće usred instaliranja ažuriranja ili restarta posle njega: čeka najviše 30 minuta, pa radi na slobodnim
  serverima, a za ostale stiže mejl. <!-- COLLISIONS_V1 -->

### Zakazivanje patchinga
- **Rasporedi su nezavisni**: svaki radi nad serverima koji u njemu pišu, „Svi serveri tenanta“ ili „Izabrani serveri“. Do sada je
  raspored za izabrane servere te servere neprimetno izuzimao iz rasporeda za ceo tenant. Pojma „politika“ više nema. Pri nadogradnji
  raspored koji instalira na svim serverima, a neke je preskakao, postaje raspored za servere koje je i do sada obuhvatao; „Samo
  provera“ počinje da važi za sve. <!-- PATCH_PLAIN_V1 -->

### Datum i vreme
- Svuda `21.12.2026` i `14:05` (24 sata), bez obzira na jezik aplikacije i pregledača: u prikazu, u poljima za unos, u mejlovima
  i u izvozu logova. Polja za datum i vreme imaju svoj prozorčić za izbor, a može i da se kuca. <!-- H24_V1 -->

### Izgled
- Marker klizi sa stavke na stavku u svim izborima „jedan od više“, kao u inventaru: filteri i prikaz u kalendaru, vrsta rasporeda, periodi na
  grafikonima, kategorije logova, tabovi. Boje su ostale iste. <!-- SLIDE_GROUP_V1 -->

### Ispravke
- **Zakazivanje, kalendar:** česti rasporedi (npr. na 5 ili 30 minuta) nestajali su posle 500 termina i zatrpavali nedeljni prikaz.
  Sada su jedna stavka po danu, sa brojem izvršavanja. <!-- GLOBAL_CAL_V1 -->
- **Inventar:** prelazak sa tenanta povezanog sa ITventarom na nepovezanog ostavljao je potpuno praznu stranicu do
  osvežavanja. Nepoznat API put sada vraća grešku 404, a ne početnu stranicu. <!-- INVENTORY_SWITCH_FIX -->

## [1.1.0] — 2026-12-21

Nov modul Inventar, ITventar (isti inventar kao zasebna aplikacija za klijente) i prikaz inventara na telefonu.
Nadogradnja sa 1.0.5: `git pull`, pa `sudo bash install.sh` (baza se dopunjuje sama).

### Inventar (nov modul)
- **Infrastruktura → Inventar**: oprema po tenantu, sa korisnikom (osoba ili mesto), lokacijom, odeljenjem i
  statusom (Zadužen, Slobodan, Na servisu, Otpisan). ID se predlaže sam, a istorija zaduženja se čuva trajno.
  Nova dozvola **Upravljanje inventarom**. <!-- INVENTORY_V1 -->
- **Vrste opreme**: računari, monitori, štampači, skeneri, multifunkcijski uređaji, serveri, mrežni uređaji, NAS, UPS,
  IP i mobilni telefoni, svaka sa svojim poljima. Svaka firma može da ima svoje oznake u ID-u.
  <!-- INVENTORY_KINDS_V1, INVENTORY_NET_V1, INVENTORY_PHONES_V1 -->
- **Brojevi telefona**: operater, SIM kartica, tarifa i trajanje ugovora, sa zaduženjem i istorijom kao kod uređaja. <!-- INVENTORY_PHONES_V1 -->
- **Tabovi u dva reda**: gore grupe (Radna mesta, Štampa i skeniranje, Infrastruktura, Telefonija, Rezervni delovi,
  Licence, Nabavke, Dokumenti), a ispod vrste opreme u izabranoj grupi. <!-- INVENTORY_GROUPS_V1 -->
- **Revers i razduženje** u PDF-u, sa logom i adresom firme, za jedan ili više uređaja. Izdavanje samo menja
  zaduženje; dokument može da se poništi. <!-- INVENTORY_DOCS_V1 -->
- **Rezervni delovi** po količini: ulaz, izlaz (sa uređajem u koji je deo ugrađen) i popis, uz neobavezan minimum za
  upozorenje. <!-- INVENTORY_PARTS_V1 -->
- **Licence za softver**: broj mesta, dodela uređaju ili osobi, dobavljač, datumi, automatsko obnavljanje
  (mesečno ili godišnje) i šifrovan ključ. <!-- INVENTORY_LICENSES_V1, LICENSE_RENEWAL_V1 -->
- **Nabavke**: račun u PDF-u se čuva jednom, a na njega se vezuju uređaji, licence i rezervni delovi.
  Nov unos ide u dva koraka (podaci, pa nabavka), a korak nabavke traži izbor, makar i „Bez računa“. <!-- INVENTORY_WIZARD_V1, INVENTORY_PURCHASES_V1 -->
- **Excel**: izvoz otvorenog taba ili celog inventara u jednom fajlu, sa padajućim listama, koji može da se izmeni i
  uveze nazad; prazna tabela za popunjavanje. Uvoz prvo prikazuje pregled izmena i spornih redova. Licence sa ključevima
  izvozi samo superadmin, uz lozinku. <!-- INVENTORY_EXCEL_V2 -->
- Kad dvoje ljudi menja isti uređaj, drugi dobija obaveštenje šta je promenjeno, umesto da prepiše prvog.
  Lista se osvežava uživo. <!-- INVENTORY_REV_V1, INVENTORY_LIVE_V1 -->
- **Na telefonu**: kartice umesto tabele, tabovi koji se prevlače, filteri iza jednog dugmeta i krupnija dugmad. <!-- PHONE_V1, TABS_EDGE_V1 -->

### ITventar (inventar za klijente)
- Inventar kao samostalna aplikacija, folder `itventar/`: svaki klijent ima svoj Docker kontejner i bazu na ITventar
  serveru (vidi `itventar/README.md` i `itventar/CHANGELOG.md`).
- **Admin → ITventar**: pravljenje, gašenje i brisanje klijenata iz Server Managera. Inventar povezanog tenanta
  radi direktno nad ITventarom tog klijenta. <!-- ITVENTAR_HOST_V1, ITVENTAR_DELETE_V1 -->
- **Prenos postojećeg inventara** pri povezivanju: sve, sa istorijom, ključevima licenci i računima. Stara kopija ostaje u
  Server Manageru dok se ne obriše. <!-- INVENTORY_TRANSFER_V1 -->
- **Više firmi po klijentu**: prikaz „Sve firme“ i prenos uređaja, delova i licenci iz firme u firmu. <!-- INVENTORY_FIRMS_V1 -->
- **Ažuriranje jednim klikom**: nova verzija stiže uz svaki update Server Managera. <!-- ITVENTAR_PUSH_V1 -->
- **Backup klijenata** (Admin → Backup): svake noći i na dugme, vraćanje jednim klikom, i mejl kad noćni backup ne
  uspe. <!-- ITVENTAR_BACKUP_V1, ITVENTAR_NOBACKUP_V1 -->
- **Prijava u dva koraka** i blokada posle pogrešnih pokušaja. <!-- LOGIN_MFA_V1 -->

### Interfejs
- Marker aktivne stavke klizi sa jedne stavke na drugu, u meniju i u tabovima inventara. <!-- SLIDE_MARKER_V1 -->

### Ispravke
- **Logovi:** „Učitaj više“ je ponavljao iste redove umesto da učita starije, a pretraga u Logovima svih tenanata nije
  filtrirala listu. <!-- LOGS_MORE_V1 -->
- **Logovi:** filteri „Od datuma“ i „Do datuma“ nisu radili, ni u listi ni u CSV izvozu. <!-- LOGS_DATES_V1 -->
- **Forme:** dugmad (Otkaži, Sačuvaj…) su u svim formama stalno vidljiva u dnu prozora, a poruka o grešci se sama dovodi
  u vidno polje. <!-- MODAL_FOOTER_V1 -->
- **Forme:** kad se sadržaj promeni, gornja ivica prozora stoji, a visina se menja animirano, umesto da prozor skače. <!-- MODAL_RESIZE_V1 -->
- Dugmad koja rade kao tabovi više ne trepnu belim okvirom pri prelasku i ne menjaju veličinu. <!-- BTN_BORDER_V1 -->
- **Inventar:** meni za izvoz u Excel na užem prozoru više ne prelazi preko bočne trake. <!-- INVENTORY_EXPMENU_V1 -->
- **Automatizacija, ESXi:** restart i gašenje hosta nisu radili na samostalnom ESXi-ju („The operation is not
  supported on the object“). Ako host odbije restart, VM-ovi koji su pre toga ugašeni ponovo se uključuju. <!-- ESXI_PRIV_V1 -->
- **Operateri:** forma za izmenu je dozvole za skripte, servere, SSH ključeve i mrežne uređaje prikazivala kao
  isključene, pa ih je čuvanje brisalo (greška od prevoda, i u 1.0.5). <!-- PERM_FORM_FIX -->

## [1.0.5] — 2026-12-16

Interfejs na engleskom i srpskom, nova kategorija NAS, automatizacija na događaje cele aplikacije,
nov izgled i Dashboard, hardver i stanje RAID-a servera. Nadogradnja sa 1.0.0: `git pull`, pa
`sudo bash install.sh` (baza se dopunjuje sama).

### Jezik
- Interfejs na **engleskom** (podrazumevano) i srpskom; izbor jezika u korisničkom meniju i na
  prijavi. Jezik se pamti po korisniku (važi na svakom računaru); nalozi koji su postojali pre
  prevoda ostaju na srpskom. Prevedeno: meni, prijava, zajedničke komponente, Dashboard, Serveri
  (spisak, forma, Monitoring, SSH ključevi, VM/kontejneri, terminal, procesi), Mrežni uređaji, UPS,
  NAS, Skripte, Izvršavanje, Automatizacija, Zakazivanje (lista, kalendar, opis rasporeda rečima),
  Patching, Alarmi, Logovi (i svi tenanti, sa nazivima svih audit akcija), Infrastruktura
  (lokacije, prostorije, rackovi, uređaji, kablovi, logički prikaz, modeli uređaja) i
  Administracija (tenanti, operateri, SMTP, backup/restore i ekran tokom restore-a). Tip kabla i
  boja čuvaju se kao i do sada, prevode se samo pri prikazu. Format datuma i vremena je isti na oba
  jezika (9. 12. 2026. 14:05); po jeziku se menjaju samo nazivi dana i meseci.
- Superadmin bira jezik operatera pri kreiranju i izmeni naloga (novi operater: engleski).
- Poruke o greškama koje vraća server (nije pronađen, već postoji, nije dozvoljeno, provere
  unosa…) stižu na jeziku korisnika; na srpskom su ispravljene kvačice („pronađen“, „već“).
- Razlozi upozorenja (CPU/RAM/Disk iznad praga, greške i odbačeni paketi na portovima, stanja
  UPS-a, problemi pool-ova i diskova na NAS-u) prikazuju se na jeziku korisnika — u listama, na
  Dashboardu i u Logovima, i za zapise od ranije.
- Patching: dijagnoza neuspelog ažuriranja (uzrok, detalj, savet), greške provere i restarta i
  napomene po serveru u istoriji zakazanog patchinga prikazuju se na jeziku korisnika.
- Mejlovi (sažetak promena statusa, izveštaj o izvršavanju, zakazani patching, test SMTP-a) šalju
  se na jeziku primaoca; jezik se bira za svaku adresu na strani Alarmi. Postojeći primaoci
  dobijaju srpski, novi podrazumevano engleski.
- Ekran tokom vraćanja backup-a: koraci i poruke o grešci restore skripte na jeziku korisnika.
- Nazivi izvršavanja koje pokreće automatizacija („[Automatizacija] …“) na jeziku korisnika i u
  mejlu; stranica „Web interfejs nije dostupan“ (web proxy) na oba jezika.
- Korisničko uputstvo na engleskom (`docs/uputstvo/en/`); u srpskom uputstvu dodat deo o jeziku. U Logovima su dodati nazivi i za akcije koje ih ranije nisu imale (pravila automatizacije,
  otkazivanje skripte, automatski SSH ključ, blokirana prijava).
- Ispravka: uključivanje/isključivanje pravila automatizacije brisalo je izabrani server na kome
  se skripta izvršava (pravilo se vraćalo na „server događaja“).

### Izgled
- Grafikoni istorije (Monitoring) sa površinom u gradijentu, linijom sa blagim sjajem i tooltipom
  sa svim serijama; zajednička komponenta za sve buduće grafikone.
- Trake za procente u gradijentu boje stanja; sve kartice se ka dnu stapaju sa pozadinom i blago
  izranjaju pri otvaranju stranice.
- Liste mrežnih uređaja, UPS-a i NAS-a izgledaju kao lista servera (u kartici). Mrežni uređaji su
  grupisani po lokaciji u zasebne kartice sa naslovom, brojem uređaja i brojem problema; naslovi
  sekcija na listi servera i pregledu statusa su usklađeni (veći i svetliji).
- Prstenovi za CPU/RAM/Disk izabranog servera (Monitoring), u bojama serija iz grafikona (žuto i
  crveno na pragovima), u kvadratnim karticama; OS / uptime / mreža / procesi desno od njih.
- Traka na vrhu stranica i kontrole u njoj (pretraga, filteri, izvoz) providne sa zamućenjem;
  red sa detaljima (mrežni uređaji, UPS, NAS) glatko se razmotava i smotava.
- Bedževi stanja i tipa (Proxmox, Hyper-V, ESXi, Docker…) u neon stilu; tačka kod Offline sporo trepće.
- Širina kolona u svim listama (serveri, mrežni uređaji, UPS, NAS, Patching, VM-ovi, skripte,
  zakazivanje, automatizacija, SSH ključevi, korisnici, tenanti, pregled statusa) podešava se ručno
  (prevlačenje ivice zaglavlja; dupli klik = najmanja širina u koju sadržaj staje); kolona ne može
  biti uža od najšireg sadržaja; širine se pamte u pregledaču, uz dugme za vraćanje podrazumevanih.
  Preostali prostor uzima prazna kolona ispred akcija, pa prevlačenje ivice menja tačno tu kolonu.
  Trake (CPU/RAM/Disk kod servera, opterećenje i baterija kod UPS-a, pool-ovi kod NAS-a) šire se
  zajedno sa kolonom; CPU/RAM/Disk su podrazumevano široke 200 px.
- Monitoring: svaki grafikon ima izbor perioda 30 min / 24 h / 72 h (ranije fiksno poslednjih 60
  merenja); podaci iz detaljnih merenja i rollup-a, svedeni na ~300 tačaka.
- Ispravka: prvo merenje posle restarta servisa (i posle reboot-a servera) upisivalo je brzinu
  mreže 0, pa je grafikon pokazivao lažan pad na nulu -- sada se upisuje „nema podatka“ i linija
  se spaja preko te tačke. Mali saobraćaj (ispod 10 KB/s) prikazuje se sa decimalama, i na osi
  grafikona i u listama (ranije sve „0 KB/s“).
- Ispravka: NAS grafikoni su za svaki period izgledali isto kad istorije ima manje od izabranog
  perioda -- vremenska osa sada uvek pokriva ceo period.
- Zelena (Online, trake, prstenovi) i žuta na trakama usklađene sa ostatkom aplikacije; traka
  baterije kod UPS-a ima isti gradijent kao ostale trake.
- Razmotavanje i smotavanje reda sa detaljima (mrežni uređaji, UPS, NAS) više ne gubi frejmove:
  visina prati stvarni sadržaj, podaci koji stignu naknadno se prvo iscrtaju pa se red glatko
  produži, a pri zatvaranju se sadržaj ne osvežava.
- Mrežni uređaji: status je druga kolona (kao kod servera), naziv uzima preostali prostor, ostale ujednačene;
  tipovi „Router“ i „Switch“. Patching: kolona „Zakazano“ (ranije „Automatika“).
- Ispravka: nijanse `brand-300`/`400` nisu postojale u Tailwind konfiguraciji, pa ~38 linkova i
  oznaka nije imalo predviđenu indigo boju.

- Aktivna stavka sidebara sa gradijentom sleva nadesno; padajući meniji se stapaju sa sadržajem
  ispod i izranjaju pri otvaranju — uključujući sve izbore u formama i filterima (sopstvena
  komponenta umesto nativnog `<select>`).
- Grupe u sidebaru se otvaraju i zatvaraju animirano.
- Kartica unutar kartice (npr. brojači na Dashboard-u) izranja zajedno sa roditeljem, umesto da
  kasni za njim.
- Font aplikacije je **Outfit** (ide uz aplikaciju, bez CDN-a). Ranije zadati Inter se nije
  učitavao, pa se prikazivao sistemski font.
- Interfejsi mrežnih uređaja imaju bedž **Up / Down** (umesto Online / Offline), istog izgleda.
- Ispravka: tačka u bedžu Offline / Down nije treptala (animacija nije postojala u CSS-u); bedževi
  na Dashboard-u sada koriste isti `StatusBadge` kao liste (treptanje i sjaj).

### UPS
- Novi izvor podataka **SNMP** (RFC 1628 UPS-MIB, v2c i v3): mrežne kartice UPS-ova i MikroTik
  ruteri sa UPS-om na USB/serijskom portu. Profil (RFC 1628 / MikroTik) se prepoznaje automatski
  po `sysObjectID`; za MikroTik se „na bateriji“ zaključuje iz ulaznog napona (< 100 V).

### NAS (nova kategorija)
- Stranica **NAS** u sidebaru, četvrti red na Dashboard-u, prekidači alarma po tenantu, dozvola
  „Upravljanje NAS uređajima“ i kategorija NAS u Logovima.
- Prvi izvor: **TrueNAS** preko REST API ključa (bez SSH-a). Pool-ovi (stanje, raspored,
  popunjenost, scrub), diskovi (stanje, greške R/W/C, temperatura, serijski broj) i alarmi sa NAS-a.
- Upozorenja: problem sa pool-om, greške diska i scrub-a, popunjenost i temperatura preko praga
  (globalni pragovi 80 % / 50 °C, podesivi po NAS-u), aktivni alarmi NAS-a.
- Svaki nov problem sa pool-om šalje jedan mejl odmah, a oporavak jedan mejl; novi alarmi NAS-a
  (WARNING+) idu u zbirni mejl i u Logove.
- Drugi izvor: **Synology** preko SNMP-a (v2c/v3): volumeni i storage pool-ovi, diskovi (stanje,
  health, loši sektori, temperatura, uloga), temperatura sistema, napajanje, ventilatori i oznaka
  dostupnog DSM ažuriranja. Izvor TrueNAS se u formi zove „TrueNAS Core (REST API)“.
- Treći izvor: **QNAP** preko SNMP-a (v2c/v3, QTS 5): volumeni i RAID grupe, diskovi (SMART,
  temperatura, serijski broj, global spare, ekstenzije), ventilatori, napajanja, temperature CPU-a
  i sistema, verzija firmvera i oznaka dostupnog ažuriranja. Stariji QTS (4.2.x) se čita iz osnovnog
  NAS-MIB-a (volumeni, diskovi, temperature, uptime).
- Detalji NAS-a isti za sve izvore: ista polja sistema i iste kolone tabela Skladište i Diskovi;
  podatak koji izvor ne daje prikazuje se kao „—“.
- NAS u racku: povezivanje NAS-a iz nadzora sa stavkom u racku (kao UPS); stavka bez sopstvene
  veze (npr. ekstenzija diskova) preuzima status lampicu glavne stavke preko „Povezano sa“.
- Istorija u detaljima NAS-a: popunjenost volumena/pool-ova, temperature (najtopliji disk, CPU,
  sistem) i load, za 24 h / 7 d / 30 d / 90 d. Temperature CPU-a i sistema se od sada čuvaju.

### Serveri
- Klik na server u listi otvara **hardver i sistem**: tačan OS i verzija, kernel, procesor, jezgra, RAM,
  diskovi i particije (Linux, Windows, Hyper-V, Proxmox, ESXi). Čita se jednom dnevno
  (sa pool-om ili RAID-om na 10 min), posle restarta servera i na dugme. <!-- SYSINFO_V1 -->
- U istom prikazu: kom **ZFS pool-u** (Proxmox) ili **RAID volumenu** (Windows/Hyper-V dinamički diskovi,
  Storage Spaces) pripada svaki disk, stanje pool-a/RAID-a (Online / Upozorenje / Offline, isto za sve
  sisteme) i zauzeće Proxmox storage-a. <!-- POOL_BADGE_V1 -->
- **Upozorenja za pool-ove i diskove** (Proxmox, Windows, Hyper-V): neispravan pool ili RAID — hitan mejl,
  jednom; greške na disku i pun Proxmox storage — upozorenje. Novi događaji za automatizaciju i prekidač
  na strani Alarmi. <!-- SYSINFO_RAID_V1 -->

### Patching i zakazivanje
- Jedno patching pravilo može da važi za sve servere tenanta ili samo za izabrane; obrisan server se
  sam uklanja iz pravila. <!-- PATCH_MULTI_V1 -->
- Dugme **Kopiraj** kod patching pravila i pravila automatizacije otvara novo pravilo sa istim
  podešavanjima. <!-- RULE_COPY_V1 -->
- Uključivanje i isključivanje u listama je vizuelni prekidač.

### Automatizacija
- Pravila reaguju na **događaje cele aplikacije** (serveri, Docker kontejneri, patching, mrežni
  uređaji, UPS, NAS, izvršavanja), uz izbor resursa (svi ili izabrani), uslov „traje duže od N
  min“, vremenski prozor i grupe pravila sa prekidačem. Tab **Događaji** pokazuje svaki događaj i
  ishod po pravilu (30 dana).
- **Koraci u pravilu**, redom, sa izborom „stani“ ili „nastavi“ pri neuspehu: **skripta** na
  serveru događaja ili na jednom ili više izabranih servera (sledeći korak čeka kraj skripte),
  **Sačekaj N min** (preživljava restart), **webhook** (Opšti JSON, n8n, Slack, Microsoft Teams,
  Telegram; URL i zaglavlja čuvaju se šifrovano) i **mejl** (primaoci alarma tenanta na svom jeziku
  ili posebne adrese, odmah). Tekst sa zamenama `{{event}}`, `{{resource}}`, `{{value}}` i dr.
- Ograničenje okidanja pravila na sat (podrazumevano 10), dugme **Test** u formi (šta bi se
  izvršilo, bez izvršavanja), ishod po koraku u tabu Događaji, pravilo prekinuto restartom
  aplikacije označeno je kao takvo. Za pravljenje pravila više nije potrebna nijedna skripta.
- Ispravka: restart Server Managera dok traje patching servera mogao je da označi ažuriranje kao
  neuspešno (iako je nastavilo na serveru), da pre vremena ponovo pokrene pauzirane automatske
  updatere i da pošalje lažan „Patching neuspešan“; sada se praćenje posle starta samo nastavlja.
- **Redosled servera** prevlačenjem mišem: u koraku skripte (uz izbor „istovremeno“ ili „redom,
  jedan po jedan“) i u patching politici za izabrane servere (redosled = red čekanja uz „Paralelno
  servera“).
- Novi koraci: **restart servera**, **gašenje servera** (Linux i Windows; Proxmox i ESXi preko API-ja,
  prvo uredno VM-ovi pa host; VM koji se ne ugasi u roku zadržava host upaljenim), **restart Docker
  kontejnera** i **provera ažuriranja**. Server Manager ne može da ugasi ni restartuje server ni
  hipervizor na kome sam radi. <!-- AUTO_POWER_V1 -->
- **Mejl kad pravilo ne uspe** (koji korak, na kom serveru i zašto), odmah i na jeziku primaoca:
  prekidač po pravilu, podrazumevano uključen i za postojeća pravila; za restart i gašenje uvek.
- **Ulančavanje pravila**: pravilo može da se pokrene kad se završi drugo pravilo (uspešno, neuspešno ili
  oba), na istom serveru ili uređaju. Zaštita od petlje, najviše 5 pravila u lancu, bedž „posle: …“ u
  listi, ceo lanac u tabu Događaji. Pri brisanju se bira samo to pravilo ili ceo lanac iza njega.
  <!-- AUTO_CHAIN_V1 -->
- Novi događaji: **Ima novih ažuriranja**, **Potreban restart servera** (oba jednom, ne pri svakoj
  proveri) i **Disk u kvaru** na NAS-u. <!-- AUTO_EVENTS_V5 -->
- Napomena: restart i gašenje Proxmox, ESXi i Hyper-V hostova iz pravila nisu provereni na pravoj opremi;
  za nestanak struje hipervizori treba sami da prate UPS (npr. NUT).

### Dashboard
- Nov raspored: semafori na levoj polovini, desno **jedna lista problema** za servere, mrežne uređaje,
  UPS i NAS (razlog, od kada traje, filter po vrsti); ispod **zakazane skripte** i **zakazani
  patching** iz svih tenanata; na dnu ekrana tabela **događaja**. Kartice se po
  potrebi šire preko stranice: događaji nagore, problemi i zakazivanja nadole. Sat i
  opterećenje aplikacije su u redu sa naslovom. <!-- DASH_V2 -->
- Brojevi u semaforima osvežavaju se uživo (ranije tek pri ponovnom otvaranju stranice).
- Slanje izveštaja o izvršavanju mejlom je sada uz izvršenu skriptu u tabeli događaja.

### Ispravke
- Dashboard: upozorenje u listi problematičnih mrežnih uređaja ponovo može da se odbaci (X) —
  upis odbacivanja je padao u bazi, pa se red samo vraćao. <!-- DISMISS_DEV_V1 -->
- Klik na problematičan server ili mrežni uređaj (Dashboard i pregled po statusu) otvara listu tačno
  na tom uređaju: red dolazi u vidno polje i kratko zasvetli, a mrežni uređaj se i razmota. <!-- ROW_FOCUS_V1 -->

### Poznata ograničenja
- Patching za RHEL i Alpine je pripremljen, ali nije testiran.
- Proxmox i ESXi su podržani kao pojedinačan host (bez klastera i vCenter-a sa više hostova).
- TrueNAS SCALE od verzije 25.04 nije podržan (nema više REST API).
- Dinamički diskovi se prepoznaju samo na Windows-u na engleskom jeziku; hardverski RAID se ne vidi.
- Upozorenja za RAID i Storage Spaces u kvaru proverena su na simuliranim podacima.
- Prijava preko LDAP-a / Active Directory-ja nije podržana.

## [1.0.0] — 2026-12-04

Prvo izdanje. Obuhvata sve što je razvijeno od jula 2026: nadzor servera, mrežnih uređaja i
UPS-ova, operacije nad serverima, infrastrukturu i administraciju. Detaljan opis je u
`docs/uputstvo/`.

### Serveri
- Linux i Windows preko SSH-a (lozinka, ključ ili oboje, opcioni sudo); Windows i Hyper-V sa
  automatskim prelaskom na WinRM kada SSH ne radi, uz oznaku „fallback“ u listi.
- Hipervizori: Proxmox (API token), ESXi (pyVmomi), Hyper-V; inventar VM-ova i kontejnera na
  5 minuta, „Dodaj kao server“, ručno povezivanje VM-a sa server unosom.
- Docker hostovi: kontejneri po stack-u, opciono praćenje i alarmi po stack-u ili kontejneru.
- Nadzor uživo: CPU, RAM, svi diskovi, uptime, mreža, procesi; pragovi upozorenja globalno i po
  serveru (CPU tek posle 3 uzastopna merenja), razlog upozorenja u listi i mejlu.
- Web terminal, lista procesa sa trenutnim CPU %, restart servera, automatski prelazak sa lozinke
  na SSH ključ.
- Web interfejs servera i iLO/iDRAC/IPMI kartice kroz Server Manager.

### Mrežni uređaji
- SNMP v2c i v3: dostupnost, interfejsi (stanje, brzina, MAC, greške, discards), `sysDescr`,
  prepoznavanje modela preko `sysObjectID`.
- Upozorenja po portu: greške u 2 od 3 merenja, discards ≥ 100/min u 15 min, sa histerezom; mejl
  za upozorenja po uređaju.
- Web interfejs uređaja kroz Server Manager (Nginx proxy portovi, http i https sa lokalnom CA,
  pristup vezan za korisnika i IP adresu, kolačići odvojeni po portu).

### UPS
- Izvori NUT (Synology, QNAP, Linux) i ViewPower (Windows), sa automatskim pronalaženjem UPS-a u
  ViewPower-u.
- Statusi na mreži / na bateriji / prazna baterija / upozorenje / offline; hitni mejlovi za
  bateriju i povratak struje; naknadno otkrivanje kratkih prekida napajanja (ViewPower).

### Operacije
- Biblioteka skripti, paralelno izvršavanje sa živim izlazom, tvrdi timeout, otkazivanje koje
  prekida proces na serveru.
- Patching (Debian/Ubuntu, Windows, Hyper-V): provera, izbor paketa, primena nezavisna od veze sa
  aplikacijom, restart sa proverom povratka, odobrenje superadmina po serveru, dijagnoza grešaka.
- Objedinjeno zakazivanje skripti i patchinga: raspored bez pisanja crona, „Jednom“, kalendar,
  politike patchinga po tenantu i serveru, prednost skripti nad patchingom.
- Automatizacija: skripte na događaje (offline, oporavak, CPU/RAM/disk, neuspela skripta), sa
  izborom servera na kome se skripta izvršava i cooldown-om; utišana za vreme patchinga.

### Obaveštenja i logovi
- Zbirni mejl po tenantu na 5 minuta (grupisano, sa imenom tenanta, nizom promena i VM serverima
  ispod hipervizora); prekidači po tenantu i po uređaju.
- Audit log svih akcija i događaja, sa filterima i CSV izvozom; čuva se 30 dana.

### Infrastruktura
- Lokacije → prostorije → rackovi, uređaji po U pozicijama sa prevlačenjem, stanje portova iz
  SNMP-a.
- Biblioteka modela uređaja (JSON definicije, prikaz prednje ploče), generički modeli.
- Pečovanje: kablovi na prednjoj i zadnjoj strani, modul i oznaka porta, trace kroz patch panele.

### Administracija i rad aplikacije
- Tenanti, operateri sa dozvolama po tenantu, SMTP sa test slanjem.
- Backup (`.smbak`) sa ključem za šifrovanje zaštićenim backup lozinkom; restore sa ekranom
  napretka, zaključanim interfejsom i automatskim vraćanjem ako ne uspe.
- `install.sh` za instalaciju i nadogradnju (zadržava `.env`, idempotentna šema, build frontenda,
  PM2 posle PostgreSQL-a, health check).
- Pomoć u interfejsu za pravila koja nisu očigledna.
- Dokumentacija: `docs/arhitektura.md`, `docs/ui-obrasci.md`, korisničko uputstvo.

### Poznata ograničenja
- Patching za RHEL i Alpine je pripremljen, ali nije testiran.
- Proxmox i ESXi su podržani kao pojedinačan host (bez klastera i vCenter-a sa više hostova).
- SNMP čita univerzalne MIB-ove (IF-MIB, SNMPv2-MIB); podaci specifični za proizvođača dolaze
  kasnije.
- UPS samo preko NUT-a i ViewPower-a (bez SNMP kartice).
- Prijava preko LDAP-a / Active Directory-ja nije podržana.
- Interfejs je samo na srpskom.

## [0.9.0] — 2026-12-03

Uvedeno verzionisanje (`backend/app/version.py`, verzija na prijavi i na `/health`). Sve pre toga
razvijalo se kao jedna verzija bez oznake.
