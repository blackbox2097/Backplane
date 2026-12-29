// src/pages/infra/topology/layout.js -- TOPOLOGY_V1 (24.12.2026)
// Raspored mape mreze, odozgo nadole. Bez React-a: ulaz su cvorovi i veze jedne mape, izlaz polozaji i linije.
//
// Svaka veza krece sa svog porta na donjoj ivici gornjeg uredjaja i zavrsava na gornjoj ivici donjeg: oznaka porta stoji
// uz uredjaj kome pripada (i kad korisnik rucno obrne raspored). Vodoravni delovi idu u svojim trakama (najdalja veza najvisa), pa se linije istog uredjaja ne ukrstaju.
import { pickSides, routeAll, untangle } from './router';

export const W = 156, H = 104;
const GAP = 26, LANE = 9, PACK = 5, PAD = 14, ROW = 14;
const CORE = ['router', 'switch', 'shared', 'exit', 'internet'];

const num = s => String(s ?? '~').replace(/\d+/g, d => d.padStart(6, '0'));
export const chipW = t => (t ? Math.min(92, String(t).length * 6 + 16) : 10);

// ── stablo ────────────────────────────────────────────────────────────────────
// -> { all: { id: { node, up, link, port, own, kids } }, roots, loops }; port = na gornjem uredjaju, own = na samom uredjaju
export function buildTree(nodes, links, root) {
  const by = Object.fromEntries(nodes.map(n => [n.id, n])), near = {};
  nodes.forEach(n => { near[n.id] = []; });
  links.forEach(l => {
    if (!by[l.a] || !by[l.b]) return;
    near[l.a].push({ to: l.b, link: l, port: l.pa, own: l.pb });
    near[l.b].push({ to: l.a, link: l, port: l.pb, own: l.pa });
  });
  // pocetna tacka: izabrana, pa ruter sa najvise veza, pa svic, pa bilo sta sa najvise veza
  const rank = n => [n.id === root ? 1 : 0, n.kind === 'internet' ? 1 : 0, n.kind === 'router' && near[n.id].length > 1 && (!n.ext || n.listed) ? 1 : 0, /core|gateway/i.test(n.name) ? 1 : 0, near[n.id].length, n.kind === 'router' ? 1 : 0];
  const cmp = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return a.id < b.id ? -1 : 1; };
  const all = {}, roots = [], used = new Set();
  for (const r of nodes.filter(n => n.kind !== 'exit').sort(cmp)) {
    if (all[r.id]) continue;
    roots.push(r.id);
    all[r.id] = { node: r, up: null, kids: [] };
    const queue = [r.id];
    while (queue.length) {
      const id = queue.shift();
      if (by[id].kind === 'exit') continue;              // druga lokacija je kraj ove mape, i kad u nju ulazi vise linija
      const kids = near[id].filter(e => !all[e.to] && !e.link.n).sort((a, b) => (num(a.port) < num(b.port) ? -1 : num(a.port) > num(b.port) ? 1 : num(by[a.to].name) < num(by[b.to].name) ? -1 : 1));
      for (const e of kids) {
        if (all[e.to]) continue;
        all[e.to] = { node: by[e.to], up: id, link: e.link, port: e.port, own: e.own, kids: [] };
        all[id].kids.push(e.to); used.add(e.link); queue.push(e.to);
      }
    }
  }
  // loops: veze van stabla (rezervni link, jos jedan kabl, server na dva svica); extra = ko ih ima (TOPOLOGY_MULTI_V1)
  const loops = links.filter(l => by[l.a] && by[l.b] && !used.has(l)), extra = {};
  loops.forEach(l => { (extra[l.a] ||= []).push({ to: l.b, link: l, own: l.pa, port: l.pb }); (extra[l.b] ||= []).push({ to: l.a, link: l, own: l.pb, port: l.pa }); });
  return { all, roots, loops, extra };
}

export function below(tree, id) {
  const out = [], go = x => tree.all[x].kids.forEach(k => { out.push(k); go(k); });
  go(id);
  return out;
}

export function visible(tree, closed) {
  const out = [], go = id => { out.push(id); if (!closed.has(id)) tree.all[id].kids.forEach(go); };
  tree.roots.forEach(go);
  return out;
}

// PACK ili vise krajnjih uredjaja iza istog uredjaja ide u zajednicki okvir sa jednom linijom, osim onih sa vise veza: njihove moraju da se vide. Uredjaji iz korisnikove grupe imaju svoj: jedna
// linija ide do grupe kad ih je toliko, ili kad portovi nisu poznati (virtuelne masine), pa pojedinacne linije nista ne kazu (GROUP_LINE_V1).
// tree.split je izbor korisnika: "<okvir>" = pojedinacne linije, "+<okvir>" = jedna linija.
export function packable(tree, id) {
  const by = {};
  tree.all[id].kids.filter(k => !tree.all[k].kids.length && !tree.extra[k] && !CORE.includes(tree.all[k].node.kind) && !tree.all[k].node.ext)
    .forEach(k => { const g = tree.groupOf?.[k], p = g ? `pack:${id}:${g}` : `pack:${id}`; (by[p] ||= { id: p, up: id, group: g || null, leaf: [] }).leaf.push(k); });
  return Object.values(by).filter(p => p.leaf.length >= (p.group ? 2 : PACK)).map(p => {
    const g = tree.groupBox?.[p.group], auto = p.leaf.length >= PACK || p.leaf.every(k => !tree.all[k].port);
    // whole: okvir je cela grupa, pa linija ide do ivice grupe, a svoj okvir se ne crta
    return { ...p, whole: g?.size === p.leaf.length, top: g?.top, one: tree.split?.has(p.id) ? false : tree.split?.has(`+${p.id}`) || auto };
  });
}

export const GROUP_PAD = 24;
export const packBox = (p, pos, nw) => (p.whole ? boundsOf(p.leaf, pos, nw, GROUP_PAD, p.top) : boundsOf(p.leaf, pos, nw, PAD));

function split(tree, closed, id) {
  if (closed.has(id)) return { kids: [], packs: [] };
  const packs = packable(tree, id).filter(p => p.one), inside = new Set(packs.flatMap(p => p.leaf));
  return { kids: tree.all[id].kids.filter(k => !inside.has(k)), packs };
}

export const packsOf = (tree, closed) => visible(tree, closed).flatMap(id => split(tree, closed, id).packs);

const packLabel = (tree, leaf, count) => (leaf.every(k => tree.all[k].port) ? count(leaf.length) : null);

function slotsOf(tree, closed, id, count) {
  const { kids, packs } = split(tree, closed, id);
  const s = kids.map(k => ({ to: k, label: tree.all[k].port }));
  packs.forEach(p => s.push({ to: p.id, label: packLabel(tree, p.leaf, count), leaf: p.leaf, pack: p }));
  return s;
}

// sirina kartice: da stanu svi portovi na donjoj ivici, a uz njih i portovi veza van stabla (mogu da izadju i gore, uz port ka gornjem uredjaju)
export function widths(tree, closed, count) {
  const sum = list => list.reduce((a, s) => a + chipW(s) + 6, 0) + 20;
  return Object.fromEntries(visible(tree, closed).map(id => {
    const more = (tree.extra[id] || []).map(e => e.own);
    return [id, Math.max(W, sum([...slotsOf(tree, closed, id, count).map(s => s.label), ...more]), more.length ? sum([tree.all[id].own, ...more]) : 0)];
  }));
}

// ── automatski raspored ───────────────────────────────────────────────────────
export function autoLayout(tree, closed, count) {
  const nw = widths(tree, closed, count);
  let pos = lay(tree, closed, count, nw), had = nw;
  // uredjaji kojima nazivi veza traze vise sirine dobijaju je i u razmaku od suseda; polozaji ostaju za obicnu sirinu (vidi roomy)
  for (let i = 0; i < 3; i++) {
    const big = roomy(tree, closed, pos, nw, count, true).both;
    if (!Object.keys(big).some(id => big[id] > had[id] + 1)) break;
    had = Object.fromEntries(Object.keys(nw).map(id => [id, Math.max(had[id], big[id])]));
    const p = lay(tree, closed, count, had);
    pos = Object.fromEntries(Object.entries(p).map(([id, v]) => [id, { x: v.x + (had[id] - nw[id]) / 2, y: v.y }]));
  }
  return pos;
}
function lay(tree, closed, count, nw) {
  const pos = {}, w = {}, most = [], tall = [];
  const cols = n => (n <= 12 ? Math.min(n, 3) : n <= 24 ? 4 : 6), packW = n => cols(n) * W + (cols(n) - 1) * 10 + PAD * 2;
  const slots = id => slotsOf(tree, closed, id, count).map(s => ({ ...s, w: s.leaf ? packW(s.leaf.length) : w[s.to] }));
  const width = (id, d) => {
    split(tree, closed, id).kids.forEach(k => width(k, d + 1));
    const s = slots(id);
    most[d] = Math.max(most[d] || 0, s.length);
    if (s.some(x => !x.leaf && (tree.all[x.to].link.name || tree.all[x.to].link.bundle || (tree.extra[x.to] || []).some(e => e.to === id && e.link.name)))) tall[d] = 26;     // mesta za nazive veza
    w[id] = Math.max(nw[id], s.reduce((a, x) => a + x.w, 0) + GAP * (s.length - 1));
  };
  const put = (id, x, y, d) => {
    const s = slots(id), next = y + H + 56 + Math.min(most[d], 14) * LANE + (tall[d] || 0), mids = [];
    let c = x + Math.max(0, (w[id] - s.reduce((a, q) => a + q.w, 0) - GAP * (s.length - 1)) / 2);
    for (const q of s) {
      if (!q.leaf) mids.push(put(q.to, c, next, d + 1));
      else {
        const n = cols(q.leaf.length), rows = Math.ceil(q.leaf.length / n);
        q.leaf.forEach((k, i) => {
          const inRow = i >= (rows - 1) * n ? q.leaf.length - (rows - 1) * n : n;
          pos[k] = { x: c + PAD + ((n - inRow) * (W + 10)) / 2 + (i % n) * (W + 10), y: next + PAD + Math.floor(i / n) * (H + ROW) };
        });
        mids.push(c + q.w / 2);
      }
      c += q.w + GAP;
    }
    const mid = mids.length ? (mids[0] + mids[mids.length - 1]) / 2 : x + w[id] / 2;
    pos[id] = { x: mid - nw[id] / 2, y };
    return mid;
  };
  let x = 0;
  // delovi koji nisu povezani stoje jedan pored drugog; usamljeni uredjaji u mrezi, da mapa ne ode u sirinu
  const alone = tree.roots.filter(r => !tree.all[r].kids.length), rest = tree.roots.filter(r => tree.all[r].kids.length);
  for (const r of rest) { width(r, 0); put(r, x, 0, 0); x += w[r] + GAP * 3; }
  const per = Math.max(3, Math.ceil(Math.sqrt(alone.length * 1.6)));
  alone.forEach((r, i) => { pos[r] = { x: x + (i % per) * (W + 14), y: Math.floor(i / per) * (H + 18) }; });
  return pos;
}

// Sacuvan raspored: uredjaj koga u njemu nema (nov posle skeniranja) staje ispod svog gornjeg, na prvo slobodno mesto
export function mergeLayout(tree, closed, saved, count) {
  const pos = {}, nw = widths(tree, closed, count), auto = autoLayout(tree, closed, count), ids = visible(tree, closed);
  ids.forEach(id => { if (saved[id]) pos[id] = saved[id]; });
  const hit = p => Object.entries(pos).some(([id, q]) => p.x < q.x + (nw[id] || W) + 12 && q.x < p.x + W + 12 && p.y < q.y + H + 12 && q.y < p.y + H + 12);
  for (const id of ids) {
    if (pos[id]) continue;
    const up = tree.all[id].up, base = up && pos[up] ? { x: pos[up].x + (nw[up] - W) / 2, y: pos[up].y + H + 90 } : { ...auto[id] };
    let p = base;
    for (let i = 1; hit(p) && i < 400; i++) p = { x: base.x + Math.ceil((i % 20) / 2) * (i % 2 ? 1 : -1) * (W + GAP), y: base.y + Math.floor(i / 20) * (H + GAP) };
    pos[id] = p;
  }
  return pos;
}

export const boundsOf = (ids, pos, nw, pad, top = pad) => {
  const r = ids.filter(id => pos[id]).map(id => [pos[id].x, pos[id].y, pos[id].x + (nw[id] || W), pos[id].y + H]);
  if (!r.length) return null;
  const x = Math.min(...r.map(a => a[0])) - pad, y = Math.min(...r.map(a => a[1])) - top;
  return { x, y, width: Math.max(...r.map(a => a[2])) + pad - x, height: Math.max(...r.map(a => a[3])) + pad - y };
};

// ── linije ────────────────────────────────────────────────────────────────────
// Veza izlazi na onoj strani na kojoj je drugi uredjaj (EDGE_SIDE_V1): b = ispod, t = iznad, l i r = u istoj visini, levo ili desno.
const BACK = { b: 't', t: 'b', l: 'r', r: 'l' };
const SIDE_Y = [34, 74, 94, 14];                       // mesta oznaka na bocnoj ivici, mimo dugmeta za skupljanje
// -> [strana na me, strana na b]. Kartice koje su skoro jedna uz drugu povezuju se ispod obe.
// room = koliko mesta izmedju njih treba oznakama portova
function sideOf(me, b, room = 24) {
  const pick = b.y - me.y - me.height >= 34 ? 'b' : me.y - b.y - b.height >= 34 ? 't' : b.x - me.x - me.width >= room ? 'r' : me.x - b.x - b.width >= room ? 'l' : null;
  if (pick) return [pick, BACK[pick]];
  if (Math.abs(b.x + b.width / 2 - me.x - me.width / 2) > (b.width + me.width) / 2 - 20) return ['b', 'b'];
  return b.y + b.height / 2 < me.y + me.height / 2 ? ['t', 'b'] : ['b', 't'];
}

// Mesta oznaka i prosti putevi za izabrane strane. Oznake na istoj ivici stoje jedna do druge, redom kojim su uredjaji na drugom kraju.
function layWires(out, probe) {
  const edge = {}, lanes = {};
  const anchor = (b, s) => (flat(s) ? [s === 'l' ? b.x : b.x + b.width, b.y + Math.min(SIDE_Y[0], b.height / 2)] : [b.x + b.width / 2, s === 'b' ? b.y + b.height : b.y]);
  for (const w of out) {
    w.a = anchor(w.me, w.side); w.z = anchor(w.box, w.back); w.lane = 0;
    (edge[`${w.from}|${w.side}`] ||= []).push({ w, end: 'a', far: w.box, box: w.me, size: chipW(w.label) });
    if (!w.leaf) (edge[`${w.to}|${w.back}`] ||= []).push({ w, end: 'z', far: w.me, box: w.box, size: chipW(w.own) });
  }
  const bundles = [...new Set(out.map(w => w.link?.bundle).filter(Boolean))], order = w => (w.link?.bundle ? bundles.indexOf(w.link.bundle) : bundles.length);
  const seats = [];
  for (const [k, list] of Object.entries(edge)) {
    const side = flat(k.slice(-1)), mid = o => (side ? o.y + o.height / 2 : o.x + o.width / 2);
    // kablovi istog snopa koji sa boka skrecu ka donjoj ili gornjoj ivici drugog uredjaja: obrnut red, da se ne ukrste
    const s = k.slice(-1), turn = o => (side && !flat(o.end === 'a' ? o.w.back : o.w.side) && (s === 'l' ? o.far.y < o.box.y : o.far.y > o.box.y) ? -1 : 1);
    list.sort((p, q) => mid(p.far) - mid(q.far) || turn(p) * (order(p.w) - order(q.w) || (p.w.id < q.w.id ? -1 : 1)));
    list.side = side; seats.push(list);
  }
  seats.forEach(l => { l.mid = l[0].box.mid ?? l[0].box.x + l[0].box.width / 2; });
  spread(seats);
  if (probe) { for (const l of seats) { if (!l.side) l.want = [startOf(l) - 5, startOf(l) + spanOf(l) + 5]; probe.push(l); } return seats; }
  seats.forEach(fit);
  seats.forEach(seat);
  for (const w of out) {
    if (flat(w.side) || flat(w.back)) continue;
    if (w.side === w.back || Math.abs(w.z[0] - w.a[0]) >= 7) (lanes[`${w.from}|${w.side}|${w.z[0] < w.a[0]}`] ||= []).push(w);
  }
  for (const [k, list] of Object.entries(lanes)) {
    list.sort((p, q) => p.a[0] - q.a[0]);
    if (k.endsWith('false')) list.reverse();
    list.forEach((w, i) => { w.lane = i; });
  }
  out.forEach(reach);
  return seats;
}

const flat = s => s === 'l' || s === 'r';

// Mesta za nazive (NAME_ROOM_V1): kablovi se razmaknu koliko nazivi traze, a kartica se za to prosiri (roomy). Vazi za vise kablova izmedju ista dva
// uredjaja i za imenovan kabl izmedju uredjaja koji stoje jedan iznad drugog; ostali imaju vodoravan deo, pa naziv stoji na njemu.
// Krajnji kabl, ako je krajnji na obe kartice, siri naziv ka spolja. Razmaci unutar istog snopa su isti na oba kraja, pa kablovi ostaju pravi.
let measureName = t => t.length * 5.8;
export const setMeasure = f => { measureName = f; };
const over = (p, q) => Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x) > 40;
const spanOf = l => l.reduce((a, o) => a + o.size + 6 + (o.room || 0), -6);
const startOf = l => l.mid - spanOf(l) / 2 + (l.move || 0);
function spread(seats) {
  const where = new Map();                                      // veza -> njena dva mesta
  for (const list of seats) if (!list.side) list.forEach((o, i) => { if (!o.w.leaf) (where.get(o.w) || where.set(o.w, []).get(o.w)).push({ list, i, o }); });
  const pairs = {};
  for (const [w, both] of where) if (both.length === 2) (pairs[[w.from, w.to, w.side, w.back].join('|')] ||= []).push({ w, both });
  const snops = Object.values(pairs).filter(l => l.some(({ w }) => w.link?.name || w.link?.bundle)).map(l => {
    const lists = l[0].both.map(b => b.list), ways = lists.map((x, e) => l.map(v => v.both[e]).sort((p, q) => p.i - q.i));
    return { lists, ways, above: over(lists[0][0].box, lists[1][0].box), n: l.length };
  }).filter(v => v.n > 1 || v.above).sort((p, q) => q.n - p.n);
  for (const { lists, ways, above, n } of snops) {
    // koliko naziv trazi levo i desno od kabla
    const first = ways.every(x => x[0].i === 0), last = ways.every((x, e) => x[n - 1].i === lists[e].length - 1), [lead] = ways;
    const need = lead.map(({ o }, i) => {
      const w = o.w.link?.name ? tagSize(o.w.link.name, measureName).w : 0, out = (i === 0 && first) || (i === n - 1 && last);
      if (w && !out) o.w.mid = true;
      return out ? [0, 0] : [w / 2 + (w ? 8 : 0), w / 2 + (w ? 8 : 0)];
    });
    // naziv grupe izrasta iz kraja prstena
    const groups = [...new Set(lead.map(({ o }) => o.w.link?.bundle).filter(Boolean))];
    for (const g of groups) {
      const at = lead.map(({ o }, i) => (o.w.link?.bundle === g ? i : -1)).filter(i => i >= 0), a = at[0], z = at[at.length - 1], w = lead[a].o.w.link.bundleName ? tagSize(lead[a].o.w.link.bundleName, measureName).w + 8 : 0;
      need[a][0] = Math.max(need[a][0], 13); need[z][1] = Math.max(need[z][1], 13);
      if (w && !(z === n - 1 && last) && !(a === 0 && first)) need[z][1] += w;
    }
    const gap = (list, i) => list[i].size / 2 + 6 + (list[i].room || 0) + list[i + 1].size / 2;
    const widen = (list, i, want) => { const d = want - gap(list, i); if (d > 0) list[i].room = (list[i].room || 0) + d; };
    // kad kartice nisu jedna iznad druge, dovoljno je razmaknuti kraj na kome je manja guzva
    const ends = above ? [0, 1] : [lists[0].length <= lists[1].length ? 0 : 1];
    for (let i = 0; i < n - 1; i++) {
      const joined = e => ways[e][i + 1].i === ways[e][i].i + 1, want = Math.max(need[i][1] + need[i + 1][0], ...(above ? [0, 1].filter(joined).map(e => gap(lists[e], ways[e][i].i)) : []));
      ends.filter(joined).forEach(e => widen(lists[e], ways[e][i].i, want));
    }
    for (const e of ends) {
      const a = ways[e][0].i, z = ways[e][n - 1].i, list = lists[e];
      if (a > 0) widen(list, a - 1, need[0][0] + 4);
      if (z < list.length - 1) widen(list, z, need[n - 1][1] + 4);
    }
  }
  // kartice jedna iznad druge: snop na obe mora da bude na istom mestu, da kablovi budu pravi. Prvo se koristi slobodno mesto, a ostatak nosi kartica sa manje portova
  for (const { lists, ways, above } of snops) {
    if (!above) continue;
    const x = lists.map((l, e) => { let v = startOf(l); for (const o of l) { if (o === ways[e][0].o) return v + o.size / 2; v += o.size + 6 + (o.room || 0); } return v; });
    let d = x[0] - x[1];
    if (Math.abs(d) < 0.5) continue;
    const [few, many] = lists[0].length <= lists[1].length ? [0, 1] : [1, 0], sign = e => (e === 0 ? -1 : 1);
    const free = e => { const l = lists[e], b = l[0].box, a = startOf(l), dir = sign(e) * Math.sign(d); return Math.max(0, dir > 0 ? b.x + b.width - 5 - (a + spanOf(l)) : a - b.x - 5); };
    const push = (e, v) => { if (lists[e].fixed) return; lists[e].move = (lists[e].move || 0) + sign(e) * Math.sign(d) * v; d -= Math.sign(d) * v; };
    for (const [e, all] of [[few, false], [many, false], [few, true], [many, true]]) if (Math.abs(d) >= 0.5) push(e, all ? Math.abs(d) : Math.min(Math.abs(d), free(e)));
    lists.forEach(l => { l.fixed = true; });
  }
}
// Kartica nije mogla da se prosiri (sused je preblizu): portovi se vracaju na obicne razmake
function fit(list) {
  if (list.side) return;
  const b = list[0].box, inside = () => startOf(list) > b.x - 1 && startOf(list) + spanOf(list) < b.x + b.width + 1;
  if (inside()) return;
  const extra = b.width - 8 - spanOf(list);
  if (extra < 0) { const all = list.reduce((a, o) => a + (o.room || 0), 0), k = all ? Math.max(0, 1 + extra / all) : 0; list.forEach(o => { if (o.room) o.room *= k; }); }
  const half = Math.max(0, (b.width - spanOf(list)) / 2 - 4), c = b.x + b.width / 2 - list.mid;
  list.move = Math.max(c - half, Math.min(c + half, list.move || 0));
}
// Kad na ivici nema mesta za nazive, kabl ka uredjaju koji nije iznad ni ispod seli se na bok kartice, na stranu tog uredjaja (najvise cetiri po boku).
// Tek ako ni to nije dovoljno, kartica se siri.
function aside(seats, need, pos, nw, turn) {
  const used = {};
  seats.filter(l => l.side).forEach(l => { const [o] = l, k = o.end === 'a' ? o.w.side : o.w.back; used[`${o.box.id}|${k}`] = l.length; });
  for (const l of seats) {
    const b = l[0].box;
    if (l.side || !pos[b.id] || Math.max(...(need[b.id] || [0])) < 4 || !l.some(o => !o.w.leaf && over(o.far, b) && (o.w.link?.name || o.w.link?.bundle))) continue;     // sklanja se samo zbog imenovanih kablova pravo iznad ili ispod
    const go = l.filter(o => !o.w.leaf && !over(o.far, b)).map(o => [o, o.far.x + o.far.width / 2 < b.x + b.width / 2 ? 'l' : 'r']);
    for (const s of ['l', 'r']) {
      // samo ako je pored kartice slobodno
      const x = s === 'l' ? b.x - 44 : b.x + b.width;
      if (Object.keys(pos).some(id => id !== b.id && pos[id].x < x + 44 && pos[id].x + (nw[id] || W) > x && pos[id].y < b.y + H && pos[id].y + H > b.y)) continue;
      const mine = go.filter(([, d]) => d === s);
      if (!mine.length || mine.length + (used[`${b.id}|${s}`] || 0) > 4) continue;
      used[`${b.id}|${s}`] = (used[`${b.id}|${s}`] || 0) + mine.length;
      mine.forEach(([o]) => { (turn[o.w.id] ||= {})[o.end === 'a' ? 'side' : 'back'] = s; });
    }
  }
  return Object.keys(turn).length > 0;
}
// Kartice prosirene za nazive veza. Sacuvan polozaj se ne menja: prosirenje je samo u prikazu, levo i desno od onoga sto je sacuvano (zato mid ostaje sredina bez njega).
// -> { pos, nw, room, both }; both = sirina potrebna sa obe strane sredine, za automatski raspored
export function roomy(tree, closed, pos, nw, count, free) {
  const room = { mid: Object.fromEntries(Object.keys(pos).map(id => [id, pos[id].x + (nw[id] || W) / 2])), turn: {} }, both = {};
  let need;
  for (let round = 0; round < 2; round++) {
    const out = wireList(tree, closed, pos, nw, count, room), seats = [];
    if (!out.some(w => w.link?.name || w.link?.bundle)) return { pos, nw, room, both: nw };
    layWires(out, seats); need = {};
    for (const l of seats) if (l.want) { const [a, z] = l.want, id = l[0].box.id, n = (need[id] ||= [0, 0]), b = l[0].box; n[0] = Math.max(n[0], b.x - a); n[1] = Math.max(n[1], z - b.x - b.width); }
    if (round || !aside(seats, need, pos, nw, room.turn)) break;
  }
  const p = { ...pos }, w = { ...nw };
  for (const id of Object.keys(nw)) both[id] = nw[id] + 2 * Math.max(0, ...(need[id] || [0]));
  if (free) return { pos, nw, room, both };
  for (const [id, n] of Object.entries(need)) {
    if (!pos[id]) continue;                                     // zajednicki okvir
    let [left, right] = n.map(v => Math.max(0, v));
    for (const o of Object.keys(p)) {
      if (o === id || !(o in w) || p[o].y >= pos[id].y + H + 8 || p[o].y + H + 8 <= pos[id].y) continue;
      if (p[o].x + w[o] <= pos[id].x + 1) left = Math.min(left, Math.max(0, pos[id].x - p[o].x - w[o] - 12));
      else if (p[o].x >= pos[id].x + nw[id] - 1) right = Math.min(right, Math.max(0, p[o].x - pos[id].x - nw[id] - 12));
    }
    p[id] = { x: pos[id].x - left, y: pos[id].y }; w[id] = nw[id] + left + right;
  }
  return { pos: p, nw: w, room, both };
}

// Mesta oznaka na jednoj ivici, redom kojim su u spisku
function seat(list) {
  if (list.side) { const ys = SIDE_Y.slice(0, list.length).sort((a, b) => a - b); list.forEach((o, i) => { o.w[o.end][1] = o.box.y + ys[i % ys.length]; }); return; }
  let x = startOf(list);
  for (const o of list) { o.w[o.end][0] = x + o.size / 2; x += o.size + 6 + (o.room || 0); }
}

// Prosti putevi za trenutna mesta oznaka: tries redom kojim su pozeljni, more = ostale visine, kad se linije ukrstaju
function reach(w) {
  if (!flat(w.side) && !flat(w.back) && w.side !== w.back && Math.abs(w.z[0] - w.a[0]) < 7) w.a[0] = w.z[0];
  const [x1, y1] = w.a, [x2, y2] = w.z, dir = w.side === 't' ? -1 : 1, len = (y2 - y1) * dir;
  // kad nema mesta ni za jedan pravougaon put (kartice se preklapaju)
  const s = Math.max(50, Math.min(160, Math.abs(y2 - y1) / 2 + 40)) * dir, a = [x1, y1], z = [x2, y2];
  const steps = (from, to, path) => { const r = []; for (let v = from; v <= to && r.length < 24; v += LANE) r.push(path(v)); return r; };
  w.curve = `M${x1} ${y1}C${x1} ${y1 + s} ${x2} ${y2 - s} ${x2} ${y2}`; w.tries = []; w.more = [];
  if (flat(w.side) && w.back === BACK[w.side] && (w.side === 'r' ? x2 > x1 : x2 < x1)) {
    const at = m => [a, [m, y1], [m, y2], z], d = Math.sign(x2 - x1), gap = Math.abs(x2 - x1);
    w.tries = [at((x1 + x2) / 2), at(x1 + d * 16), at(x2 - d * 16)]; w.more = steps(16, gap - 16, v => at(x1 + d * v));
  } else if (flat(w.side) && w.side === w.back) {
    const far = w.side === 'r' ? Math.max(x1, x2) : Math.min(x1, x2), d = w.side === 'r' ? 1 : -1;
    w.tries = steps(26, 26 + 10 * LANE, v => [a, [far + d * v, y1], [far + d * v, y2], z]);
  } else if (flat(w.side) || flat(w.back)) return;
  else if (w.side === w.back) {
    const y = w.side === 'b' ? Math.max(y1, y2) : Math.min(y1, y2), at = v => [a, [x1, y + dir * v], [x2, y + dir * v], z];
    w.tries = [at(40 + w.lane * LANE)]; w.more = steps(22, 22 + 12 * LANE, at);
  } else if (len >= 34) {
    // vodoravni deo ide u svojoj traci; ako tu nesto smeta, prvo se probaju druge visine
    const at = v => [a, [x1, y1 + dir * v], [x2, y1 + dir * v], z];
    w.tries = [at(Math.min(28 + w.lane * LANE, len - 14)), at(len - 26 - w.lane * 5), at(len / 2)].filter((_, k) => !k || len > 80);
    w.more = steps(19, len - 19, at);
  } else if (len >= 10) w.tries = [[a, [x1, y1 + (dir * len) / 2], [x2, y1 + (dir * len) / 2], z]];
}

// Podaci za izgled linije; zajednicka linija ima ono sto vazi za sve njene veze, a isprekidana je samo ako je bar jedna pretpostavljena
export function linkOf(tree, v) {
  if (v.link) return v.link;
  const all = f => v.leaf.every(id => f(tree.all[id].link));
  return { speed: all(k => k.speed >= 1e10) ? 1e10 : all(k => k.speed >= 1e9) ? 1e9 : null, fiber: all(k => k.fiber), wifi: all(k => k.wifi), vpn: all(k => k.vpn), medium: all(k => k.medium === 'dac') ? 'dac' : null,
    warning: v.leaf.map(id => tree.all[id].link.warning).find(Boolean), proof: all(k => k.proof !== 'mac') ? 'lldp' : 'mac' };
}

const known = new Map();
// -> [{ id, from, to, label, own, link, leaf, path, a: [x, y], z: [x, y] }]; room = sta je izracunao roomy
function wireList(tree, closed, pos, nw, count, room) {
  const out = [], box = id => ({ id, x: pos[id].x, y: pos[id].y, width: nw[id] || W, height: H, mid: room?.mid[id] });
  for (const id of visible(tree, closed)) {
    const me = box(id);
    for (const q of slotsOf(tree, closed, id, count)) {
      const b = q.leaf ? { id: q.to, ...packBox(q.pack, pos, nw) } : box(q.to), [side, back] = sideOf(me, b);
      out.push({ id: `w:${q.to}`, from: id, to: q.to, leaf: q.leaf, label: q.label, own: q.leaf ? null : tree.all[q.to].own, link: q.leaf ? null : tree.all[q.to].link, me, box: b, side, back });
    }
  }
  // druga veza izmedju uredjaja koji su vec u stablu (petlja, rezervni link)
  tree.loops.filter(l => pos[l.a] && pos[l.b]).forEach((l, i) => {
    const [u, d, pu, pd] = pos[l.a].y <= pos[l.b].y ? [l.a, l.b, l.pa, l.pb] : [l.b, l.a, l.pb, l.pa], me = box(u), b = box(d), [side, back] = sideOf(me, b, Math.max(24, (chipW(pu) + chipW(pd)) / 2 + 8));
    out.push({ id: `l:${i}`, from: u, to: d, label: pu, own: pd, link: l, loop: true, me, box: b, side, back });
  });
  // kablovi preseljeni na bok kartice, da naprave mesta za nazive (roomy)
  if (room?.turn) out.forEach(v => { const x = room.turn[v.id]; if (x) { v.turned = true; if (x.side) v.side = x.side; if (x.back) v.back = x.back; } });
  return out;
}
export function wires(tree, closed, pos, nw, count, groups, quick, room) {
  const out = wireList(tree, closed, pos, nw, count, room), box = id => ({ id, x: pos[id].x, y: pos[id].y, width: nw[id] || W, height: H });
  // okvir je jedna prepreka, pa linije ne prolaze izmedju uredjaja u njemu; razvucen preko tudjih kartica ne moze to da bude
  const cards = visible(tree, closed).map(box), stops = [], inside = new Set();
  out.filter(w => w.leaf).forEach(w => {
    const b = w.box, mine = new Set(w.leaf);
    if (cards.some(c => !mine.has(c.id) && c.x < b.x + b.width && b.x < c.x + c.width && c.y < b.y + b.height && b.y < c.y + c.height)) return;
    stops.push(b); w.leaf.forEach(k => inside.add(k));
  });
  const boxes = [...cards.filter(c => !inside.has(c.id)), ...stops];
  // isti raspored daje iste linije: povratak na tab i redovno osvezavanje ne racunaju ih ponovo (WIRE_CACHE_V1)
  const r = v => Math.round(v * 10) / 10, rect = b => [b.id, r(b.x), r(b.y), r(b.width), r(b.height), r(room?.mid[b.id] || 0)].join();
  const key = quick ? null : JSON.stringify([out.map(w => [w.id, w.from, w.to, w.label, w.own, w.link?.name, w.link?.bundle, w.link?.bundleName, w.turned && w.side + w.back]), boxes.map(rect), out.map(w => w.leaf && rect(w.box)), groups.map(g => [rect(g), [...g.nodes]])]);
  const had = key && known.get(key);
  if (had) { out.forEach((w, i) => { [w.path, w.a, w.z, w.mid] = had[i]; }); return out; }
  let seats = layWires(out);
  if (pickSides(out, boxes, groups, SIDE_Y[0])) seats = layWires(out);
  routeAll(out, boxes, groups);
  untangle(out, boxes, groups, seats, seat, reach, quick);
  if (key) { known.set(key, out.map(w => [w.path, w.a, w.z, w.mid])); if (known.size > 40) known.delete(known.keys().next().value); }
  return out;
}

// Naziv grupe stoji na gornjoj ivici, na prvom mestu sleva kroz koje ne prolazi nijedna linija (GROUP_LABEL_V1).
// Kad takvog mesta nema, ostaje levo, a linija prolazi iza oznake.
export function labelX(box, width, lines) {
  const top = box.y - 14, bottom = box.y + 14, from = box.x + 18, to = Math.max(from, box.x + box.width - 18 - width), cross = [];
  for (const path of lines) {
    const n = path.match(/[MVHQC]|-?[\d.]+(?:e-?\d+)?/g);
    let c = '', x = 0, y = 0;
    for (let i = 0; i < n.length;) {
      if (/[A-Z]/.test(n[i])) { c = n[i]; i += 1; }
      const px = x, py = y;
      if (c === 'V') y = +n[i++];
      else if (c === 'H') x = +n[i++];
      else { i += { M: 0, Q: 2, C: 4 }[c]; x = +n[i++]; y = +n[i++]; }
      if (c !== 'M' && Math.min(py, y) < bottom && Math.max(py, y) > top) cross.push([Math.min(px, x) - 6, Math.max(px, x) + 6]);
    }
  }
  for (let x = from; x <= to; x += 8) if (!cross.some(([a, b]) => a < x + width && b > x)) return x;
  return from;
}

// ── nazivi veza (LINK_NAME_V1) ────────────────────────────────────────────────
// Naziv stoji uz liniju, sto blize sredini, tamo gde ne pokriva karticu, oznaku porta, drugi naziv ni tudju liniju. Najvise dva reda.
export const TAG = { size: 10, row: 12, pad: 8 };
const WIDE = 170;
function tagRows(text, max, measure) {
  const rows = [];
  for (const w of text.split(/\s+/)) {
    const i = rows.length - 1;
    if (i >= 0 && (measure(`${rows[i]} ${w}`) <= max || i === 1)) rows[i] += ` ${w}`; else rows.push(w);
  }
  return rows.map(r => { if (measure(r) <= max) return r; let v = r; while (v && measure(`${v}…`) > max) v = v.slice(0, -1); return `${v.trimEnd()}…`; });
}
export function tagSize(name, measure) {
  const rows = tagRows(name, WIDE - TAG.pad * 2, measure);
  return { rows, w: Math.max(...rows.map(measure)) + TAG.pad * 2, h: rows.length * TAG.row + 5 };
}
// Delovi puta: [x1, y1, x2, y2]; krivina je dovoljno tacna kao prava
function pieces(path) {
  const n = path.match(/[MVHQC]|-?[\d.]+(?:e-?\d+)?/g), out = [];
  let c = '', x = 0, y = 0;
  for (let i = 0; i < n.length;) {
    if (/[A-Z]/.test(n[i])) { c = n[i]; i += 1; }
    const px = x, py = y;
    if (c === 'V') y = +n[i++]; else if (c === 'H') x = +n[i++];
    else { i += { M: 0, Q: 2, C: 4 }[c]; x = +n[i++]; y = +n[i++]; }
    if (c !== 'M') out.push([px, py, x, y]);
  }
  return out;
}
// Jezicak koji izrasta iz linije (NAME_FLAG_V1): X, y je tacka na liniji, side na koju stranu ide, f koliko se siri uz samu liniju
function flag(upright, X, Y, side, w, h, f) {
  const c = 4, q = (a, b) => (upright ? `${+(X + side * a).toFixed(1)} ${+(Y + b).toFixed(1)}` : `${+(X + b).toFixed(1)} ${+(Y + side * a).toFixed(1)}`), line = (a, b, far) => (far === upright ? `H${+(upright ? X + side * a : X + b).toFixed(1)}` : `V${+(upright ? Y + b : Y + side * a).toFixed(1)}`);
  const deep = upright ? w : h, half = (upright ? h : w) / 2, g = Math.min(f, deep - c);                    // koliko odlazi od linije i pola duzine uz nju
  return `M${q(0, -half - f)}Q${q(0, -half)} ${q(g, -half)}${line(deep - c, -half, true)}Q${q(deep, -half)} ${q(deep, -half + c)}${line(deep, half - c, false)}Q${q(deep, half)} ${q(deep - c, half)}${line(g, half, true)}Q${q(0, half)} ${q(0, half + f)}`;
}
/** boxes: [{ x, y, width, height }] kartice. -> { id linije: { x, y, w, h, rows, shape } }; x, y je sredina teksta, over: natpis je na sredini, sa krilcima na obe strane linije (kad sa strane nema mesta, i za srednji od vise kablova) */
export function nameTags(lines, boxes, measure) {
  const mine = lines.filter(v => v.link?.name), out = {};
  if (!mine.length) return out;
  const segs = lines.map(v => [v.id, pieces(v.path)]);
  const solid = [...boxes.map(b => [b.x, b.y, b.x + b.width, b.y + b.height, 40]), ...lines.flatMap(v => [[v.label, v.a], [v.own, v.z]].filter(([t]) => t).map(([t, [x, y]]) => [x - chipW(t) / 2, y - 9, x + chipW(t) / 2, y + 9, 60]))];
  // vise prolaza: naziv koji je smesten ranije moze da se skloni i zbog kasnijeg. Preklopljeni nazivi su gori od svega ostalog
  for (let round = 0; round < 3; round++) for (const v of mine) {
    const { rows, w, h } = tagSize(v.link.name, measure), own = pieces(v.path), len = own.reduce((s, [a, b, c, d]) => s + Math.hypot(c - a, d - b), 0);
    const taken = Object.entries(out).filter(([id]) => id !== v.id).map(([, o]) => [o.x - o.w / 2 - 3, o.y - o.h / 2 - 3, o.x + o.w / 2 + 3, o.y + o.h / 2 + 3, 150]);
    const now = out[v.id];
    if (now && !taken.some(([p, q, r, s]) => p < now.x + now.w / 2 && r > now.x - now.w / 2 && q < now.y + now.h / 2 && s > now.y - now.h / 2)) continue;      // nikome ne smeta
    // samo ono sto je blizu ove linije
    const xs = own.flatMap(s => [s[0], s[2]]), ys = own.flatMap(s => [s[1], s[3]]), x0 = Math.min(...xs) - w - 9, x1 = Math.max(...xs) + w + 9, y0 = Math.min(...ys) - h - 9, y1 = Math.max(...ys) + h + 9;
    const stops = [...solid, ...taken].filter(([p, q, r, s]) => p < x1 && r > x0 && q < y1 && s > y0), list = segs.find(([id]) => id === v.id)[1];
    const near = segs.flatMap(([id, l]) => l.filter(s => Math.min(s[0], s[2]) < x1 && Math.max(s[0], s[2]) > x0 && Math.min(s[1], s[3]) < y1 && Math.max(s[1], s[3]) > y0).map(s => [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3]), id === v.id ? 12 : 60, s]));
    let at = 0, best = null;
    const rate = (seg, mid, x, y, along, price, more) => {          // along: [levo-desno, gore-dole] koliko jezicak zauzima jos uz liniju
      const L = x - w / 2 - along[0], R = x + w / 2 + along[0], T = y - h / 2 - along[1], B = y + h / 2 + along[1];
      let cost = Math.abs(mid - len / 2) / 12 + price;
      if (best && cost >= best.cost) return;
      for (const [p, q, r, s, much] of stops) { const ox = Math.min(R, r) - Math.max(L, p), oy = Math.min(B, s) - Math.max(T, q); if (ox > -3 && oy > -3) cost += much + (Math.max(0, ox) * Math.max(0, oy)) / 8; }
      if (best && cost >= best.cost) return;
      for (const [p, q, r, s, much, me] of near) if (me !== seg && p < R + 2 && r > L - 2 && q < B + 2 && s > T - 2) cost += much;
      if (!best || cost < best.cost) best = { cost, x, y, ...more };
    };
    for (const seg of list) {
      const [a, b, c, d] = seg, l = Math.hypot(c - a, d - b), upright = a === c, m = Math.max(1, Math.min(60, Math.ceil(l / 6)));
      for (let i = 0; i <= m; i++) {
        // od sredine ka krajevima: dobro mesto se nadje brzo, pa se losija odmah preskacu
        const k = m / 2 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) + (m % 2 ? 0.5 : 0), X = a + ((c - a) * k) / m, Y = b + ((d - b) * k) / m, s = (l * k) / m;
        if (k < 0 || k > m) continue;
        rate(seg, at + s, X, Y, [0, 0], 70, { shape: null, over: true });
        if (!upright && b !== d) continue;
        for (const f of [7, 4]) {
          const half = (upright ? h : w) / 2 + f;
          if (s < half || l - s < half) continue;
          rate(seg, at + s, X, Y, upright ? [0, f] : [f, 0], (f < 7 ? 2 : 0) + (v.mid ? 0 : 14), { over: true, shape: () => flag(upright, X, Y, 1, upright ? w / 2 : w, upright ? h : h / 2, f) + flag(upright, X, Y, -1, upright ? w / 2 : w, upright ? h : h / 2, f) });
          for (const side of upright ? [1, -1] : [-1, 1]) {
            const x = upright ? X + (side * w) / 2 : X, y = upright ? Y : Y + (side * h) / 2;
            rate(seg, at + s, x, y, upright ? [0, f] : [f, 0], (f < 7 ? 2 : 0) + (side === (upright ? 1 : -1) ? 0 : 1) + (v.mid ? 10 : 0), { shape: () => flag(upright, X, Y, side, w, h, f) });
          }
        }
      }
      at += l;
    }
    out[v.id] = { x: best.x, y: best.y, w, h, rows, over: !!best.over, shape: best.shape && best.shape() };
  }
  return out;
}

// ── grupe kablova (LINK_BUNDLE_V1) ────────────────────────────────────────────
// Prsten oko kablova koji rade zajedno (LAG), na delu gde idu uporedo, a naziv izrasta iz njegovog kraja.
// -> [{ id, name, lines: [id], path, box, tag }]
export function linkRings(lines, bundles, boxes, measure) {
  const done = {};
  for (let round = 0; round < 2; round++) for (const g of bundles || []) done[g.id] = ringOf(g, lines, [...boxes, ...ringBoxes(Object.values(done).filter(r => r && r.id !== g.id))], measure);       // drugi prolaz: i raniji se sklanja zbog kasnijeg
  return Object.values(done).filter(Boolean);
}
function ringOf(g, lines, boxes, measure) {
    const mine = lines.filter(v => v.link?.bundle === g.id);
    if (mine.length < 2) return null;
    const parts = mine.map(v => pieces(v.path)), named = mine.some(v => v.link.name), spots = [];
    const long1 = l => l.reduce((a, s) => (Math.hypot(s[2] - s[0], s[3] - s[1]) > Math.hypot(a[2] - a[0], a[3] - a[1]) ? s : a));
    for (const [pick, starts, ends] of [[l => l[0], true, parts[0].length === 1], [l => l[l.length - 1], parts[0].length === 1, true], [long1, false, false]]) {
      const set = parts.map(pick), up = set.every(s => s[0] === s[2]);
      if (!up && !set.every(s => s[1] === s[3])) continue;
      const [i, j] = up ? [0, 1] : [1, 0], at = set.map(s => s[i]), down = set[0][j] <= set[0][j + 2];
      let from = Math.max(...set.map(s => Math.min(s[j], s[j + 2]))), to = Math.min(...set.map(s => Math.max(s[j], s[j + 2])));
      if (starts) { if (down) from += 13; else to -= 13; }                 // uz karticu stoje oznake portova
      if (ends) { if (down) to -= 13; else from += 13; }
      const lo = Math.min(...at), hi = Math.max(...at), room = to - from;
      // sredina je najlepsa, a ako kablovi imaju i svoje nazive, prsten im ostavlja mesta na jednom kraju
      for (const mid of room > 16 ? [(from + to) / 2, from + 6, to - 6] : [(from + to) / 2]) spots.push({ up, c: (lo + hi) / 2, long: (hi - lo) / 2 + 9, mid, cost: Math.max(0, 24 - room) + (starts || ends ? 0 : 3) + (mid === (from + to) / 2 ? (named && room > 34 ? 4 : 0) : 2) });
    }
    if (!spots.length) return null;
    const flat = 5.5, k = 0.5523, size = g.name ? tagSize(g.name, measure) : null;
    const others = lines.filter(v => !mine.includes(v)).flatMap(v => pieces(v.path)).map(s => [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3]), 60]);
    const stops = [...others, ...boxes.map(b => [b.x, b.y, b.x + b.width, b.y + b.height, 120]), ...lines.flatMap(v => [[v.label, v.a], [v.own, v.z]].filter(([t]) => t).map(([t, [x, y]]) => [x - chipW(t) / 2, y - 9, x + chipW(t) / 2, y + 9, 60]))];
    const mineToo = [...stops, ...mine.flatMap(v => pieces(v.path)).map(s => [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3]), 60])];      // naziv ne sme ni preko svojih kablova
    const hits = (x, y, w, h, list = stops) => list.reduce((sum, [p, q, r, s, much]) => sum + (p < x + w / 2 + 2 && r > x - w / 2 - 2 && q < y + h / 2 + 2 && s > y - h / 2 - 2 ? much : 0), 0);
    let best = null;
    for (const o of spots) {
      const own = o.cost + hits(o.up ? o.c : o.mid, o.up ? o.mid : o.c, o.up ? 2 * o.long : 2 * flat, o.up ? 2 * flat : 2 * o.long);
      for (const side of size ? [1, -1] : [1]) {
        const X = o.up ? o.c + side * (o.long - 1) : o.mid, Y = o.up ? o.mid : o.c + side * (o.long - 1), x = size && o.up ? X + (side * size.w) / 2 : X, y = size && !o.up ? Y + (side * size.h) / 2 : Y;
        const cost = own + (side < 0 ? 1 : 0) + (size ? hits(x, y, size.w, size.h, mineToo) : 0);
        if (!best || cost < best.cost) best = { ...o, cost, side, X, Y, x, y };
      }
    }
    const { up, c, long, mid } = best;
    const p = (u, v) => (up ? `${+(c + u).toFixed(1)} ${+(mid + v).toFixed(1)}` : `${+(mid + v).toFixed(1)} ${+(c + u).toFixed(1)}`);
    const path = `M${p(-long, 0)}C${p(-long, -flat * k)} ${p(-long * k, -flat)} ${p(0, -flat)}C${p(long * k, -flat)} ${p(long, -flat * k)} ${p(long, 0)}C${p(long, flat * k)} ${p(long * k, flat)} ${p(0, flat)}C${p(-long * k, flat)} ${p(-long, flat * k)} ${p(-long, 0)}`;
    const box = up ? { x: c - long, y: mid - flat, width: 2 * long, height: 2 * flat } : { x: mid - flat, y: c - long, width: 2 * flat, height: 2 * long };
    let tag = null;
    if (size) {
      const { w, h, rows } = size;
      tag = { x: best.x, y: best.y, w, h, rows, over: false, shape: flag(up, best.X, best.Y, best.side, w, h, 0) + (up ? `V${+(best.Y - h / 2).toFixed(1)}` : `H${+(best.X - w / 2).toFixed(1)}`) };
    }
    return { id: g.id, name: g.name, lines: mine.map(v => v.id), path, box, tag };
}
const tagBox = t => ({ x: t.x - t.w / 2, y: t.y - t.h / 2, width: t.w, height: t.h });
export const ringBoxes = rings => rings.flatMap(r => [r.box, ...(r.tag ? [tagBox(r.tag)] : [])]);

// ── magnet ────────────────────────────────────────────────────────────────────
// Kutija koja se prevlaci lepi se za ivice i sredine ostalih, pa tek onda za mrezu. -> { dx, dy, v: [x], h: [y] } (v, h = pomocne linije)
export const GRID = 13;
export function snap(box, others, tol) {
  const best = { x: null, y: null };
  const tryOne = (k, mine, theirs) => { const d = theirs - mine; if (Math.abs(d) <= tol && (!best[k] || Math.abs(d) < Math.abs(best[k].d))) best[k] = { d, at: theirs }; };
  for (const o of others) {
    tryOne('x', box.x + box.width / 2, o.x + o.width / 2); tryOne('x', box.x, o.x); tryOne('x', box.x + box.width, o.x + o.width);
    tryOne('y', box.y, o.y); tryOne('y', box.y + box.height, o.y + o.height); tryOne('y', box.y + box.height / 2, o.y + o.height / 2);
  }
  const grid = v => Math.round(v / GRID) * GRID - v;
  return { dx: best.x ? best.x.d : grid(box.x), dy: best.y ? best.y.d : grid(box.y), v: best.x ? [best.x.at] : [], h: best.y ? [best.y.at] : [] };
}
