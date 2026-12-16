// src/utils/inventoryLegacy.js -- INVENTORY_V1: citanje starog popisa (kolone "Ime Prezime / Lokacija", "ID Računara"…)
// Tu jedna kolona nosi vise podataka (ime + "slobodan", lokacija + odeljenje, model + komentar), pa se
// razdvajaju po pravilima ispod; sve sto je pogodjeno a nije sigurno dobija upozorenje za pregled uvoza.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export const isLegacy = (head) => {
  const h = head.map(x => norm(x).toLowerCase());
  return h.some(x => x.startsWith('ime prezime')) && h.some(x => /^id ra[cč]unara/.test(x));
};

const PLACE = /(^|\s)(vag[ae]r?|portir|laboratorija|magacin|fabrika|server|automatska|beton ?baza|poslovni asistent|pult|komercijala|bb\d+)(\s|$|\d)|\bsala\b/i;
const MAKERS = ['Dell', 'Lenovo', 'HP', 'Asus', 'Acer', 'Toshiba', 'Fujitsu', 'IBM', 'Gigabyte', 'Apple'];
const SERIES = [[/^(vostro|optiplex|latitude|inspiron)\b/i, 'Dell'], [/^(thinkpad|thinkbook|ideapad)\b/i, 'Lenovo'], [/^(probook|elitebook)\b/i, 'HP']];

function splitHolder(text) {
  let s = norm(text);
  const out = { holder: null, former: null, free: false, notes: [], unsure: false };
  if (/\?/.test(s)) { out.unsure = true; s = norm(s.replace(/\?/g, ' ')); }
  if (/slobodan/i.test(s)) {
    out.free = true;
    s = norm(s.replace(/[\s,/-]*slobodan\b/i, ' '));
    const extra = /^\/\s*(.+)$/.exec(s);   // "slobodan/ebanking"
    if (extra) { out.notes.push(extra[1]); s = ''; }
  }
  const dash = /^(.*?)\s+-\s*(.*)$/.exec(s);   // "Ime - komentar"
  if (dash) { s = norm(dash[1]); if (dash[2]) out.notes.push(dash[2]); }
  if (s === '/' || s === '-') { s = ''; if (!out.free) out.unsure = true; }
  for (const [re, note] of [[/\s+(lt|laptop|desktop)$/i, null], [/\s+(kod kuće|rezervni|stari)$/i, 1]]) {
    const m = PLACE.test(s) ? null : re.exec(s);
    if (m) { s = s.slice(0, m.index); if (note) out.notes.push(m[1]); }
  }
  out[out.free ? 'former' : 'holder'] = s || null;
  out.kind = s && PLACE.test(s) ? 'place' : 'person';
  return out;
}

function splitModel(text) {
  const s = norm(text);
  if (!s) return {};
  if (/nalepnic/i.test(s)) return { notes: s };
  if (/^sklapan/i.test(s)) return { model: 'Sklapana konfiguracija' };
  const maker = MAKERS.find(m => new RegExp(`^${m}\\b`, 'i').test(s));
  if (maker) return { manufacturer: maker, model: norm(s.slice(maker.length)) || null };
  return { manufacturer: SERIES.find(([re]) => re.test(s))?.[1] ?? null, model: s };
}

const os = (s) => norm(s).replace(/^Win(Svr)?\s*(\d+)\s*/i, (_, sv, n) => `Win${sv ? 'Svr ' : ''}${n} `).replace(/\bpro\b/i, 'Pro').trim() || null;

function assetDate(id) {
  const m = /^(\d\d)(\d\d)(\d\d)(LT|DT|SR)-\d{3,}$/i.exec(id || '');
  if (!m) return null;
  const iso = `20${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().startsWith(iso) ? iso : null;
}

export function parseLegacy(ws, head, cellText) {
  const col = {};
  ws.getRow(1).eachCell((c, n) => { col[norm(cellText(c)).toLowerCase()] = n; });
  const at = (r, ...names) => { const k = Object.keys(col).find(h => names.some(n => h.startsWith(n))); return k ? norm(cellText(r.getCell(col[k]))) : ''; };
  const src = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const x = {
      n, who: at(r, 'ime prezime'), loc: at(r, 'lokacija'), id: at(r, 'id ra'), cpu: at(r, 'cpu'), ram: at(r, 'mem'),
      disk: at(r, 'disk'), os: at(r, 'os'), note: at(r, 'napomena'),
      red: r.getCell(1).fill?.fgColor?.argb === 'FFFF0000',
    };
    if (x.who || x.id || x.cpu || x.note) src.push(x);
  });
  // "Centrala Finansije" = lokacija Centrala + odeljenje Finansije, ako "Centrala" negde stoji i samostalno
  const bare = (s) => norm(s.replace(/\?/g, ' ')).replace(/^\/$/, '');
  const bases = [...new Set(src.map(x => bare(x.loc)).filter(Boolean))].sort((a, b) => a.length - b.length);

  return src.map(x => {
    const warnings = [];
    const w = splitHolder(x.who);
    const m = splitModel(x.note);
    const notes = [...w.notes, m.notes].filter(Boolean);
    if (w.unsure) warnings.push('unsureHolder');
    const loc = bare(x.loc);
    if (!loc) warnings.push('noLocation');
    else if (/\?|\//.test(x.loc)) warnings.push('unsureLocation');
    const base = bases.find(b => loc.toLowerCase().startsWith(`${b.toLowerCase()} `));
    const enteredOn = assetDate(x.id);
    const idKind = /^\d{6}(LT|DT|SR)-/i.exec(x.id)?.[1].toUpperCase();
    const guess = /server/i.test(x.who) ? 'SR' : /laptop|\bLT$/i.test(`${x.note} ${x.who}`) ? 'LT' : 'DT';
    if (!idKind) warnings.push('guessedKind');
    const status = x.red ? 'retired' : w.holder ? 'assigned' : 'free';
    return {
      row: x.n, warnings, status, assetId: x.id || null, kind: idKind || guess,
      holder: status === 'assigned' ? w.holder : null, holderKind: w.kind,
      former: status === 'assigned' ? null : (w.former || w.holder), formerKind: w.kind,
      location: base || loc || null, department: base ? norm(loc.slice(base.length)) : null,
      manufacturer: m.manufacturer ?? null, model: m.model ?? null,
      cpu: x.cpu.replace(/\s+CPU$/i, '') || null, ram: x.ram || null, disk: x.disk.replace(/(\d)Gb\b/g, '$1GB') || null, os: os(x.os),
      enteredOn, notes: notes.join('; ') || null,
    };
  });
}
