# 18. Izveštaji

U meniju **Izveštaji** su mesečni izveštaj za klijenta i evidencija prekida od koje se on pravi.

## Mesečni izveštaj

PDF na jednoj strani za izabranog tenanta: dostupnost sistema, broj incidenata, planirani radovi, dostupnost po vrsti opreme, dani u mesecu, održavanje i preporuke.

1. Izaberi **mesec** i **jezik izveštaja**. Ponuđen je poslednji ceo mesec za koji ima podataka. Ako mesec još traje, izveštaj pokriva period do sada.
2. Pregledaj **preporuke**. Aplikacija ih predlaže iz trenutnog stanja opreme, a ti ih menjaš, brišeš ili dodaješ.
3. Ako klijent treba da vidi pojedinačne incidente, uključi **Dodaj spisak svih incidenata u PDF**. Bez toga vidi samo broj i dane.
4. **Preuzmi PDF**. Preporuke se tada sačuvaju, pa isti izveštaj možeš da napraviš ponovo.

**Kako se računa**

- **Dostupnost** je vreme bez prekida u odnosu na vreme kad je nadzor radio, za opremu koja je sada pod nadzorom. Planirani radovi je ne spuštaju. Zaokružuje se naniže, pa 100,00 % znači da prekida
  stvarno nije bilo.
- **Incident** je jedan događaj. Uređaji koji padnu u razmaku od 5 minuta broje se zajedno, kao i uređaj koji ponovo padne do 10 minuta posle povratka.
- Ako planirani radovi potraju duže od planiranog, ostatak se broji kao incident. To možeš da promeniš u Prekidima.
- **Rad na UPS-u** nije incident, nego stoji u delu Održavanje.

**Kad se nešto preporučuje:** disk servera od 85 %, prostor na NAS-u od 80 %, UPS koji javlja lošu bateriju ili baterija od 4 godine i starija (datum se upisuje u izmeni UPS-a), domen koji ističe za 60 dana.

**Logo** tvoje firme dodaje superadmin, dugmetom **Logo** na istoj stranici. Važi za izveštaje svih tenanata.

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
