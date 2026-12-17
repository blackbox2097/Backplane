// src/utils/inventoryXlsx.js -- INVENTORY_V1 (16.12.2026)
// Format Excel fajla za inventar: po jedan list za svaku kategoriju (INVENTORY_KINDS_V1), jedan uredjaj po redu;
// list "Spiskovi" puni padajuce liste. Stariji izvoz ima jedan list "Inventar" sa racunarima i dalje moze da se uveze.
// Kolona Oznaka (sakrivena) povezuje red sa uredjajem, pa izmenjen izvoz moze da se vrati.
// Pri citanju se zaglavlja prepoznaju na srpskom i engleskom; kolona koje nema = polje se ne menja.
// Cista funkcija nad ExcelJS workbook-om (bez React-a); citanje starog popisa je u inventoryLegacy.js.
import { isLegacy, parseLegacy } from './inventoryLegacy';
import { CATS, DATES, SPECS, SPEC_FIELDS, catOf } from './inventoryKinds';

const SHEET = { PC: ['Računari', 'Computers'], SR: ['Serveri', 'Servers'], MN: ['Monitori', 'Monitors'], PR: ['Štampači', 'Printers'], SC: ['Skeneri', 'Scanners'],
  MF: ['Multifunkcijski', 'Multifunction'], UP: ['UPS', 'UPS'], NS: ['NAS', 'NAS'] };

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
  ['enteredOn', 'Datum unosa', 'Entry date', 13],
  ['notes', 'Napomena', 'Notes', 36],
  ['uid', 'Oznaka (ne menjati)', 'Key (do not change)', 38],
];
const colsOf = (cat, kinds) => COLS.filter(([f]) => (SPEC_FIELDS.includes(f) ? SPECS[kinds[0]].includes(f) : f !== 'kind' || cat === 'PC'));
const ENUM = {
  kind: { LT: ['Laptop', 'Laptop'], DT: ['Desktop', 'Desktop'], SR: ['Server', 'Server'] },
  status: { assigned: ['Zadužen', 'Assigned'], free: ['Slobodan', 'Free'], service: ['Na servisu', 'In service'], retired: ['Otpisan', 'Retired'] },
  holderKind: { person: ['Osoba', 'Person'], place: ['Mesto', 'Place'] },
};
const li = (lang) => (lang === 'sr' ? 0 : 1);
// poredjenje bez kvacica, razmaka i velikih slova
const key = (s) => String(s ?? '').toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const HEAD = Object.fromEntries(COLS.flatMap(([f, sr, en]) => [[key(sr), f], [key(en), f]]));
const REV = Object.fromEntries(Object.entries(ENUM).map(([f, m]) => [f,
  Object.fromEntries(Object.entries(m).flatMap(([v, names]) => [...names.map(n => [key(n), v]), [key(v), v]]))]));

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
  if (byName) return byName === 'PC' ? null : byName;
  if (found.kind || ['cpu', 'ram', 'os'].some(f => found[f])) return null;
  return CATS.find(([c, kinds]) => !['PC', 'SR'].includes(c) && SPECS[kinds[0]].every(f => found[f]))?.[0] ?? null;
}

// codes = oznake vrsta u ID-u te firme (za red bez vrste) -> { format: 'standard' | 'legacy' | null, rows }
export function parseWorkbook(wb, codes = {}) {
  const byCode = Object.fromEntries(['LT', 'DT', 'SR'].map(k => [codes[k] || k, k]));
  const all = [];
  let format = null;
  for (const ws of wb.worksheets) {
    const found = {};
    const head = [];
    ws.getRow(1).eachCell((c, n) => { const h = cellText(c).trim(); head.push(h); const f = HEAD[key(h)]; if (f && !found[f]) found[f] = n; });
    if (isLegacy(head)) return { format: 'legacy', rows: parseLegacy(ws, head, cellText) };
    if (!found.assetId || (!found.model && !found.holder && !found.uid)) continue;
    format = 'standard';
    const fixed = sheetKind(ws, found);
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
      if (!out.kind) { const k = byCode[/^\d{6}([A-Z]+)-/i.exec(raw.assetId)?.[1].toUpperCase()]; if (k) out.kind = k; }
      for (const f of DATES) if (f in raw) out[f] = raw[f] ? parseDate(raw[f]) : null;
      all.push(out);
    });
  }
  return { format, rows: all };
}

// devices iz API-ja + spiskovi -> ExcelJS workbook; bez uredjaja = prazne tabele za popunjavanje
export function buildWorkbook(ExcelJS, devices, refs, lang) {
  const L = li(lang);
  const wb = new ExcelJS.Workbook();
  const sheets = CATS.map(([cat, kinds]) => [wb.addWorksheet(SHEET[cat][L], { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] }), colsOf(cat, kinds), cat]);
  const lists = wb.addWorksheet(L ? 'Lists' : 'Spiskovi', { views: [{ state: 'frozen', ySplit: 1 }] });
  for (const [ws, cols, cat] of sheets) {
    ws.columns = cols.map(([f, sr, en, width]) => ({ header: L ? en : sr, key: f, width, hidden: f === 'uid' }));
    for (const d of devices.filter(x => catOf(x.kind) === cat)) {
      ws.addRow({
        ...d, uid: d.id,
        ...Object.fromEntries(Object.keys(ENUM).map(f => [f, d[f] == null ? '' : ENUM[f][d[f]]?.[L]])),
        ...Object.fromEntries(DATES.map(f => [f, d[f] ? new Date(`${String(d[f]).slice(0, 10)}T00:00:00Z`) : null])),
      });
    }
  }
  const names = (...k) => refs.filter(r => k.includes(r.kind)).map(r => r.name);
  const rowsIn = new Map(sheets.map(([ws]) => [ws, ws.rowCount + 200]));
  const LISTS = [
    ['holder', L ? 'People and places' : 'Osobe i mesta', names('person', 'place')],
    ['location', L ? 'Locations' : 'Lokacije', names('location')],
    ['department', L ? 'Departments' : 'Odeljenja', names('department')],
    ...Object.keys(ENUM).map(f => [f, COLS.find(c => c[0] === f)[1 + L], Object.values(ENUM[f]).map(n => n[L])]),
  ];
  lists.columns = LISTS.map(([, header]) => ({ header, width: 28 }));
  LISTS.forEach(([f, , vals], i) => {
    vals.forEach((v, n) => { lists.getCell(n + 2, i + 1).value = v; });
    const col = String.fromCharCode(65 + i);
    const strict = f in ENUM;   // osoba, lokacija i odeljenje mogu i novi; vrsta i status samo sa spiska
    const rule = {
      type: 'list', allowBlank: true, showErrorMessage: strict,
      formulae: [`'${lists.name}'!$${col}$2:$${col}$${Math.max(vals.length + (strict ? 1 : 200), 2)}`],
      errorTitle: L ? 'Value not in the list' : 'Vrednost nije sa spiska', error: L ? 'Choose a value from the list.' : 'Izaberi vrednost sa spiska.',
    };
    for (const [ws, cols] of sheets) {
      const c = cols.findIndex(x => x[0] === f) + 1;
      if (c) for (let r = 2; r <= rowsIn.get(ws); r++) ws.getCell(r, c).dataValidation = rule;
    }
  });
  for (const [ws, cols] of sheets) {
    for (const f of DATES) if (cols.some(c => c[0] === f)) ws.getColumn(f).numFmt = 'dd.mm.yyyy';
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length - 1 } };
  }
  for (const s of [...sheets.map(x => x[0]), lists]) {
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
