# 16. Domeni

Stranica **Servisi → Domeni** prati ono što se lako zaboravi: kada ističe registracija domena i da li su DNS i mejl zapisi u redu.
Za dodavanje i izmenu potrebna je dozvola „Upravljanje sajtovima i servisima“.

## Odakle dolazi lista

Domeni se ne unose dvaput. Lista se sama pravi iz **Sajtova i servisa** (poglavlje 15): `https://www.firma.rs` i `mail.firma.rs`
daju jedan domen, `firma.rs`. IP adrese i interna imena se preskaču. Kad se obriše poslednji servis za neki domen, nestaje i domen,
zajedno sa onim što je uz njega upisano.

- **Dodaj domen** je samo za domen koji nema sajt ili servis u listi, npr. ako služi samo za mejl.
- Za **tuđ domen** (npr. prati se sajt nekog provajdera) u izmeni isključi **Prati ovaj domen**. Tada nema ni provera ni obaveštenja.

## Istek registracije

Registrar, datum isteka i status čitaju se jednom dnevno iz baze registra. Upozorenje stiže **30, 14, 7 i 1 dan ranije**, i kad
registracija istekne. Kad se domen produži, stiže potvrda sa novim datumom. Datum se vidi i u Kalendaru.

Neki registri (npr. za `.eu` i `.de`) ne objavljuju datum isteka. Tada u listi piše **nema datuma**, a datum se upisuje ručno u
izmeni domena. Upozorenja rade isto.

## Mejl zapisi

Zapisi se proveravaju na sat vremena, uvek preko javnog DNS-a. Boja pokazuje stanje, a klik na red objašnjenje i sam zapis.

| Zapis | Čemu služi | Crveno ili žuto kad |
|---|---|---|
| **MX** | Gde stiže mejl za domen | – (bez MX zapisa domen ne prima mejl, pa je sve sivo) |
| **SPF** | Ko sme da šalje mejl u ime domena | ga nema, ima ih više, dozvoljava svima, traži više od 10 DNS upita ili nema stroži kraj |
| **DKIM** | Potpis mejla | nema ključa za upisani selektor |
| **DMARC** | Šta primalac radi sa lažnim mejlom | ga nema, nije ispravan ili je `p=none` (samo nadzor) |

DKIM ne može da se nađe samo na osnovu domena: potreban je i **selektor**. Aplikacija proba uobičajene (Microsoft 365, Google i
druge). Ako ne nađe nijedan, tačka je siva, a selektor može da se upiše u izmeni domena.

Loši mejl zapisi se vide samo ovde: ne šalju mejl i ne menjaju status domena.

## Promene

Ako neko promeni DNS servere, MX, SPF, DMARC ili registrara, stiže mejl sa starom i novom vrednošću. Promena se javlja tek kad je
potvrdi i druga provera, oko 10 minuta kasnije, da kratka smetnja u DNS-u ne bi dizala lažnu uzbunu. Spisak promena je u detaljima domena.

## Kome stižu obaveštenja

Podrazumevano primaocima alarma tenanta, po prekidačima **Domeni** u **Alarmi** (poglavlje 9). U polje **Obaveštenja na drugi mejl**
može da se upiše jedna ili više adresa: tada obaveštenja za taj domen idu **samo** na njih.

Događaji domena mogu da pokrenu i pravilo u Automatizaciji (poglavlje 8).

## Statusi

| Status | Značenje |
|---|---|
| **U redu** | Domen postoji i ne ističe uskoro |
| **Uskoro ističe** | Do isteka registracije ima najviše 30 dana |
| **Problem** | Registracija je istekla ili domen ne postoji |
| **Čeka proveru** | Još nije dobijen nijedan odgovor |

Ako registracija stalno piše „WHOIS server ne odgovara“, verovatno firewall ne pušta server aplikacije na **port 43**.
