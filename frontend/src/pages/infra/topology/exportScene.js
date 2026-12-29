// src/pages/infra/topology/exportScene.js -- MAP_PDF_V1 (29.12.2026): mapa kao spisak kartica i linija, koji services/topology_pdf.py crta u PDF
// Uvek je cela mapa jedne lokacije, sa sacuvanim rasporedom: skupljene grane se otvaraju, a stanje, protok i VLAN-ovi ne ulaze.
import { GROUP_PAD, H, autoLayout, boundsOf, labelX, linkOf, linkRings, mergeLayout, nameTags, packBox, packsOf, ringBoxes, roomy, visible, widths, wires } from './layout';
import { kindOf, nameWidth, tagWidth } from './parts';

const NONE = new Set();
const cut = v => (v ? String(v).slice(0, 300) : null);
const wireOf = l => (l.wifi ? 'wifi' : l.vpn ? 'vpn' : l.medium === 'dac' ? 'dac' : l.fiber ? 'fiber' : l.speed >= 1e10 ? 'g10' : l.speed >= 1e9 ? 'g1' : 'none');

export function mapScene({ tree, saved, groups, bundles, groupTop, count, label, kindText, portText }) {
  const { pos, nw, room } = roomy(tree, NONE, saved ? mergeLayout(tree, NONE, saved, count) : autoLayout(tree, NONE, count), widths(tree, NONE, count), count), packs = packsOf(tree, NONE), packed = new Set(packs.flatMap(p => p.leaf));
  const lines = wires(tree, NONE, pos, nw, count, groups.map(g => ({ nodes: new Set(g.nodes), ...boundsOf(g.nodes, pos, nw, 24) })).filter(g => g.width), false, room);
  const boxes = visible(tree, NONE).map(id => ({ ...pos[id], width: nw[id], height: H })), rings = linkRings(lines, bundles, boxes, tagWidth), tags = nameTags(lines, [...boxes, ...ringBoxes(rings)], tagWidth), at = Object.fromEntries(lines.map(v => [v.id, v]));
  const box = b => ({ x: b.x, y: b.y, w: b.width, h: b.height });
  return {
    nodes: visible(tree, NONE).map(id => {
      const v = tree.all[id], n = v.node;
      return { ...pos[id], w: nw[id], kind: kindOf(n), name: cut(n.name || label(n)), short: cut(label(n)) || '', sub: n.kind === 'exit' || (n.kind === 'shared' && n.port) ? cut(kindText(n)) : null, port: packed.has(id) && v.port ? cut(portText(v.port)) : null, note: packed.has(id) ? cut(v.link?.name) : null,
        model: cut([n.vendor, n.model].filter(Boolean).join(' ')), ip: cut(n.ip), ext: !!n.ext || n.kind === 'shared', clients: n.clients || 0 };
    }),
    lines: lines.map(v => { const l = linkOf(tree, v); return { path: v.path, wire: wireOf(l), fast: l.speed >= 1e10, guess: !l.wifi && !l.vpn && l.proof === 'mac', label: cut(v.label), own: cut(v.own), a: v.a, z: v.z }; }),
    rings: rings.map(r => ({ path: r.path, wire: wireOf(at[r.lines[0]].link) })),
    tags: [...lines.filter(v => tags[v.id]).map(v => ({ ...tags[v.id], wire: wireOf(linkOf(tree, v)) })), ...rings.filter(r => r.tag).map(r => ({ ...r.tag, over: true, wire: wireOf(at[r.lines[0]].link) }))],
    packs: packs.filter(p => !p.whole).map(p => box(packBox(p, pos, nw))),
    groups: groups.map(g => {
      const b = boundsOf(g.nodes, pos, nw, GROUP_PAD, groupTop(g));
      if (!b) return null;
      const width = g.name ? nameWidth(g.name, b.width - 36) : 0;
      return { ...box(b), color: g.color, name: g.name || '', nw: width, nx: g.name ? labelX(b, width, lines.map(l => l.path)) : 0 };
    }).filter(Boolean),
  };
}

// Sta je od linija na mapi, redom kojim stoji u legendi
export function legendOf(scene, t) {
  const has = new Set(scene.lines.map(l => l.wire));
  return [...['none', 'g1', 'g10', 'dac', 'fiber', 'wifi', 'vpn'].filter(k => has.has(k)).map(k => ({ wire: k, text: t(k === 'none' ? 'topology.pdf.slow' : `topology.legend.${k}`) })),
    scene.lines.some(l => l.guess) && { wire: 'mac', text: t('topology.legend.mac') },
    scene.nodes.some(n => n.ext && !['exit', 'internet'].includes(n.kind)) && { wire: 'ext', text: t('topology.unmonitored') }].filter(Boolean);
}

// Velicina naziva uredjaja na papiru, u tackama (pt). Mere strane su iste kao u services/topology_pdf.py.
const PAPER = { a4: [297, 210], a3: [420, 297] };
export function nameSize(scene, paper) {
  const xs = [], ys = [];
  [...scene.nodes.map(n => [n.x, n.y, n.w, H]), ...[...scene.packs, ...scene.groups].map(b => [b.x, b.y, b.w, b.h])].forEach(([x, y, w, h]) => { xs.push(x, x + w); ys.push(y, y + h); });
  const range = a => Math.max(...a) - Math.min(...a) + 28, [w, h] = PAPER[paper];
  return Math.min(0.3, (w - 20) / range(xs), (h - 44) / range(ys)) * 12 * (72 / 25.4);
}
// najmanji papir na kome se nazivi citaju bez lupe
export const bestPaper = scene => ['a4', 'a3'].find(p => nameSize(scene, p) >= 5.5) || 'fit';
