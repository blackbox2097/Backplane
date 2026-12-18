# ITventar

Inventar opreme kao samostalna aplikacija: računari, monitori, štampači, skeneri, UPS, NAS i mrežni uređaji, zaduženja i istorija, revers i razduženje u PDF-u,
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
| Nova lozinka kad niko ne može da se prijavi (poništava i drugi korak) | `sudo itventar-password admin` |
| Stanje i poruke | `systemctl status itventar`, `journalctl -u itventar -n 50` |
| Podešavanja | `/etc/itventar/itventar.env`, pa `sudo systemctl restart itventar` |
| Backup-i | `/var/backups/itventar` — svake noći u 2:17, čuva se 14 automatskih; ručni se ne brišu sami |

Za preseljenje na drugu mašinu: instaliraj ITventar na njoj, prebaci poslednji backup i pokreni `itventar-restore`.

**Ključevi licenci** su u bazi i backup-u šifrovani ključem `ENCRYPTION_KEY` iz `/etc/itventar/itventar.env`, koji nije deo
backup-a. Sačuvaj ga na sigurnom mestu. Na novoj mašini ga upiši u isti fajl umesto novog i pokreni
`sudo systemctl restart itventar`; bez njega se vraća sve osim ključeva licenci.

## Više klijenata na jednom serveru (Docker)

Svaki klijent ima svoj kontejner aplikacije, svoju bazu i zatvorenu mrežu: ne vidi druge klijente, server ni internet.
Spolja je otvoren jedan port, na kome interni proxy po imenu (`klijent.itventar.rs`) bira kontejner.

```bash
sudo ./docker/install.sh --domain itventar.rs --port 26000 --npm IP_ADRESA_NPM-a
sudo itventar-ctl new pekara --name "Pekara d.o.o."
```

`--npm` je adresa sa koje NPM dolazi; samo njemu se veruje kad javi pravu adresu posetioca. Može i naknadno:
`sudo itventar-ctl setup --npm ADRESA`.

| Šta | Kako |
|---|---|
| Spisak klijenata | `sudo itventar-ctl list` |
| Gašenje i paljenje | `sudo itventar-ctl stop pekara`, `start pekara` |
| Nova lozinka (poništava i drugi korak) | `sudo itventar-ctl password pekara admin` |
| Backup odmah | `sudo itventar-ctl backup pekara` ili `--all` |
| Vraćanje | `sudo itventar-ctl restore pekara <fajl>`; ako klijent ne postoji, pravi se |
| Nadogradnja | iz Server Managera (Admin → ITventar), ili ručno: instaliraj nov paket, pa `sudo itventar-ctl upgrade pekara`, zatim `--all` |
| Veza sa Server Managerom | Admin → ITventar u Server Manageru ispisuje komandu `itventar-ctl authorize …`; potreban je pristup portovima 22 i 443 sa adrese Server Managera |
| Kraj saradnje | Obriši u Server Manageru (čuva poslednji backup), ili `sudo itventar-ctl delete pekara --confirm pekara`; `archive pekara` samo sklanja |

Sve je u `/opt/itventar`: `firme/` (podaci), `backup/` (svake noći u 3:10, čuva se 14) i `arhiva/`. Backup sadrži i ključ za
šifrovane licence, pa ga čuvaj kao lozinku. Ako je povezan Server Manager, on svake noći povlači kopiju i iz njega se vraća
(Admin → Backup); bez njega kopiraj folder na drugu mašinu. Nadogradnja pravi backup, a ako ne uspe, vraća
prethodnu verziju.

### Prijava u dva koraka

Administratoru je obavezna: pri prvoj prijavi skenira QR kod aplikacijom na telefonu i dobija 10 rezervnih kodova. Ostali je uključuju
iz menija naloga, ili je administrator propiše svima (Korisnici → „Dva koraka obavezna za sve“). Kod zavisi od tačnog vremena na
serveru, pa NTP mora da radi. Za izgubljen telefon i rezervne kodove: administrator poništava drugi korak korisniku na strani
Korisnici, a samom administratoru ga poništava nova lozinka sa servera.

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
