# Backplane — arhitektura

Ovaj dokument je namenjen razvoju i održavanju: opisuje od čega se aplikacija sastoji, kako delovi
komuniciraju i koja pravila važe za izmene. Instalacija je opisana u `README.md`, a obrasci
korisničkog interfejsa u `docs/ui-obrasci.md`.

Stanje: verzija 1.3.0, decembar 2026.

---

## 1. Pregled

Backplane je interna web aplikacija za nadzor i upravljanje serverima (Linux, Windows,
Hyper-V, Proxmox, ESXi, Docker hostovi), mrežnim uređajima (SNMP), UPS-ovima (NUT, ViewPower, SNMP) i NAS-ovima (TrueNAS API, Synology, QNAP i WD SNMP).
Namenjena je radu u intranetu ili preko VPN-a, za 50–200 servera raspoređenih po tenantima
(klijentima).

```
 Browser ──HTTP/WS──► Nginx :80 ──► /api, /ws ──► uvicorn (FastAPI) :3000 ──► PostgreSQL 16
                        │                           │  (jedan proces pod PM2)
                        │ statički frontend          ├── SSH / WinRM ──► serveri
                        │ (frontend/dist)            ├── Proxmox / ESXi API ──► hipervizori
                        │                            ├── SNMP (UDP) ──► mrežni uređaji
                        │                            ├── NUT / ViewPower / SNMP ► UPS-ovi
                        │                            ├── TrueNAS API / Syno SNMP ► NAS-ovi
                        │                            └── SMTP ──► mejl obaveštenja
                        │
 Browser ──HTTP(S)───► Nginx :20000–20100 (web proxy) ──► web interfejs uređaja
                        └─ auth_request ──► backend /api/webproxy/auth
```

Ceo backend je **jedan uvicorn proces** (PM2 u fork modu, bez workera). Periodični poslovi
(polleri, retention, digest, zakazivanje) rade u istom procesu kroz zajednički APScheduler. To je
svesna odluka: stanje u memoriji (debounce, keš brojača, registar izvršavanja) ne mora da se deli
između procesa.

## 2. Putanje

| Šta | Gde |
|---|---|
| Repo (razvoj) | `/home/blackbox/backplane` |
| Aplikacija (produkcija) | `/opt/backplane` — `backend/`, `frontend/dist/` (bez `frontend/src`) |
| Skripte koje rade kao root | `/usr/local/lib/backplane` — `backup_db.sh`, `restore_db.sh` (vlasnik root) |
| Python okruženje | `/opt/backplane/venv` |
| Konfiguracija | `/etc/backplane/.env` (čita je `backend/app/config.py`) |
| Logovi aplikacije | `/var/log/backplane/app.log`, `error.log` |
| Logovi web proxy-ja | `/var/log/nginx/sm-webproxy.access.log`, `sm-webproxy.error.log` |
| Podaci | `/var/lib/backplane` (SSH ključevi) |
| Stanje i log restore-a | `/var/lib/backplane-restore` — `restore.json`, `restore.log` (vlasnik root) |
| Backupi | `/var/backups/backplane` |
| TLS za web proxy | `/etc/backplane/webproxy-tls/` (lokalna CA) |
| njs skripte web proxy-ja | `/etc/nginx/sm-webproxy/` |
| Nginx | `/etc/nginx/sites-available/backplane`, `backplane-webproxy` |

## 3. Backend

FastAPI + asyncpg. Kod je podeljen na:

- **`routers/`** — HTTP i WebSocket endpointi: provera prijave i dozvola, validacija, poziv servisa.
  Ovde nema poslovne logike koja se deli sa drugim delovima.
- **`services/`** — sva logika: polleri, konektori, zakazivanje, obaveštenja, audit.
- **`config.py`** — sva podešavanja (pydantic-settings, `.env`). Podrazumevane vrednosti su u kodu;
  `.env` ih prepisuje. `JWT_SECRET` (≥ 32 znaka) i `ENCRYPTION_KEY` (64 hex) su obavezni — bez njih
  aplikacija ne startuje.
- **`database.py`** — asyncpg pool i pomoćne funkcije `fetch/fetchrow/fetchval/execute`. `inet` i
  `cidr` se vraćaju kao string, `json/jsonb` kao Python objekti.
- **`version.py`** — jedini izvor verzije i imena aplikacije (`APP_NAME`); čitaju ga backend i build frontenda
  (`__APP_VERSION__`, `__APP_NAME__`). Staro ime (`servermanager`) ostaje samo u: oznaci za šifrovanje ključa u
  backup-u (`_KEY_AAD`), prepoznavanju starih backup fajlova, prevodu starih zapisa u bazi i nazivu veze na ITventar serveru.
- **`schema.sql`** — kompletna šema baze (poglavlje 12).
- **`device_models/`** — JSON definicije modela uređaja za rack modul.

### Servisi

| Oblast | Moduli |
|---|---|
| Nadzor servera | `monitor.py` (poller, VM/kontejner sync), `conn_dispatch.py` (izbor SSH/WinRM/API), `ssh.py`, `winrm.py`, `proxmox.py`, `esxi.py` |
| Mrežni uređaji | `snmp.py` (poller, interfejsi, upozorenja po portu) |
| Mapa mreže | `topology.py` (SNMP čitanje, skeniranje, stanje) + `topology_build.py` (veze iz pročitanih tabela, bez baze i mreže) + `topology_edit.py` (ručne izmene preko skeniranih veza) |
| UPS | `ups_poller.py` (opšta logika) + adapteri `nut.py`, `viewpower.py`, `ups_snmp.py` |
| Sajtovi i servisi | `service_poller.py` (stanje, istorija, internet servera) + `service_check.py` (jedna provera, bez baze) |
| Domeni | `domains.py` (lista, stanje, promene, obaveštenja) + `domain_check.py` (WHOIS/RDAP i DNS, bez baze) |
| NAS | `nas_poller.py` (opšta logika, pragovi, statusi) + adapteri `truenas.py`, `synology.py`, `qnap.py`, `wd.py` |
| Čuvanje metrika | `retention.py` (raw → rollup) |
| Obaveštenja | `notify.py` (SMTP, digest), `automation.py` (pravila na događaje) |
| Izvršavanje skripti | `executor.py`, `exec_registry.py` (otkazivanje, tvrdi timeout), `terminal.py` |
| Zakazivanje | `schedules.py` (jezgro), `scheduler.py` (kategorija *script*), `patch_schedule.py` (kategorija *patch*) |
| Patching | `patching.py` (provera, primena, restart), `patch_os.py` (komande i parseri po OS-u) |
| Web proxy | `webproxy.py` |
| Infrastruktura (rack) | `device_models.py` |
| Zajedničko | `audit.py`, `audit_query.py`, `auth.py`, `crypto.py`, `ws_manager.py`, `bgtasks.py`, `backup.py` |

## 4. Životni ciklus procesa

Pri pokretanju (`main.py`, `lifespan`):

1. Podrazumevani thread pool se zamenjuje većim (`executor_max_workers`, 50). Paramiko, WinRM,
   pyVmomi i SMTP su blokirajući i rade kroz `run_in_executor`, pa podrazumevanih ~32 niti nije
   dovoljno.
2. Otvara se pool konekcija ka bazi.
3. Pokreću se periodični poslovi: monitor servera, retention, SNMP, UPS, NAS, digest obaveštenja.
4. Oporavak posle restarta: patching nastavlja praćenje ažuriranja koja rade na serverima, a
   objedinjeno zakazivanje zatvara prekinuta izvršavanja i registruje sve rasporede.

Pri gašenju: zaustavlja se scheduler, otkazuju se pollovi u toku, zatvara se SNMP dispatcher, pa
baza. Timeoutovi su kratki jer PM2 posle ~1,6 s šalje SIGKILL.

Na produkciji je PM2 podešen da startuje posle PostgreSQL-a (systemd drop-in).

## 5. Periodični poslovi

Postoji **jedan** `AsyncIOScheduler` (`monitor.scheduler`). Svi moduli dodaju poslove u njega:

| Posao | Interval | Modul |
|---|---|---|
| `poll` — serveri | tik 5 s (`poll_tick_sec`) | `monitor.py` |
| `sync_vms` — VM-ovi i kontejneri | 300 s | `monitor.py` |
| `cleanup_logs` — stari audit zapisi | svaki dan u 03:15 | `audit.py` |
| `snmp_poll` — mrežni uređaji | tik 5 s | `snmp.py` |
| `ups_poll` — UPS-ovi | tik 5 s | `ups_poller.py` |
| `nas_poll` — NAS-ovi | tik 5 s, neblokirajući (semafor 5) | `nas_poller.py` |
| `service_poll` — sajtovi i servisi | tik 5 s, neblokirajući (semafor 10) | `service_poller.py` |
| `domain_poll` — domeni | tik 60 s; DNS na 1 h, registracija na 24 h | `domains.py` |
| `domain_daily` — pragovi isteka | svaki dan u 08:00 | `domains.py` |
| `monitor_heartbeat` — otkucaj, za rupe u nadzoru | 60 s | `outages.py` |
| `error_logs` — bira servere za čitanje loga (svaki na 5 min, najviše 5 odjednom) | 20 s | `error_logs.py` |
| `error_logs_cleanup` | 6 h | `error_logs.py` |
| `retention` — raw → rollup | 300 s (`retention_tick_sec`) | `retention.py` |
| `notify_digest` — zbirni mejlovi | 300 s (`notification_digest_interval_sec`) | `notify.py` |
| `sched_<id>` — korisnički rasporedi | cron ili jednom | `schedules.py` |

**Tik nije interval pollovanja.** Na svaki tik poller proverava koji su uređaji „dospeli“ prema
sopstvenom `poll_interval_sec` i pokreće samo njih.

## 6. Tok nadzora

Serveri, mrežni uređaji i UPS-ovi rade po istom obrascu:

```
tik → izbor dospelih → task po uređaju (bez čekanja ostalih)
    → semafor (max_parallel) + _inflight (uređaj nije već u pollu)
    → watchdog (asyncio.wait_for)
    → čitanje (conn_dispatch / SNMP / adapter)
    → upis metrika (uvek)
    → debounce statusa → UPDATE statusa → WS broadcast
    → potvrđena promena statusa: audit + automatizacija + obaveštenje
```

Pojedinosti:

- **Neblokirajući ciklus.** Tik ne čeka da se završe pollovi iz prethodnog tika. Uređaj koji je još
  u pollu (`_inflight`) se preskače. Tako jedan spor uređaj ne zadržava ostale, a tikovi se ne
  preskaču.
- **Watchdog.** Svaki poll ima tvrdi limit (`poll_watchdog_sec` 120 s za servere, 30 s za SNMP).
  Istek se tretira kao pad i ide kroz isti put (audit, mejl, automatizacija).
- **Hardver i OS servera** (`sysinfo.py`, SYSINFO_V1) ne idu uz svako merenje: `_poll` posle uspešnog
  merenja zove `maybe_refresh()`, koji u pozadini čita prvi put, na 24 h i posle restarta servera (po
  uptime-u); posle neuspeha pokušava tek za sat. Ručno: `POST …/servers/{id}/sysinfo`. Oblik je isti za
  sve vrste servera (tabela `server_sysinfo`). Windows skripta ide kroz `execute_script`, pa mora da
  stane u WinRM ograničenje (~3000 znakova). Softverski RAID na Windows-u čita `win_raid.py` (`diskpart`
  kroz stdin, Storage Spaces), a ZFS `_attach_zfs` (Proxmox API `disks/zfs`).
- **Upozorenja za pool/RAID** (SYSINFO_RAID_V1): serveri sa pool-om i svaki Proxmox čitaju se na `POOL_SEC`
  (10 min). `_check_storage` šalje `server.pool_problem` / `server.pool_ok` (audit, automatizacija, hitan
  mejl, prekidač `alert_server_pool`), a već javljeno pamti u `server_sysinfo.alarm_keys`. `storage_state()`
  dodaje razloge statusu u `_poll`; prelaz izazvan samo pool-om ne šalje drugi mejl (`_pool_only`).
  Promena oblika podataka traži novi `INFO_V`.
- **Debounce.** Status se menja tek kad se isti sirovi status ponovi `status_debounce_polls` puta.
  Metrike se upisuju u svakom pollu, bez obzira na debounce.
- **Statusi:** `online`, `warning`, `offline`. `warning` za servere znači da je prekoračen prag
  CPU/RAM/disk. Pragovi su globalni (`server_warn_*_pct`), server ih može prepisati, a 0 isključuje
  praćenje. CPU upozorenje se javlja tek na `server_cpu_sustain_polls`-tom uzastopnom pollu iznad
  praga. Za mrežne uređaje `warning` nastaje od grešaka i discarda po portu (prozor 15 min,
  histereza).
- **Redosled provera** (`poll_order.py`, POLL_ORDER_V1): provere istog uređaja mogu da se preklope (redovna čeka timeout, ručna završi
  ranije). Redni broj se uzima **pre** `SELECT`-a uređaja, a rezultat se upisuje samo kroz `claim()`: starija provera se odbacuje.
  Potvrđen status se čita iz baze tek posle toga. Ruta koja menja uređaj zove `order.invalidate(id)`, pa pokreće `poll_*_single`.
  Isto važi za `monitor`, `snmp`, `nas_poller` i `ups_poller`, i za svaki novi poller. Ručna provera (`_manual`) potvrđuje povratak sa
  offline odmah; pad i dalje traži `status_debounce_polls`.
- **Za vreme patchinga** (`servers.patch_mute_until`) promena statusa se samo upisuje u audit, bez
  mejla i automatizacije. `mute_from` (`PATCH_MUTE_V2`, `services/mute.py`) čuva poslednje stanje za koje korisnik zna; prva provera
  posle isteka ga poredi sa stvarnim i razliku javlja tada (`_after_mute`). Isto pravilo koriste i sajtovi/servisi.

### Veze ka serverima (`conn_dispatch.py`)

- `os_type` `proxmox` / `esxi` → REST/SOAP API hipervizora. Podržan je samo jedan node/host;
  klaster vraća jasnu grešku.
- Ostali serveri, po `connection_method`:
  - `ssh` — samo SSH
  - `winrm` — samo WinRM
  - `auto` (podrazumevano) — SSH, a ako **konekcija** ne uspe, Windows ili Hyper-V server sa
    podešenim WinRM-om prelazi na WinRM (*fallback*)
- Metrike za Windows se čitaju PowerShell skriptom preko SSH-a. Ista skripta se koristi i kroz
  WinRM.
- Hyper-V VM-ovi, Docker kontejneri i fizički NIC-ovi čitaju se istim SSH kanalom.

### SNMP specifičnosti

- pysnmp (`v3arch.asyncio`) je async; ne koristi thread pool.
- `SnmpEngine` je **singleton** i dispatcher se eksplicitno zatvara. Svaki novi engine bez
  `close_dispatcher()` trajno ostavlja jedan UDP soket.
- `lookupMib=False` — koriste se sirovi OID-ovi, bez MIB obrade na glavnoj niti.
- Provera dostupnosti ide na `poll_interval_sec`, a skupi walk interfejsa ređe
  (`snmp_iface_poll_interval_sec`, 300 s).

### Mapa mreže

`TOPOLOGY_V1`. Skeniranje (`POST …/topology/scan`) se pokreće samo dugmetom, jedno po tenantu, za jednu lokaciju (`SCAN_LOCATION_V1`), i samo čita: MAC tabele, LLDP susede, ARP i MAC adrese
interfejsa. Rezultat je `topo_scans.graph`; stanje uređaja i portova se u njega ne upisuje, nego se dodaje pri svakom čitanju mape.

- **Jedna lokacija:** pročitano sa svakog uređaja je u `topo_reads`. Graf se računa iz cele mreže, a `merge()` uzima samo veze koje dodiruju tu mapu; ostale
  ostaju iz starog grafa. Uređaji koji još nisu čitani čitaju se uz nju, jer bez njih ne može da se zaključi ko je iza koga.
- **Prinudno** (`force`, samo superadmin) posle uspešnog skeniranja briše ručne veze, ručno dodate uređaje, položaje, početnu tačku i razdvojene okvire te mape.
- **Oznake uređaja:** `n:` mrežni uređaj, `v:` server, `h:` NAS, `u:` UPS (iza je `id`), `x:` uređaj van nadzora, `m:` ručno dodat uređaj, `s:` deljena veza.
- **Direktna veza** između A i B postoji ako nijedan treći uređaj ne vidi A i B na različitim portovima. LLDP je dokaz samo kad je na portu tačno jedan
  poznat sused, jer MikroTik ume da prijavi celu L2 mrežu.
- **Više uređaja na istom segmentu:** ako su bežični, veza ide zvezdasto od pristupne tačke; ako nisu, dodaje se čvor „svič van nadzora“.
- **Optika** (`link.fiber`): `ifMauType`, a na MikroTik-u talasna dužina iz `mtxrOpticalTable`. Tipovi koji ne kažu šta je u modulu (1000BASE-X, 10GBASE-R)
  ne računaju se. Brzina veze je manja od brzina dva porta, iz redovnog nadzora.
- **Jedan žičani port = jedna veza.** Ako na portu ostane više suseda, prvi je (redom) onaj potvrđen LLDP-om, svič van nadzora, pa uređaj koji prosleđuje
  saobraćaj, i ostali idu iza njega; ako ne može da se odredi, dodaje se zajednički čvor. Potrebno je jer MAC adrese u tabelama ističu.
- Algoritam mora da daje isti rezultat za iste podatke: prolazi se kroz sortirane liste, do stanja u kom se ništa više ne menja.
- **Lokacija:** mapa po vrednosti `network_devices.location`. Server, NAS i UPS idu na mapu uređaja na koji su povezani. Veza ka drugoj lokaciji je izlaz.
- **Protok** (`TOPOLOGY_FLOW_V1`): `ab` i `ba` na vezi su poslednje merenje porta (`network_device_interface_metrics`), a ako port nije poznat, ukupan protok servera. Vrednosti su u
  KB/s, iako se kolone zovu kbps. `Flow.jsx` crta tačke na jednom platnu preko linija, a u režimu Uredi ne radi. Na svakoj liniji sa protokom je u svakom trenutku bar jedna tačka.
- **Izmene uređaja** (`topo_nodes`, `TOPOLOGY_NODES_V1`): prebačen na drugu mapu (`location`, jače od lokacije uređaja), sakriven (`hidden`) , dobio vrstu (`kind`, samo `x:`) i prepoznat (`same`: uređaj `x:` je
  zapravo ovaj iz nadzora). Prepoznavanje ulazi i u sledeće skeniranje, a dok ga nema, `recognize()` ga primenjuje pri čitanju.
- **Promene** (`topo_maps.changes`) su razlika poslednja dva skeniranja iste lokacije. `topo_reads.sees` čuva na kom portu uređaj vidi koga, za popunjavanje porta u formi.
- **Ručne veze** (`TOPOLOGY_EDIT_V1`): `apply()` ih primenjuje pri svakom čitanju mape. Red u `topo_links` zamenjuje skeniranu vezu, a `hidden` je sakriva. Kad je ručno rečeno
  šta je na portu, ono što je skeniranje našlo na njemu ide iza tog uređaja, a pretpostavljeni čvor nestaje.
- **Lokacije** (`LOCATIONS_V1`, `services/locations.py`): `network_locations` je spisak i redosled, a na uređajima je i dalje tekst, pa promena naziva ide kroz sve tabele koje ga imaju.
  `network_devices.monitored = false` je uređaj samo za popis i mapu: poller, Dashboard i skeniranje ga preskaču, status je `unknown`. Ruter, svič i AP dodati na mapi prelaze u
  `network_devices` SQL funkcijom `topo_to_list()` (isti `id`, `m:` postaje `n:`). Naziv je jedinstven na lokaciji (`DEVICE_NAME_V2`); `network_device_label()` dodaje lokaciju kad isti
  naziv postoji i drugde.
- **Istorija veza** (`TOPOLOGY_HISTORY_V1`, `services/topology_history.py`): `topo_link_history` drži i važeće veze (`ended IS NULL`). Posle svake izmene mape, skeniranja i brisanja uređaja `sync()` je poredi sa
  onim što mapa prikazuje; uz retention (`tidy()`) hvata ostalo i briše starije od `topo_history_days`. Nova izmena koja menja veze treba da pozove `sync()`. Prvo pokretanje čita ručne veze iz `audit_log`.
- **Upis skeniranih uređaja u listu** (`TOPOLOGY_LIST_V1`, `POST …/topology/list`): `x:` uređaj dobija red u `network_devices` bez nadzora, a `topo_nodes.same` ga vezuje za skeniranje.
  U `interpret()` uređaji bez nadzora imaju `ext` i `hub` kao i skenirani, pa se posle upisa ista mreža crta isto.
- **Veze između lokacija** (`TOPOLOGY_SITES_V1`): `topo_links.away` znači da je veza napravljena ka uređaju na drugoj mapi. Takve veze i VPN (`medium = 'vpn'`) `place()` koristi tek za
  ono što nema nijednu drugu, pa ne sele uređaj. VPN ne zauzima port. Na mapi je jedan čvor `e:<lokacija>` za sve veze ka njoj; stablo se kroz njega ne nastavlja.
- **Više veza** (`TOPOLOGY_MULTI_V1`): ključ u `topo_links` je par i redni broj kabla `n`. `n = 0` je glavna veza i zamenjuje skeniranu, a ostale postoje samo uz nju (kad se
  glavna obriše, sledeća dobija `n = 0`). Server, NAS i UPS imaju jedno mesto, pa ručna veza potiskuje skeniranu; `extra` znači da je veza dodata uz postojeću i da skenirana ostaje.
  Stablo mape uzima jednu vezu po uređaju, a ostale su `tree.loops` i crtaju se zasebno; uređaj koji ih ima ne ulazi u okvir.
- **Nazivi veza** (`LINK_NAME_V1`, `topo_link_names`): ključ je kao u `topo_links` (par i `n`), ali odvojeno, da naziv ne pretvori skeniranu vezu u ručnu. `PUT …/topology/links/name` menja samo naziv. `_cut()` i `_drop_link()` paze na naziv kad kabl
  nestane, a kad uređaj dobije drugu oznaku, `topo_move_names()` ga prenosi. Mesto i oblik jezička bira `nameTags()` u `layout.js` (`NAME_FLAG_V1`), isto za ekran i PDF; Mesto prave `roomy()` i `spread()` (`NAME_ROOM_V1`): prvo se kablovi koji smetaju presele na bok (`aside()`), pa se kartica proširi. To je samo prikaz: u `TopologyMap.jsx` je `raw` ono što se čuva, a `pos` i `nw` ono što se crta.
- **Grupe kablova** (`LINK_BUNDLE_V1`, `topo_link_groups`): par uređaja i redni brojevi kablova. `_unbundle()` ih održava kad kabl nestane ili promeni broj, a `topo_move_names()` kad uređaj promeni oznaku. Prsten i njegov naziv računa `linkRings()` pre
  `nameTags()`, da nazivi kablova izbegnu prsten. Crta ga `Rings` u `parts.jsx`, van React Flow linija.
- **PDF** (`MAP_PDF_V1`, `POST …/topology/pdf`): raspored i linije računa pregledač (`exportScene.js`, isti `layout.js` kao na ekranu), a `services/topology_pdf.py` ih crta kroz fpdf2, bez čitanja baze. Oblici su SVG u slojevima, a
  tekst je pravi tekst. IP adrese se bez izbora u dijalogu ne šalju ni serveru. Mere strane stoje na dva mesta: `topology_pdf.py` i `nameSize()`. Nova vrsta uređaja ili veze mora da se doda i u `KIND`/`ICON`/`_pen` tamo.
- **Ručne izmene** (`topo_maps`, `topo_positions`, `topo_groups`, `topo_devices`, `topo_links`) su odvojene od skeniranja i skeniranje ih ne dira. Uređaj je u najviše jednoj grupi.
- **Okvir** (pack) pravi `layout.js` kad je iza istog uređaja pet ili više krajnjih; uređaji iz iste grupe imaju svoj. Razdvojeni su u `topo_maps.split`.
- Meniji i dijalozi (`KEYS_V1`): svaki meni koristi `useDismiss` iz `components/ui/dismiss.js` (sluša na `window` pre ostalih, jer mapa klik zadrži za sebe), a svaki dijalog `Modal`, koji Enter šalje na
  poslednje `.btn-primary`/`.btn-danger` u `ModalFooter`. Dugme za prihvatanje zato mora da bude poslednje. Polje koje Enter koristi za sebe zove `preventDefault`.
- **Frontend** (`pages/infra/topology/`): `layout.js` računa raspored i magnet, a `router.js` vodi linije oko kartica (`WIRE_ROUTER_V1`: prvo prost put, a kad ga nešto
  preseca, najkraći zaobilazni, uz izbor strane uređaja na kojoj ima najmanje skretanja; `WIRE_UNTANGLE_V1`: linije koje se ukrštaju ili poklapaju menjaju visinu preloma, mesta portova na ivici, pa tek onda put; `WIRE_CACHE_V1`: isti raspored se ne računa ponovo); React Flow (`@xyflow/react` v12) samo crta i prevlači.
  Verzija 13 traži zustand 5, pa se ostaje na 12. Pri promeni taba prvo klizi marker i stara mapa izbledi, pa se tek onda crta nova (`TAB_FIRST_V1`, kao u inventaru).
  Panel uređaja (`DevicePanel`, delovi u `PanelParts.jsx`, `MAP_PANEL_V1`): nova akcija ide u meni, a nov izbor u `fields`, da se dugmad ne gomilaju.
  Raširen uređaj je `Focus.jsx` (`MAP_FOCUS_V1`), nacrtan u koordinatama mape kroz `ViewportPortal`. `focusLayout()` ređa susede po portovima, a `lanes()` svakoj liniji daje traku, pa se ne seku.
  `FocusHost` u `TopologyMap.jsx` čita podatke i računa `place`, mesto i uvećanje uređaja u koordinatama mape (`GROW_V1`). Mapa se pri širenju **ne pomera i ne zumira**: uređaj izraste iz svoje kartice, a preko mape
  legne zavesa (`Scrim` u `parts.jsx`). Ne vraćati zumiranje mape: pregledač tada ponovo crta celu mapu, pa štuca. Pri zatvaranju se u karticu vraća kopija elementa (`ghost`). Kartice iza imaju
  `pointer-events: none !important`, jer ih biblioteka upisuje u `style`. Prednja strana je isti `Faceplate` kao u rackovima; `GET /network-devices/{id}/interfaces` vraća i `modelId`
  (model iz racka, pa `dm.find_model()`). Panel veze i portovi su u `Ports.jsx` (`MAP_PORTS_V1`). Izabrana veza je `wire.keys`, a `keyOf()` razlikuje više veza između
  ista dva uređaja. Linija se hvata na `REACH` px; susedne su na 8 px, pa za miša ne sme šire.
  Ponovno skeniranje (`SCAN_REVIEW_V1`) piše u `topo_maps.pending`, a `topo_scans.graph` menja tek `settle()` posle `POST /topology/scan/review`. `settled` u `interpret()` su ručno povezani uređaji van nadzora:
  o njima se ne zaključuje, jer ih MikroTik (MNDP) javlja svima u L2 mreži.
  VLAN-ovi (`MAP_VLAN_V1`): `services/vlans.py` ih čita uz skeniranje (Q-BRIDGE tabela; za MikroTik MAC tabela po VLAN-u) i čuva u `topo_reads.data.vlans` po ifIndex-u. `GET /topology/vlans` ih daje po
  nazivu porta, jednom po skeniranju. Šta prolazi kroz vezu i dokle VLAN stiže računa `vlans.js` (`carry`, `trace`), jer zavisi od ručnih izmena veza; prikaz je u `Vlans.jsx`.

### UPS

`ups_poller.py` sadrži logiku nezavisnu od izvora. Svaki izvor je adapter sa istim ugovorom:
`async fetch(ups) -> dict` (status, metrike, identitet). Adapter na grešku baca izuzetak i UPS se
vodi kao offline. Debounce postoji samo za offline. ViewPower adapter čita i dnevnik događaja da bi
otkrio kratke prekide koje poll ne uhvati.

SNMP adapter (`ups_snmp.py`) čita RFC 1628 UPS-MIB (`1.3.6.1.2.1.33`) jednim GET-om; tabelu
alarma (`33.1.6.2`) walk-uje samo kada je `upsAlarmsPresent > 0`. Deli singleton `SnmpEngine` i
`_build_auth()` sa `snmp.py` (kolone `snmp_version`, `community_enc`, `v3_*` u `ups_devices` imaju
ista imena kao u `network_devices`). Tumačenje ide kroz **profil** izabran po `sysObjectID`:

- `rfc1628` — status iz `upsOutputSource` (3 mreža, 5 baterija, 4 bypass), `upsBatteryStatus`
  3/4 i tabele alarma (batteryBad → zameni bateriju, overload, bypass...).
- `mikrotik` (`1.3.6.1.4.1.14988.*`, UPS na USB/serijskom portu rutera) — RouterOS ne daje
  `upsOutputSource` ni alarme, a `upsBatteryStatus` ostaje 2 i na bateriji (izmereno na ROS
  7.25.2), pa važi rezervna logika: ulazni napon < 100 V = na bateriji, na bateriji i ≤ 20 % =
  prazna baterija. Ista rezervna logika važi i za `rfc1628` uređaj bez `upsOutputSource`.
  RouterOS pri prelasku na bateriju na jedan poll vrati sve nule (baterija, autonomija, izlazni
  napon); takav uzorak adapter odbacuje kao grešku, pa ga offline debounce ignoriše (bez lažne
  „prazne baterije“), a ako nule potraju UPS postaje offline.

Nule za napon baterije, temperaturu i frekvenciju znače „nema podatka“; ulazni napon 0 je stvaran
podatak. Novi profil (npr. APC PowerNet-MIB) se dodaje u `detect_profile()` / `derive_status()`,
bez izmene šeme ili forme.

### Sajtovi i servisi

`SERVICES_V1`: `service_checks.kind` je `http`, `tcp` ili `dns`. `service_check.run(svc)` radi jednu proveru bez baze (koristi je i dugme
Proveri u formi) i na grešku diže `CheckFail` sa razlogom iz `status_messages.json`.

- **DNS po servisu** (`dns_server`): NULL = sistemski, `public` = 1.1.1.1/8.8.8.8, ili IP. Za http to radi sopstveni `httpcore` backend
  (`_Backend`): sam razreši ime i poveže se na adresu, a SNI i `Host` ostaju ime sajta. Važi i za preusmerenja.
- **Sertifikat** se čita iz TLS veze (`getpeercert(binary_form=True)`), i kad je provera isključena; kod preusmerenja važi onaj koji prvi ističe.
- **Nepotpun lanac** (`SERVICES_CHAIN_V1`): na grešku OpenSSL 20/21 međusertifikat se preuzme sa AIA adrese iz sertifikata (samo `http://` i
  javna adresa, keš 24 h) i provera ponovi. Lanac i dalje mora da se završi u CA iz sistema; root sa AIA adrese se ne dodaje. Uspeh = `warning`.
- **Stanje:** offline posle `FAILS_TO_OFFLINE` (3) neuspele zaredom, a nov servis odmah; `warning` za nepotpun lanac i istek sertifikata
  (`cert_warn_days`, NULL = `service_cert_warn_days`, 0 = ne prati). Svaka pojedinačna provera ulazi u dostupnost.
- **Serveri servisa** (`server_ids`, ručno, samo isti tenant): dok je bilo koji utišan, promene idu samo u audit, a merenja se ne upisuju.
  Brisanje servera ga sklanja iz liste.
- **Internet servera** (`_Net`): kad provera javne adrese ne uspe, a ne odgovara ni 1.1.1.1, 8.8.8.8 ni 9.9.9.9 (port 443), stanje se ne menja i
  merenje se ne upisuje. Po povratku ide `service.internet_back` i jedan mejl po primaocu (`notify_internet_back`). Proba se računa tek kad je
  bar jednom uspela, jer je firewall može blokirati.

### Domeni

`DOMAINS_V1`. Red u `domains` nastaje iz `service_checks`: `sync()` posle svake izmene servisa i na svaki tik; `manual` = dodat ručno i ne
nestaje sam; `active = false` = „Ne prati“.

- **Ime domena** (`registrable()`) ide po `assets/public_suffixes.txt` (izvod iz Public Suffix List), pa `x.firma.co.rs` daje `firma.co.rs`.
- **Registracija:** `.rs` i `.срб` preko WHOIS-a RNIDS-a, ostali preko RDAP-a (IANA spisak), a ako ga nema, WHOIS. Podaci o vlasniku se ne čitaju.
  Upiti idu jedan po jedan, sa razmakom od 3 s, jer registri blokiraju česte upite.
- **DNS** uvek preko javnih servera. `None` = upit nije uspeo i ne sme da se tumači kao „nema zapisa“ (`[]`).
- **Promena** (`TRACKED`) prvo ide u `pending`, a javlja se kad je sledeća provera potvrdi. DKIM se ne prati, jer ga provajderi sami menjaju.
- **Status** računa `verdict()`, a prelaz i mejl `settle()`; `notified_days` je poslednji prag za koji je poslat mejl.
- **Primaoci:** `domains.emails` se upisuje u `pending_notifications.recipients`, pa digest takve redove šalje posebno.

### NAS

Sopstvena kategorija (`NAS_V1`), po obrascu UPS-a: `nas_poller.py` je opšta logika, a izvori su
adapteri sa ugovorom `async fetch(nas) -> dict` koji vraćaju `identity`, `metrics`, `pools`,
`disks` i `alerts`. Za razliku od UPS pollera, tik ne čeka najsporiji uređaj (taskovi + semafor,
kao `snmp.py`).

- `truenas.py` čita REST API `/api/v2.0` (Bearer API ključ, `httpx`, klijent se uvek zatvara):
  `system/info`, `pool`, `disk`, `alert/list`, `boot/get_state` i `POST disk/temperatures`
  (`{"names": [...]}`). Na 12.0 `disk.pool` je prazan, pa se disk vezuje za pool preko `zfs_guid`
  iz topologije. Popunjenost data pool-a se čita iz root dataset-a (`GET pool/dataset/id/<pool>`):
  veličina = `used + available`, zauzeto = `used` — upotrebljiv prostor kao u TrueNAS GUI-ju
  (TN_USABLE_V1). Zbir `stats.size/allocated` data/special/dedup vdev-ova je sirov (RAIDZ paritet
  uračunat) i koristi se samo kao rezerva: boot pool i neuspešan dataset poziv.
- `evaluate()` (čista funkcija) daje status i razloge: problem sa pool-om (pool nije ONLINE ili
  `healthy=false`, disk u pool-u DEGRADED/FAULTED/OFFLINE/UNAVAIL/REMOVED), greške diska R/W/C,
  greške scrub-a, popunjenost ≥ praga, temperatura ≥ praga, aktivan alarm izvora (WARNING+, nije
  `dismissed` ni `one_shot`). Pragovi: `nas_warn_pool_pct` / `nas_warn_disk_temp_c` u `config.py`,
  po NAS-u `warn_pool_pct` / `warn_disk_temp_c` (NULL = globalni, 0 = ne prati). Histereza u
  memoriji (temperatura 2 °C, popunjenost 1 %).
- Ugovor adaptera (`NAS_CONTRACT_V1`): `IDENTITY_FIELDS`, `POOL_FIELDS`, `DISK_FIELDS` u
  `nas_poller.py`; `conform()` posle svakog `fetch()` dopuni sva polja (`None` = izvor ne daje
  podatak), pa UI prikazuje iste kolone za sve izvore. `health` je namerno van podrazumevanih (bez
  njega važe ZFS pravila); `assigned` označava pool/RAID ceo dodeljen volumenima (bez popunjenosti);
  `update_available` je tri-stanje (True / False / None).
- `synology.py` (`NAS_SYNO_V1`) čita SNMP (deljeni `SnmpEngine` i `_build_auth`; kolone
  `snmp_version`, `community_enc`, `v3_*` u `nas_devices`): skalari SYNOLOGY-SYSTEM-MIB
  (`6574.1`), `hrSystemUptime` (`sysUpTime` je uptime snmpd-a), UCD load i RAM; kolone tabela
  diskova (`6574.2`) i RAID-a (`6574.3`). SMART tabela se ne čita (health diska je sažetak).
  Adapter sam procenjuje zdravlje (`health`: ok/warning/problem) za pool-ove i diskove, a
  `evaluate()` tada preskače ZFS pravila. Storage pool nema `capacity_pct` (uvek ~100 %), hot
  spare „Not Initialized“ je ok, sistem/napajanje/ventilatori idu kao `warnings`. Identitet izvora
  (temperatura sistema, DSM ažuriranje, serijski broj) čuva se u `nas_devices.info` (JSONB).
- `qnap.py` (`NAS_QNAP_V1`) čita isto SNMP-om: skalari QTS-MIB `system` (`55062.1.12.x` — model,
  firmver, ažuriranje, temperature, napajanje, uptime) **samo GET-om**, jer ih QNAP agent preskače
  u walk-u; tabele kućišta, ventilatora, napajanja, diskova, RAID grupa i volumena iz NAS-MIB
  `storageSystemEx` (`24681.1.4.1.1.1`); serijski brojevi diskova iz QTS-MIB `diskTable`
  (`55062.1.10.2`, spajanje po indeksu uz isti `diskID`). Tabelu pool-ova QTS 5.2 ne vraća, pa se
  prikazuju RAID grupe (bez `capacity_pct`). `volumeCapacity/FreeSize` QTS vraća u KiB iako MIB kaže
  bajtove (`_vol_unit` proverava prema veličini RAID-a). Stanja su tekst i klasifikuju se po
  ključnim rečima; CPU ≥ 80 °C ide u `warnings`. UCD load QNAP ne izlaže. Stari QTS
  (`NAS_QNAP_LEGACY_V1`, 4.2.x) nema QTS-MIB ni `storageSystemEx`: tada se čita NAS-MIB
  `systemInfoEx` (`24681.1.3` — skalari, diskovi `.11`, volumeni `.17` u KiB, ventilatori `.15`),
  verzija iz `sysDescr`. GET koji agent odbije za ceo zahtev ponavlja se po jednom OID-u.
- `wd.py` (`NAS_WD_V1`, My Cloud EX2 Ultra) čita WD MIB (`5127.1.1.1.<model>.1`, osnova iz `sysObjectID`), a tačno zauzeće volumena iz `hrStorage` (WD daje „1.8T“). Nema stanja
  RAID-a ni SMART-a, pa `keep_absent()` poredi sa prethodnim stanjem iz `nas_devices`: disk ili volumen koga nema tri puta zaredom je problem i ostaje na spisku dok se ne vrati.
- `nas_devices.pool_problem_keys` (`NAS_POOLKEYS_V1`) pamti trenutne probleme sa pool-om: **svaki
  nov** problem okida jedan hitan mejl (`notify_nas_pool`) i audit `nas.pool_problem`; kad se svi
  otklone — jedan mejl i `nas.pool_ok`. `pool_alarm` je zbirna oznaka (bedž, dashboard). Prelaz
  statusa izazvan samo pool-om ne šalje dodatni mejl upozorenja.
- `nas_devices.seen_alerts` pamti ID-jeve alarma izvora: nov WARNING+ alarm → audit `nas.alert` i
  red u digestu (`notify_nas_event`, sopstveni `resource_id` po događaju). Prvi poll samo pamti.
- Trenutno stanje pool-ova, diskova i alarma je JSONB u `nas_devices` (zamenjuje se svakim
  poll-om); istorija je u `nas_metrics` (load, najviša temperatura diska, od `NAS_HIST_V1` i
  `cpu_temp`/`sys_temp`) i `nas_pool_metrics` (popunjenost po pool-u, samo za redove sa
  `capacity_pct`), sa rollup-om od početka (`cpu_temp_max`/`sys_temp_max` u rollup-u).
  `/nas/{id}/history?hours=` vraća raw i rollup zajedno; UI pivotira pool-ove po vremenu
  (zaokruženo na 5 s) i svodi na najviše 300 tačaka (vrh po odsečku).
- Novi izvor (TrueNAS SCALE preko WebSocket JSON-RPC) je novi adapter u `_adapters()`, nova
  vrednost u `nas_devices_source_check` i opcija u formi.

### Evidencija prekida

`OUTAGES_V1`. `outages` je trajna evidencija i osnova za izveštaje. Upisuje je **baza**: triger `track_outage()` na promenu kolone `status` u `servers`, `network_devices`, `ups_devices`,
`nas_devices` i `service_checks` (i na brisanje, koje zatvara prekid). Zato poller ne poziva ništa, a nova vrsta uređaja traži samo red u spisku trigera u `schema.sql`. Uređaj mora da ima
kolone `tenant_id`, `name`, `status`, `last_seen_at`, `last_error`.

- `state`: `offline` ili `battery` (UPS `on_battery`/`low_battery`). `warning` i `unknown` nisu prekid. Najviše jedan otvoren prekid po uređaju (`uq_outages_open`).
- Početak je `last_seen_at` ako nije stariji od 30 min, jer se pad potvrdi tek posle više provera. Uređaj koji nikad nije radio se ne beleži.
- offline → unknown → offline (izmena servisa) nastavlja isti prekid ako se u međuvremenu nije javio.
- `planned`: u trenutku pada je važio `patch_mute_until` (kod servisa: nekog od njegovih servera); `planned_until` je kraj planiranog dela. Ručna promena oznake važi za ceo prekid.
- `ran` (`OUTAGE_UPTIME_V1`): po povratku se `device_boot()` (serveri iz `metrics`, mreža iz `sys_uptime_ticks`, NAS iz `uptime_sec`) poredi sa početkom prekida. TRUE = pokrenut pre prekida, dakle
  radio; FALSE = pokrenut u toku; NULL = ne zna se. SNMP brojač se vrti na 497 dana, pa jednom u tom periodu prekid može pogrešno da izgleda kao restart. `counts` je ručna odluka i ima prednost.
- `booted_at` (`OUTAGE_BOOT_V1`): kad je ugašen uređaj ponovo pokrenut. Izveštaj ga računa do tada, a ne do `ended_at`, jer veza može da se vrati mnogo kasnije.
- `utils/outageGroups.js` (`OUTAGE_GROUPS_V1`) grupiše prekide na stranici, po istim pravilima kao izveštaj, ali uvek po lokaciji. Menjaju se zajedno sa `group()` i `join()`.
- Greška u trigeru se samo upiše u log baze i nikad ne zaustavlja upis statusa.
- `services/outages.py` dodaje ono što baza ne vidi: kratak nestanak struje iz dnevnika UPS-a i `monitor_gaps` (aplikacija ugašena, prema `monitor_heartbeat`; server bez interneta).

### Logovi grešaka

`ERRORLOG_V1`. `services/error_logs.py` na 5 min čita greške sa `linux`, `windows` i `hyperv` servera (`conn_dispatch.execute_script`), a `services/error_rules.py` je katalog pravila.

- Čita se po satu servera, `(read_to, sada − 5/10 s]`. `read_to` se pomera u istoj transakciji sa upisom, a izlaz bez `@@end` se odbacuje, pa se unos ne upiše dvaput niti preskoči. Prvi put, i posle dužeg prekida, najviše 24 h unazad.
- Windows skripta mora da stane u WinRM granicu (oko 3000 znakova).
- `base()` izbacuje promenljive delove i ime servera; md5 izvora i osnove je `key`, isti na svim serverima, pa pravilo korisnika može da važi za tenant ili sve. Pravilo sa `one` spaja različite poruke u red `rule:<id>`.
- `skip` u katalogu: prikazuje ga drugi deo aplikacije (pun disk, patching, pad servera) ili je čista buka. Isti podatak ne treba da stoji na dva mesta.
- `quiet`: unosi oko gašenja i podizanja. Računaju se, ali ne prave i ne vraćaju problem.
- Konačnu hitnost računa pogled `error_log_view` (korisnik → samo `quiet` = šum → `many` → katalog). Promena kataloga se na stare redove primenjuje pri pokretanju (`recheck()`).
- `_bad_sudo`: odbijena sudo lozinka se ne pokušava sama dok se ne promeni, da se nalog na serveru ne zaključa.
- `context()` čita ceo log oko trenutka i ne čuva ga.

### Izveštaj za klijenta

`REPORTS_V1`. `services/reports.py` računa podatke, `services/report_pdf.py` crta (fpdf2, bez čitanja baze), `routers/reports.py` je API. PDF se svaki put pravi iz evidencije prekida, a poslednji za svaki period i jezik ostaje u arhivi. Font izveštaja i mape mreže je Outfit (`services/pdf_fonts.py`, `PDF_FONT_V1`), a slova kojih u njemu nema (ćirilica) uzimaju se iz Liberation Sans. Dokumenti inventara ostaju na Liberation Sans.

- Mesec je po vremenu servera. Podaci postoje od uvođenja evidencije minus `log_retention_days` (`since()`), jer su prekidi tada preneti iz Logova; raniji meseci se ne nude.
- Dostupnost po uređaju: neplanirani `offline` ∩ vreme nadzora / vreme nadzora, gde vreme nadzora ide od `created_at` bez `monitor_gaps`. Zaokružuje se naniže (`percent()`).
- `month=2w` (`REPORT_2W_V1`): poslednjih 14 dana do trenutka zahteva, bez prikaza poređenja sa prethodnim periodom. Ne upisuje se u `report_months`.
- `month=2026` (`REPORT_YEAR_V1`): kalendarska godina, u kodu `int`. `byMonth` je isti račun kao `days`, sabran po mesecima. U `report_months` je red sa `month` = 31.12, jer je 1.1. januar. U PDF-u po imenu ide `TOP` najdužih prekida.
- `report_interventions` (`REPORT_WORK_V1`): upisane intervencije, vezane za datum, a ne za izveštaj. Traže se od početka celog perioda (`from`), i kad evidencija prekida počinje kasnije. `report_months.notes` su napomene, po jeziku.
- `services/teamviewer.py` (`TV_REPORT_V1`): na sat čita `reports/connections` i upisuje u `tv_connections` (token u `report_settings.tv_token_enc`). Svaki put čita i dva dana unazad, ili od najstarije konekcije bez kraja. `report_tv` je izbor po tenantu.
  Ključ grupe je `old:<id>` ili `managed:<id>`, jer ih TeamViewer šalje u odvojenim poljima. `support()` bira pri svakom izveštaju, pa promena izbora važi i unazad. Izbor i token vidi samo superadmin, jer su u spisku grupe svih klijenata.
- `services/zammad.py` (`ZM_REPORT_V1`): na sat čita `tickets/search` po `updated_at` i upisuje u `zm_tickets`; vrsta stanja se uzima iz `ticket_states`, jer nazivi mogu da se promene. `report_zm` je izbor organizacija po tenantu, a `zm_tickets.hidden` ručno izbačen tiket.
- Novi spoljni izvor ima `status()`, `read()`, `choices()` i ide u `SOURCES` u `routers/reports.py`; stranica koristi zajednički `SourceModal.jsx`. `enabled` u `report_tv` i `report_zm` (`REPORT_MODULE_V1`) isključuje ceo deo iz izveštaja.
- `fold()` (`REPORT_MERGE_V1`): značajni prekidi i planirani radovi sa istog mesta i sa istim razlogom, u razmaku do `CALM`, jedan su red (`times`). Radi se posle računanja dostupnosti.
- PDF: svaka sekcija je funkcija `section(y)`, a `keep()` (`PAGE_BREAK_V1`) joj prvo izmeri visinu crtanjem u `_Quiet`. Sekcija koja staje na jednu stranu ne seče se. Nova sekcija ide kroz `keep()`.
- `report_archive` (`REPORT_ARCHIVE_V1`): napravljeni PDF-ovi, jedan po tenantu, periodu i jeziku. Stariji od godinu dana brišu se pri sledećem pravljenju bilo kog izveštaja, a u listi se ne vide ni pre toga.
- `services/planned.py` (`PLANNED_PROOF_V1`) odlučuje šta je planirano i do kada: `patch_runs`, zakazane skripte sa restartom, `calendar_items`, pa oznaka iz trigera. `planned_by = 'manual'` ima prednost. Računa se pri svakom izveštaju, pa važi i zadatak upisan naknadno.
- `running()` izdvaja prekide veze (`ran`, `counts`). Ko ne javlja uptime, deli sudbinu bar 3 uređaja koji su nestali u razmaku od 5 min, ako ih je 80 % radilo i ako se vratio kad i oni.
- `group()` spaja prekide u incidente: početak u razmaku od 5 min, ili isti uređaj ponovo do 10 min po povratku. Kod planiranih se gleda 30 min od kraja prethodnog. `join()` zatim spaja i one sa iste lokacije koji su se preklapali i vratili zajedno.
- `REPORT_EVENTS_V1`: `major()` odlučuje šta klijent vidi po imenu (pragovi `LONG`, `MANY`, `VERY_LONG`), a `describe()` sastavlja opis iz `ran`, lokacije i rada UPS-a na bateriji (`auto`; `note` ima prednost). Uz značajan prekid idu samo uređaji kojih nije bilo duže od `LONG`. Tvrdi se samo ono što se
  vidi iz podataka. `days` je dostupnost po danu, visina stupca u PDF-u.
- `blind()` (`BLIND_V1`): pad nadzora, prepoznaje se pre svega ostalog. Njegovi prekidi ne ulaze u `down`, osim ručno uključenih (`counts`) i onih koji traju i posle povratka nadzora (od tada). `told` su prekidi veze sa upisanim razlogom.
- `advice()` predlaže preporuke iz sadašnjeg stanja. Rast diska se procenjuje samo za glavni disk, jer `metrics_rollup` čuva samo njega, i samo ako rast traje bar 21 dan.

## 7. Obaveštenja

- Potvrđena promena statusa upisuje red u `pending_notifications`.
- `notify_digest` svakih 5 min šalje **jedan zbirni mejl po tenantu** (grupisano: offline →
  upozorenje → oporavak, sa detekcijom treperenja). Subject i stavke nose ime tenanta
  (`[Tenant] Server`).
- **Hitno** (UPS na bateriji ili prazna baterija, povratak napajanja, kratak prekid; problem sa
  pool-om na NAS-u i njegov oporavak) — red se upisuje i digest za taj tenant se šalje odmah.
- Primaoci i prekidači su po tenantu (`alert_*`), uz prekidač „mejl za upozorenja“ po serveru, po
  mrežnom uređaju i po NAS-u.
- Jezik mejla je po primaocu (`alert_recipients.language`, `en`/`sr`): digest, izveštaj o
  izvršavanju i sažetak zakazanog patchinga prave se jednom po jeziku (`get_recipients_by_lang`,
  tekstovi u `MAIL` u `notify.py`); razlog/greška iz baze prevodi se preko `translate_text()`.
- U digestu se povezani VM serveri (`virtual_machines.linked_server_id`) prikazuju ispod svog
  hipervizora, uz napomenu kada je hipervizor već offline.
- **Automatizacija** (`events.py`, `event_catalog.py`; AUTO_EVENTS_V1) radi nad **katalogom
  događaja**. Modul registruje tip resursa (`register_resource`: tabela, akcija brisanja),
  događaje (`register_event`) i akcije (`register_action`). Događaj sa `audit=True` nastaje sam
  kada modul upiše tu akciju kroz `log_event` (kuka `events.on_audit` posle upisa); ostali se
  prijavljuju sa `emit()` (merenja CPU/RAM/disk, neuspela skripta). Nov modul se uključuje samo
  registracijom — forma pravila čita katalog sa `/automation/catalog`.
  - Pravilo: `event_type` + obuhvat (`resource_type`, `resource_ids`; prazno = svi u tenantu) +
    `conditions` (npr. `threshold`) + `actions` (JSON lista **koraka**, redom). Cooldown po paru
    (pravilo, resurs), upisuje se pre izvršavanja.
  - Istorija: `automation_events` (30 dana, `cleanup_old_logs`) — događaj i ishod po pravilu
    (okinuto, greška, cooldown, uslov nije ispunjen). Merenja (`persist=False`) se upisuju samo
    kad neko pravilo okine.
  - Brisanje: akcija brisanja resursa u auditu ga uklanja iz obuhvata (pravilo bez resursa se
    briše); `refs` akcije briše pravila čija akcija pokazuje na obrisanu skriptu ili server.
  - Skripta koju je pokrenula automatizacija ne okida pravilo ponovo (pravilo posle pravila ide samo kroz
    „Ulančavanje“, niže). Za vreme patchinga
    (`details.patching` u auditu, `patch_mute_until` za merenja) pravila servera se ne okidaju.
  - **Čekanja** (AUTO_EVENTS_V2): „traje duže od N min“ (`conditions.forMinutes`) i čekanje na
    zauzet server su redovi `automation_pending` + jednokratni posao u **deljenom APScheduler-u**
    (`schedules.run_at` / `cancel_job`, isti scheduler kao zakazivanje i patching). Posle
    restarta ih vraća `events.recover_pending()` (poziva ga `schedules.load_all`). Čekanje
    poništava događaj iz `cancel_by` (npr. oporavak) ili merenje ispod praga; pri isteku se
    proverava trenutno stanje resursa (`state`).
  - **Jedan posao po serveru:** akcija sa `busy` proverom (skripta) čeka dok na serveru
    izvršavanja traje patching (provera, primena, restart, `patch_mute_until`) ili druga skripta
    — ponovni pokušaj na 1 min kroz isti scheduler, najduže `conditions.maxWaitMinutes`
    (podrazumevano 30), pa „preskočeno“. Obrnuto već važi: patching čeka skripte.
  - Vremenski prozor (`conditions.window`: dani 1–7, od/do, preko ponoći) računa se u zoni
    schedulera. Grupe (`automation_groups`) imaju prekidač za sva pravila u grupi.
  - **Koraci** (AUTO_STEPS_V1, `events._run_steps`): korak = `{type, onError: stop|continue, …}`.
    Akcija sa `targets` (npr. `script`: `targets="server"`) ima cilj po koraku — `"event"` (resurs
    događaja) ili listu id-jeva (`step_targets`); stari oblik `runOn` prevodi `norm_action` (i
    migracija u `schema.sql`). Obrisan resurs izlazi iz ciljeva (`_purge_targets`), pravilo čiji
    korak ostane bez cilja se briše. Skripta čeka kraj izvršavanja, pa tek onda ide sledeći korak.
    Lista ciljeva čuva redosled; `sequential: true` (ORDER_PICK_V1, samo za 2+ servera) pokreće
    skriptu server po server tim redom (posebno izvršavanje po serveru), a pri neuspehu važi
    `onError` koraka — ishod ima `failed` i `skipped` (nepokrenuti).
    Ishod po koraku ide u `automation_events.results[].steps` (`n`, `type`, `ok`, `error`, …) i
    ažurira se posle svakog koraka.
  - Ugrađeni koraci (`automation_actions.py`): **`wait`** (pauza: red `automation_pending`
    `kind='step'`, `progress` = sledeći korak + dosadašnji ishodi + snimak koraka, nastavak kroz
    deljeni scheduler; isključeno pravilo otkazuje nastavak), **`webhook`** (HTTP POST JSON, 10 s,
    jedan ponovni pokušaj na grešku mreže/5xx/429; URL i vrednosti zaglavlja šifrovani `crypto.encrypt`,
    API ih ne vraća — `public` + `secretRef`), **`email`** (primaoci alarma po jeziku ili posebne
    adrese, odmah, mimo digesta). Tekst je šablon sa `{{event}} {{resource}} {{value}} {{time}}
    {{tenant}} {{rule}} {{message}}` (`template_vars`; naziv događaja na jeziku primaoca —
    `event_catalog.LABEL_EN`).
  - `conditions.maxPerHour` (podrazumevano 10): najviše toliko okidanja pravila na sat
    (`automation_fires`), preko toga „preskočeno: ograničenje“. Akcija sa `destructive=True`
    (restart, gašenje): takvo pravilo čuva, menja i briše samo superadmin (`_guard_destructive`);
    operater ga uključuje/isključuje kroz `PUT …/automation-rules/{id}/enabled`.
  - „Test“: `POST …/automation-rules/test` validira pravilo i vraća plan (`describe_steps`: korak,
    detalj, ciljevi, obuhvat) bez izvršavanja. Posle restarta aplikacije ishodi „u toku“ stariji od
    starta označavaju se kao „prekinuto“ (`recover_pending`).
  - **Restart, gašenje, Docker, provera patchinga** (AUTO_POWER_V1, `automation_power.py`):
    `server_restart`, `server_shutdown` (destruktivne), `docker_restart`, `patch_check`. Ishod koraka
    ima `details` po serveru (`name`, `error` / `downtimeSec` / `updates` / `note`).
    - Linux: SSH (`patching._Remote`, sudo); Windows/Hyper-V: `conn_dispatch.execute_script` (SSH uz
      WinRM fallback). Restart je uspešan kad se promeni boot ID, gašenje kad dva kruga zaredom nema
      odgovora na portu (i na ping, ako je pre gašenja odgovarao).
    - Proxmox/ESXi: isti oblik funkcija u `proxmox.py` i `esxi.py` (`power_info`, `guest_shutdown`,
      `running_guests`, `guest_start`, `host_power`, `boot_time`); redosled vodi `_hv_power`: provera
      prava → VM-ovi (bez sile) → host. VM preko roka → host ostaje upaljen.
    - Zaštita od gašenja samog sebe: lokalne IP adrese (pri čuvanju i izvršavanju) i MAC adrese
      VM-ova na hostu (pri izvršavanju).
    - Rezervacija (`_active`, u memoriji) obuhvata host i povezane VM servere; `server_busy` je vidi kao
      `power`. Restart utišava preko `patch_mute_until`; gašenje preko `quiet()` — `monitor.py` tada u
      audit upisuje `details.automation`, pa događaj ne okida pravila, a mejl ide.
  - **Događaji koji se javljaju jednom** (AUTO_EVENTS_V5): `patch.updates_available` i
    `patch.reboot_needed` prijavljuje `patch_events.announce(run_id)` na kraju posla (`run_check`,
    `run_apply`; zakazani patching tek posle primene i restarta, pa njih zove sa `announce=False`). Već
    javljeno je u `patch_notices`; restart servera mimo patchinga prepoznaje se po uptime-u iz merenja.
    `nas.disk_failed` šalje `nas_poller` za nov disk u `pool_problems`. `data.eventText` = kratak opis.
  - **Ulančavanje** (AUTO_CHAIN_V1, `automation_chain.py`): događaj `automation.rule_done`, pravilo ima
    `conditions.afterRuleId` i `afterResult` (`any|ok|fail`). `notify_done` ga prijavljuje na kraju
    `_run_steps` (i za „prekinuto restartom“ = neuspešno), samo ako neko pravilo čeka na to; preskočeno i
    otkazano ga ne prijavljuju. Resurs i `data` prvog događaja se prenose, uz `ruleId`, `ruleOk`,
    `rootEvent` i `chain` (pređena pravila). `resource_type` pravila u lancu = vrsta resursa
    prethodnog (`sync_followers`); koraci se validiraju prema događaju koji pokreće lanac.
    - Petlja i dužina (`MAX_CHAIN` = 5): `resolve` pri čuvanju, `miss` pri izvršavanju (`data.chain`).
    - Brisanje: `DELETE …/automation-rules/{id}?chain=true` briše i sva pravila iza; bez toga (i kad
      pravilo nestane sa skriptom/serverom) `orphan` isključuje sledeća i upisuje `conditions.afterMissing`.
      Svako novo mesto koje briše pravila mora da pozove `orphan`.
    - Pravilo iza kog je destruktivno pravilo menja i briše samo superadmin (`_guard_destructive`).
  - **Mejl o neuspehu** (`events._report_failure` → `automation_actions.send_failure`): greška,
    prekid restartom aplikacije ili preskakanje zbog zauzetog servera. `conditions.notifyFail`
    (podrazumevano `true`) važi za pravila bez destruktivne akcije; za ostala se šalje uvek.

## 8. Real-time (WebSocket)

- `/ws?token=<JWT>` — jedna konekcija po browseru. Frontend je otvara **samo u `App.jsx`**; stranice
  se samo pretplaćuju na događaje (`ws.on(...)`). Dupla konekcija bi duplirala linije u živom
  izlazu (`exec_output_chunk` dopisuje).
- `ws_manager.broadcast(event, data, tenant_id)` šalje događaj samo korisnicima koji imaju pristup
  tom tenantu (superadmin dobija sve).
- Događaji: `metrics`, `network_status`, `ups_status`, `nas_status`, `service_status`, `domain_status`, `topology` (skeniranje završeno), `inventory` (samo `tenantId`; stranica ponovo učitava listu), `exec_created`, `exec_server_start`,
  `exec_output_chunk`, `exec_server_done`, `exec_finished`, `patch_run`, `patch_output`.
- `/ws/terminal/{tenant}/{server}` — interaktivni SSH terminal (Paramiko shell ↔ WebSocket).
- Obe veze na minut proveravaju `still_allowed()`: posle odjave, nove lozinke ili ukinute dozvole server ih zatvara (kod 1008), a `/ws` osvežava spisak tenanata.
- Keepalive: uvicorn šalje ping na 20 s, a Nginx `/ws` ima `proxy_read_timeout 3600s`.

## 9. Izvršavanje skripti

- `executor.run()` pravi `executions` (jedno pokretanje) i `execution_results` (po serveru), pa
  paralelno izvršava preko `conn_dispatch.execute_script`. Izlaz se šalje uživo kroz WS.
- Tvrdi timeout (`script_hard_timeout_sec`, ili timeout skripte 1–60 min): istekom se konekcija
  nasilno zatvara i rezultat dobija status `timeout`.
- Otkazivanje (`exec_registry`): zatvara se SSH konekcija **i** proces na serveru se ubija novom
  kratkom konekcijom (`kill` grupi procesa, kroz sudo ako treba). Samo zatvaranje kanala nije
  dovoljno jer sudo izoluje decu od SIGHUP-a.
- `asyncio.wait_for` ne zaustavlja nit u kojoj radi Paramiko. Zato se uvek eksplicitno zatvara
  klijent.
- Fire-and-forget poslovi (audit, mejl, automatizacija) se pokreću sa `create_bg_task()`, nikad
  golim `asyncio.create_task()` (vidi poglavlje 15).

## 10. Objedinjeno zakazivanje

- Jedna tabela `schedules` za sve kategorije i zajednička istorija `schedule_runs`.
- `schedules.py` je jezgro: parser crona, registracija u APScheduler, „jednom“ (`run_once_at`),
  računanje narednih termina (i za kalendar), oporavak posle restarta.
- Kalendar: `tenant_occurrences()` u `routers/schedules.py` daje termine jednog tenanta, a `/api/calendar`
  (`routers/calendar.py`) spaja sve tenante kojima korisnik ima pristup. Više od 12 planiranih termina istog rasporeda u danu
  stiže kao jedna stavka (`count`, `lastAt`). Kalendar je samo jedan
  (`pages/calendar/`); Zakazivanje ga otvara za izabrani tenant, a formu dele (`ScheduleForm.jsx`).
- Kategorije i izvršioci:
  - `script` → `scheduler.py` — pokretanje skripte, mejl po podešavanju rasporeda
  - `patch` → `patch_schedule.py` — patching
- **Dan u nedelji:** cron broji 0/7 = nedelja, a APScheduler 0 = ponedeljak. Brojevi se zato
  prevode u imena dana (`_dow_to_aps`). Cron izraz se nikad ne prosleđuje direktno
  (`from_crontab`).
- Propušteni termin se ne nadoknađuje. Tolerancija kašnjenja je 5 min za skripte i 10 min za
  patching (`MISFIRE_SEC`).
- Naziv rasporeda je jedinstven u tenantu za sve kategorije.

Pravila zakazanog patchinga (`patch_schedule.py`):

- Obuhvat je `schedules.server_ids`: prazna lista = svi serveri tenanta, inače izabrani
  serveri (`server_id` se više ne koristi; PATCH_MULTI_V1). Brisanje servera ga uklanja iz
  lista; raspored kome je bio jedini server briše se zajedno sa njim (audit `schedule.delete`).
- Redosled u `server_ids` je redosled izvršavanja (ORDER_PICK_V1, `servers_for`: `array_position`):
  serveri ulaze u semafor `max_parallel` tim redom, pa je lista red čekanja; `max_parallel = 1` =
  strogo jedan po jedan. „Svi serveri“ idu po imenu.
- Rasporedi su nezavisni: svaki radi nad serverima koji u njemu pišu (PATCH_PLAIN_V1; ranije je raspored za izabrane
  servere te servere izuzimao iz rasporeda za ceo tenant). Potpuno isključenje je prekidač „Bez automatskog patchinga“.
- Izvršavanja jednog tenanta idu jedno za drugim, hronološki. Ono koje je čekalo duže od
  sopstvenog trajanja se preskače.
- Zadaci u kalendaru (PLANNER_V1; u kodu `item` / `entry`): `calendar_items` + `calendar_item_dates` (završeno / preskočeno po terminu), pravila i
  ponavljanje u `services/planner.py`, API u `routers/calendar.py`. Datum i vreme su lokalni, bez zone. Lične zadatke
  (`tenant_id IS NULL`) vidi samo autor, i ne idu u audit log.
- Podsetnici (REMINDERS_V1): `services/reminders.py` jednom u minutu upisuje dospele u `calendar_alerts` (jedinstveno po zadatku,
  terminu, podsetniku i korisniku, pa se ne šalju dvaput) i šalje mejl na `users.email`. Zvonce (`layout/Bell.jsx`) čita
  `/api/calendar/alerts` na minut.
- Kolizije računa samo `services/collisions.py` (COLLISIONS_V1), za kalendar (`conflicts` uz termin) i za formu
  (`POST …/schedules/collisions`); trajanje procenjuje iz `schedule_runs`. Nova vrsta stavke se dodaje u `_pair()`.
- Zakazana skripta čeka instaliranje ili restart iz patchinga najviše 30 min (`scheduler.py`, `_wait_then_start`; za to vreme je
  `schedule_runs.status = 'queued'`), pa radi na slobodnim serverima. Restart aplikacije prekida čekanje (`interrupted`).
- Skripte inače imaju prednost: dok na serveru radi skripta, patching čeka. Ako je skripta zakazana u
  narednih 30 min, primena i restart čekaju.
- Nova primena ne počinje ako do kraja prozora ostaje manje od 30 min; restart se ne radi posle
  kraja prozora.
- Na serverima koji traže odobrenje automatska primena važi samo ako je raspored sačuvao
  superadmin.

## 11. Patching

- Provera (dry-run) → lista paketa/KB-ova → primena (svi ili izabrani) → po potrebi restart.
- **Primena radi odvojeno od SSH konekcije:**
  - Linux — `systemd-run`/`setsid`, izlaz u log fajl
  - Windows — scheduled task pod SYSTEM-om (iz SSH sesije Windows Update vraća `0x80070005`)

  Aplikacija prati izvršavanje čitanjem log fajla, pa pad konekcije ili restart aplikacije ne
  prekidaju ažuriranje. Posle restarta `patching.recover()` nastavlja praćenje.
  Pri gašenju aplikacije otkazani zadatak (`asyncio.CancelledError`) u `run_apply`, `run_reboot` i
  `run_schedule` samo zatvara SSH i prekida se — ne upisuje ishod, ne vraća pauzirane updatere, ne
  šalje audit ni mejl (GRACEFUL_CANCEL_V1); to posle starta rade `recover()` funkcije.
- Povratak posle restarta servera se proverava SSH heartbeat-om i promenom `boot_id`.
- Za vreme primene server je utišan (`patch_mute_until`).
- Linux logika (Debian/Ubuntu, pripremljeno za RHEL/Alpine) prilagođena je iz InfraLoom-a (MIT);
  vidi zaglavlje `patch_os.py`.

## 12. Baza

- PostgreSQL 16, šema u `backend/schema.sql`. Šema je **idempotentna** (`IF NOT EXISTS`, DO-blokovi)
  i pokreće se pri instalaciji i posle svakog restore-a, pa i backup starije verzije dobija
  trenutnu šemu.
- **Svaka promena šeme ide u `schema.sql` u istoj rundi kada ide u produkciju**, nikad samo ručno u
  bazu.

Grupe tabela:

| Oblast | Tabele |
|---|---|
| Korisnici i pristup | `tenants`, `users`, `operator_tenants`, `user_sessions`, `ldap_configs` |
| Serveri (`/monitoring/{id}/history?minutes=` = raw + rollup za period, svedeno na ~300 tačaka u SQL-u; stari `?limit=` = poslednjih N merenja) | `servers`, `ssh_keys`, `metrics`, `metrics_rollup`, `virtual_machines`, `docker_stack_monitoring`, `server_nics`, `server_sysinfo` |
| Mrežni uređaji | `network_devices`, `network_locations`, `network_device_interfaces`, `network_device_interface_metrics`, `…_rollup` |
| Mapa mreže | `topo_scans` (poslednje skeniranje), `topo_maps` (početna tačka), `topo_positions`, `topo_groups`, `topo_devices` (ručno dodati uređaji), `topo_links` (ručne i obrisane veze), `topo_link_names` (nazivi veza), `topo_link_groups` (grupe kablova), `topo_reads` (pročitano sa uređaja), `topo_names` (nazivi uređaja van nadzora), `topo_nodes` (prebačeni, sakriveni i prepoznati uređaji) |
| UPS | `ups_devices`, `ups_metrics`, `ups_metrics_rollup` |
| Sajtovi i servisi | `service_checks`, `service_metrics`, `service_metrics_rollup` |
| Domeni | `domains` (promene su u `audit_log`) |
| NAS | `nas_devices`, `nas_metrics`, `nas_pool_metrics`, `nas_metrics_rollup`, `nas_pool_metrics_rollup` |
| Skripte i izvršavanje | `scripts`, `executions`, `execution_results` |
| Zakazivanje i patching | `schedules`, `schedule_runs`, `patch_runs` |
| Obaveštenja i automatizacija | `alert_recipients`, `smtp_settings`, `pending_notifications`, `automation_rules`, `automation_groups`, `automation_events`, `automation_pending`, `automation_last_run`, `automation_fires` |
| Infrastruktura (rack) | `infra_sites`, `infra_rooms`, `infra_racks`, `infra_devices`, `infra_port_info`, `infra_cables`, `infra_cable_ends`, `infra_device_nics` |
| Inventar | `inv_devices`, `inv_refs` (osobe, mesta, lokacije, odeljenja), `inv_assignments` (istorija zaduženja), `inv_documents` (reversi i razduženja), `inv_company` (zaglavlje dokumenata, oznake vrsta), `inv_parts` i `inv_part_moves` (rezervni delovi i promene stanja), `inv_licenses` i `inv_license_assignments` (licence i dodele), `inv_purchases` i `inv_purchase_files` (nabavke i računi) |
| Izveštaji | `report_settings` (logo naše firme), `report_months` (preporuke i napomene kako su sačuvane), `report_interventions`, `report_archive` (PDF-ovi), `tv_connections` (TeamViewer konekcije), `report_tv` (izbor korisnika i grupa po tenantu), `zm_tickets` (Zammad tiketi), `report_zm` (izbor organizacija po tenantu) |
| Prekidi | `outages`, `monitor_gaps`, `monitor_heartbeat` |
| Logovi grešaka | `error_logs`, `error_log_days` (broj po danu), `error_log_reads` (dokle je pročitano), `error_log_rules` (odluke korisnika), pogled `error_log_view` |
| Ostalo | `audit_log`, `dashboard_dismissals`, `web_proxy_sessions`, `backup_settings`, `schema_versions` |

**Čuvanje metrika (`retention.py`).** Sirove metrike se čuvaju `raw_retention_hours` (podešava se
po uređaju). Zatim se agregiraju u rollup bucket-e (prosek/min/max, prosek ponderisan brojem
uzoraka) i čuvaju `rollup_retention_days`. Podrazumevano:

- serveri — po podešavanju servera
- interfejsi mrežnih uređaja — 72 h raw, bucket 60 min, 90 dana
- UPS — 72 h raw, bucket 5 min, 90 dana
- NAS — 72 h raw, bucket 60 min, 365 dana (trend popunjenosti pool-a)
- sajtovi i servisi — 72 h raw, bucket 60 min, 365 dana (dostupnost = `ok_count / sample_count`)

Svaka nova tabela metrika mora od početka imati rollup i brisanje: tabela interfejsa je bez njega
narasla na 14 GB.

**Brisanje.** Serveri, mrežni uređaji, UPS-ovi i NAS-ovi se brišu stvarno (DELETE + CASCADE). Tenanti i
korisnici se brišu meko (soft delete).

## 13. Bezbednost

- **Prijava:** access JWT (HS256, `jwt_expires_in`, podrazumevano 8 h) + refresh token u
  `user_sessions` (može se opozvati; u bazi je samo SHA-256 otisak, `token_hash()`). Frontend na 401 automatski osvežava token.
- **Blokada prijave (SECURITY_V1)**, `routers/auth.py`: u 15 minuta najviše 5 neuspeha za par nalog + adresa, 20 za adresu i 50 za nalog ukupno. Broji se iz
  `audit_log` (`auth.login_failed`), a `_login_lock` drži proveru i upis kao jednu celinu (aplikacija ima jedan proces).
- **Objekat uvek uz tenant:** `check_tenant_perm()` proverava samo tenant iz putanje. Svaki drugi ID iz putanje ili tela (server, SSH ključ, VM...) mora da se
  traži sa `AND tenant_id=$n` pre nego što se koristi.
- **Fajlovi na udaljenom serveru** idu kroz `ssh._write_remote()`: na Linux-u je fajl uvek nov, a prava se postavljaju pre upisa, jer ume da sadrži sudo lozinku.
- **Identitet servera (SERVER_TRUST_V1)**, `services/trust.py`, kolona `servers.trust`: otisak se pamti pri prvoj uspešnoj vezi (`ssh`, `api`, `winrm`), a provera je pre prijave
  (SSH) odnosno odmah posle TLS rukovanja, pre prvog zahteva (`tls_context()`). Svaka nova veza ka serveru mora kroz `ssh._connect()` ili `trust.tls_context()`. `IdentityError` namerno
  nije `SSHConnectionError`, da ne bi došlo do prelaska na WinRM. `plan_update()` odlučuje da li pri promeni adrese lozinka mora ponovo; `edit_lock` drži proveru i upis zajedno.
- **Neispravan podatak (CLEANUP_V1):** što baza ne može da primi (loš UUID, NUL znak, CHECK pravilo) `main._bad_data` vraća kao 400, a ceo tekst ide u log. Ruter zato ne hvata
  `Exception` da bi vratio `500 str(e)`: hvata samo ono što ume da objasni (npr. 409), a ostalo pušta dalje da ostane trag u logu.
- **Web proxy** odbija adrese samog servera (`webproxy._check_target`). CSV izvoz ide kroz `csv_cell()`.
  API šema (`/api/docs`) postoji samo van produkcije.
- **Trajanje prijave (SESSION_LIMIT_V1):** `expires_at` se upisuje pri prijavi i ne produžava (`session_hours` 12, uz „Ostani prijavljen“ `session_days`
  30, u ITventaru 14). Bez njega važi i `session_idle_min` (120). JWT nosi `sid`, a `user_from_token()` pri **svakom** zahtevu i WebSocket prijavi
  proverava red u `user_sessions` (`ALIVE`). `services/session.js` (deljen sa ITventarom) prati miša i tastaturu i šalje zaglavlje `X-Idle`, iz kog
  server upisuje `active_at`; zato zahtevi iz pozadine ne produžavaju prijavu. Refresh token se ne menja, da više kartica ne bi odjavljivalo jedna drugu.
- **Uloge:** `superadmin` (sve, uključujući admin deo) i `operator`. Operater ima pristup samo
  dodeljenim tenantima, sa dozvolama po tenantu u `operator_tenants`: `perm_view`,
  `perm_scripts_run`, `perm_scripts_manage`, `perm_servers_manage`, `perm_keys_manage`,
  `perm_network_manage`, `perm_ups_manage`, `perm_nas_manage`, `perm_services_manage`, `perm_inventory_manage`. Provera ide kroz `check_tenant_perm()`.
- **Tajne u bazi** (lozinke, SSH ključevi, API tokeni) su šifrovane AES-256-GCM ključem
  `ENCRYPTION_KEY` iz `.env` (`crypto.py`). Bez tog ključa baza iz backupa je neupotrebljiva, pa ga
  `.smbak` nosi zaštićenog backup lozinkom (poglavlje 14). Promena formata u `crypto.py` traži
  migraciju svih sačuvanih tajni.
- **Audit log:** svaka korisnička akcija i potvrđena promena statusa upisuje se kroz
  `audit.log_event()` (sa IP adresom iz `X-Forwarded-For`).
- **sudo** za aplikacionog korisnika je ograničen na `backup_db.sh` i `restore_db.sh` u `/usr/local/lib/backplane` (ROOT_SCRIPTS_V1). Izmena u
  `scripts/` važi tek kad se tamo instalira (`install.sh`). Pravila za te dve skripte: ništa ne čitaju ni ne pišu kao root u folderima koji pripadaju
  aplikaciji (`app_read`, `app_write`), aplikacioni korisnik je `PM2_USER` iz `.env`, a `python3` ide sa `-I`. Dump i `schema.sql` se izvršavaju kao
  `postgres`, pa superadmin preko restore-a i dalje ima puna prava nad bazom.

### Web proxy (web interfejs uređaja)

Korisnik ne mora imati mrežni pristup uređaju; saobraćaj ide preko Backplane-a.

1. Dugme u UI-ju → backend proverava dozvolu (tenant + `perm_network_manage`, `perm_servers_manage` ili
   `perm_nas_manage`), dodeljuje slobodan port iz opsega i upisuje sesiju u
   `web_proxy_sessions` (port + IP korisnika + tajni token).
2. Browser otvara `http(s)://<host>:<port>/__smp_start?t=<token>`. Backend postavlja kolačić
   `smp_<port>` i preusmerava na `/`.
3. Za svaki zahtev Nginx pita backend (`auth_request` → `/api/webproxy/auth`, deljena tajna
   `WEBPROXY_SECRET`) i dobija adresu uređaja.
4. Port ima istu šemu kao uređaj: http uređaji idu na http portove, https uređaji (ESXi, Proxmox,
   iLO…) na https portove sa sertifikatom lokalne CA Backplane-a.
5. **Kolačići su odvojeni po portu** (njs, `/etc/nginx/sm-webproxy/`). Browser ne odvaja kolačiće
   po portu, pa se kolačići uređaja čuvaju kao `smc<port>_<ime>`. Uređaj dobija samo svoje kolačiće,
   a `shim.js` to isto radi za `document.cookie`.
6. Sesija ističe posle `webproxy_idle_min` neaktivnosti, a najkasnije posle `webproxy_max_hours`.

NAS (NASWEB_V1): portovi po izvoru su u `WEB_PORTS` (`routers/nas.py`), a kopija za prikaz u formi u `NasDevices.jsx`. Nginx cilj dobija
kao promenljivu i ne razrešava imena, pa `resolve_host()` pre toga nađe IP adresu.

Konfiguraciju generiše `scripts/webproxy-nginx.sh`. Skripta je idempotentna, radi `nginx -t` i
vraća prethodnu konfiguraciju ako provera ne prođe. Ručne izmene u generisanom fajlu se gube.

## 14. Backup i restore

- **Backup** (`.smbak`) je tar sa `manifest.json` (verzija, otisak ključa), `db.dump`
  (`pg_dump -Fc`) i `key.json` (`ENCRYPTION_KEY` šifrovan backup lozinkom, scrypt + AES-GCM). Server
  ne čuva backup lozinku, samo „omotan“ ključ. Zato backup ne traži lozinku pri pravljenju, a
  ukraden fajl bez lozinke ne otkriva tajne.
- **Restore** (`scripts/restore_db.sh`, preko sudo):
  1. odvaja se od aplikacije (systemd-run), jer bi ga `pm2 stop` inače ugasio
  2. pravi sigurnosnu kopiju trenutne baze
  3. potpuno prazni bazu, vraća dump i pokreće `schema.sql`
  4. po potrebi upisuje ključ iz backupa u `.env`
  5. ako bilo šta ne uspe, automatski vraća sigurnosnu kopiju

  Tokom restore-a frontend (`RestoreGate.jsx`) zaključava ceo UI i prikazuje napredak iz
  `/restore-status.json`, koji Nginx služi direktno jer je backend tada ugašen.
- Stari `.dump` backupi (samo baza) mogu i dalje da se vrate.

## 15. Frontend

React + Vite + Tailwind; build se kopira u `/opt/backplane/frontend/dist`.

- `src/App.jsx` — rute, zaštita ruta (`superadminOnly`), jedini `ws.connect()`.
- `src/store/authStore.js` — zustand sa `persist` (`localStorage` ključ `sm-auth`): korisnik,
  tokeni, tenanti, aktivni tenant.
- `src/services/api.js` — axios (`/api`), dodaje JWT i `Accept-Language` (jezik interfejsa), na
  401 osvežava token i ponavlja zahtev.
- `src/i18n/` — prevod interfejsa (i18next): `locales/en.json`, `locales/sr.json`; jezik korisnika
  je u `users.language` (podrazumevano `en`), menja ga korisnik (`PUT /api/auth/language`) ili
  superadmin za operatera (`language` u `POST/PUT /api/admin/users`).
- `backend/app/services/i18n.py` — prevod poruka koje API vraća: kod baca `HTTPException` /
  `ValueError` sa srpskom porukom, a handler u `main.py` je pre slanja prevodi po
  `Accept-Language` (`en` → engleski, `sr` → srpski sa dijakritikom). Katalog: `EXACT` (cela
  poruka) i `PATTERNS` (poruka sa promenljivim delom). Poruka koje nema u katalogu prolazi
  neizmenjena (npr. greška koju vrati sam server/uređaj). **Nova poruka u kodu = nov red u katalogu.**
- `backend/app/status_messages.json` — tekstovi stanja koje backend upisuje u bazu (`last_error`,
  razlog u audit logu: „CPU 95% (prag 90%)“, „Greške na portovima: …“, UPS/NAS razlozi). U bazi
  ostaju kako ih kod piše (srpski), a prevode se pri prikazu: frontend `utils/msgText.js`
  (`msgT(tekst)`, katalog se ugrađuje pri build-u preko `vite.config.js`) i backend
  `translate_text()` u `services/i18n.py` (za mejlove). Spojeni tekstovi (` | `, `; `, `, `) se
  prevode deo po deo; u šablonu `{t0}` prevodi grupu celim katalogom (npr. „restart nije uspeo:
  <razlog>“). Važi i za stare zapise u bazi. Pokriva i patching (dijagnoza, greške, napomene).
- `src/utils/useLiveList.js` — učitavanje liste uređaja: odmah, na 60 s, posle ponovnog povezivanja i po povratku na karticu
  pregledača; zakasneli odgovori (i od prethodnog tenanta) se odbacuju. Nova lista uređaja koristi ovo, ne sopstveni `setInterval`.
- `src/services/ws.js` — WebSocket sa ponovnim povezivanjem (eksponencijalno, do 30 s) i
  pretplatom `on(event, cb)`.
- `src/pages/<oblast>/` — stranice po modulima; `src/components/` — deljene komponente (`ui/`,
  `layout/Layout.jsx` sa sidebar-om, `rack/` renderer ploča, `charts/AreaHistory` za grafikone, `ScheduleBuilder`, `HelpBox`,
  `RestoreGate`); `src/utils/` — definicije kolona tabela, tekstovi pomoći, opis rasporeda.
- Kolone tabela servera i mrežnih uređaja su na jednom mestu (`utils/serverColumns.jsx`,
  `utils/networkDeviceColumns.jsx`) i dele ih sve stranice koje prikazuju te liste.

Pojedinosti o komponentama i vizuelnim pravilima su u `docs/ui-obrasci.md`.

### Inventar (INVENTORY_V1)
- Pravila su u `services/inventory.py`, API u `routers/inventory.py`, stranica u `pages/inventory/`. Modul
  **ne uvozi ništa iz nadzora** (koristi samo tenante, dozvole i audit), jer je plan da postane i zasebna
  aplikacija kod klijenta sa jednosmernom sinhronizacijom. Zato sve tabele imaju UUID, `updated_at` i, gde se briše,
  `deleted_at` umesto pravog brisanja.
- API prima **nazive** osobe/mesta, lokacije i odeljenja; `ref_id()` ih nalazi bez razlike malih i velikih slova
  ili dodaje. Forma i uvoz zato idu kroz isti `save()`, koji usklađuje status i korisnika i vodi `inv_assignments`
  (najviše jedno otvoreno zaduženje po uređaju, indeks `inv_assignments_one_open`).
- **Redni broj izmene (INVENTORY_REV_V1):** kolona `rev` u svim `inv_*` tabelama, iz zajedničke sekvence, upisuje je
  okidač `inv_set_rev()`. Upis u inventar tenanta počinje sa `inventory.lock()` (u ruteru `_tx(tid)`), pa je redosled
  `rev` isti kao redosled commit-a: buduća sinhronizacija traži „sve posle N" bez preskakanja. Isti `rev` forma šalje
  kao `baseRev`; ako je zapis promenjen, API vraća 409, a forma učitava novo stanje i zadržava polja koja je korisnik
  menjao. Uvoz šalje `rev` iz pregleda.
- **Ništa se ne briše iz baze**, samo se označava (`deleted_at`), osim kad se briše ceo tenant.
- **Excel** se čita i pravi u pregledaču (`utils/inventoryXlsx.js`, stari popis `inventoryLegacy.js`), a server
  dobija redove. `POST …/inventory/import` sa `apply: false` samo proverava; sa `apply: true` upisuje sve u
  jednoj transakciji ili ništa.
- **Excel V2 (INVENTORY_EXCEL_V2):** isti zahtev nosi i `parts` (list Rezervni delovi); drugačija količina ide kroz `move()` kao
  `count`. Odgovor ima polje `parts`, po kome interfejs zna da server ume delove (stariji ITventar ih nema). Licence, nabavke i
  dokumenti se samo izvoze. Ključeve daje samo `POST …/licenses/keys`, uz `confirm_admin()` (uloga + lozinka); za povezan tenant
  to proverava `ItventarForward`, lozinku ne šalje dalje i javlja `X-Confirmed: 1`.

- **Vrste opreme (INVENTORY_KINDS_V1):** svi uređaji su u `inv_devices`, a vrsta određuje koja polja ima: `SPECS` u
  `services/inventory.py` i isti spisak u `utils/inventoryKinds.js` (`CATS` = tabovi i listovi u Excelu). Server briše
  polja koja vrsta nema. Nova vrsta: oba spiska, `GROUPS` (grupa tabova, INVENTORY_GROUPS_V1), CHECK u `schema.sql`, prevodi i naziv na dokumentu (`T` u
  `inventory_docs.py`). Oznaka vrste u bazi je stalna, a oznaka u ID-u može da se promeni po tenantu (`inv_company.codes`).

- **Otpis (INVENTORY_WRITEOFF_V1):** statusi `writeoff` (za otpis) i `retired` (otpisan) = `OFF`. U njih i iz njih vode samo `POST …/writeoff`
  (`services/inventory_writeoff.py`, dozvoljeni prelazi u `FROM`) i razduženje sa ishodom `writeoff`; `check_off()` u `save()` odbija formu i uvoz,
  osim novog reda iz Excela (stari popisi). Datume (`writeoff_on`, `retired_on`) upisuje i briše `save()`,
  a razlog (`writeoffNote`) je obično polje koje važi samo u otpisu. U interfejsu su
  to podtabovi `OFF_TABS`, grupa `off` u `GROUPS`; nisu u `CATS`, jer obuhvataju sve vrste.

- **Broj telefona (INVENTORY_PHONES_V1)** je vrsta `BR` u `inv_devices`: `model` = broj, `manufacturer` = operater, `serial_number` = SIM kartica. Natpise
  menja `fieldKey()` u `utils/inventoryKinds.js`, pa pretraga, dokumenti, prenos i nabavke rade bez izuzetaka.

- **Backup ITventar klijenata (ITVENTAR_BACKUP_V1)**, `services/itventar_backup.py`: `itventar-ctl export` šalje tar na stdout, a odgovor sa
  sha256 na stderr (`_ssh(save=…)`); u Backplane-u postaje `*.itvbak` u `BACKUP_DIR/itventar`, sa ključem klijenta šifrovanim ključem
  Backplane-a i tim ključem zaštićenim backup lozinkom. Vraćanje: `itventar-ctl restore <ime> -` (preko SSH-a samo sa ulaza, nikad putanja), pa
  nov token, jer je stari deo vraćene baze. `nightly()` ide na pola sata i gleda ko nema današnji fajl, pa preživi restart. `BACKUP_API` i
  `SELF_API` u `services/itventar.py` su najstarije skripte (`HOST_API` u `itventar-ctl`) koje to umeju. `export` na ITventar serveru ne ostavlja
  fajl; tamo je samo rezerva od 14 noćnih kopija (`itventar-backup.timer`, 3:10). Sama aplikacija backup ima jedino bez Dockera (`BACKUP_DIR`).

- **Zastareo klijent (ITVENTAR_OLD_V1):** stariji ITventar prećuti polja koja ne poznaje. `outdated()` u `services/itventar.py` poredi njegovu verziju sa
  paketom uz Backplane, a `ItventarForward` na `GET …/inventory/company` dodaje `X-ITventar-Old` i `X-ITventar-New`; strana tada pokazuje upozorenje.

- **Firme klijenta (INVENTORY_FIRMS_V1)**: `itventar_links.main` = tenant vidi sve firme klijenta osim onih koje imaju svoj red. Firma je deo adrese,
  `/api/tenants/<tenant>/firms/<firma>/inventory/…`, a `ItventarForward.owner()` proverava da li je sme videti; `/inventory/firms` daje spisak.
  Prenos je `services/inventory_firms.py`: stari zapis dobija status `moved` (licenca `moved_out`) i `inv.save()` ga odbija, a `moved_peer` povezuje
  dve strane, pa vraćanje oživljava stari zapis. Dozvolu u ciljnoj firmi proverava ruter, a za povezane tenante `ItventarForward`.
- **Izmene u `itventar/docker/`**: povećaj `HOST_API` u `itventar-ctl`; tada `install` pokreće `docker/install.sh` iz paketa, pa i skripta stiže iz
  Backplane-a. Bez toga se te izmene ne instaliraju. Backplane time praktično ima root na ITventar serveru (Ivanova odluka, 18.12.2026).

- **Prenos inventara u ITventar (INVENTORY_TRANSFER_V1)**: šalje `services/itventar_transfer.py`, prima `itventar/backend/app/services/transfer.py`,
  a redosled tabela i otisak su u deljenom `inventory_transfer.py` (**nova `inv_` tabela mora u `TABLES`**). Redovi idu kao JSON u delovima do
  8 MB, odlažu se u `transfer_parts`, a `finish` ih upisuje jednom transakcijom i potvrđuje samo ako se otisci svih tabela slažu. UUID-ovi
  ostaju; menjaju se `tenant_id`, `rev` i `key_enc` (šifruje se ključem ITventara). Dok traje, transakcija drži bravu inventara tenanta. Posle
  povezivanja okidač `inv_linked` odbija izmene originala. Ime prenosa je `tenant:najveći rev`, pa se isti inventar ne šalje dvaput.

- **ITventar, prijava (LOGIN_MFA_V1)**, `itventar/backend/app/services/mfa.py`: posle lozinke `/auth/login` vraća pristup ili `{mfa, challenge}`;
  challenge (10 min, vezan za heš lozinke) važi samo za `/auth/login/*`. Svaki pokušaj se upisuje u `login_attempts` **pre** provere, pa
  ni istovremeni zahtevi ne prelaze granicu. TOTP tajna je šifrovana, rezervni kodovi su heširani, isti kod ne prolazi dvaput. Promene
  na sopstvenom nalogu su u `/account/*`, jer `api.js` ne osvežava pristup za `/auth/*`. Veza iz Backplane-a (token servisa) ne prolazi kroz ovo.

- **Rezervni delovi (INVENTORY_PARTS_V1)**, `services/inventory_parts.py`: stanje (`inv_parts.quantity`) menja samo `move()`,
  koji upisuje i red u `inv_part_moves`. Redovi se samo dodaju, ne menjaju se i ne brišu. `min_qty` NULL = bez upozorenja.

- **Licence (INVENTORY_LICENSES_V1)**, `services/inventory_licenses.py`: ključ je šifrovan kroz `services/crypto.py`; lista vraća
  samo `hasKey`, a ključ `GET …/licenses/{id}/key` uz dozvolu za izmene i upis u audit log. Vrednost ključa ne sme u log ni u
  izvoz. Datum obnavljanja pretplate (`renewal`, `nextOn`)
  računa se pri čitanju; upozorenja na istek smeju da gledaju samo `renewal = 'none'`. ITventar ima sopstveni `ENCRYPTION_KEY`, pa sinhronizacija ključeva mora da ih dešifruje i ponovo šifruje.

- **Nabavke (INVENTORY_PURCHASES_V1)**, `services/inventory_purchases.py`: `purchase_id` na `inv_devices`, `inv_licenses` i ulazima u
  `inv_part_moves`. PDF (do 5 MB) je u `inv_purchase_files.data`, odvojeno od nabavke, da ga liste i sinhronizacija ne vuku
  bez potrebe. Otpremanje je sirovo telo zahteva, bez multipart-a.

- **Unos u koracima (INVENTORY_WIZARD_V1)**, `pages/inventory/PurchaseStep.jsx`: prvi korak šalje `POST …?check=true` (sve provere u
  transakciji koja se poništava, `_tx(tid, dry=True)`), a drugi upisuje stavku sa `purchaseId` u jednoj transakciji.

- **ITventar server (ITVENTAR_HOST_V1)**, `services/itventar.py`: upravljanje klijentima ide preko SSH-a (nalog koji sme samo
  `itventar-ctl`), a `ItventarForward` (ASGI sloj) zahteve za `/api/tenants/<id>/inventory/*` povezanog tenanta (`itventar_links`)
  prosleđuje istom ruteru u ITventaru. Zato promena API-ja inventara mora da radi i sa starijim ITventarom, ili se podiže
  `MIN_VERSION`. Odgovor sme da bude samo JSON ili PDF.

- **Dokumenti (INVENTORY_DOCS_V1)**, `services/inventory_docs.py`: `create()` menja zaduženja kroz `inventory.save()` i
  snima ceo sadržaj u `inv_documents.content`; `void()` vraća uređaje iz `items[].prev`. Broj dodeljuje
  `_next_number()` uz advisory lock po tenantu. PDF se pravi pri otvaranju (`render_pdf`, biblioteka `fpdf2`, font
  Liberation Sans (isto kao Arial) iz `app/assets/fonts`, licenca OFL).

### ITventar (samostalna aplikacija)

`itventar/` je zasebna aplikacija za klijente, koja koristi isti kod inventara. `itventar/shared.txt` navodi zajedničke
fajlove, a `itventar/build.py` od njih i od `itventar/` pravi paket za instalaciju. Posledice za rad na Backplane-u:
- Zajednički fajlovi ne uvoze ništa iz nadzora. Smeju samo jedni druge i module koje ITventar ima pod istim imenom
  (`config`, `services/auth`, `services/audit`, `services/i18n`, `store/authStore`).
- Poruke inventara idu u `services/inventory_messages.py`, a ne u `services/i18n.py`.
- Tabele inventara su u `schema.sql` između oznaka `>>> INVENTAR` i `<<< INVENTAR`, i vezuju se samo za `tenants(id)`.
- Posle izmene inventara pokrenuti `python3 itventar/build.py`; staje sa greškom ako je neko od ovih pravila prekršeno.
- **Skeniranje (SCAN_V1):** `routers/scan.py` i `components/Scan.jsx`, zajednički. Ruta `/api/scan` je namerno van `/api/tenants/…`, pa se kod povezanog
  tenanta ne prosleđuje u ITventar: PDF stiže u formu, a upisuje se tek kad se nabavka sačuva. Stanje je u memoriji (traži jedan proces, `--workers 1`).
  Token je iza `#` u adresi `/scan` i ide u zaglavlju `X-Scan-Token`. Obrada slike i pravljenje PDF-a su u pregledaču (`utils/scan.js`, ivice papira `utils/paper.js`), bez biblioteka;
  QR kod crta `vendor/qrcode.mjs` (qrcode-generator 2.0.4, MIT).
- **Uputstvo za klijente (ITVENTAR_GUIDE_V1):** `itventar/frontend/src/guide/sr.md` i `en.md`; uz svaku izmenu koju klijent vidi menja se i ovde, na oba
  jezika. Srpski tekst je neutralan, bez ličnog obraćanja (ako mora, onda Vi), kao i svi tekstovi koje klijent vidi (`inventory`, poruke servera, pomoć). Natpisi na dugmadima su kratke komande („Dodaj“, „Sačuvaj“). Slike pravi `itventar/guide_shots.py` (postupak je u samoj skripti). `build.py` staje ako se poglavlja razlikuju, ili ako slika nedostaje ili je višak.
  `users.welcome`: posle prve prijave prozor predlaže uputstvo dok ga korisnik ne zatvori.
- **Šta je novo (ITVENTAR_NEWS_V1):** kad izmena menja nešto što klijent vidi, uz `itventar/CHANGELOG.md` ide i odeljak u
  `itventar/frontend/src/news.js` (sr i en, kratko: šta je novo i kako se koristi). Verzija bez odeljka ne otvara prozor.
  `users.news_seen` pamti dokle je korisnik pročitao.
- **Slanje na ITventar server (ITVENTAR_PUSH_V1):** svaki deploy Backplane-a pokreće `python3 itventar/build.py --publish
  /opt/backplane/itventar`. Paket se pravi samo za novu verziju, pa uz svaku izmenu deljenog koda ide i nova
  `itventar/backend/app/version.py`; inače skripta ispisuje upozorenje. Stranica Admin → ITventar šalje paket kroz SSH komandi
  `itventar-ctl install`, koja uzima samo `backend/` i `frontend/` i sliku pravi po Dockerfile-u sa servera. Izmena u
  `itventar/docker/` traži veći `HOST_API` u `itventar-ctl` i jednu ručnu instalaciju (`docker/install.sh`).

## 16. Pravila za izmene

Ova pravila proizlaze iz problema koji su se već desili:

1. **Konzistentnost.** Nova funkcija koristi postojeće mehanizme (audit, dozvole, digest,
   zakazivanje, WS događaji, tabele i forme) umesto sopstvenih.
2. **Šema.** Svaka izmena baze ide u `schema.sql` u istoj rundi kada ide u produkciju.
   **Dokumentacija** takođe: izmena funkcionalnosti ažurira i odgovarajući dokument u `docs/`
   (i `README.md`) u istom komitu.
3. **Resursi.** Svaki async resurs koji otvara konekciju, engine ili soket mora imati eksplicitno
   zatvaranje (`finally`). Pre puštanja periodičnog posla curenje se proverava brojanjem
   `/proc/<PID>/fd`.
4. **Pozadinski taskovi** idu kroz `create_bg_task()`. Golog `asyncio.create_task()` bez reference
   GC može da obriše usred rada.
5. **Blokirajući pozivi** (Paramiko, WinRM, pyVmomi, SMTP) idu kroz thread pool i moraju imati
   timeout, uz eksplicitno zatvaranje klijenta.
6. **Nove tabele metrika** od početka imaju rollup i brisanje.
7. **Markeri izmena.** Veće izmene nose marker u komentaru (npr. `WEBPROXY_COOKIES_V1`, sa datumom).
   Po markeru se izmena lako pronađe i patch skripte proveravaju idempotentnost.
8. **Proveru importa** raditi venv-om aplikacije
   (`/opt/backplane/venv/bin/python3 -c "from app.… import …"`), ne sistemskim Python-om.
   Import hvata i funkcije koje ne postoje, a `py_compile` ne.
9. **Dijagnostika:**
   - `DIAG-SLOW` u logu označava zahtev duži od 300 ms
   - za zaglavljen proces: `py-spy dump`
   - za bazu: `pg_stat_activity`
   - privremeni `DIAG-*` markeri se uklanjaju posle istrage
