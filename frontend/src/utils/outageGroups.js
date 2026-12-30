// src/utils/outageGroups.js -- OUTAGE_GROUPS_V1 (30.12.2026)
// Prekidi sa iste lokacije koji su se desili zajedno su jedan red na stranici Prekidi. Ista pravila kao u izvestaju (group() i join() u services/reports.py),
// samo sto se ovde nikad ne spajaju razlicite lokacije.
const NEAR = 5 * 60000;        // poceci u ovom razmaku
const AGAIN = 10 * 60000;      // isti uredjaj ponovo ubrzo posle povratka; ili: vratili se zajedno
const place = r => (r.location || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Ukupno vreme kad bar jedan nije radio (preklapanja se ne sabiraju). */
export function union(rows, now) {
  let sum = 0, till = -Infinity;
  for (const [a, b] of rows.map(r => [+new Date(r.startedAt), r.endedAt ? +new Date(r.endedAt) : now]).sort((x, y) => x[0] - y[0])) {
    if (b > till) { sum += b - Math.max(a, till); till = b; }
  }
  return sum;
}

export function groupOutages(rows, now = Date.now()) {
  const byPlace = new Map();
  const sorted = rows.map(r => ({ r, a: +new Date(r.startedAt), b: r.endedAt ? +new Date(r.endedAt) : now })).sort((x, y) => x.a - y.a || x.r.id - y.r.id);
  for (const x of sorted) {
    const key = place(x.r);
    if (!byPlace.has(key)) byPlace.set(key, []);
    const list = byPlace.get(key);
    let g = null;
    for (let i = list.length - 1; i >= 0 && !g; i--) {
      const back = list[i].ends.get(x.r.resourceId);
      if (x.a - list[i].last <= NEAR || (back !== undefined && x.a - back <= AGAIN)) g = list[i];
    }
    if (!g) { g = { rows: [], ends: new Map(), end: 0, open: false }; list.push(g); }
    g.rows.push(x.r); g.last = x.a; g.end = Math.max(g.end, x.b); g.ends.set(x.r.resourceId, x.b); g.open = g.open || !x.r.endedAt;
  }
  const out = [];
  for (const [key, list] of byPlace) {
    const done = [];
    for (const g of list) {
      // nisu pali zajedno, ali su se preklapali i vratili zajedno. Bez lokacije se ne zna da li su na istom mestu
      const a = +new Date(g.rows[0].startedAt);
      const old = key && !g.open && done.find(x => !x.open && a < x.end && Math.abs(x.end - g.end) <= AGAIN);
      if (old) { old.rows.push(...g.rows); old.end = Math.max(old.end, g.end); } else done.push(g);
    }
    out.push(...done);
  }
  return out.map(g => {
    const list = g.rows.sort((x, y) => new Date(x.startedAt) - new Date(y.startedAt) || x.id - y.id);
    return { id: `g${Math.min(...list.map(r => r.id))}`, rows: list, names: [...new Set(list.map(r => r.name))], devices: new Set(list.map(r => r.resourceId)).size,
      location: list[0].location || null, startedAt: list[0].startedAt, endedAt: g.open ? null : new Date(g.end).toISOString(), lasted: union(list, now) };
  });
}
