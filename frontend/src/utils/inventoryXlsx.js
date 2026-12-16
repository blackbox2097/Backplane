// src/utils/inventoryXlsx.js -- INVENTORY_V1 (16.12.2026)
// Format Excel fajla za inventar. List "Inventar": jedan uredjaj po redu, kolone iz COLS; list "Spiskovi"
// puni padajuce liste. Kolona Oznaka (sakrivena) povezuje red sa uredjajem, pa izmenjen izvoz moze da se vrati.
// Pri citanju se zaglavlja prepoznaju na srpskom i engleskom; kolona koje nema = polje se ne menja.
// Cista funkcija nad ExcelJS workbook-om (bez React-a); citanje starog popisa je u inventoryLegacy.js.
import { isLegacy, parseLegacy } from './inventoryLegacy';

export const STATUSES = ['assigned', 'free', 'service', 'retired'];
export const KINDS = ['LT', 'DT', 'SR'];

// [polje, sr, en, sirina]
export const COLS = [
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
  ['enteredOn', 'Datum unosa', 'Entry date', 13],
  ['notes', 'Napomena', 'Notes', 36],
  ['uid', 'Oznaka (ne menjati)', 'Key (do not change)', 38],
];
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

// -> { format: 'standard' | 'legacy' | null, rows }
export function parseWorkbook(wb) {
  for (const ws of wb.worksheets) {
    const found = {};
    const head = [];
    ws.getRow(1).eachCell((c, n) => { const h = cellText(c).trim(); head.push(h); const f = HEAD[key(h)]; if (f && !found[f]) found[f] = n; });
    if (isLegacy(head)) return { format: 'legacy', rows: parseLegacy(ws, head, cellText) };
    if (!found.assetId || (!found.model && !found.holder && !found.uid)) continue;
    const rows = [];
    ws.eachRow((r, n) => {
      if (n === 1) return;
      const raw = Object.fromEntries(Object.entries(found).map(([f, c]) => [f, cellText(r.getCell(c)).trim()]));
      if (!Object.entries(raw).some(([f, v]) => v && f !== 'uid')) return;
      const out = { row: n, ...raw };
      for (const f of ['kind', 'status', 'holderKind']) {
        if (!(f in raw)) continue;
        if (raw[f]) out[f] = REV[f][key(raw[f])] ?? raw[f];
        else delete out[f];
      }
      if (!out.kind) { const m = /^\d{6}(LT|DT|SR)-/i.exec(raw.assetId); if (m) out.kind = m[1].toUpperCase(); }
      if ('enteredOn' in raw) out.enteredOn = raw.enteredOn ? parseDate(raw.enteredOn) : null;
      rows.push(out);
    });
    return { format: 'standard', rows };
  }
  return { format: null, rows: [] };
}

// devices iz API-ja + spiskovi -> ExcelJS workbook; bez uredjaja = prazna tabela za popunjavanje
export function buildWorkbook(ExcelJS, devices, refs, lang) {
  const L = li(lang);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(L ? 'Inventory' : 'Inventar', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const lists = wb.addWorksheet(L ? 'Lists' : 'Spiskovi', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map(([f, sr, en, width]) => ({ header: L ? en : sr, key: f, width, hidden: f === 'uid' }));
  for (const d of devices) {
    ws.addRow({
      ...d, uid: d.id,
      ...Object.fromEntries(Object.keys(ENUM).map(f => [f, d[f] == null ? '' : ENUM[f][d[f]][L]])),
      enteredOn: d.enteredOn ? new Date(`${String(d.enteredOn).slice(0, 10)}T00:00:00Z`) : null,
    });
  }
  const names = (...k) => refs.filter(r => k.includes(r.kind)).map(r => r.name);
  const LISTS = [
    ['holder', L ? 'People and places' : 'Osobe i mesta', names('person', 'place')],
    ['location', L ? 'Locations' : 'Lokacije', names('location')],
    ['department', L ? 'Departments' : 'Odeljenja', names('department')],
    ...Object.keys(ENUM).map(f => [f, COLS.find(c => c[0] === f)[1 + L], Object.values(ENUM[f]).map(n => n[L])]),
  ];
  lists.columns = LISTS.map(([, header]) => ({ header, width: 28 }));
  const last = Math.max(ws.rowCount + 200, 500);
  LISTS.forEach(([f, , vals], i) => {
    vals.forEach((v, n) => { lists.getCell(n + 2, i + 1).value = v; });
    const col = String.fromCharCode(65 + i);
    const strict = f in ENUM;   // osoba, lokacija i odeljenje mogu i novi; vrsta i status samo sa spiska
    const rule = {
      type: 'list', allowBlank: true, showErrorMessage: strict,
      formulae: [`'${lists.name}'!$${col}$2:$${col}$${Math.max(vals.length + (strict ? 1 : 200), 2)}`],
      errorTitle: L ? 'Value not in the list' : 'Vrednost nije sa spiska', error: L ? 'Choose a value from the list.' : 'Izaberi vrednost sa spiska.',
    };
    const c = ws.getColumn(f).number;
    for (let r = 2; r <= last; r++) ws.getCell(r, c).dataValidation = rule;
  });
  ws.getColumn('enteredOn').numFmt = 'dd.mm.yyyy';
  for (const s of [ws, lists]) {
    const h = s.getRow(1);
    h.height = 20;
    h.eachCell(c => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
      c.alignment = { vertical: 'middle' };
    });
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS.length - 1 } };
  return wb;
}
