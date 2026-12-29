// src/pages/infra/topology/Focus.jsx -- MAP_FOCUS_V1 (28.12.2026): uredjaj rasiren u samoj mapi, sa vezama do pravih portova
// Crta se u koordinatama mape (ViewportPortal). Portovi gornjeg reda idu nagore, donjeg nadole, pa linija ne prelazi preko drugog porta.
// Susedi su poredjani po portovima, a svaka linija ima svoju traku: tako se nijedne dve ne seku (vidi lanes()).
import React, { useContext, useMemo, useState } from 'react';
import { PanelRight, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '../../../components/ui';
import { faceGeometry, layoutFace } from '../../../components/rack/Faceplate';
import { DeviceFace, PortFacts, ifaceOf, portKey, speedText } from './Ports';
import { KIND, fits, kindOf } from './parts';
import { IconButton } from './PanelParts';
import { DeviceVlans, VlanContext } from './Vlans';
import { carry } from './vlans';

const MM = 2.1, INFO = 210, SIDE = 272, PAD = 14;     // px po mm; sirina levog i desnog polja
export const CW = 146, CH = 58;
const GAP = 18, LANE = 9, FIRST = 26, ROW = CH + 34;

// Trake: leve skrecu to dalje sto su desnije, desne obrnuto. Kad su i portovi i kartice sortirani po x, linije se ne seku.
function lanes(items) {
  const left = items.filter(v => v.tx < v.px - 1), right = items.filter(v => v.tx > v.px + 1).reverse();
  left.forEach((v, i) => { v.lane = i; }); right.forEach((v, i) => { v.lane = i; });
  return Math.max(left.length, right.length, 1);
}

// narrow (tablet): bez desnog polja, a susedi u dva reda; detalji porta su tada na dnu ekrana
// tall: uz portove se prikazuju i VLAN-ovi, pa kartici treba vise visine
export function focusLayout(dev, links, narrow, tall, split) {
  const geo = faceGeometry(dev.model), ports = layoutFace(dev.model.front, geo), fw = geo.bw * MM, fh = geo.bh * MM;
  const info = narrow ? 168 : INFO, W = info + fw + (narrow ? 34 : SIDE) + PAD * 2, H = Math.max(fh + PAD * 2, tall && !narrow ? 178 : 146), fx = info + PAD, fy = (H - fh) / 2;
  const sides = { top: [], bottom: [], none: [] };
  links.forEach((l, i) => {
    const key = l.port && portKey(dev, l.port), p = key && ports.find(q => q.pkey === key);
    if (!p) { sides.none.push({ ...l, i }); return; }
    const up = p.rows === 2 ? p.row === 0 : l.up;
    sides[up ? 'top' : 'bottom'].push({ ...l, i, key, px: fx + (p.x - geo.bx + p.w / 2) * MM, py: fy + ((up ? p.y : p.y + p.h) - geo.by) * MM });
  });
  // jedan red portova: kad je dole gusto, svaki drugi ide gore
  if (!split && ports.every(p => p.rows === 1) && sides.bottom.length > 9) return focusLayout(dev, links.map((l, i) => ({ ...l, up: l.up || i % 2 === 1 })), narrow, tall, true);
  const out = [];
  for (const side of ['top', 'bottom']) {
    const list = sides[side].sort((a, b) => a.px - b.px), n = list.length;
    if (!n) continue;
    const two = n * (CW + GAP) > W * (narrow ? 0.9 : 1.05), step = two ? (CW + GAP) / 2 : CW + GAP;
    // kartica je sto blize svom portu, a da se susedne ne preklope
    list.forEach((v, i) => { v.tx = Math.max(v.px, i ? list[i - 1].tx + step : -Infinity); });
    const shift = list.reduce((s, v) => s + v.tx - v.px, 0) / n;
    list.forEach(v => { v.tx -= shift; });
    const deep = lanes(list), base = FIRST + deep * LANE + 22, dir = side === 'top' ? -1 : 1, edge = side === 'top' ? 0 : H;
    list.forEach((v, i) => {
      const y = edge + dir * (FIRST + v.lane * LANE), cy = edge + dir * (base + (two && i % 2 ? ROW : 0));
      const s = Math.sign(v.tx - v.px), r = Math.min(7, Math.abs(v.tx - v.px) / 2);
      v.path = r < 1 ? `M${v.px} ${v.py}V${cy}` : `M${v.px} ${v.py}V${y - dir * r}Q${v.px} ${y} ${v.px + s * r} ${y}H${v.tx - s * r}Q${v.tx} ${y} ${v.tx} ${y + dir * r}V${cy}`;
      Object.assign(v, { x: v.tx - CW / 2, y: side === 'top' ? cy - CH : cy, cy, side }); out.push(v);
    });
  }
  // port se ne zna: sa desne ivice
  sides.none.forEach((v, i) => { const y = H / 2 + (i - (sides.none.length - 1) / 2) * (CH + 12); Object.assign(v, { x: W + 70, y: y - CH / 2, cy: y, side: 'right', path: `M${W} ${H / 2}C${W + 40} ${H / 2} ${W + 30} ${y} ${W + 70} ${y}` }); out.push(v); });
  const box = out.reduce((b, v) => ({ x0: Math.min(b.x0, v.x), y0: Math.min(b.y0, v.y), x1: Math.max(b.x1, v.x + CW), y1: Math.max(b.y1, v.y + CH) }), { x0: 0, y0: 0, x1: W, y1: H });
  out.forEach(v => { v.cls = clsOf(v.link); });
  return { W, H, fx, fy, fw, fh, info, narrow, items: out, box };
}

const clsOf = l => [l.wifi ? 'wifi' : l.vpn ? 'vpn' : l.proof, l.medium === 'dac' && 'dac', l.speed >= 1e10 ? 'g10' : l.speed >= 1e9 && 'g1', l.fiber && 'fiber', l.warning && 'warn'].filter(Boolean).join(' ');

export function Focus({ dev, node, name, layout, at, place, root, details, onDetails, onShow, onClose, board }) {
  const { t } = useTranslation();
  const [port, setPort] = useState(null), [over, setOver] = useState(null);
  const { W, H, fx, fy, fw, fh, info, narrow, items } = layout, off = node.status === 'offline', picked = port && ifaceOf(dev, port), [I0, tint] = KIND[kindOf(node)];
  const count = useMemo(() => { const m = {}; Object.values(dev.byPort).forEach(v => { m[v.iface.if_index] = v.iface.oper_status === 'up'; }); const a = Object.values(m); return { all: a.length, up: a.filter(Boolean).length }; }, [dev]);
  // NAME_FIT_V1: dugacko ime dobija manja slova dok ne stane u dva reda; ako ni najmanja nisu dovoljna, skrati se (celo je na prelaz misem)
  const size = useMemo(() => [16, 15, 14, 13].find(s => fits(name, info - 29, s, 600)) || 12, [name, info]);
  // bez izabranog porta istaknute su veze kroz koje ide VLAN koji se prati (MAP_VLAN_V1)
  const c = useContext(VlanContext), some = over != null || !!port, vlan = !some && c?.vl && c.current, dim = v => (some ? !hot(v) : !!vlan && ['no', 'half'].includes(carry(c.vl, v.link, vlan)));
  const hot = v => over === v.i || (port && v.key === port), ports = useMemo(() => new Set(Object.values(dev.byPort).map(v => v.iface.if_name)), [dev]);
  const facts = picked ? <><div className="text-sm font-medium text-gray-100 mb-1 pr-14 truncate" title={picked.if_name}>{t('topology.portShort', { port: picked.if_name })}</div><PortFacts port={picked} node={node.id} linked={at[picked.if_name]} onShow={n => onShow(n)} off={off} /></>
            : <><div className="text-sm text-gray-200">{t(off ? 'topology.port.total' : 'topology.port.count', count)}</div><p className="text-xs text-gray-500 mt-1">{t(off ? 'topology.port.offline' : dev.model.guessed ? 'topology.port.guessed' : 'topology.port.hint')}</p><DeviceVlans node={node.id} ports={ports} /></>;
  return (
    <div ref={root} className="topo-focus nodrag nopan" style={{ transform: `translate(${place.x}px, ${place.y}px) scale(${place.k})` }}>
      <div className="topo-fbody" style={{ width: W, height: H, '--c': tint }}>
        <div className="absolute inset-y-0 left-0 px-3.5 py-1.5 flex flex-col justify-center gap-1" style={{ width: info }}>
          <div className="flex items-center gap-2 font-semibold text-gray-100 leading-tight"><I0 size={17} color={tint} className="flex-shrink-0" /><span className="min-w-0 line-clamp-2 [overflow-wrap:anywhere]" style={{ fontSize: size }} title={name}>{name}</span></div>
          <div className="text-xs text-gray-400 line-clamp-2" title={[dev.model.vendor, dev.model.model].filter(Boolean).join(' ')}>{[dev.model.vendor, dev.model.model].filter(Boolean).join(' ')}</div>
          <div className="text-xs text-gray-500 truncate">{[node.ip, node.clients > 0 && t('topology.clients', { count: node.clients })].filter(Boolean).join(' · ')}</div>
          <div className="mt-1"><StatusBadge status={node.status} /></div>
        </div>
        <div className="absolute" style={{ left: fx, top: fy, width: fw, height: fh }}><DeviceFace dev={dev} node={node.id} status={node.status} selected={port} onPick={setPort} /></div>
        <div className="absolute inset-y-0 right-0 px-3.5 py-2 flex flex-col justify-center [&_dl]:!grid-cols-[4.6rem_minmax(0,1fr)]" style={{ width: narrow ? 34 : SIDE - PAD }}>
          <div className={`absolute right-1.5 top-1.5 flex ${narrow ? 'flex-col' : ''}`}>
            <IconButton icon={PanelRight} label={t('topology.focus.details')} aria-pressed={details} className={details ? '!text-brand-400' : ''} onClick={onDetails} />
            <IconButton icon={X} label={t('common.close')} onClick={onClose} />
          </div>
          {!narrow && <div className="max-h-full overflow-y-auto nowheel topo-tight">{facts}</div>}
        </div>
      </div>
      {/* preko kucista, da se vidi u koji port linija ulazi; tamna ivica je odvaja od svetle ploce */}
      <svg className="absolute overflow-visible pointer-events-none" width="1" height="1" aria-hidden="true">
        {items.map(v => <path key={`e${v.i}`} d={v.path} className="topo-fedge" />)}
        {items.map(v => <path key={v.i} d={v.path} className={`topo-fwire ${v.cls} ${hot(v) ? 'hot' : dim(v) ? 'dim' : ''}`} />)}
        {items.filter(v => v.px).map(v => <circle key={`c${v.i}`} cx={v.px} cy={v.py} r={3.2} className={`topo-fplug ${hot(v) ? 'hot' : ''}`} />)}
      </svg>
      {/* onMouseMove, a ne onMouseEnter: kartica koja se tokom sirenja sama nadje ispod misa ne istice se */}
      {items.map(v => { const [I, c] = KIND[kindOf(v.node)], st = v.node.status; return (
        <React.Fragment key={v.i}>
          <button type="button" className={`topo-fcard ${st || ''} ${dim(v) ? 'dim' : ''} ${v.node.ext ? 'ext' : ''}`} style={{ left: v.x, top: v.y, width: CW, height: CH, '--c': c }} onMouseMove={e => (e.movementX || e.movementY) && setOver(v.i)} onMouseLeave={() => setOver(null)} onClick={() => onShow(v.node, v)} title={v.name}>
            <I size={19} color={st === 'offline' ? '#f87171' : c} className="flex-shrink-0" />
            <span className="min-w-0 flex-1"><b className="topo-fname">{v.name}</b><small title={v.link.name || undefined}>{[v.link.name, v.link.speed && speedText(v.link.speed), v.place || v.node.ip].filter(Boolean).join(' · ')}</small></span>
            {st && <i className={`topo-dot ${st}`} />}
          </button>
          {v.far && <span className={`topo-chip ${v.cls} ${dim(v) ? 'dim' : ''}`} style={{ transform: `translate(${v.side === 'right' ? v.x : v.tx}px, ${v.cy}px) translate(-50%, -50%)` }}>{v.far}</span>}
        </React.Fragment>); })}
      {narrow && board.current && createPortal(<div className="topo-panel absolute left-1/2 -translate-x-1/2 bottom-3 z-20 w-80 max-w-[calc(100%-180px)] p-3">{facts}</div>, board.current)}
    </div>
  );
}
