# 9. Alarmi, mejlovi i logovi

## Alarmi (mejl obaveštenja)

Stranica **Alarmi** podešava, po tenantu, kome i kada se šalju mejlovi. Podešavanja može da menja
korisnik sa dozvolom „Upravljanje serverima“; ostali ih samo vide.

Da bi mejlovi uopšte stizali, superadmin mora da podesi SMTP server (Admin → SMTP).

**Email alarmi uključeni** je glavni prekidač tenanta: kada je isključen, za tenant se ne šalje
ništa.

**Primaoci** — spisak email adresa. Bez ijedne adrese mejlovi se ne šalju ni kada su alarmi
uključeni. Za svaku adresu se bira **jezik mejlova** (English / Srpski) — pri dodavanju i kasnije u
listi; isti sažetak se šalje svakom primaocu na njegovom jeziku.

**Kada slati alarme:**

| Grupa | Prekidači |
|---|---|
| Serveri | Server ode offline · Server se oporavi · Upozorenje (prekoračen prag CPU/RAM/disk, greške na disku) · Problem sa pool-om/RAID-om i oporavak (odmah, jednom) |
| Mrežni uređaji | Uređaj ode offline · Uređaj se oporavi · Upozorenje (greške na portu) |
| UPS | Na bateriji / prazna baterija (odmah) · Oporavak i povratak struje (odmah) · Nedostupan · Upozorenje (zameni bateriju, preopterećenje, bypass) |
| NAS | Problem sa pool-om i oporavak (odmah, jednom) · Upozorenje · Novi događaj sa NAS-a · Nedostupan · Oporavak |
| Sajtovi i servisi | Ne radi (3 neuspele provere zaredom) · Ponovo radi · Upozorenje za SSL sertifikat |
| Domeni | Istek registracije (30, 14, 7 i 1 dan ranije, istek, produženje) · Promena DNS servera, mejl zapisa ili registrara |
| Izvršavanje skripti | Neuspešno izvršavanje · Izveštaj posle svakog izvršavanja |

Pored prekidača tenanta, svaki server, mrežni uređaj, NAS i https sajt ima svoj prekidač **Mejl za upozorenja**.
On gasi samo mejlove za upozorenja tog uređaja; offline i oporavak idu po prekidačima tenanta.
Docker kontejneri koji se prate koriste prekidače za servere.

## Zbirni mejl

Promene statusa se ne šalju svaka posebno. Na svakih 5 minuta stiže **jedan mejl po tenantu**
sa svim promenama iz tog perioda:
- grupisano: prvo offline, pa upozorenja, pa oporavci
- uz svaki uređaj ime tenanta, u obliku „[Tenant] Server“; ime tenanta je i u naslovu mejla
- ako je uređaj u tom periodu menjao status više puta, vidi se ceo niz promena i njihov broj
- ako je pao hipervizor, njegovi VM serveri se prikazuju ispod njega

Zato mejl za pad uređaja stiže sa kašnjenjem do 5 minuta, plus vreme potrebno da se pad potvrdi
(vidi „Statusi“ u poglavlju 1).

**Izuzeci koji se šalju odmah:** UPS na bateriji, prazna baterija, povratak struje i kratak prekid
napajanja (poglavlje 4), kao i problem sa pool-om na NAS-u (poglavlje 12) ili pool-om/RAID-om servera (poglavlje 2) i njegov oporavak. Odmah stiže i mejl da je server aplikacije
bio bez interneta (poglavlje 15).

Za vreme patchinga server i servisi na njemu ne šalju mejlove o promeni statusa; ako problem ostane, mejl stiže posle (poglavlje 6). Zakazani rasporedi
imaju sopstveno podešavanje mejla (poglavlje 7), ali koriste iste primaoce i isti glavni prekidač.

## Prekidi

Stranica **Prekidi** pamti šta je palo, kada i koliko je trajalo: serveri, mrežni uređaji, NAS, UPS, sajtovi i
servisi. Za UPS se beleži i rad na bateriji. Evidencija se ne briše posle 30 dana kao Logovi, a prekid
ostaje u njoj i kad se uređaj obriše.

- **Period, vrsta uređaja i pretraga** su iznad liste. Vide se i prekidi koji su počeli ranije, a trajali su u tom periodu.
- **Početak** je poslednja uspešna provera pre pada. Upozorenja (npr. pun disk) nisu prekid.
- **Planirano:** pad tokom patchinga ili restarta sam dobija tu oznaku. Ako uređaj ostane nedostupan i
  posle toga, oznaka je žuta i na njoj piše do kada je bilo planirano. Može da se uključi i isključi ručno.
- **Razlog** (npr. „nestanak struje“) se upisuje dugmetom u redu. Za više prekida odjednom ih štikliraj, pa izaberi **Upiši razlog**.
- **Nadzor nije radio:** periodi kad je sama aplikacija bila ugašena ili bez interneta, pa se za to vreme o uređajima ne zna.

Pri prvoj nadogradnji preneti su prekidi iz Logova, dakle najviše 30 dana unazad.

## Logovi

Stranica **Logovi** prikazuje sve što se desilo u tenantu: akcije korisnika (prijave, izmene,
pokretanja, brisanja) i događaje sistema (promene statusa, alarmi, zakazana izvršavanja,
patching).

- **Filteri po kategoriji:** Sve, Serveri, Mrežni uređaji, Mapa mreže, UPS, NAS, Servisi, Prekidi, Patching, Skripte, Zakazivanje,
  Prijave, Terminal, SSH ključevi, Tenant/Korisnici.
- **Pretraga** (korisnik, ID, tekst), **Status** (uspešno / neuspešno), **Od datuma** i **Do
  datuma**.
- Klik na red otvara detalje: ko, sa koje IP adrese, nad čim i sa kojim rezultatom (npr. promena
  statusa sa razlogom, trajanje prekida, server, skripta, port web proxy-ja).
- **Izvezi CSV** izvozi logove prema trenutnim filterima.

Superadmin ima i **Admin → Logovi (svi tenanti)**, sa istim filterima za sve tenante zajedno.

Logovi i istorija izvršavanja skripti čuvaju se **30 dana**.

## Česte situacije

**Ne stižu mejlovi.** Proveri redom:
1. SMTP je podešen (Admin → SMTP) i test mejl („Pošalji test“) stiže.
2. Na stranici Alarmi je uključen glavni prekidač i postoji bar jedan primalac.
3. Uključen je prekidač za tu vrstu događaja.
4. Za upozorenja: na uređaju je uključen „Mejl za upozorenja“.
5. Server nije bio u patchingu.
6. Mejl nije u spam folderu.

**Previše mejlova zbog jednog uređaja.** Uređaj menja status oko praga ili ima nestabilnu vezu.
Podigni prag tog servera, isključi mejl za upozorenja tog uređaja, ili reši uzrok (kabl, port,
mreža).
