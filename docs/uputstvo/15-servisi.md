# 15. Sajtovi i servisi

Stranica **Servisi → Sajtovi i servisi** proverava ono što korisnici koriste: da li se sajt otvara, da li se servis odaziva i da li
je DNS zapis ispravan. Server može da radi, a sajt na njemu da bude oboren, pa se jedno ne vidi iz drugog. Za dodavanje i izmenu
potrebna je dozvola „Upravljanje sajtovima i servisima“.

## Šta može da se proverava

| Vrsta | Šta se proverava | Primer |
|---|---|---|
| **Sajt** | Da li adresa odgovara, HTTP kod, očekivani tekst na stranici, istek SSL sertifikata | `https://www.firma.rs` |
| **Port** | Da li se servis odaziva na portu | mejl server (25, 993), RDP (3389), baza |
| **DNS** | Da li ime ima zapis (A, AAAA, CNAME, MX, TXT, NS) i da li je vrednost očekivana | MX zapis domena |

Provera ide sa servera na kom radi aplikacija, pa mogu da se prate i interni servisi do kojih on ima pristup.

## Dodavanje

**Dodaj servis**, pa izaberi vrstu i upiši naziv i adresu. Dugme **Proveri** odmah pokazuje rezultat, pre čuvanja.

- **Očekivani tekst** (sajt): tekst koji mora da postoji na stranici, npr. naziv firme. Hvata slučaj kad server odgovara, ali umesto
  sajta daje praznu stranu ili tuđ sadržaj. Tekst koji stranica naknadno učitava kroz JavaScript se ne vidi.
- **Očekivani HTTP kod** (sajt): prazno znači 200–399. Za stranicu koja traži prijavu upiši npr. `401`.
- **Upozorenje pre isteka** (https): prazno znači 14 dana, 0 znači da se istek ne prati.
- **Proveravaj SSL sertifikat** (https): isključi samo za uređaje i interne servise sa sopstvenim sertifikatom.
- **DNS server:** podrazumevano isti koji koristi server aplikacije. Ako interni DNS za sajt daje internu adresu, a hoćeš da se
  proverava javna, izaberi **Javni**.
- **Provera na svakih:** podrazumevano 60 sekundi, najmanje 30.
- **Radi na serverima** (opciono): serveri od kojih servis zavisi. Aplikacija ih ne pogađa sama. Za sajt iza reverse proxy servera
  izaberi i web server i proxy.

## Statusi

| Status | Značenje |
|---|---|
| **Online** | Poslednja provera je uspela |
| **Upozorenje** | Servis radi, ali SSL sertifikat uskoro ističe ili server ne šalje međusertifikat |
| **Offline** | 3 provere zaredom nisu uspele; razlog stoji ispod statusa |

Dok se neuspele provere broje, status ostaje isti, a razlog se već vidi. Istekao ili neispravan sertifikat znači **Offline**, jer
pregledač takav sajt ne otvara bez upozorenja.

**Dostupnost** je procenat uspešnih provera u poslednja 24 sata i 30 dana. U nju ulazi svaka provera, i ona koja nije dovela do
statusa Offline. Klik na red otvara istoriju: dostupnost po periodima (zeleno, žuto, crveno) i vreme odziva, do godinu dana.

**„Server ne šalje međusertifikat“** znači da na sajtu nije instaliran ceo lanac sertifikata. Pregledači ga sami dopune, pa se sajt
otvara, ali drugi programi (`curl`, veze između servera, neke mobilne aplikacije) prijavljuju grešku. Rešava se na serveru sajta: uz
sertifikat se postavi i `.ca-bundle` fajl koji je izdavač poslao.

## Kad server aplikacije nema internet

Tada bi svi javni sajtovi izgledali kao da ne rade. Zato aplikacija prvo proveri sopstvenu vezu: ako interneta nema, provere javnih
adresa se pauziraju, status ostaje isti i to vreme ne ulazi u dostupnost. Kad se veza vrati, stiže **jedan mejl** za ceo prekid (kraći
od 2 minuta se samo upisuje u Logove).
Interni servisi se za to vreme proveravaju kao i obično.

## Tokom patchinga

Dok se neki od servera iz polja **Radi na serverima** ažurira ili restartuje, uz status stoji oznaka „patching“. Promene statusa se
upisuju u Logove, ali mejl ne stiže, pravila automatizacije se ne pokreću, a merenja iz tog perioda ne ulaze u dostupnost. Ako servis ne
radi ni kad utišavanje istekne (poglavlje 6), mejl stiže tada. Servis bez izabranih servera se ne utišava.

## Obaveštenja

Mejl za servis koji ne radi i za oporavak ide po prekidačima u **Alarmi** (poglavlje 9), u zbirnom mejlu. Prekidač **Mejl za
upozorenja** u formi gasi samo upozorenja za sertifikat tog sajta. Događaji „ne radi“, „u upozorenju“ i „ponovo radi“ mogu da pokrenu
i pravilo u Automatizaciji (poglavlje 8).
