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
  const pos = {}, w = {}, most = [], nw = widths(tree, closed, count);
  const cols = n => (n <= 12 ? Math.min(n, 3) : n <= 24 ? 4 : 6), packW = n => cols(n) * W + (cols(n) - 1) * 10 + PAD * 2;
  const slots = id => slotsOf(tree, closed, id, count).map(s => ({ ...s, w: s.leaf ? packW(s.leaf.length) : w[s.to] }));
  const width = (id, d) => {
    split(tree, closed, id).kids.forEach(k => width(k, d + 1));
    const s = slots(id);
    most[d] = Math.max(most[d] || 0, s.length);
    w[id] = Math.max(nw[id], s.reduce((a, x) => a + x.w, 0) + GAP * (s.length - 1));
  };
  const put = (id, x, y, d) => {
    const s = slots(id), next = y + H + 56 + Math.min(most[d], 14) * LANE, mids = [];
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
function layWires(out) {
  const edge = {}, lanes = {};
  const anchor = (b, s) => (flat(s) ? [s === 'l' ? b.x : b.x + b.width, b.y + Math.min(SIDE_Y[0], b.height / 2)] : [b.x + b.width / 2, s === 'b' ? b.y + b.height : b.y]);
  for (const w of out) {
    w.a = anchor(w.me, w.side); w.z = anchor(w.box, w.back); w.lane = 0;
    (edge[`${w.from}|${w.side}`] ||= []).push({ w, end: 'a', far: w.box, box: w.me, size: chipW(w.label) });
    if (!w.leaf) (edge[`${w.to}|${w.back}`] ||= []).push({ w, end: 'z', far: w.me, box: w.box, size: chipW(w.own) });
  }
  const seats = [];
  for (const [k, list] of Object.entries(edge)) {
    const side = flat(k.slice(-1)), mid = o => (side ? o.y + o.height / 2 : o.x + o.width / 2);
    list.sort((p, q) => mid(p.far) - mid(q.far) || (p.w.id < q.w.id ? -1 : 1));
    list.side = side; seat(list); seats.push(list);
  }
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

// Mesta oznaka na jednoj ivici, redom kojim su u spisku
function seat(list) {
  if (list.side) { list.forEach((o, i) => { o.w[o.end][1] = o.box.y + SIDE_Y[i % 4]; }); return; }
  let x = list[0].box.x + list[0].box.width / 2 - (list.reduce((a, o) => a + o.size + 6, 0) - 6) / 2;
  for (const o of list) { o.w[o.end][0] = x + o.size / 2; x += o.size + 6; }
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
// -> [{ id, from, to, label, own, link, leaf, path, a: [x, y], z: [x, y] }]
export function wires(tree, closed, pos, nw, count, groups, quick) {
  const out = [], box = id => ({ id, x: pos[id].x, y: pos[id].y, width: nw[id] || W, height: H });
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
  // okvir je jedna prepreka, pa linije ne prolaze izmedju uredjaja u njemu; razvucen preko tudjih kartica ne moze to da bude
  const cards = visible(tree, closed).map(box), stops = [], inside = new Set();
  out.filter(w => w.leaf).forEach(w => {
    const b = w.box, mine = new Set(w.leaf);
    if (cards.some(c => !mine.has(c.id) && c.x < b.x + b.width && b.x < c.x + c.width && c.y < b.y + b.height && b.y < c.y + c.height)) return;
    stops.push(b); w.leaf.forEach(k => inside.add(k));
  });
  const boxes = [...cards.filter(c => !inside.has(c.id)), ...stops];
  // isti raspored daje iste linije: povratak na tab i redovno osvezavanje ne racunaju ih ponovo (WIRE_CACHE_V1)
  const r = v => Math.round(v * 10) / 10, rect = b => [b.id, r(b.x), r(b.y), r(b.width), r(b.height)].join();
  const key = quick ? null : JSON.stringify([out.map(w => [w.id, w.from, w.to, w.label, w.own]), boxes.map(rect), out.map(w => w.leaf && rect(w.box)), groups.map(g => [rect(g), [...g.nodes]])]);
  const had = key && known.get(key);
  if (had) { out.forEach((w, i) => { [w.path, w.a, w.z] = had[i]; }); return out; }
  let seats = layWires(out);
  if (pickSides(out, boxes, groups, SIDE_Y[0])) seats = layWires(out);
  routeAll(out, boxes, groups);
  untangle(out, boxes, groups, seats, seat, reach, quick);
  if (key) { known.set(key, out.map(w => [w.path, w.a, w.z])); if (known.size > 40) known.delete(known.keys().next().value); }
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
// Naziv stoji na liniji, sto blize sredini, tamo gde ne pokriva karticu, oznaku porta, drugi naziv ni tudju liniju. Najvise dva reda.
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
/** boxes: [{ x, y, width, height }] kartice i nazivi grupa. -> { id linije: { x, y, w, h, rows } }; x, y je sredina */
export function nameTags(lines, boxes, measure) {
  const mine = lines.filter(v => v.link?.name), out = {};
  if (!mine.length) return out;
  const segs = lines.map(v => [v.id, pieces(v.path)]);
  const solid = [...boxes.map(b => [b.x, b.y, b.x + b.width, b.y + b.height, 30]), ...lines.flatMap(v => [[v.label, v.a], [v.own, v.z]].filter(([t]) => t).map(([t, [x, y]]) => [x - chipW(t) / 2, y - 9, x + chipW(t) / 2, y + 9, 60]))];
  for (const v of mine) {
    const rows = tagRows(v.link.name, WIDE - TAG.pad * 2, measure), w = Math.max(...rows.map(measure)) + TAG.pad * 2, h = rows.length * TAG.row + 5, own = pieces(v.path), len = own.reduce((s, [a, b, c, d]) => s + Math.hypot(c - a, d - b), 0);
    let at = 0, best = null;
    for (const [a, b, c, d] of own) {
      const l = Math.hypot(c - a, d - b);
      for (let k = 0, m = Math.max(1, Math.ceil(l / 6)); k <= m; k++) {
        const x = a + ((c - a) * k) / m, y = b + ((d - b) * k) / m, L = x - w / 2, T = y - h / 2, R = x + w / 2, B = y + h / 2;
        let cost = Math.abs(at + (l * k) / m - len / 2) / 12;
        for (const [p, q, r, s, price] of solid) { const ox = Math.min(R, r) - Math.max(L, p), oy = Math.min(B, s) - Math.max(T, q); if (ox > -3 && oy > -3) cost += price + (Math.max(0, ox) * Math.max(0, oy)) / 8; }
        for (const [id, list] of segs) if (id !== v.id) for (const [p, q, r, s] of list) if (Math.min(p, r) < R + 2 && Math.max(p, r) > L - 2 && Math.min(q, s) < B + 2 && Math.max(q, s) > T - 2) cost += 22;
        // da ne sakrije ugao na kome linija skrece
        for (const s of own) if (s[0] !== s[2] && s[1] !== s[3] && Math.min(s[0], s[2]) < R && Math.max(s[0], s[2]) > L && Math.min(s[1], s[3]) < B && Math.max(s[1], s[3]) > T) cost += 14;
        if (!best || cost < best.cost) best = { cost, x, y };
      }
      at += l;
    }
    out[v.id] = { x: best.x, y: best.y, w, h, rows };
    solid.push([best.x - w / 2, best.y - h / 2, best.x + w / 2, best.y + h / 2, 60]);
  }
  return out;
}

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
