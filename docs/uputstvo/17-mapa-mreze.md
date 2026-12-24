# 17. Mapa mreže

Stranica **Mapa mreže** pokazuje kako su uređaji povezani: koji je na kom portu, šta radi, a šta ne. Mapu svi vide, a za skeniranje i
izmene potrebna je dozvola „Upravljanje mrežnim uređajima“.

## Skeniranje

**Skeniraj** pita sve mrežne uređaje iz nadzora koga vide na svojim portovima. Uređaji se samo čitaju, ništa se na njima ne menja.
Posle toga se mapa napravi sama. Skeniranje ponovi kad se u mreži nešto promeni; ono se ne pokreće samo.

Ako neki uređaj nije odgovorio ili nije nađeno gde je povezan, iznad mape stoji žuto upozorenje. Klik na njega otvara spisak.

## Šta je na mapi

Na mapi su mrežni uređaji, serveri, NAS i UPS. Računari, telefoni i ostalo su samo **broj** u uglu uređaja na koji su povezani.

- **Svaka lokacija ima svoju mapu**, po polju Lokacija na mrežnom uređaju (poglavlje 3). Serveri, NAS i UPS su na mapi uređaja na koji su povezani.
- Veza ka drugoj lokaciji je kartica sa njenim imenom. Dvoklik na nju otvara tu mapu.
- **Oznaka na ivici kartice** je port tog uređaja.

| Oznaka | Značenje |
|---|---|
| Puna linija | Potvrđena veza: uređaji su se međusobno prijavili (LLDP) |
| Isprekidana linija | Pretpostavljena veza, izvedena iz MAC tabela |
| Tačkasta linija | Bežična veza |
| Siva linija | Veza sporija od 10 Gb/s; tamnija siva je ispod 1 Gb/s ili nepoznata brzina |
| Plava, deblja linija | Veza od 10 Gb/s ili brža |
| Dupla linija | Optika |
| Žuta linija | Upozorenje na portu: greške ili odbačeni paketi |
| Isprekidan okvir | Uređaj van nadzora |

**Port na uređaju ima samo jednu vezu.** Ako se na istom portu vidi više uređaja, mapa jedan stavlja na port, a ostale iza njega. Kad ne može da se odredi
koji je prvi, svi idu iza kartice **Zajednički port**.

**Optika** se crta samo kad bar jedan od dva uređaja javi da je u portu optički modul. Neki uređaji to ne javljaju, pa obična linija ne znači sigurno bakar.
Tačna brzina i model uređaja su u podacima koji se otvore klikom.

**Svič van nadzora?** znači da se više uređaja vidi međusobno, a između njih nema ničega iz nadzora. Skeniranje tada pretpostavlja da je tu svič.

## Kad uređaj padne

Uređaj koji ne radi je **crven**, a uređaji iza njega koji zbog toga nisu dostupni su **sivi**. Tako se vidi gde je uzrok.

## Kretanje po mapi

- Točkić miša ili dugmad u uglu menjaju uvećanje. Prevlačenje praznog dela pomera mapu.
- **Pretraga** traži po nazivu i IP adresi, na svim lokacijama.
- Klik na uređaj otvara podatke i ističe put do početne tačke. **Otvori u listi** vodi na njegovu stranicu.
- Strelica na ivici kartice skuplja sve što je iza tog uređaja.

## Uređivanje

Klikni **Uredi**. Izmene se čuvaju odmah, a **Poništi** (Ctrl+Z) vraća poslednje pomeranje.

- **Pomeranje:** prevuci uređaj. Shift i prevlačenje po praznom delu bira više uređaja, a Ctrl i klik dodaje još jedan. **Izaberi granu** bira
  uređaj i sve iza njega.
- **Portovi prate raspored:** kad uređaj prevučeš iznad onog na koji je povezan, veza i oznake portova pređu na drugu ivicu. Kad su u istoj visini, prelaze na bočnu.
- **Magnet** poravnava uređaj sa ostalima dok ga pomeraš. Isključuje se dugmetom, a dok držiš Alt ne radi ni kad je uključen.
- **Grupa:** klikni **Grupiši**, zatim na uređaje koje želiš zajedno, pa **Napravi grupu**. Iza njih se pojavi obojena pozadina. Klik na nju ili na naziv otvara naziv i boju, a kad se ona
  prevuče, pomera se cela grupa. Uređaj može da bude samo u jednoj grupi.
- **Okvir** sa jednom linijom mapa pravi sama kad je iza istog uređaja pet ili više krajnjih uređaja. Klik na okvir nudi **Razdvoj** i **Pretvori u grupu**.
  Razdvojen okvir se vraća dugmetom **Složi u okvir** u podacima uređaja iza kog su.
- **Početna tačka** je uređaj od kog mapa kreće. Aplikacija ga bira sama, a može da se izabere i drugi. Tada se raspored slaže iz početka.
- **Dugme sa strelicom ukrug** (Složi ponovo) vraća automatski raspored. Grupe ostaju.

### Veze

- **Izmena:** klikni na liniju. Može da se promeni uređaj na koji vodi, port, medijum (bakar, optika, bežično) i brzina. **Automatski** znači da važi ono što
  javljaju uređaji. Kad se pretpostavljena veza sačuva, postaje potvrđena.
- **Nova veza ili premeštanje:** pređi mišem preko uređaja i prevuci **+** na drugi uređaj. Ako prvi već ima vezu, forma nudi da se ona ukloni. Isto može i
  dugmetom **Izmeni vezu** u podacima uređaja.
- **Brisanje:** **Obriši vezu** u formi. Obrisana veza se ne vraća ni posle novog skeniranja.
- **Ručne izmene veza** iznad mape je spisak svega što je promenjeno. **Vrati** poništava izmenu.

### Uređaji koje skeniranje nije uhvatilo

Dugme **+ Uređaj** otvara formu sa dva dela:

- **Van nadzora:** običan svič, internet, oprema provajdera i slično. Upiši naziv i vrstu, i na koji je uređaj i port povezan. Ako je skeniranje na tom portu našlo
  druge uređaje, oni sami prelaze iza novog.
- **Iz nadzora:** serveri, NAS i UPS uređaji koje aplikacija prati, a skeniranje im nije našlo mesto.

Kad skeniranje pretpostavi svič, izaberi njegovu karticu i klikni **Upiši uređaj**: pravi uređaj staje na to mesto, sa svim vezama. Ručno dodat uređaj nema
status, jer ga aplikacija ne prati.

Novo skeniranje ne dira ručne izmene, položaje, grupe i početnu tačku. Uređaj koji se prvi put pojavi dobija mesto pored onog na koji je povezan.

Mapa ne menja povezivanje u rackovima (poglavlje 10).
