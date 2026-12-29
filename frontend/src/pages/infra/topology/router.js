// src/pages/infra/topology/router.js -- WIRE_ROUTER_V1 (24.12.2026)
// Linije idu oko kartica, a ne iza njih. Ulaz su prosti putevi iz layout.js; put koji nesto preseca zamenjuje se najkracim zaobilaznim.
// Sve je pravougaono: put je niz tacaka [x, y] sa vodoravnim i uspravnim delovima.
const NEAR = 8;                          // koliko linija najmanje mora da bude od tudje kartice
const STUB = 14, TURN = 45, SHARE = 2.5, GROUP = 1.5; // prvi deo od porta, cena skretanja, pracenja tudje linije i prolaska kroz tudju grupu
const CROSS = 100;                       // cena ukrstanja dve linije
const REACH = [160, 700, Infinity];      // koliko daleko od veze se gledaju prepreke: prvo blizu (brzo), pa sire
const DIR = { b: [0, 1], t: [0, -1], l: [-1, 0], r: [1, 0] };

const hitsBox = (x1, y1, x2, y2, b, pad) => Math.min(x1, x2) < b.x + b.width + pad && Math.max(x1, x2) > b.x - pad && Math.min(y1, y2) < b.y + b.height + pad && Math.max(y1, y2) > b.y - pad;

// tacke istog pravca u nizu su suvisne
export function tidy(pts) {
  const out = [];
  for (const p of pts) {
    const n = out.length, a = out[n - 2], b = out[n - 1];
    if (b && Math.abs(b[0] - p[0]) < 0.5 && Math.abs(b[1] - p[1]) < 0.5) continue;
    if (a && ((Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - p[0]) < 0.5) || (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - p[1]) < 0.5))) out[n - 1] = p;
    else out.push(p);
  }
  return out;
}

// put sa zaobljenim uglovima
export function rounded(pts) {
  const p = tidy(pts), len = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]), line = (a, b) => (Math.abs(a[0] - b[0]) < 0.5 ? `V${b[1]}` : `H${b[0]}`);
  let d = `M${p[0][0]} ${p[0][1]}`, last = p[0];
  for (let i = 1; i < p.length; i++) {
    if (i === p.length - 1) { d += line(p[i - 1], p[i]); break; }
    const a = p[i - 1], c = p[i], b = p[i + 1], r = Math.min(10, len(a, c) / 2, len(c, b) / 2);
    const to = q => [c[0] + Math.sign(q[0] - c[0]) * r * (Math.abs(q[0] - c[0]) >= 0.5), c[1] + Math.sign(q[1] - c[1]) * r * (Math.abs(q[1] - c[1]) >= 0.5)], u = to(a), v = to(b);
    d += `${line(last, u)}Q${c[0]} ${c[1]} ${v[0]} ${v[1]}`; last = v;
  }
  return d;
}

// Prvi i poslednji deo polaze sa same kartice, pa za svoje kartice vazi samo ostatak puta
function clear(pts, boxes, own) {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    for (const o of boxes) {
      const mine = o.id === own[0] || o.id === own[1];
      if (mine && ((i === 1 && o.id === own[0]) || (i === pts.length - 1 && o.id === own[1]))) continue;
      if (hitsBox(a[0], a[1], b[0], b[1], o, mine ? 2 : NEAR - 2)) return false;
    }
  }
  return true;
}

// Najkraci put izmedju dve tacke po mrezi koju prave ivice prepreka. used = vec nacrtani delovi (da se linije ne poklope)
function search(from, to, sideA, sideZ, boxes, used, shift, soft) {
  const m = NEAR + 4 + shift, da = DIR[sideA], dz = DIR[sideZ];
  const s = [from[0] + da[0] * (STUB + shift), from[1] + da[1] * (STUB + shift)], e = [to[0] + dz[0] * (STUB + shift), to[1] + dz[1] * (STUB + shift)];
  const inside = (x, y) => boxes.some(b => x > b.x - NEAR && x < b.x + b.width + NEAR && y > b.y - NEAR && y < b.y + b.height + NEAR);
  if (inside(...s) || inside(...e)) return null;
  const uniq = a => [...new Set(a.map(v => Math.round(v * 2) / 2))].sort((p, q) => p - q);
  const xs = uniq([s[0], e[0], (s[0] + e[0]) / 2, ...boxes.flatMap(b => [b.x - m, b.x + b.width + m]), ...soft.flatMap(g => [g.x - 10, g.x + g.width + 10])]), ys = uniq([s[1], e[1], (s[1] + e[1]) / 2, ...boxes.flatMap(b => [b.y - m, b.y + b.height + m]), ...soft.flatMap(g => [g.y - 10, g.y + g.height + 10])]);
  const nx = xs.length, ny = ys.length, at = (arr, v) => arr.indexOf(Math.round(v * 2) / 2);
  const D = [[1, 0], [0, 1], [-1, 0], [0, -1]], key = (i, j, d) => (j * nx + i) * 4 + d;
  const cost = new Float64Array(nx * ny * 4).fill(Infinity), prev = new Int32Array(nx * ny * 4).fill(-1), free = new Int8Array(nx * ny * 2);
  const open = (i, j, d) => {                         // da li je slobodan deo od (i, j) udesno (0) ili nadole (1)
    const k = (j * nx + i) * 2 + d;
    if (!free[k]) { const x2 = d ? xs[i] : xs[i + 1], y2 = d ? ys[j + 1] : ys[j]; free[k] = boxes.some(b => hitsBox(xs[i], ys[j], x2, y2, b, NEAR)) ? 2 : 1; }
    return free[k] === 1;
  };
  // vec nacrtane linije: uspravne [x, od, do] i vodoravne [y, od, do]
  const up = [], flat = [];
  for (const [a, b, c, d] of used) { if (a === c) up.push([a, Math.min(b, d), Math.max(b, d)]); else if (b === d) flat.push([b, Math.min(a, c), Math.max(a, c)]); }
  const shared = (x1, y1, x2, y2) => {
    const v = x1 === x2, at = v ? x1 : y1, from = v ? Math.min(y1, y2) : Math.min(x1, x2), to = v ? Math.max(y1, y2) : Math.max(x1, x2);
    let c = 0;
    for (const u of v ? up : flat) if (Math.abs(u[0] - at) < 5 && u[1] < to && u[2] > from) c += (Math.min(to, u[2]) - Math.max(from, u[1])) * SHARE;
    for (const u of v ? flat : up) if (u[0] > from && u[0] <= to && at > u[1] && at < u[2]) c += CROSS;
    return c;
  };
  const through = (x, y, len) => (soft.some(g => x > g.x && x < g.x + g.width && y > g.y && y < g.y + g.height) ? len * GROUP : 0);
  // red po ceni
  const heap = [], push = (c, k) => { let i = heap.length; heap.push([c, k]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return top; };
  const ei = at(xs, e[0]), ej = at(ys, e[1]), guess = (i, j) => Math.abs(xs[i] - xs[ei]) + Math.abs(ys[j] - ys[ej]);
  const d0 = D.findIndex(d => d[0] === da[0] && d[1] === da[1]), dEnd = D.findIndex(d => d[0] === -dz[0] && d[1] === -dz[1]);
  const k0 = key(at(xs, s[0]), at(ys, s[1]), d0);
  cost[k0] = 0; push(0, k0);
  while (heap.length) {
    const [, k] = pop(), d = k % 4, c = (k - d) / 4, i = c % nx, j = (c - i) / nx;
    if (i === ei && j === ej) {
      if (d === dEnd) {
        const pts = [to, e];
        for (let q = k; q >= 0; q = prev[q]) { const g = (q - (q % 4)) / 4; pts.push([xs[g % nx], ys[(g - (g % nx)) / nx]]); }
        pts.push(s, from);
        const path = tidy(pts.reverse());
        path.cost = cost[k];
        return path;
      }
      const kk = key(i, j, dEnd), cc = cost[k] + TURN;             // skretanje u poslednji deo
      if ((d + 2) % 4 !== dEnd && cc < cost[kk]) { cost[kk] = cc; prev[kk] = k; push(cc, kk); }
    }
    for (let n = 0; n < 4; n++) {
      if ((n + 2) % 4 === d) continue;
      const a = i + D[n][0], b = j + D[n][1];
      if (a < 0 || b < 0 || a >= nx || b >= ny || !open(Math.min(i, a), Math.min(j, b), n % 2)) continue;
      const least = cost[k] + Math.abs(xs[a] - xs[i]) + Math.abs(ys[b] - ys[j]) + (n === d ? 0 : TURN);
      if (least >= cost[key(a, b, n)]) continue;
      const cc = least + shared(xs[i], ys[j], xs[a], ys[b]) + through((xs[i] + xs[a]) / 2, (ys[j] + ys[b]) / 2, Math.abs(xs[a] - xs[i]) + Math.abs(ys[b] - ys[j])), kk = key(a, b, n);
      if (cc < cost[kk] - 0.01) { cost[kk] = cc; prev[kk] = k; push(cc + guess(a, b), kk); }
    }
  }
  return null;
}

const foreign = (w, groups) => groups.filter(g => ![w.from, w.to, ...(w.leaf || [])].some(id => g.nodes.has(id)));
const simple = (w, boxes) => w.tries.map(tidy).find(p => clear(p, boxes, [w.from, w.to]));

// Kad prost put nije slobodan, strane se biraju po ceni: duzina, skretanja i koliko drugih veza vec deli tu ivicu (zbog njih se
// ravne linije lome). Menja side i back; vraca true ako je ista promenjeno.
export function pickSides(list, boxes, groups = [], sideY = 34) {
  const load = {}, add = (w, n) => { for (const k of [`${w.from}|${w.side}`, `${w.to}|${w.back}`]) load[k] = (load[k] || 0) + n; };
  list.forEach(w => add(w, 1));
  let changed = false;
  for (const w of list) {
    if (w.turned || simple(w, boxes)) continue;           // turned: bok je vec izabran, da nazivi veza imaju mesta
    const { me, box } = w, cx = b => b.x + b.width / 2, cy = b => b.y + b.height / 2, right = cx(box) > cx(me), down = cy(box) > cy(me);
    const at = (b, s) => (s === 'b' ? [cx(b), b.y + b.height] : s === 't' ? [cx(b), b.y] : [s === 'l' ? b.x : b.x + b.width, b.y + Math.min(sideY, b.height / 2)]);
    const near = boxes.filter(b => hitsBox(cx(me), cy(me), cx(box), cy(box), b, 260)), soft = foreign(w, groups);
    add(w, -1);
    let best = null;
    for (const [s, z] of [[w.side, w.back], [right ? 'r' : 'l', right ? 'l' : 'r'], [down ? 'b' : 't', right ? 'l' : 'r'], [right ? 'r' : 'l', down ? 't' : 'b'], [right ? 'r' : 'l', right ? 'r' : 'l'], [right ? 'l' : 'r', right ? 'l' : 'r']]) {
      const p = search(at(me, s), at(box, z), s, z, near, [], 0, soft);
      if (!p) continue;
      const c = p.cost + 40 * ((load[`${w.from}|${s}`] || 0) + (w.leaf ? 0 : load[`${w.to}|${z}`] || 0));
      if (!best || c < best.c - 1) best = { c, s, z };
    }
    if (best && (best.s !== w.side || best.z !== w.back)) { w.side = best.s; w.back = best.z; changed = true; }
    add(w, 1);
  }
  return changed;
}

// groups: [{ nodes: Set, x, y, width, height }] -- kroz tudju grupu se ide samo kad je zaobilazak predugacak
// list: [{ a, z, side, back, from, to, me, box, tries: [tacke], curve }] ; boxes: [{ id, x, y, width, height }]. Dodaje path svakoj vezi.
export function routeAll(list, boxes, groups = []) {
  const used = [], note = pts => { for (let i = 1; i < pts.length; i++) used.push([...pts[i - 1], ...pts[i]]); }, hard = [];
  for (const w of list) {
    const pts = simple(w, boxes);
    if (pts) { w.pts = pts; w.path = rounded(pts); note(pts); } else hard.push(w);
  }
  hard.sort((p, q) => Math.abs(p.a[0] - p.z[0]) + Math.abs(p.a[1] - p.z[1]) - Math.abs(q.a[0] - q.z[0]) - Math.abs(q.a[1] - q.z[1]));
  hard.forEach((w, n) => {
    const soft = foreign(w, groups);
    let pts = null;
    for (let i = 0; i < REACH.length && !pts; i++) {
      const pad = REACH[i], near = pad === Infinity ? boxes : boxes.filter(b => hitsBox(w.a[0], w.a[1], w.z[0], w.z[1], b, pad));
      pts = search(w.a, w.z, w.side, w.back, near, used, (n % 4) * 5, soft) || (n % 4 ? search(w.a, w.z, w.side, w.back, near, used, 0, soft) : null);
      if (pts && near.length < boxes.length && !clear(pts, boxes, [w.from, w.to])) pts = null;      // put je izasao iz okoline koja je gledana
    }
    w.pts = pts;
    if (pts) { w.path = rounded(pts); note(pts); } else w.path = w.curve;
  });
  return list;
}

// ── raspetljavanje (WIRE_UNTANGLE_V1, 25.12.2026) ─────────────────────────────
// Koliko dva puta smetaju jedan drugom: ukrstanja i delovi koji se poklapaju
const frame = p => (p.frame ||= [Math.min(...p.map(a => a[0])) - 9, Math.min(...p.map(a => a[1])) - 9, Math.max(...p.map(a => a[0])), Math.max(...p.map(a => a[1]))]);
function clash(p, q) {
  const f = frame(p), g = frame(q);
  if (f[0] > g[2] || g[0] > f[2] || f[1] > g[3] || g[1] > f[3]) return 0;
  let c = 0;
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1], [bx, by] = p[i], v = Math.abs(ax - bx) < 0.5, x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
    for (let k = 1; k < q.length; k++) {
      const [cx, cy] = q[k - 1], [dx, dy] = q[k], w = Math.abs(cx - dx) < 0.5, u0 = Math.min(cx, dx), u1 = Math.max(cx, dx), t0 = Math.min(cy, dy), t1 = Math.max(cy, dy);
      if (v !== w) { if (x0 <= u1 && u0 <= x1 && y0 <= t1 && t0 <= y1) c += CROSS; continue; }
      const near = v ? Math.abs(ax - cx) : Math.abs(ay - cy), both = v ? Math.min(y1, t1) - Math.max(y0, t0) : Math.min(x1, u1) - Math.max(x0, u0);
      if (near < 8.5 && both > 0) c += near < 5 ? 20 + both * SHARE : Math.min(30, 4 + both / 4);      // preblizu, ali se jos razlikuju
    }
  }
  return c;
}
const size = p => { let c = (p.length - 2) * TURN; for (let i = 1; i < p.length; i++) c += Math.abs(p[i][0] - p[i - 1][0]) + Math.abs(p[i][1] - p[i - 1][1]); return c; };

// Linije koje se ukrstaju ili poklapaju traze drugu visinu preloma, zatim zamenu mesta oznaka na istoj ivici, pa tek onda zaobilazni put.
// Sve sto se ne ukrsta ostaje kako jeste. seats: spiskovi oznaka po ivicama; seat i reach racunaju mesta i proste puteve (layout.js).
// quick: dok se uredjaj prevlaci, bez zaobilaznih puteva; ostatak dodje na red kad se pusti.
export function untangle(list, boxes, groups, seats, seat, reach, quick) {
  const live = list.filter(w => w.pts);
  let left = quick ? 15000 : 150000;                                                              // granica posla: prevlacenje mora da ostane glatko, a rezultat isti na svakom racunaru
  const pain = (w, pts) => { let c = 0; left -= live.length; for (const o of live) if (o !== w) c += clash(pts, o.pts); return c; };
  const best = (w, first) => {                                                    // najbolji prost put za trenutna mesta oznaka
    let hit = first ? { c: size(first) + pain(w, first), pts: first } : null;
    for (const t of [...w.tries, ...w.more]) {
      const p = tidy(t);
      if (hit && size(p) >= hit.c || !clear(p, boxes, [w.from, w.to])) continue;
      const c = size(p) + pain(w, p);
      if (!hit || c < hit.c - 1) hit = { c, pts: p };
    }
    return hit;
  };
  const at = new Map();
  seats.forEach(s => s.forEach(o => { if (!at.has(o.w)) at.set(o.w, []); at.get(o.w).push(s); }));
  // zamena mesta dve oznake: menjaju se svi putevi sa te ivice, i ostaje samo ako je ukupno bolje
  const swap = (sets, a, b) => {
    const moved = [...new Set(sets.flatMap(s => s.map(o => o.w)))].filter(w => w.pts), all = () => moved.reduce((t, w) => t + size(w.pts) + pain(w, w.pts), 0);
    const was = moved.map(w => [w, w.pts, w.a, w.z, w.tries, w.more, w.curve]), before = all();
    const turn = () => sets.forEach(s => { const i = s.findIndex(o => o.w === a), j = s.findIndex(o => o.w === b); [s[i], s[j]] = [s[j], s[i]]; });
    moved.forEach(w => { w.a = [...w.a]; w.z = [...w.z]; });
    turn(); sets.forEach(seat);
    let ok = true;
    for (const w of moved) { reach(w); const p = w.tries.map(tidy).find(q => clear(q, boxes, [w.from, w.to])); if (!p) { ok = false; break; } w.pts = p; }
    if (ok) for (const w of moved) if (pain(w, w.pts)) w.pts = best(w, w.pts).pts;
    if (ok && all() < before - 1) return true;
    turn(); was.forEach(([w, pts, p, z, tries, more, curve]) => Object.assign(w, { pts, a: p, z, tries, more, curve }));
    return false;
  };
  for (let round = 0; round < 4; round++) {
    let better = false;
    for (const w of live) {
      const now = pain(w, w.pts);
      if (!now) continue;
      if (left < 0) { round = 4; break; }
      const hit = best(w, w.pts);
      if (hit.pts !== w.pts) { w.pts = hit.pts; better = true; }
      for (const o of live) {
        if (o === w || left < 0 || !clash(w.pts, o.pts)) continue;
        const both = (at.get(w) || []).filter(s => (at.get(o) || []).includes(s));
        for (const sets of both.length > 1 ? [[both[0]], [both[1]], both] : both.map(s => [s])) if (swap(sets, w, o)) { better = true; break; }
      }
      if (round && !quick && left > 0 && pain(w, w.pts) >= CROSS) {
        left -= 1500;
        const used = live.flatMap(o => (o === w ? [] : o.pts.slice(1).map((p, i) => [...o.pts[i], ...p])));
        const near = boxes.filter(b => hitsBox(w.a[0], w.a[1], w.z[0], w.z[1], b, 160)), p = search(w.a, w.z, w.side, w.back, near, used, 0, foreign(w, groups));
        if (p && clear(p, boxes, [w.from, w.to]) && size(p) + pain(w, p) < size(w.pts) + pain(w, w.pts) - 1) { w.pts = p; better = true; }
      }
    }
    if (!better) break;
  }
  live.forEach(w => { w.path = rounded(w.pts); });
}
