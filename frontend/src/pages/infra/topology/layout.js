// src/pages/infra/topology/layout.js -- TOPOLOGY_V1 (24.12.2026)
// Raspored mape mreze, odozgo nadole. Bez React-a: ulaz su cvorovi i veze jedne mape, izlaz polozaji i linije.
//
// Svaka veza krece sa svog porta na donjoj ivici gornjeg uredjaja i zavrsava na gornjoj ivici donjeg: oznaka porta stoji
// uz uredjaj kome pripada (i kad korisnik rucno obrne raspored). Vodoravni delovi idu u svojim trakama (najdalja veza najvisa), pa se linije istog uredjaja ne ukrstaju.
export const W = 156, H = 104;
const GAP = 26, LANE = 9, PACK = 5, PAD = 14, ROW = 14;
export const PACK_PAD = PAD;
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
  const rank = n => [n.id === root ? 1 : 0, n.kind === 'internet' ? 1 : 0, n.kind === 'router' && near[n.id].length > 1 && !n.ext ? 1 : 0, /core|gateway/i.test(n.name) ? 1 : 0, near[n.id].length, n.kind === 'router' ? 1 : 0];
  const cmp = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return a.id < b.id ? -1 : 1; };
  const all = {}, roots = [], used = new Set();
  for (const r of nodes.filter(n => n.kind !== 'exit').sort(cmp)) {
    if (all[r.id]) continue;
    roots.push(r.id);
    all[r.id] = { node: r, up: null, kids: [] };
    const queue = [r.id];
    while (queue.length) {
      const id = queue.shift();
      const kids = near[id].filter(e => !all[e.to]).sort((a, b) => (num(a.port) < num(b.port) ? -1 : num(a.port) > num(b.port) ? 1 : num(by[a.to].name) < num(by[b.to].name) ? -1 : 1));
      for (const e of kids) {
        if (all[e.to]) continue;
        all[e.to] = { node: by[e.to], up: id, link: e.link, port: e.port, own: e.own, kids: [] };
        all[id].kids.push(e.to); used.add(e.link); queue.push(e.to);
      }
    }
  }
  return { all, roots, loops: links.filter(l => by[l.a] && by[l.b] && !used.has(l)) };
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

// PACK ili vise krajnjih uredjaja iza istog uredjaja ide u zajednicki okvir sa jednom linijom. Uredjaji iz korisnikove grupe nisu u opstem
// okviru: imaju svoj (grupa mu je tada oblak), a okvir iz tree.split je korisnik razdvojio (PACK_SPLIT_V1).
export function packable(tree, id) {
  const by = {};
  tree.all[id].kids.filter(k => !tree.all[k].kids.length && !CORE.includes(tree.all[k].node.kind) && !tree.all[k].node.ext)
    .forEach(k => { const g = tree.groupOf?.[k], p = g ? `pack:${id}:${g}` : `pack:${id}`; (by[p] ||= { id: p, up: id, group: g || null, leaf: [] }).leaf.push(k); });
  return Object.values(by).filter(p => p.leaf.length >= PACK);
}

function split(tree, closed, id) {
  if (closed.has(id)) return { kids: [], packs: [] };
  const packs = packable(tree, id).filter(p => !tree.split?.has(p.id)), inside = new Set(packs.flatMap(p => p.leaf));
  return { kids: tree.all[id].kids.filter(k => !inside.has(k)), packs };
}

export const packsOf = (tree, closed) => visible(tree, closed).flatMap(id => split(tree, closed, id).packs);

const packLabel = (tree, leaf, count) => (leaf.every(k => tree.all[k].port) ? count(leaf.length) : null);

function slotsOf(tree, closed, id, count) {
  const { kids, packs } = split(tree, closed, id);
  const s = kids.map(k => ({ to: k, label: tree.all[k].port }));
  packs.forEach(p => s.push({ to: p.id, label: packLabel(tree, p.leaf, count), leaf: p.leaf }));
  return s;
}

// sirina kartice: da stanu svi portovi na donjoj ivici
export function widths(tree, closed, count) {
  return Object.fromEntries(visible(tree, closed).map(id => [id, Math.max(W, slotsOf(tree, closed, id, count).reduce((a, s) => a + chipW(s.label) + 6, 0) + 20)]));
}

// ── automatski raspored ───────────────────────────────────────────────────────
export function autoLayout(tree, closed, count) {
  const pos = {}, w = {}, most = [], nw = widths(tree, closed, count);
  const cols = n => (n <= 12 ? 3 : n <= 24 ? 4 : 6), packW = n => cols(n) * W + (cols(n) - 1) * 10 + PAD * 2;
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
function sideOf(me, b) {
  if (b.y - me.y - me.height >= 34) return 'b';
  if (me.y - b.y - b.height >= 34) return 't';
  if (b.x - me.x - me.width >= 24) return 'r';
  if (me.x - b.x - b.width >= 24) return 'l';
  return b.y + b.height / 2 < me.y + me.height / 2 ? 't' : 'b';
}

// -> [{ id, from, to, label, own, link, leaf, path, a: [x, y], z: [x, y] }]
export function wires(tree, closed, pos, nw, count) {
  const out = [], edge = {};
  const anchor = (b, side) => (side === 'b' ? [b.x + b.width / 2, b.y + b.height] : side === 't' ? [b.x + b.width / 2, b.y] : [side === 'l' ? b.x : b.x + b.width, b.y + Math.min(SIDE_Y[0], b.height / 2)]);
  for (const id of visible(tree, closed)) {
    const me = { x: pos[id].x, y: pos[id].y, width: nw[id] || W, height: H };
    for (const q of slotsOf(tree, closed, id, count)) {
      const b = q.leaf ? boundsOf(q.leaf, pos, nw, PAD) : { x: pos[q.to].x, y: pos[q.to].y, width: nw[q.to] || W, height: H };
      const side = sideOf(me, b), own = q.leaf ? null : tree.all[q.to].own;
      const w = { id: `w:${q.to}`, from: id, to: q.to, leaf: q.leaf, label: q.label, own, link: q.leaf ? null : tree.all[q.to].link, side, a: anchor(me, side), z: anchor(b, BACK[side]) };
      (edge[`${id}|${side}`] ||= []).push({ w, end: 'a', far: b, box: me, size: chipW(q.label) });
      if (!q.leaf) (edge[`${q.to}|${BACK[side]}`] ||= []).push({ w, end: 'z', far: me, box: b, size: chipW(own) });
      out.push(w);
    }
  }
  // oznake na istoj ivici stoje jedna do druge, redom kojim su uredjaji na drugom kraju
  for (const [k, list] of Object.entries(edge)) {
    const flat = 'lr'.includes(k.slice(-1)), mid = o => (flat ? o.y + o.height / 2 : o.x + o.width / 2);
    list.sort((p, q) => mid(p.far) - mid(q.far) || (p.w.id < q.w.id ? -1 : 1));
    if (flat) { list.forEach((o, i) => { o.w[o.end][1] = o.box.y + SIDE_Y[i % 4]; }); continue; }
    let x = mid(list[0].box) - (list.reduce((a, o) => a + o.size + 6, 0) - 6) / 2;
    for (const o of list) { o.w[o.end][0] = x + o.size / 2; x += o.size + 6; }
  }
  const lanes = {};
  for (const w of out) {
    if ('lr'.includes(w.side)) continue;
    if (Math.abs(w.z[0] - w.a[0]) < 7) w.a[0] = w.z[0];
    else (lanes[`${w.from}|${w.side}|${w.z[0] < w.a[0]}`] ||= []).push(w);
  }
  for (const [k, list] of Object.entries(lanes)) {
    list.sort((p, q) => p.a[0] - q.a[0]);
    if (k.endsWith('false')) list.reverse();
    list.forEach((w, i) => { w.lane = i; });
  }
  for (const w of out) w.path = 'lr'.includes(w.side) ? across(...w.a, ...w.z) : route(...w.a, ...w.z, w.lane || 0, w.side === 't' ? -1 : 1);
  return out;
}

function across(x1, y1, x2, y2) {
  const dy = y2 - y1, k = Math.sign(dy), d = Math.sign(x2 - x1), m = (x1 + x2) / 2, r = Math.min(10, Math.abs(dy) / 2, Math.abs(x2 - x1) / 2);
  if (Math.abs(dy) < 2) return `M${x1} ${y1}H${x2}`;
  return `M${x1} ${y1}H${m - d * r}Q${m} ${y1} ${m} ${y1 + k * r}V${y2 - k * r}Q${m} ${y2} ${m + d * r} ${y2}H${x2}`;
}

// dir: 1 = drugi uredjaj je ispod, -1 = iznad
export function route(x1, y1, x2, y2, lane = 0, dir = 1) {
  const dx = x2 - x1, k = Math.sign(dx), len = (y2 - y1) * dir;
  if (len >= 34) {
    if (Math.abs(dx) < 2) return `M${x1} ${y1}V${y2}`;
    const step = Math.min(28 + lane * LANE, len - 14), y = y1 + dir * step, r = Math.min(10, Math.abs(dx) / 2, step, len - step);
    return `M${x1} ${y1}V${y - dir * r}Q${x1} ${y} ${x1 + k * r} ${y}H${x2 - k * r}Q${x2} ${y} ${x2} ${y + dir * r}V${y2}`;
  }
  // kartice se skoro dodiruju ili preklapaju
  const s = Math.max(50, Math.min(160, Math.abs(y2 - y1) / 2 + 40)) * dir;
  return `M${x1} ${y1}C${x1} ${y1 + s} ${x2} ${y2 - s} ${x2} ${y2}`;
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
