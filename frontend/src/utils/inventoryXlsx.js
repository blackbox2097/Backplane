// src/utils/inventoryXlsx.js -- INVENTORY_V1 (16.12.2026)
// Format Excel fajla za inventar: po jedan list za svaku kategoriju (INVENTORY_KINDS_V1), jedan uredjaj po redu;
// list "Spiskovi" puni padajuce liste. Stariji izvoz ima jedan list "Inventar" sa racunarima i dalje moze da se uveze.
// Kolona Oznaka (sakrivena) povezuje red sa uredjajem, pa izmenjen izvoz moze da se vrati.
// INVENTORY_EXCEL_V2 (18.12.2026): i listovi Rezervni delovi (uvoz i izvoz), Licence, Nabavke i Dokumenti (samo izvoz).
// Pri citanju se zaglavlja prepoznaju na srpskom i engleskom; kolona koje nema = polje se ne menja.
// Cista funkcija nad ExcelJS workbook-om (bez React-a); citanje starog popisa je u inventoryLegacy.js.
import { isLegacy, parseLegacy } from './inventoryLegacy';
import { CATS, DATES, OFF, SPECS, SPEC_FIELDS, catOf, isOff, manyKinds } from './inventoryKinds';

const SHEET = { PC: ['Računari', 'Computers'], SR: ['Serveri', 'Servers'], MN: ['Monitori', 'Monitors'], PR: ['Štampači', 'Printers'], SC: ['Skeneri', 'Scanners'],
  MF: ['Multifunkcijski', 'Multifunction'], UP: ['UPS', 'UPS'], NS: ['NAS', 'NAS'], NET: ['Mrežni uređaji', 'Network devices'],
  IP: ['IP telefoni', 'IP phones'], MO: ['Mobilni telefoni', 'Mobile phones'], BR: ['Brojevi telefona', 'Phone numbers'] };
// list Brojevi telefona: isti stubovi, drugi naslovi (vidi fieldKey u inventoryKinds.js)
const NUM_HEAD = { model: ['Broj telefona', 'Phone number'], manufacturer: ['Operater', 'Operator'], serialNumber: ['Broj SIM kartice', 'SIM card number'] };
const AS_TEXT = ['model', 'serialNumber', 'extension', 'imei'];   // da Excel ne skine vodecu nulu ili skrati dugacak broj

// [polje, sr, en, sirina]
const COLS = [
  ['assetId', 'ID', 'ID', 16],
  ['kind', 'Vrsta', 'Type', 11],
  ['status', 'Status', 'Status', 12],
  ['holder', 'Zadužen', 'Assigned to', 28],
  ['holderKind', 'Osoba / Mesto', 'Person / Place', 14],
  ['location', 'Lokacija', 'Location', 18],
  ['department', 'Odeljenje', 'Department', 22],
  ['manufacturer', 'Proizvođač', 'Manufacturer', 14],
  ['model', 'Model', 'Model', 26],
  ['serialNumber', 'Serijski broj', 'Serial number', 18],
  ['cpu', 'CPU', 'CPU', 20],
  ['ram', 'RAM', 'RAM', 9],
  ['disk', 'Disk', 'Disk', 20],
  ['os', 'OS', 'OS', 16],
  ['screenSize', 'Dijagonala (inči)', 'Screen size (in)', 17],
  ['resolution', 'Rezolucija', 'Resolution', 14],
  ['printTech', 'Tehnologija', 'Technology', 13],
  ['scanType', 'Tip skenera', 'Scanner type', 24],
  ['color', 'Boja', 'Color', 12],
  ['paper', 'Format', 'Paper size', 10],
  ['toner', 'Toner', 'Toner', 20],
  ['power', 'Snaga (VA)', 'Power (VA)', 11],
  ['batteryType', 'Tip baterije', 'Battery type', 20],
  ['batteryOn', 'Zamena baterije', 'Battery replaced', 16],
  ['bays', 'Broj ležišta', 'Drive bays', 12],
  ['extension', 'Lokal', 'Extension', 10],
  ['imei', 'IMEI', 'IMEI', 20],
  ['plan', 'Tarifa', 'Plan', 20],
  ['contractOn', 'Ugovor do', 'Contract until', 14],
  ['enteredOn', 'Datum unosa', 'Entry date', 13],
  ['notes', 'Napomena', 'Notes', 36],
  ['uid', 'Oznaka (ne menjati)', 'Key (do not change)', 38],
];
// ostali tabovi: lista sa nazivom taba; [polje, sr, en, sirina, 'date'?]
const PART = [
  ['name', 'Naziv', 'Name', 30],
  ['category', 'Kategorija', 'Category', 16],
  ['manufacturer', 'Proizvođač', 'Manufacturer', 16],
  ['partNumber', 'Oznaka proizvođača', 'Part number', 20],
  ['serialNumber', 'Serijski broj', 'Serial number', 18],
  ['location', 'Lokacija', 'Location', 18],
  ['quantity', 'Količina', 'Quantity', 10],
  ['minQty', 'Minimum', 'Minimum', 10],
  ['notes', 'Napomena', 'Notes', 36],
  ['uid', 'Oznaka (ne menjati)', 'Key (do not change)', 38],
];
const EXTRA = {
  parts: [['Rezervni delovi', 'Spare parts'], PART],
  licenses: [['Licence', 'Licenses'], [
    ['name', 'Naziv', 'Name', 34], ['manufacturer', 'Proizvođač', 'Manufacturer', 16], ['vendor', 'Dobavljač', 'Vendor', 18],
    ['seats', 'Broj mesta', 'Seats', 11], ['used', 'Zauzeto', 'In use', 10], ['purchasedOn', 'Datum kupovine', 'Purchase date', 15, 'date'],
    ['renewalText', 'Obnavljanje', 'Renewal', 20], ['nextOn', 'Ističe / obnavlja se', 'Expires / renews', 18, 'date'],
    ['purchase', 'Nabavka', 'Purchase', 26], ['licenseKey', 'Ključ', 'License key', 40], ['notes', 'Napomena', 'Notes', 36]]],
  purchases: [['Nabavke', 'Purchases'], [
    ['purchasedOn', 'Datum', 'Date', 13, 'date'], ['vendor', 'Dobavljač', 'Vendor', 26], ['number', 'Broj računa', 'Invoice number', 20],
    ['items', 'Stavke', 'Items', 9], ['fileName', 'Račun (PDF)', 'Invoice (PDF)', 30], ['notes', 'Napomena', 'Notes', 36]]],
  docs: [['Dokumenti', 'Documents'], [
    ['number', 'Broj', 'Number', 14], ['kindText', 'Vrsta', 'Type', 14], ['docDate', 'Datum', 'Date', 13, 'date'], ['holder', 'Korisnik', 'User', 28],
    ['devices', 'Uređaji', 'Devices', 60], ['createdBy', 'Izdao', 'Issued by', 16], ['voidedAt', 'Poništen', 'Voided', 13, 'date']]],
};
// INVENTORY_WRITEOFF_V1: otpisana oprema je u svom listu. Datumi otpisa i razlog se ne uvoze (menjaju se u aplikaciji).
const OFF_SHEET = ['Otpis', 'Write-off'];
const OFF_INFO = [['writeoffOn', 'Za otpis od', 'Marked on', 14], ['retiredOn', 'Datum otpisa', 'Write-off date', 14], ['writeoffNote', 'Razlog otpisa', 'Write-off reason', 34]];
const OFF_COLS = () => { const pick = (...k) => k.map(f => COLS.find(c => c[0] === f));
  return [...pick('assetId', 'kind', 'status', 'manufacturer', 'model', 'serialNumber', 'location', 'department'), ...OFF_INFO, ...pick('enteredOn', 'notes', 'uid')]; };
const RENEWAL = { none: ['Ne obnavlja se sama', 'Not automatic'], month: ['Mesečno', 'Monthly'], year: ['Godišnje', 'Yearly'] };
const DOC_KIND = { issue: ['Revers', 'Handover'], return: ['Razduženje', 'Return'] };
const colsOf = (cat, kinds) => COLS.filter(([f]) => (SPEC_FIELDS.includes(f) ? SPECS[kinds[0]].includes(f) : f !== 'kind' || manyKinds(cat)))
  .map(c => (cat === 'BR' && NUM_HEAD[c[0]] ? [c[0], ...NUM_HEAD[c[0]], c[0] === 'model' ? 18 : 24] : c));
const ENUM = {
  kind: { LT: ['Laptop', 'Laptop'], DT: ['Desktop', 'Desktop'], SR: ['Server', 'Server'],
    SW: ['Switch', 'Switch'], RT: ['Router', 'Router'], FW: ['Firewall', 'Firewall'], AP: ['Access point', 'Access point'], NT: ['Ostalo', 'Other'],
    // u listu Otpis su sve vrste zajedno
    MN: ['Monitor', 'Monitor'], PR: ['Štampač', 'Printer'], SC: ['Skener', 'Scanner'], MF: ['Multifunkcijski', 'Multifunction'], UP: ['UPS', 'UPS'], NS: ['NAS', 'NAS'],
    IP: ['IP telefon', 'IP phone'], MO: ['Mobilni telefon', 'Mobile phone'], BR: ['Broj telefona', 'Phone number'] },
  status: { assigned: ['Zadužen', 'Assigned'], free: ['Slobodan', 'Free'], service: ['Na servisu', 'In service'], writeoff: ['Za otpis', 'For write-off'], retired: ['Otpisan', 'Written off'] },
  holderKind: { person: ['Osoba', 'Person'], place: ['Mesto', 'Place'] },
};
const li = (lang) => (lang === 'sr' ? 0 : 1);
// poredjenje bez kvacica, razmaka i velikih slova
const key = (s) => String(s ?? '').toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const HEAD = Object.fromEntries(COLS.flatMap(([f, sr, en]) => [[key(sr), f], [key(en), f]]));
Object.entries(NUM_HEAD).forEach(([f, names]) => names.forEach(n => { HEAD[key(n)] = f; }));
const HEAD_PART = Object.fromEntries(PART.flatMap(([f, sr, en]) => [[key(sr), f], [key(en), f]]));
const REV = Object.fromEntries(Object.entries(ENUM).map(([f, m]) => [f,
  Object.fromEntries(Object.entries(m).flatMap(([v, names]) => [...names.map(n => [key(n), v]), [key(v), v]]))]));
Object.assign(REV.kind, { svic: 'SW', ruter: 'RT' });

export const cellText = (cell) => {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'object' && !(v instanceof Date)) {
    if (v.richText) return v.richText.map(x => x.text).join('');
    if (v.error) return '';
    if ('result' in v) return v.result == null ? '' : String(v.result);
    if (v.text != null) return typeof v.text === 'object' ? cellText({ value: v.text }) : String(v.text);
    return '';
  }
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
};

function parseDate(s) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return iso[0];
  const m = /^(\d{1,2})[./]\s*(\d{1,2})[./]\s*(\d{4})\.?$/.exec(s);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s;   // neispravno vraca server kao gresku
}

// Kategorija lista: po nazivu, a ako je preimenovan po posebnim kolonama. null = vrsta je u koloni ili je racunar
// (izvoz iz ranije verzije ima i servere u listu Racunari).
function sheetKind(ws, found) {
  const byName = Object.keys(SHEET).find(c => SHEET[c].some(n => key(n) === key(ws.name)));
  if (byName) return manyKinds(byName) ? null : byName;
  if (OFF_SHEET.some(n => key(n) === key(ws.name))) return null;      // vrsta je u koloni
  if (found.kind || ['cpu', 'ram', 'os'].some(f => found[f])) return null;
  return CATS.find(([c, kinds]) => !['PC', 'SR'].includes(c) && SPECS[kinds[0]].length > 0 && SPECS[kinds[0]].every(f => found[f]))?.[0] ?? null;
}

// List rezervnih delova: po nazivu lista ili po kolonama (Naziv + Kolicina); null = nije list delova
function parseParts(ws, head) {
  const found = {};
  head.forEach(([n, h]) => { const f = HEAD_PART[key(h)]; if (f && !found[f]) found[f] = n; });
  if (!found.name || !(found.quantity || EXTRA.parts[0].some(n => key(n) === key(ws.name)))) return null;
  const rows = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const raw = Object.fromEntries(Object.entries(found).map(([f, c]) => [f, cellText(r.getCell(c)).trim()]));
    if (Object.entries(raw).some(([f, v]) => v && f !== 'uid')) rows.push({ row: `${ws.name} ${n}`, ...raw });
  });
  return rows;
}

// codes = oznake vrsta u ID-u te firme (za red bez vrste) -> { format: 'standard' | 'legacy' | null, rows, parts }
export function parseWorkbook(wb, codes = {}) {
  const byCode = Object.fromEntries(['LT', 'DT', 'SR', 'SW', 'RT', 'FW', 'AP', 'NT'].map(k => [codes[k] || k, k]));
  const all = [], parts = [];
  let format = null;
  for (const ws of wb.worksheets) {
    const found = {};
    const head = [], cells = [];
    ws.getRow(1).eachCell((c, n) => { const h = cellText(c).trim(); head.push(h); cells.push([n, h]); const f = HEAD[key(h)]; if (f && !found[f]) found[f] = n; });
    if (isLegacy(head)) return { format: 'legacy', rows: parseLegacy(ws, head, cellText), parts: [] };
    const p = !found.assetId && parseParts(ws, cells);
    if (p) { format = 'standard'; parts.push(...p); continue; }
    if (!found.assetId || (!found.model && !found.holder && !found.uid)) continue;
    format = 'standard';
    const fixed = sheetKind(ws, found);
    const net = SHEET.NET.some(n => key(n) === key(ws.name));
    ws.eachRow((r, n) => {
      if (n === 1) return;
      const raw = Object.fromEntries(Object.entries(found).map(([f, c]) => [f, cellText(r.getCell(c)).trim()]));
      if (!Object.entries(raw).some(([f, v]) => v && f !== 'uid')) return;
      const out = { row: `${ws.name} ${n}`, ...raw };
      for (const f of ['kind', 'status', 'holderKind']) {
        if (!(f in raw)) continue;
        if (raw[f]) out[f] = REV[f][key(raw[f])] ?? raw[f];
        else delete out[f];
      }
      if (fixed) out.kind = fixed;
      if (!out.kind) { const k = byCode[/^\d{6}([A-Z]+)-/i.exec(raw.assetId)?.[1].toUpperCase()]; if (k) out.kind = k; else if (net && !raw.uid) out.kind = 'NT'; }
      for (const f of DATES) if (f in raw) out[f] = raw[f] ? parseDate(raw[f]) : null;
      all.push(out);
    });
  }
  return { format, rows: all, parts };
}

const ROW_DATES = [...DATES, 'writeoffOn', 'retiredOn'];
const day = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`) : null);

// data = { devices, parts, licenses, purchases, docs, refs } iz API-ja -> ExcelJS workbook. tab = samo taj list (null = ceo
// inventar). Bez podataka = prazne tabele za popunjavanje. Kolona Kljuc postoji samo ako licence nose licenseKey.
export function buildWorkbook(ExcelJS, data, lang, tab = null) {
  const L = li(lang);
  const { devices = [], refs = [] } = data;
  const wb = new ExcelJS.Workbook();
  const off = ['WO', 'RE'].includes(tab), want = (k) => !tab || tab === k;
  const sheets = CATS.filter(([cat]) => want(cat)).map(([cat, kinds]) => [wb.addWorksheet(SHEET[cat][L], { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] }), colsOf(cat, kinds), cat]);
  if (off || (!tab && devices.some(isOff))) sheets.push([wb.addWorksheet(OFF_SHEET[L], { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] }), OFF_COLS(), 'off']);
  const extra = {
    parts: (p) => ({ ...p, uid: p.id }),
    licenses: (s) => ({ ...s, renewalText: RENEWAL[s.renewal]?.[L] }),
    purchases: (p) => p,
    docs: (d) => ({ ...d, kindText: DOC_KIND[d.kind]?.[L], devices: (d.items || []).map(i => [i.assetId, i.manufacturer, i.model].filter(Boolean).join(' ')).join('; ') }),
  };
  const more = Object.keys(EXTRA).filter(want).map(k => {
    const rows = data[k] || [];
    const cols = EXTRA[k][1].filter(([f]) => f !== 'licenseKey' || rows.some(r => 'licenseKey' in r));
    const ws = wb.addWorksheet(EXTRA[k][0][L], { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
    ws.columns = cols.map(([f, sr, en, width]) => ({ header: L ? en : sr, key: f, width, hidden: f === 'uid' }));
    for (const r of rows) {
      const x = extra[k](r);
      ws.addRow(Object.fromEntries(cols.map(([f, , , , type]) => [f, type === 'date' ? day(x[f]) : x[f]])));
    }
    cols.forEach(([f, , , , type]) => { if (type) ws.getColumn(f).numFmt = 'dd.mm.yyyy'; });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.filter(([f]) => f !== 'uid').length } };
    return [ws, cols, k];
  });
  const filled = [...sheets, ...more.filter(([, , k]) => k === 'parts')];   // listovi koji se popunjavaju, sa padajucim listama
  const lists = filled.length ? wb.addWorksheet(L ? 'Lists' : 'Spiskovi', { views: [{ state: 'frozen', ySplit: 1 }] }) : null;
  for (const [ws, cols, cat] of sheets) {
    ws.columns = cols.map(([f, sr, en, width]) => ({ header: L ? en : sr, key: f, width, hidden: f === 'uid' }));
    for (const d of devices.filter(x => (cat === 'off' ? isOff(x) : !isOff(x) && catOf(x.kind) === cat))) {
      ws.addRow({
        ...d, uid: d.id,
        ...Object.fromEntries(Object.keys(ENUM).map(f => [f, d[f] == null ? '' : ENUM[f][d[f]]?.[L]])),
        ...Object.fromEntries(ROW_DATES.map(f => [f, day(d[f])])),
      });
    }
  }
  const names = (...k) => refs.filter(r => k.includes(r.kind)).map(r => r.name);
  const rowsIn = new Map(filled.map(([ws]) => [ws, ws.rowCount + 200]));
  const LISTS = [
    ['holder', L ? 'People and places' : 'Osobe i mesta', names('person', 'place')],
    ['location', L ? 'Locations' : 'Lokacije', names('location')],
    ['department', L ? 'Departments' : 'Odeljenja', names('department')],
    ...(more.some(([, , k]) => k === 'parts') ? [['category', L ? 'Part categories' : 'Kategorije delova', [...new Set((data.parts || []).map(p => p.category).filter(Boolean))]]] : []),
    // vrste: posebna lista za svaki list koji ih ima vise
    ...sheets.filter(([, , cat]) => cat !== 'off' && manyKinds(cat)).map(([, , cat]) => ['kind', `${COLS.find(c => c[0] === 'kind')[1 + L]} (${SHEET[cat][L]})`, CATS.find(c => c[0] === cat)[1].map(k => ENUM.kind[k][L]), cat]),
    ...(sheets.length ? ['status', 'holderKind'] : []).map(f => [f, COLS.find(c => c[0] === f)[1 + L], Object.entries(ENUM[f]).filter(([v]) => !OFF.includes(v)).map(([, n]) => n[L])]),      // otpis se ne bira u fajlu
  ];
  if (lists) lists.columns = LISTS.map(([, header]) => ({ header, width: 28 }));
  if (lists) LISTS.forEach(([f, , vals, only], i) => {
    vals.forEach((v, n) => { lists.getCell(n + 2, i + 1).value = v; });
    const col = String.fromCharCode(65 + i);
    const strict = f in ENUM;   // osoba, lokacija i odeljenje mogu i novi; vrsta i status samo sa spiska
    const rule = {
      type: 'list', allowBlank: true, showErrorMessage: strict,
      formulae: [`'${lists.name}'!$${col}$2:$${col}$${Math.max(vals.length + (strict ? 1 : 200), 2)}`],
      errorTitle: L ? 'Value not in the list' : 'Vrednost nije sa spiska', error: L ? 'Choose a value from the list.' : 'Izaberi vrednost sa spiska.',
    };
    for (const [ws, cols, cat] of filled) {
      if (cat === 'off' && f in ENUM) continue;
      if (only && cat !== only) continue;
      const c = cols.findIndex(x => x[0] === f) + 1;
      if (c) for (let r = 2; r <= rowsIn.get(ws); r++) ws.getCell(r, c).dataValidation = rule;
    }
  });
  for (const [ws, cols] of sheets) {
    for (const f of ROW_DATES) if (cols.some(c => c[0] === f)) ws.getColumn(f).numFmt = 'dd.mm.yyyy';
    for (const f of AS_TEXT) if (cols.some(c => c[0] === f)) ws.getColumn(f).numFmt = '@';
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length - 1 } };
  }
  for (const s of [...sheets, ...more].map(x => x[0]).concat(lists || [])) {
    const h = s.getRow(1);
    h.height = 20;
    h.eachCell(c => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
      c.alignment = { vertical: 'middle' };
    });
  }
  return wb;
}
