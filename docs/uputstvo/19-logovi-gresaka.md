# 19. Logovi grešaka

**Serveri → Logovi grešaka** pokazuje šta su Linux i Windows serveri sami zapisali kao problem: greške diska i hardvera, ponestalu memoriju, pad servisa i programa i neuspele prijave. Čita se na 5 minuta, preko iste
veze kao i nadzor, i ništa se ne instalira na server. Ceo log ostaje na serveru.

Pun disk, visok RAM ili CPU, RAID, patching, sajtovi i pad samog servera **nisu ovde**, jer se vide na svojim mestima.

## Lista

- **Jedan red je jedan problem na jednom serveru.** Iste poruke se spajaju, a kolona **Puta** kaže koliko ih je bilo.
- **Hitno** (disk otkazuje, oštećen fajl sistem, hardverska greška), **Važno** (ponestala memorija, zaključan nalog, mnogo neuspelih prijava), **Pratiti** (pojedinačni padovi i sve neprepoznato), **Šum** (poznato i bezazleno, u svom tabu).
- Hitnost određuju pravila u Backplane-u, a ne nivo iz loga. „Pratiti“ postaje „Važno“ kad se učesta, npr. 100 neuspelih prijava ili 3 pada istog servisa od juče.
- Zapisi oko gašenja i podizanja servera ne prave problem, osim hitnih.
- **Klik na red** pokazuje savet i poslednjih pet zapisa. Ikona uz zapis otvara ceo log servera 2 minuta pre i posle; on se čita sa servera i ne čuva se.

## Šta možeš da uradiš

- **Viđeno** skida oznaku „novo“. **Rešeno** premešta red u tab Rešeno, a ako se problem ponovi, vraća se sa oznakom „ponovo“. Red koji se ne ponovi 7 dana sam prelazi u Rešeno.
- **Utišaj** i **Promeni hitnost** važe za taj server, za sve servere tenanta, ili (samo superadmin) za sve tenante. Uže pravilo ima prednost. Automatska ocena se vraća izborom „Automatski“.
- **Pročitaj sada** čita sve servere tenanta odmah.
- **Čitanje po serverima** pokazuje kad je koji server pročitan i zašto nije, a prekidačem se čitanje isključuje.

U spisku servera, uz naziv piše koliko ima novih hitnih i važnih grešaka. Klik na to otvara listu samo za taj server.

Izmene i pregled celog loga traže dozvolu za upravljanje serverima; ostali sa pristupom tenantu vide listu.

## Dobro je znati

- **Linux:** korisnik mora da vidi ceo log: root, upisana sudo lozinka ili članstvo u grupi `systemd-journal`. Ako ga ne vidi, to piše u Čitanju po serverima. Pogrešna sudo lozinka se ne pokušava ponovo dok je ne ispraviš ili ne klikneš „Pročitaj sada“.
- **Docker:** greške iz kontejnera čitaju se na serverima označenim kao Docker host.
- **Windows:** čitaju se System, Application i logovi drugih programa u istom delu Event Viewer-a, a iz Security samo neuspele prijave, zaključani nalozi i brisanje loga. Proxmox i ESXi još nisu podržani.
- Prvo čitanje uzima poslednja 24 sata. Zapisi se čuvaju 90 dana od poslednjeg ponavljanja.
- Lozinke i tokeni koje Backplane prepozna u poruci zamenjuju se sa `***` pre upisa.
