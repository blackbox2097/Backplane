// ITVENTAR_NEWS_V1 -- tekst prozora "Sta je novo" (components/News.jsx). Samo ono sto korisnik primeti, najnovija verzija prva.
// Srpski tekst (ovde i u guide/sr.md) je neutralan, bez licnog obracanja; ako se bas mora, onda Vi (Ivanova odluka, 23.12.2026).
// Verzija bez odeljka ovde (sitna ispravka) ne otvara prozor. Svaka stavka: title, what (sta je), how (kako se koristi; vidi samo
// ko sme da menja inventar, ili svi uz forAll), tab ili to (dugme "Otvori": kategorija iz utils/inventoryKinds.js, odnosno adresa strane).
export const NEWS = [
  { version: '0.21.0', items: [
    { forAll: true,
      sr: { title: 'Prikaz na tabletu', what: 'Dugmad i polja su veličine za prst, a lista staje na ekran, uspravno i položeno.',
        how: 'Dodir na red otvara ostale podatke i dugmad. Izbor statusa, vrste i lokacije, spiskovi i izvoz u Excel su iza dugmeta Filteri.' },
      en: { title: 'Works well on a tablet', what: 'Buttons and fields are finger-sized, and the list fits the screen in both orientations.',
        how: 'Tap a row for the rest of its data and its buttons. Status, type and location, the lists and Excel export are behind Filters.' } },
    { forAll: true,
      sr: { title: 'Enter i Esc u prozorima', what: 'Enter prihvata, a Esc otkazuje. U napomeni i drugim poljima sa više redova Enter pravi nov red, a prihvata Ctrl+Enter.' },
      en: { title: 'Enter and Esc in windows', what: 'Enter confirms and Esc cancels. In notes and other multi-line fields Enter starts a new line, and Ctrl+Enter confirms.' } },
  ] },
  { version: '0.20.0', items: [
    { forAll: true, to: '/guide',
      sr: { title: 'Uputstvo u aplikaciji', what: 'Celo uputstvo sa slikama je sada u ITventaru, uvek za verziju koja se koristi.',
        how: 'Stavka Uputstvo je u meniju levo, dole, iznad imena korisnika. Na telefonu je meni iza tri crte gore levo.' },
      en: { title: 'The guide is in the app', what: 'The full illustrated guide is now in ITventar, always for the version you are using.',
        how: 'In the menu on the left, at the bottom above your name, click Guide. On a phone, the menu is behind the three lines at the top left.' } },
  ] },
  { version: '0.19.0', items: [
    { tab: 'purchases',
      sr: { title: 'Slikanje računa telefonom', what: 'Papirni račun više ne mora na skener: dovoljna je slika telefonom, a aplikacija napravi PDF.',
        how: 'U nabavci na računaru dugme Skeniraj telefonom prikazuje kod za kameru telefona. Kad se slika pošalje, račun se sam pojavi u formi. Na telefonu je tu dugme Slikaj račun. PDF ili slika mogu i da se prevuku u prozor.' },
      en: { title: 'Photograph invoices with your phone', what: 'No scanner needed for paper invoices: take a photo and the app makes a PDF.',
        how: 'In a purchase on your computer, click Scan with phone and point your phone camera at the code. Once you send the photo, the invoice appears in the form. On a phone, use Photograph invoice. You can also drag a PDF or image into the window.' } },
  ] },
  { version: '0.18.0', items: [
    { forAll: true,
      sr: { title: 'Automatska odjava', what: 'Odjava je automatska posle 2 sata bez rada, a najkasnije 12 sati od prijave.',
        how: 'Uz opciju Ostani prijavljen prijava važi 14 dana. Namenjena je samo za sopstveni računar ili telefon.' },
      en: { title: 'Automatic sign-out', what: 'You are signed out after 2 hours of inactivity, or 12 hours after signing in at the latest.',
        how: 'On your own computer or phone, tick Stay signed in when signing in, and it lasts 14 days.' } },
  ] },
  { version: '0.16.0', items: [
    { tab: 'WO',
      sr: { title: 'Otpis u dva koraka', what: 'Otpisana oprema je u novom tabu Otpis, a ne više u listama po vrsti.',
        how: 'Razdužen uređaj se dugmetom Za otpis (klik na njegov red) šalje u tab Otpis, a tamo se potvrđuje dugmetom Otpiši. Dok otpis nije potvrđen, vraća ga Vrati u slobodne.' },
      en: { title: 'Two-step write-off', what: 'Written-off equipment is in the new Write-off tab, no longer in the lists by type.',
        how: 'Return the device, click its row, then Mark for write-off. Then confirm it in the Write-off tab with Write off. Until you confirm, Return to free brings it back.' } },
    { sr: { title: 'Izvoz i uvoz iz Excela', what: 'Dugme za izvoz sada ima natpis Excel. Dugme Uvezi je uklonjeno: spisak opreme uvozi IT podrška.' },
      en: { title: 'Excel export and import', what: 'The export button is now labelled Excel. The Import button has been removed: send lists you want imported to your IT support.' } },
    { sr: { title: 'Pregledniji dugački spiskovi', what: 'Nazivi kolona ostaju na vrhu dok se lista skroluje.' },
      en: { title: 'Easier long lists', what: 'Column names stay at the top while you scroll through a list.' } },
  ] },
  { version: '0.14.0', items: [
    { tab: 'IP',
      sr: { title: 'Telefoni i brojevi', what: 'Nova grupa Telefonija: IP telefoni, mobilni telefoni i brojevi telefona.',
        how: 'Broj se unosi i zadužuje kao uređaj, sa svojom istorijom. Telefon i broj mogu na isti revers.' },
      en: { title: 'Phones and numbers', what: 'A new Telephony group: IP phones, mobile phones and phone numbers.',
        how: 'A number is added and assigned like a device, with its own history. A phone and a number can go on the same handover.' } },
  ] },
  { version: '0.13.0', items: [
    { forAll: true,
      sr: { title: 'Inventar na telefonu', what: 'Na telefonu se umesto široke tabele prikazuju kartice.',
        how: 'Adresa je ista kao na računaru. Dodir na karticu otvara detalje, a dugme Filteri filtere i ređe radnje.' },
      en: { title: 'Inventory on your phone', what: 'On a phone you get cards instead of a wide table.',
        how: 'Open the same address in your phone\'s browser. Tap a card for details, or Filters for filters and less common actions.' } },
  ] },
];
export const LIMIT = 4;

const num = (v) => (v || '0').split('.').map(Number);
export const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
// seen: verzija do koje je korisnik procitao (null = jos nijedna); all = otvoreno iz menija
export const newsFor = ({ seen, all }) => NEWS
  .filter(n => !newer(n.version, __APP_VERSION__) && (all || newer(n.version, seen)))
  .slice(0, LIMIT);
