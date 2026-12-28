// src/pages/infra/topology/vlans.js -- MAP_VLAN_V1 (28.12.2026): koji VLAN prolazi kroz koju vezu, i dokle stize
// vl = odgovor GET /topology/vlans: { names, devices: { cvor: { how, ports: { port: { u: [neoznaceni], t: [oznaceni] } } } } }
//   how: table = svic daje celu tabelu, tacno; mac = ruter, vidjeno u MAC tabeli, pretpostavka; open = MikroTik bez VLAN filtera, propusta sve;
//   split = MikroTik sa vise bridge-eva: port je u jednom VLAN-u, zakljucenom po MAC adresama, a port kog nema u spisku se ne zna
// Dovoljan je jedan kraj veze koji zna: tako VLAN-ovi vaze i za AP, server ili ruter koji ih ne javlja.

const has = (e, v) => e.u.includes(v) || e.t.includes(v);

// Sta jedan kraj veze zna o svom portu: { how, u, t } ili null
export function endOf(vl, node, port) {
  const d = vl?.devices[node], p = d && port && d.ports[port];
  return p ? { how: p.peer ? 'peer' : d.how, ...p } : null;
}

// VLAN_PEER_V1: port uredjaja koji svoje VLAN-ove ne javlja (trunk na MikroTik-u, AP, server) dobija one sa svica na drugom kraju kabla.
// Tamo su tacni, pa imaju prednost i nad onim sto je zakljuceno po MAC adresama.
export function withPeers(vl, links) {
  if (!vl) return vl;
  const devices = { ...vl.devices };
  links.forEach(l => {
    if (l.vpn || l.wifi) return;
    for (const [n, p, o, q] of [[l.a, l.pa, l.b, l.pb], [l.b, l.pb, l.a, l.pa]]) {
      const e = endOf(vl, o, q);
      if (!p || e?.how !== 'table' || vl.devices[n]?.how === 'table') continue;
      const d = devices[n] || { how: 'peer', ports: {} };
      devices[n] = { ...d, ports: { ...d.ports, [p]: { u: e.u, t: e.t, peer: true } } };
    }
  });
  return { ...vl, devices };
}

// yes = prolazi; half = dozvoljen je samo na jednom kraju; maybe = pretpostavka; no = ne prolazi; unknown = nijedan kraj ne zna
export function carry(vl, l, v) {
  if (l.vpn) return 'no';                       // kroz ruter VLAN ne ide dalje
  const ends = [endOf(vl, l.a, l.pa), endOf(vl, l.b, l.pb)].filter(Boolean), sure = ends.filter(e => e.how === 'table');
  if (sure.length) { const n = sure.filter(e => has(e, v)).length; return n === sure.length ? 'yes' : n ? 'half' : 'no'; }
  return ends.some(e => has(e, v)) ? 'maybe' : ends.some(e => e.how === 'split') ? 'no' : 'unknown';
}

const order = list => [...new Set(list)].sort((a, b) => a - b);
// Za panel veze: { how, both: { u, t }, only: { a: [...], b: [...] } } ili null kad se ne zna
export function linkVlans(vl, l) {
  if (!vl || l.vpn) return null;
  const a = endOf(vl, l.a, l.pa), b = endOf(vl, l.b, l.pb), sure = [a, b].filter(e => e?.how === 'table'), known = sure.length ? sure : [a, b].filter(Boolean);
  if (!known.length) return null;
  const all = order(known.flatMap(e => [...e.u, ...e.t])), both = all.filter(v => known.every(e => has(e, v))), plain = v => known.some(e => e.u.includes(v));
  return { how: sure.length ? 'table' : 'mac', both: { u: both.filter(plain), t: both.filter(v => !plain(v)) },
    only: sure.length < 2 ? { a: [], b: [] } : { a: all.filter(v => !both.includes(v) && has(a, v)), b: all.filter(v => !both.includes(v) && has(b, v)) } };
}

// VLAN-ovi jednog uredjaja: samo portovi koje crtez ima (svicevi prijavljuju i prazne grupe i portove kojih nema)
export function deviceVlans(vl, node, ports) {
  const d = vl?.devices[node]; if (!d) return null;
  const n = {};
  Object.entries(d.ports).forEach(([p, e]) => { if (!ports || ports.has(p)) new Set([...e.u, ...e.t]).forEach(v => { n[v] = (n[v] || 0) + 1; }); });
  return { how: d.how, sure: d.how === 'table' || Object.entries(d.ports).every(([p, e]) => e.peer || (ports && !ports.has(p))), list: Object.entries(n).map(([v, count]) => ({ v: +v, count })).sort((a, b) => a.v - b.v) };
}

// Putanja jednog VLAN-a. key(l) = oznaka veze. -> { links: { oznaka: stanje }, nodes: { cvor: 'in' | 'maybe' | 'unknown' } }
export function trace(vl, links, v, key) {
  const state = {}, nodes = {}, rank = { in: 3, maybe: 2, unknown: 1 };
  const mark = (n, s) => { if ((rank[nodes[n]] || 0) < rank[s]) nodes[n] = s; };
  const sure = n => vl.devices[n]?.how === 'table';
  Object.entries(vl.devices).forEach(([n, d]) => { if (Object.values(d.ports).some(e => has(e, v))) mark(n, d.how === 'table' ? 'in' : 'maybe'); });
  links.forEach(l => {
    const s = state[key(l)] = carry(vl, l, v);
    if (s === 'yes') { mark(l.a, 'in'); mark(l.b, 'in'); }
    if (s === 'maybe') { mark(l.a, 'maybe'); mark(l.b, 'maybe'); }
  });
  // MikroTik bez VLAN filtera propusta sve: kroz njega putanja ide dalje, kao pretpostavka
  const around = {}, open = n => vl.devices[n]?.how === 'open', queue = Object.keys(nodes).filter(n => open(n) && nodes[n] !== 'unknown'), done = new Set(queue);
  links.forEach(l => { (around[l.a] ||= []).push(l); (around[l.b] ||= []).push(l); });
  while (queue.length) {
    const n = queue.shift();
    (around[n] || []).forEach(l => {
      if (state[key(l)] !== 'unknown') return;
      const o = l.a === n ? l.b : l.a;
      state[key(l)] = 'maybe'; mark(o, 'maybe');
      if (open(o) && !done.has(o)) { done.add(o); queue.push(o); }
    });
  }
  // iza uredjaja koji nista ne javlja se ne zna: to nije isto sto i "nema ga"
  links.forEach(l => { if (state[key(l)] === 'unknown') [[l.a, l.b], [l.b, l.a]].forEach(([n, o]) => { if (rank[nodes[n]] > 1 && !sure(o)) mark(o, 'unknown'); }); });
  return { links: state, nodes };
}
