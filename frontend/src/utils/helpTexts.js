// src/utils/helpTexts.js -- HELP_V1 (3.12.2026)
// Tekstovi pomoci u interfejsu (komponenta <HelpBox topic="..." />), na jednom mestu da se lako menjaju.
// **tekst** = podebljano. Osnova i za korisnicku dokumentaciju.

export const HELP = {
  reports: {   // REPORTS_V1
    title: 'Kako se računa izveštaj?',
    items: [
      '**Dostupnost** je vreme bez prekida u odnosu na vreme kad je nadzor radio. Planirani prekidi je ne spuštaju, a zaokružuje se naniže.',
      'Kad se uređaj vrati, gleda se njegov **uptime**. Ako je radio sve vreme, pukla je samo veza, pa se prekid ne računa. UPS i servisi ne javljaju uptime.',
      '**Prekid** u izveštaju je jedan događaj: uređaji koji padnu u razmaku od 5 minuta broje se zajedno, npr. kad nestane struje. Rad UPS-a na bateriji nije prekid.',
      '**Značajan prekid** traje duže od 15 minuta i pogađa server, NAS, sajt ili servis, ili bar 5 uređaja, ili bilo šta što nije radilo 8 sati. Klijent njih vidi po imenu, a od manjih samo broj.',
      '**Opis prekida** se sam sastavlja: „Nestanak struje“ kad je UPS na istoj lokaciji bio na bateriji, „Oprema je bila bez napajanja“ kad je zajedno ugašeno više uređaja. Razlog upisan u Prekidima ima prednost.',
      '**Planirani prekidi** su samo padovi koje potvrđuje zadatak u Kalendaru ili ažuriranje i restart servera. Zadatak za ceo dan mora da pominje uređaj ili lokaciju.',
      '**Preporuke** aplikacija predlaže iz trenutnog stanja: pun disk (85 %) ili NAS (80 %), baterija UPS-a, domen koji ističe za 60 dana. Menjaš ih po želji, a sačuvaju se kad preuzmeš PDF.',
      '**Intervencije** se čuvaju odmah i vezane su za datum, pa ih upisuj kad ih uradiš: ući će u svaki izveštaj koji taj datum pokriva.',
      '**Godišnji izveštaj** je za kalendarsku godinu. Dostupnost se računa od kada postoji evidencija prekida, i taj datum piše u PDF-u.',
    ],
  },
  errorLogs: {   // ERRORLOG_V1
    title: 'Kako rade Logovi grešaka?',
    items: [
      'Na 5 minuta se sa Linux i Windows servera čitaju **greške, upozorenja i neuspele prijave**, a na Docker hostovima i greške iz kontejnera. Ceo log ostaje na serveru.',
      'Iste poruke su **jedan red** sa brojem ponavljanja. Klik na red pokazuje poslednje zapise i log oko tog vremena.',
      '**Hitnost** određuju naša pravila, a ne nivo iz loga, jer Windows kao grešku upisuje i bezazlene stvari. Neprepoznato je „Pratiti“ i nikad se ne sakriva samo.',
      'Zapisi oko gašenja i podizanja servera ne prave problem, osim hitnih.',
      '**Utišaj** ili **Promeni hitnost** važi za taj server, tenant ili sve. „Rešeno“ se samo vrati u listu ako se ponovi, a posle 7 dana bez ponavljanja red se sam zatvara.',
      'Pun disk, visok RAM, RAID, patching, sajtovi i padovi servera **nisu ovde**, jer imaju svoje mesto.',
    ],
  },
  outages: {   // OUTAGES_V1
    title: 'Kako radi evidencija prekida?',
    items: [
      'Ovde ostaje zapisano **šta je palo, kada i koliko je trajalo**, i kad se uređaj kasnije obriše. Za razliku od Logova, ne briše se posle 30 dana.',
      'Početak je poslednja uspešna provera pre pada, pa se vreme potvrde ubraja u prekid. Upozorenja (npr. pun disk) nisu prekid.',
      'Pad tokom patchinga ili restarta sam dobija oznaku **planirano**. Možeš i ručno da je uključiš ili isključiš.',
      '**Bez veze** znači da je uređaj po uptime-u radio, samo se nije video. **Ugašen** znači da je stvarno bio isključen ili restartovan. **Nedostupan**: ne zna se.',
      'Prekidi sa **iste lokacije** koji su se desili zajedno stoje u jednom redu. Klik na red pokazuje pojedinačne uređaje, a razlog ide celoj grupi.',
      '**Razlog** se upisuje dugmetom u redu, ili za više prekida odjednom kad ih štikliraš, npr. posle nestanka struje.',
      'Dok sama aplikacija ne radi, o uređajima se ništa ne zna. Ti periodi su navedeni iznad liste.',
    ],
  },
  domains: {   // DOMAINS_V1
    title: 'Kako radi nadzor domena?',
    items: [
      'Lista se sama pravi iz **Sajtova i servisa**: www.firma.rs i mail.firma.rs daju jedan domen, firma.rs. Kad obrišeš poslednji servis, nestaje i domen. „Dodaj domen“ je samo za domene bez servisa, npr. samo za mejl.',
      'Upozorenje na istek registracije stiže **30, 14, 7 i 1 dan ranije**, i kad istekne. Datum se vidi i u Kalendaru.',
      'Promena DNS servera, MX, SPF, DMARC ili registrara stiže mejlom sa starom i novom vrednošću, tek kad je potvrdi i druga provera.',
      '**Mejl zapisi:** zeleno je u redu, žuto može bolje, crveno treba popraviti. To se vidi samo ovde, ne šalje mejl i ne menja status.',
      'Obaveštenja idu primaocima alarma tenanta. Uz domen možeš da upišeš **drugi mejl**, pa za njega idu samo tamo.',
      'Tuđ domen (npr. sajt provajdera) isključi u izmeni: „Prati ovaj domen“.',
    ],
  },
  services: {   // SERVICES_V1
    title: 'Kako radi nadzor sajtova i servisa?',
    items: [
      '**Sajt** proverava da li adresa odgovara i, ako upišeš, da li stranica sadrži određeni tekst. Tako se vidi i kad se umesto sajta otvara greška ili prazna strana.',
      '**Port** proverava samo da li se servis odaziva (npr. mejl, RDP, baza). **DNS** proverava da li ime ima zapis i, ako upišeš, da li je vrednost očekivana.',
      'Offline se javlja tek posle **3 neuspele provere zaredom**. Dostupnost računa svaku proveru, pa i kratak prekid malo spušta procenat.',
      'Za https adrese prati se istek SSL sertifikata: upozorenje stiže 14 dana ranije, ili koliko upišeš.',
      'Sve se proverava sa servera na kom radi aplikacija. Ako interni DNS za sajt daje internu adresu, izaberi **Javni DNS** da se proverava javna.',
      'Kad taj server ostane bez interneta, provere javnih adresa se pauziraju. Kad se veza vrati, stiže jedan mejl za ceo prekid.',
    ],
  },
  calendar: {   // GLOBAL_CAL_V1
    title: 'Kako radi kalendar?',
    items: [
      'Svaka kockica je jedan raspored tog dana. Zadrži pokazivač na danu da vidiš nazive i vremena.',
      'Prikazuje zakazane skripte i patching svih tenanata kojima imaš pristup. Boja označava tenant, a menja se u Admin → Tenanti.',
      'Klik na tenant prikazuje samo njega; možeš da izabereš i više njih. „Svi tenanti“ poništava izbor.',
      '**Zadatak** je plan za ljude (npr. zamena diska), a **zakazivanje** aplikacija izvršava sama. Zadatak „Samo za mene“ ne vidi niko drugi.',
      'Podsetnik za zadatak stiže u zvonce i mejlom. Svoju adresu upisuješ u korisničkom meniju → Moj mejl.',
      'Klik na dan otvara termine tog dana: raspored možeš da urediš ili pokreneš odmah, a kod prošlih termina vidiš rezultat. Tu je i „Novo zakazivanje“ za taj datum.',
      'Crveni okvir znači da se dva posla poklapaju na istom serveru. Klik na dan pokazuje sa čime i šta će se desiti.',
      '**×N** znači da se isti raspored tog dana izvršava N puta.',
    ],
  },
  schedules: {
    title: 'Kako radi zakazivanje?',
    items: [
      'Svaki raspored pripada jednoj kategoriji: **Skripte** (pokreće skriptu na izabranim serverima) ili **Patching** (proverava ili primenjuje ažuriranja).',
      'Raspored može biti ponavljajući (dnevno, nedeljno, mesečno, na svakih N minuta ili sati) ili **jednom** — jednokratni raspored se posle pokretanja sam pauzira.',
      'Pauziran raspored se ne izvršava, ali ostaje sačuvan. „Pokreni odmah“ radi i dok je pauziran.',
      '**Patching čeka skriptu:** dok se na serveru izvršava skripta, ili ako je zakazana u narednih 30 minuta, ažuriranja se ne instaliraju.',
      '**Skripta čeka patching** ako je instaliranje ili restart već u toku, najviše 30 minuta. Posle toga radi samo na slobodnim serverima, a za ostale stiže mejl.',
      'Mejl se šalje po podešavanju svakog rasporeda (alarm na grešku ili uvek izveštaj), primaocima sa stranice „Alarmi“.',
    ],
  },
  webproxyCa: {
    title: 'Kako da uvezem CA sertifikat?',
    items: [
      `Web interfejsi uređaja na **https** (ESXi, Proxmox, iLO…) otvaraju se preko https porta ${__APP_NAME__}-a. Bez uvezenog CA sertifikata browser pokazuje upozorenje koje možeš da preskočiš preko „Advanced“.`,
      '**Windows (Chrome, Edge, i Firefox koji koristi sertifikate Windows-a):** dupli klik na preuzeti fajl → Install Certificate → Current User → „Place all certificates in the following store“ → **Trusted Root Certification Authorities** → Finish.',
      '**Firefox (sopstvena lista):** Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import → označi „Trust this CA to identify websites“.',
      'Za sve računare u domenu CA može da se rasporedi preko GPO-a (Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities).',
      `CA je lokalna za ovaj ${__APP_NAME__} i služi samo za njegove proxy portove. Posle uvoza otvori web interfejs ponovo.`,
    ],
  },
  patchScope: {   // PATCH_PLAIN_V1
    title: 'Koje servere obuhvata zakazani patching?',
    items: [
      'Raspored radi nad serverima koji u njemu pišu: **Svi serveri tenanta** (i oni koji se kasnije dodaju) ili **Izabrani serveri**. Rasporedi ne utiču jedan na drugi.',
      'Ako više rasporeda obuhvata isti server, svi se izvršavaju, redom kojim su zakazani. Dva se nikad ne izvršavaju istovremeno u istom tenantu.',
      'Da nijedan raspored ne dira neki server, uključi „Bez automatskog patchinga“ (Patching → server → Zakazano).',
      'Na serverima gde primenu odobrava superadmin, raspored koji nije sačuvao superadmin samo proverava ažuriranja.',
      'Primena ne počinje ako do kraja trajanja ostaje manje od 30 minuta, a restart se ne radi posle isteka trajanja.',
    ],
  },
  inventory: {   // INVENTORY_V1
    title: 'Kako radi inventar?',
    items: [
      '**Zadužen** uređaj ima osobu ili mesto (vaga, portir, laboratorija…). **Slobodan** nema korisnika, a ranija zaduženja ostaju u istoriji — klik na red.',
      'Svaka vrsta opreme ima svoj **tab**, a tabovi su grupisani: gore je grupa, ispod vrsta. Filteri i pretraga važe za sve tabove, a revers može da obuhvati različite vrste (npr. laptop i monitor).',
      '**ID** se predlaže sam: datum unosa, oznaka vrste (npr. LT, MN) i sledeći broj tog dana. Može da se upiše i drugi, a oznake se menjaju u **Spiskovima**.',
      '**Rezervni delovi** se vode po količini. Ulaz, izlaz i popis menjaju stanje, a kod izlaza može da se izabere uređaj u koji je deo ugrađen. Upozorenje postoji samo ako je upisan minimum.',
      '**Licence** su samo evidencija, bez upozorenja na istek. Jedna dodela (uređaj, osoba ili oboje) zauzima jedno mesto. Ključ je šifrovan, vidi ga samo ko sme da menja inventar, a svaki prikaz ostaje u logovima.',
      '**Nabavke:** račun u PDF-u se čuva jednom, a na njega se vezuje sve što je kupljeno (uređaji, licence, rezervni delovi). Pri unosu je nabavka drugi korak: postojeća, nova ili oznaka da nema računa. Naknadno se vezuje u tabu Nabavke.',
      '**Otpis** ide u dva koraka: razdužen uređaj se dugmetom **Za otpis** prebacuje u tab Otpis, a tamo se otpis potvrđuje, i za više uređaja odjednom. Dok nije potvrđen, uređaj može da se vrati u slobodne. **Brisanje** je samo za pogrešan unos.',
      '**Revers i razduženje** se izdaju u tabu Dokumenti ili iz otvorenog reda uređaja. Dokument sam menja zaduženje, a PDF ostaje isti i kad se uređaj kasnije izmeni.',
      '**Excel:** izvozi se samo otvoreni tab ili ceo inventar, sa po jednim listom za svaki tab.',
      { only: 'import', text: '**Uvoz:** izvezeni fajl može da se izmeni i uveze nazad. Kod rezervnih delova se promenjena količina uvozi kao popis. Uvoz prvo pokaže šta je novo, a šta se menja. Prazna ćelija briše taj podatak, kolona koje nema ga ne dira, a uređaj kog nema u fajlu ostaje kakav jeste.' },
      'Osobe su samo spisak i nisu nalozi aplikacije. Dupla ili pogrešno napisana imena se spajaju u **Spiskovima**.',
    ],
  },
  topology: {   // TOPOLOGY_V1
    title: 'Kako radi mapa mreže?',
    items: [
      '**Skeniraj** pita mrežne uređaje na otvorenoj lokaciji (samo čitanje) koga vide na svojim portovima i od toga pravi njenu mapu. Ručne izmene ostaju.',
      'Svaka **lokacija** mrežnih uređaja ima svoju mapu. Serveri, NAS i UPS su na mapi uređaja na koji su povezani.',
      'Boja linije je brzina (siva do 10G, **plava** 10G i brže), **žuta** je optika, **roze** DAC, a **ljubičasta** VPN. **Isprekidana** je pretpostavljena veza (iz MAC tabela), a **tačkasta** bežična. Oznaka na ivici kartice je port tog uređaja.',
      'Isprekidan žuti okvir je uređaj koji nije u nadzoru, a neki sused ga je prijavio. Svič koji se nikome ne predstavlja ne može da se vidi.',
      'Broj u uglu kartice su računari, telefoni i ostalo što nije u nadzoru, a povezano je na taj uređaj.',
      'Tačke na linijama su **protok** u pravom smeru: brže i gušće znači više saobraćaja.',
      'Klik na mrežni uređaj ga **raširi** sa pravim portovima i vezama do njih, a klik na liniju otvara podatke o vezi.',
      '**Prati VLAN** ističe kuda izabrani VLAN prolazi i gde staje. VLAN-ovi se čitaju pri skeniranju.',
      'Kad uređaj padne, crven je on, a sivi su uređaji iza njega.',
      '**Preuzmi PDF** pravi dokument sa celom mapom lokacije, za klijente i saradnike. IP adrese ulaze samo ako se izaberu.',
    ],
  },
};
