# ITventar

Inventar opreme kao samostalna aplikacija: računari, monitori, štampači, skeneri, UPS i NAS, zaduženja i istorija, revers i razduženje u PDF-u,
uvoz i izvoz Excela. Više firmi u jednoj instalaciji, korisnici sa pravom pregleda ili izmene, srpski i engleski.

## Instalacija

Potreban je **Ubuntu Server 24.04** (najbolje prazna VM: 1–2 CPU, 2 GB RAM-a, 10 GB diska) i pristup internetu
tokom instalacije.

```bash
tar xzf itventar-X.Y.Z.tgz
cd itventar-X.Y.Z
sudo ./install.sh
```

Skripta pita za naziv firme, a na kraju ispisuje adresu i lozinku za korisnika `admin`. Lozinka se prikazuje samo
tada. Drugi port: `sudo PORT=8080 ./install.sh`.

**Nadogradnja**: isto, sa novijim paketom. Pre nadogradnje se pravi backup; ako se nova verzija ne pokrene, vraća se
prethodna.

Aplikacija radi preko HTTP-a i namenjena je lokalnoj mreži. Ne objavljuj je direktno na internet.

## Održavanje

| Šta | Kako |
|---|---|
| Vraćanje backup-a | `sudo itventar-restore <fajl.dump>` (bez fajla ispisuje šta postoji) |
| Nova lozinka kad niko ne može da se prijavi | `sudo itventar-password admin` |
| Stanje i poruke | `systemctl status itventar`, `journalctl -u itventar -n 50` |
| Podešavanja | `/etc/itventar/itventar.env`, pa `sudo systemctl restart itventar` |
| Backup-i | `/var/backups/itventar` — svake noći u 2:17, čuva se 14 automatskih; ručni se ne brišu sami |

Za preseljenje na drugu mašinu: instaliraj ITventar na njoj, prebaci poslednji backup i pokreni `itventar-restore`.

**Ključevi licenci** su u bazi i backup-u šifrovani ključem `ENCRYPTION_KEY` iz `/etc/itventar/itventar.env`, koji nije deo
backup-a. Sačuvaj ga na sigurnom mestu. Na novoj mašini ga upiši u isti fajl umesto novog i pokreni
`sudo systemctl restart itventar`; bez njega se vraća sve osim ključeva licenci.

## Razvoj

Inventar je isti kod kao u Server Manageru. Ovde su samo prijava, korisnici, firme, dnevnik, backup i instalacija;
`shared.txt` navodi fajlove koje `build.py` uzima iz Server Managera. Zato se izmena u inventaru radi **na jednom
mestu**, u Server Manageru.

```bash
python3 itventar/build.py              # itventar/release/itventar-<verzija>.tgz
python3 itventar/build.py --stage DIR  # sklopljen izvor, za razvoj i testove
```

Potreban je urađen `npm install` u `frontend/`. Gradnja staje sa greškom ako zajednički fajl zavisi od ostatka
Server Managera, ako neki tekst nema prevod na oba jezika, ili ako u `backend/schema.sql` nema oznaka `INVENTAR`.

Verzija je u `backend/app/version.py`.
