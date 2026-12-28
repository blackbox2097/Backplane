// src/pages/infra/topology/Vlans.jsx -- MAP_VLAN_V1 (28.12.2026): prikaz VLAN-ova na mapi (pravila su u vlans.js)
import React, { createContext, useContext } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deviceVlans, linkVlans } from './vlans';
import { IconButton, Section } from './PanelParts';

// { vl, names, current, pick(v) }
export const VlanContext = createContext(null);
export const vlanTitle = (names, v) => (names?.[v] ? `${v} · ${names[v]}` : String(v));

// Brojevi VLAN-ova; klik prati VLAN kroz mapu, a drugi klik prekida
export function VlanList({ list, count }) {
  const { t } = useTranslation(), c = useContext(VlanContext);
  return (
    <span className="inline-flex flex-wrap gap-1 align-top">
      {list.map(x => { const v = x.v ?? x, on = c.current === v; return (
        <button key={v} type="button" aria-pressed={on} onClick={() => c.pick(on ? null : v)}
          title={[`VLAN ${vlanTitle(c.names, v)}`, count && t('topology.ports', { count: x.count }), t(on ? 'topology.vlan.clear' : 'topology.vlan.follow')].filter(Boolean).join('\n')}
          className={`topo-vlan ${on ? 'on' : ''}`}>{v}</button>); })}
    </span>
  );
}

// Redovi za PortFacts: neoznacen i oznaceni VLAN-ovi porta
export function useVlanRows(node, port) {
  const { t } = useTranslation(), c = useContext(VlanContext), d = node && c?.vl?.devices[node], p = d?.ports[port];
  if (!p) return [];
  if (d.how !== 'table' && !p.peer) return [['VLAN', <><VlanList list={[...p.u, ...p.t]} /> <span className="text-gray-500">{t('topology.vlan.guess')}</span></>]];
  const note = p.peer && <span className="text-gray-500" title={t('topology.vlan.peerHint')}> {t('topology.vlan.peer')}</span>;
  return [p.u.length > 0 && ['VLAN', <><VlanList list={p.u} />{note}</>], p.t.length > 0 && [t('topology.vlan.tagged'), <><VlanList list={p.t} />{!p.u.length && note}</>]];
}

// VLAN-ovi celog uredjaja, u rasirenom uredjaju dok nije izabran port
export function DeviceVlans({ node, ports }) {
  const { t } = useTranslation(), c = useContext(VlanContext), d = deviceVlans(c?.vl, node, ports);
  if (!d || (!d.list.length && !['open', 'split'].includes(d.how))) return null;
  return <div className="mt-1.5 text-xs">{!d.list.length ? <span className="text-gray-500">{t(`topology.vlan.${d.how}`)}</span>
    : <><span className="text-gray-500 mr-1.5" title={d.sure ? undefined : t('topology.vlan.guessHint')}>{t(!d.sure ? 'topology.vlan.seen' : 'topology.vlan.title')}</span><VlanList list={d.list} count /></>}</div>;
}

export function LinkVlans({ link, ends }) {
  const { t } = useTranslation(), c = useContext(VlanContext), d = linkVlans(c?.vl, link);
  if (!c?.vl || link.vpn) return null;
  const row = (k, list, cls) => list.length > 0 && <div key={k} className="flex gap-2 mt-1"><span className={`flex-shrink-0 w-24 break-words ${cls || 'text-gray-500'}`}>{k}</span><VlanList list={list} /></div>;
  const name = id => ends.find(e => e.node.id === id)?.name || '';
  return (
    <Section title={t('topology.vlan.title')}>
      <div className="text-xs">
        {!d ? <span className="text-gray-500">{t('topology.vlan.unknown')}</span> : <>
          {row(t('topology.vlan.untagged'), d.both.u)}{row(t('topology.vlan.tagged'), d.both.t)}
          {!d.both.u.length && !d.both.t.length && <span className="text-gray-500">{t('topology.vlan.noneHere')}</span>}
          {d.how === 'mac' && <p className="text-gray-500 mt-1">{t('topology.vlan.guessHint')}</p>}
          {row(t('topology.vlan.only', { name: name(link.a) }), d.only.a, 'text-orange-400')}{row(t('topology.vlan.only', { name: name(link.b) }), d.only.b, 'text-orange-400')}
        </>}
      </div>
    </Section>
  );
}

// Dok se VLAN prati: naziv, broj uredjaja i sta znace linije. Gde staje, vidi se na samoj mapi (narandzasta linija)
export function VlanBar({ vlan, names, count, onClose }) {
  const { t } = useTranslation();
  return (
    <aside className="topo-panel absolute left-3 top-3 z-10 max-w-[calc(100%-1.5rem)] pl-3 pr-2 py-2 text-xs" aria-label={`VLAN ${vlan}`}>
      <div className="flex items-center gap-2"><h3 className="font-semibold text-sm min-w-0 break-words">VLAN {vlanTitle(names, vlan)}</h3>
        <span className="text-gray-400 flex-1">{t('topology.devices', { count: count.in })}{count.maybe > 0 && ` · ${t('topology.vlan.maybe', { count: count.maybe })}`}</span><IconButton icon={X} label={t('topology.vlan.clear')} onClick={onClose} /></div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-gray-500">
        {['yes', 'maybe', 'half'].map(k => <span key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap" title={k === 'half' ? t('topology.vlan.halfHint') : undefined}><svg width="18" height="4" aria-hidden="true"><path d="M0 2H18" className={`topo-vkey ${k}`} /></svg>{t(`topology.vlan.key.${k}`)}</span>)}
      </div>
    </aside>
  );
}
