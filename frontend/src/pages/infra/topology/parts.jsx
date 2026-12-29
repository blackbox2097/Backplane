// src/pages/infra/topology/parts.jsx -- TOPOLOGY_V1 (24.12.2026): kartica uredjaja, okviri, linije i zoom
import React, { useMemo, memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, Handle, Position, useReactFlow, useStore } from '@xyflow/react';
import { BatteryCharging, ChevronRight, ChevronUp, Globe, HardDrive, HelpCircle, Layers, MapPin, Maximize, Minus, Network, Plus, Router, Server, Share2, Users, Wifi } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setMeasure } from './layout';

export const KIND = {
  router: [Router, '#818cf8'], switch: [Network, '#38bdf8'], ap: [Wifi, '#34d399'], server: [Server, '#c084fc'], hyper: [Layers, '#e879f9'],
  nas: [HardDrive, '#fb923c'], ups: [BatteryCharging, '#a3e635'], shared: [Share2, '#facc15'], exit: [MapPin, '#94a3b8'], internet: [Globe, '#60a5fa'], other: [HelpCircle, '#9ca3af'],
};
export const kindOf = n => (KIND[n.kind] ? n.kind : 'other');
export const GROUP_COLORS = { indigo: '#818cf8', sky: '#38bdf8', teal: '#2dd4bf', amber: '#fbbf24', rose: '#fb7185', gray: '#94a3b8' };
const useFar = () => useStore(s => s.transform[2] < 0.5);
export const FIT = { padding: { top: '30px', right: '40px', bottom: '64px', left: '64px' }, maxZoom: 1.05 };

const pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
// Naziv ne staje u jedan red (12px, kao .topo-node b): uz jos jedan red ispod njega kartica se zbija, da se tekst ne sece
const twoLines = (name, width) => {
  if (!pen) return false;
  pen.font = `500 12px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(name).width > width - 22;
};

// Pun naziv staje u dva reda kartice (CARD_NAME_V1); ako ne staje, koristi se skracen, bez zajednickog pocetka
export const fits = (name, width, size, weight = 500) => {
  if (!pen) return true;
  pen.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  const max = width - 24, gap = pen.measureText(' ').width;
  let rows = 1, at = 0;
  for (const w of name.trim().split(/\s+/).map(x => pen.measureText(x).width)) {
    if (w > max) return false;
    if (at && at + gap + w > max) { rows++; at = w; } else at += (at ? gap : 0) + w;
  }
  return rows <= 2;
};

// Sirina naziva veze (LINK_NAME_V1): sira od dve, jer isti raspored vazi i za PDF, a tamo je slovo kao Arial
const seen = new Map();
export function tagWidth(text) {
  if (!pen) return text.length * 5.6;
  let w = seen.get(text);
  if (w === undefined) {
    w = Math.max(...[getComputedStyle(document.body).fontFamily, 'Arial, "Liberation Sans"'].map(f => { pen.font = `500 10px ${f}`; return pen.measureText(text).width; })) + 1;
    if (seen.size > 5000) seen.clear();
    seen.set(text, w);
  }
  return w;
}

setMeasure(tagWidth);

export const DeviceNode = memo(function DeviceNode({ data, selected }) {
  const { n, name: short, sub, port, note, state, folded, hidden, onFold, width, height } = data;
  const { t } = useTranslation();
  const far = useFar();
  const name = useMemo(() => (n.name && n.name !== short && fits(n.name, width, far ? 18 : 12) ? n.name : short), [n.name, short, width, far]);
  const [Icon, color] = KIND[kindOf(n)], tight = !far && !!(port || note || sub) && twoLines(name, width);
  const net = n.kind === 'internet';
  const ext = (n.ext && !net) || n.kind === 'shared' || n.kind === 'exit';
  return (
    <div className={`topo-node ${ext ? 'ext' : ''} ${net ? 'net' : ''} ${n.kind === 'exit' ? 'exit' : ''} ${selected ? 'sel' : ''} ${far ? 'far' : ''} ${tight ? 'tight' : ''} ${state || ''} ${data.flags || ''}`} style={{ '--c': color, width, height }} title={n.name || name}>
      <Handle type="target" position={Position.Top} />
      <span className="topo-ico"><Icon size={far ? 28 : tight ? 17 : net ? 26 : 20} strokeWidth={net ? 1.5 : 1.8} /></span>
      <b>{name}</b>
      {!far && (port || note || sub) && <small title={note || undefined}>{port || note ? <em>{[port && t('topology.portShort', { port }), note].filter(Boolean).join(' · ')}</em> : sub}</small>}
      {!ext && !n.ext && <i className={`topo-dot ${n.status || ''}`} />}
      {n.clients > 0 && !far && <span className="topo-clients" title={t('topology.clientsHint', { count: n.clients })}><Users size={10} />{n.clients}</span>}
      {(folded || hidden > 0) && (
        <button type="button" className="topo-fold nodrag" title={t(folded ? 'topology.unfold' : 'topology.fold')} aria-label={t(folded ? 'topology.unfold' : 'topology.fold')} onClick={e => { e.stopPropagation(); onFold(n.id); }}>
          {folded ? <>{hidden}<ChevronRight size={11} /></> : <ChevronUp size={11} />}
        </button>
      )}
      <Handle type="source" position={Position.Bottom} />
      {n.kind !== 'exit' && <Handle type="source" id="link" position={Position.Left} className="topo-plug" title={t('topology.plugHint')} />}
    </div>
  );
});

export const PackNode = memo(function PackNode({ data }) {
  return <div className={`topo-pack ${data.dim ? 'dim' : ''} ${data.bare ? 'bare' : ''} ${data.sel ? 'sel' : ''}`}><Handle type="target" position={Position.Top} /></div>;
});

export const GroupNode = memo(function GroupNode({ data, selected }) {
  return <div className={`topo-group ${selected ? 'sel' : ''}`} style={{ '--g': GROUP_COLORS[data.color] || GROUP_COLORS.indigo }} />;
});

// Naziv grupe je poseban cvor, jer grupa stoji iza linija, a naziv mora da bude iznad njih
export const NAME_H = 26;
export function nameWidth(name, max) {
  if (pen) pen.font = `500 13px ${getComputedStyle(document.body).fontFamily}`;
  return Math.min(max, Math.ceil(pen ? pen.measureText(name).width : name.length * 7.5) + 28);
}
export const GroupName = memo(function GroupName({ data }) {
  const far = useFar();
  return <div className={`topo-gname ${data.sel ? 'sel' : ''} ${far ? 'far' : ''}`} style={{ '--g': GROUP_COLORS[data.color] || GROUP_COLORS.indigo, '--k': data.k }} title={data.name}><span>{data.name}</span></div>;
});

// path i mesta oznaka racuna layout.js iz polozaja kartica
export const Wire = memo(function Wire({ data }) {
  const far = useFar();
  const { t } = useTranslation();
  const chip = ([x, y], text, title) => <span className={`topo-chip nodrag nopan ${data.cls}`} style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)` }} title={`${title}: ${text}${data.warn ? ` (${t(`topology.warn.${data.warn}`)})` : ''}`}>{data.warn && '! '}{text}</span>;
  return (
    <>
      {data.tag?.shape && <path d={data.tag.shape} className={`react-flow__edge-path wire topo-flag ${data.cls}`} />}
      <BaseEdge path={data.path} interactionWidth={data.hit || 0} className={`wire ${data.cls}`} />
      {!far && (data.label || data.own || data.tag) && (
        <EdgeLabelRenderer>
          {data.tag && <span className={`topo-tag ${data.tag.over ? 'over' : ''} ${data.cls}`} style={{ width: data.tag.w, height: data.tag.h, transform: `translate(${data.tag.x}px, ${data.tag.y}px) translate(-50%, -50%)` }}>{data.tag.rows.map((r, i) => <span key={i}>{r}</span>)}</span>}
          {data.label && chip(data.a, data.label, t('topology.portOf', { name: data.fromName }))}
          {data.own && chip(data.z, data.own, t('topology.portOf', { name: data.toName }))}
        </EdgeLabelRenderer>
      )}
    </>
  );
});

// LINK_BUNDLE_V1: prsten oko grupisanih kablova i naziv grupe; cls je izgled linija, pa se i on prigusi ili istakne sa njima
export function Rings({ rings, onPick }) {
  const far = useFar();
  if (!rings.length) return null;
  return (
    <div className="topo-rings">
      <svg className="absolute overflow-visible" width="1" height="1">
        {rings.map(r => <g key={r.id} className={r.cls} onClick={e => { e.stopPropagation(); onPick(r); }}>
          {r.tag && !far && <path d={r.tag.shape} className="react-flow__edge-path wire topo-flag" />}
          <path d={r.path} className="react-flow__edge-path wire topo-ring" /></g>)}
      </svg>
      {!far && rings.filter(r => r.tag).map(r => <span key={r.id} className={`topo-tag ${r.cls}`} style={{ width: r.tag.w, height: r.tag.h, transform: `translate(${r.tag.x}px, ${r.tag.y}px) translate(-50%, -50%)` }}>{r.tag.rows.map((x, i) => <span key={i}>{x}</span>)}</span>)}
    </div>
  );
}

// scale, onFit: dok je uredjaj rasiren, procenat je njegov, a dugme za celu mapu vraca njega na sredinu
export function Zoom({ scale = 1, onFit }) {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  const { t } = useTranslation();
  const z = useStore(s => s.transform[2]);
  const btn = 'w-10 h-8 grid place-items-center rounded-lg text-gray-300 hover:bg-gray-800';
  return (
    <div className="topo-panel absolute left-3 bottom-3 z-10 flex flex-col p-1">
      <button type="button" className={btn} title={t('topology.zoomIn')} aria-label={t('topology.zoomIn')} onClick={() => zoomIn({ duration: 200 })}><Plus size={16} /></button>
      <button type="button" className={`${btn} text-[11px] text-gray-500 tabular-nums`} title={t('topology.zoom100')} onClick={() => zoomTo(1 / scale, { duration: 250 })}>{Math.round(z * scale * 100)}%</button>
      <button type="button" className={btn} title={t('topology.zoomOut')} aria-label={t('topology.zoomOut')} onClick={() => zoomOut({ duration: 200 })}><Minus size={16} /></button>
      <button type="button" className={btn} title={t('topology.fit')} aria-label={t('topology.fit')} onClick={() => (onFit ? onFit() : fitView({ ...FIT, duration: 350 }))}><Maximize size={15} /></button>
    </div>
  );
}

export function Guides({ lines }) {
  const [tx, ty, z] = useStore(s => s.transform);
  if (!lines) return null;
  return <>
    {lines.v.map(x => <i key={`v${x}`} className="topo-guide" style={{ left: x * z + tx, top: 0, bottom: 0, width: 1 }} />)}
    {lines.h.map(y => <i key={`h${y}`} className="topo-guide" style={{ top: y * z + ty, left: 0, right: 0, height: 1 }} />)}
  </>;
}

// GROW_V1: zavesa preko mape dok je uredjaj rasiren. Mapa ispod se ne menja (ni zoom ni providnost), pa pregledac nema sta ponovo da crta.
// Stoji u ViewportPortal-u, izmedju mape i rasirenog uredjaja, a obrnuta transformacija je drzi preko celog prikaza.
export function Scrim() {
  const [x, y, z] = useStore(s => s.transform), w = useStore(s => s.width), h = useStore(s => s.height);
  return <div className="topo-scrim" style={{ width: w, height: h, transform: `translate(${-x / z}px, ${-y / z}px) scale(${1 / z})` }} />;
}
