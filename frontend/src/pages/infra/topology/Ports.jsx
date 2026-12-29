// src/pages/infra/topology/Ports.jsx -- MAP_PORTS_V1 (28.12.2026): prednja strana uredjaja u kartici na mapi i panel veze (klik na liniju u pregledu)
// Izgled i raspored portova su iz biblioteke modela (components/rack, ista kao u rackovima), a stanje iz redovnog nadzora (na oko 5 minuta).
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Cable, Pencil, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../../services/api';
import { formatNetSpeed, Spinner } from '../../../components/ui';
import Faceplate, { STATUS_LED } from '../../../components/rack/Faceplate';
import { loadModel, mapInterfaces, portStates } from '../../../components/rack/deviceModels';
import { KIND, kindOf } from './parts';
import { IconButton, LinkRow, Section } from './PanelParts';
import { LinkVlans, VlanContext, useVlanRows } from './Vlans';   // MAP_VLAN_V1

const CABLE = ['6', '62', '69', '117'];   // ifType portova koji mogu da budu na kucistu
export const speedText = b => (b >= 1e9 ? `${+(b / 1e9).toFixed(1)}G` : `${Math.round(b / 1e6)}M`);
export const monitored = n => n?.id.startsWith('n:') && !n.ext;

// Uredjaj koga nema u biblioteci: raspored kao kod vecine svica te velicine (parni ispod neparnih, optika desno), samo od onoga sto uredjaj javlja
function guessModel(node, rows) {
  const ports = rows.filter(p => CABLE.includes(String(p.if_type ?? 6)) && p.oper_status !== 'notPresent').sort((a, b) => a.if_index - b.if_index);
  if (!ports.length || ports.length > 56) return null;
  const sfp = p => /sfp|xg|te\d/i.test(p.if_name), rj = ports.filter(p => !sfp(p)).map(p => p.if_name), fib = ports.filter(sfp).map(p => p.if_name), two = rj.length > 12;
  const blocks = [rj.length && { names: rj, type: 'rj45', layout: { rows: two ? 2 : 1, order: 'odd-top', group_cols: two ? 6 : 4 } }, fib.length && { names: fib, type: 'sfp+', gap_before_mm: 8, layout: { rows: two && fib.length > 2 ? 2 : 1, order: 'odd-top' } }].filter(Boolean);
  const need = 24 + blocks.reduce((w, b) => w + Math.ceil(b.names.length / b.layout.rows) * 15 + 26, 0);
  return { id: '_guess', guessed: true, vendor: node.vendor || '', model: node.model || '', type: 'switch', form: { height_u: 0, mount: 'none', body_width_mm: ports.length >= 16 ? Math.max(442, need) : Math.max(120, need), body_height_mm: two ? 44 : 30 }, look: {},
    front: { start_mm: 10, blocks }, snmp: { map: 'name' }, ports: blocks.flatMap(b => b.names.map(n => ({ key: n, name: n, snmp_name: n, type: b.type, combo: false }))) };
}

// Isti podaci za karticu uredjaja i za oba kraja veze: { ready, failed, rows, model, byPort, states }
export function useDevice(tid, node) {
  const [state, setState] = useState({ ready: false });
  const id = monitored(node) ? node.id.slice(2) : null;
  useEffect(() => {
    setState({ ready: !id });
    if (!id) return undefined;
    let on = true;
    const load = async () => {
      try {
        const { data } = await api.get(`/tenants/${tid}/network-devices/${id}/interfaces`), rows = data.interfaces.filter(p => p.if_name);
        const model = (data.modelId && await loadModel(data.modelId).catch(() => null)) || guessModel(node, rows);
        if (!on) return;
        const map = model ? mapInterfaces(model, rows) : null;
        setState({ ready: true, rows, model, byPort: map?.byPort || {}, states: model ? portStates(model, map) : {}, info: map?.info });
      } catch { if (on) setState(s => (s.rows ? s : { ready: true, failed: true })); }
    };
    load();
    const i = setInterval(load, 60000);
    return () => { on = false; clearInterval(i); };
  }, [tid, id]);   // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// Kljuc porta na crtezu za naziv interfejsa sa mape (combo: SFP i RJ45 dele interfejs, uzima se onaj koji radi)
export function portKey(dev, name) {
  const all = (dev.model?.ports || []).filter(p => dev.byPort[p.name]?.iface.if_name === name);
  return (all.find(p => !p.combo) || all[0])?.key ?? null;
}
export const ifaceOf = (dev, key) => dev.byPort?.[dev.model?.ports.find(p => p.key === key)?.name]?.iface;
export const faceWidth = model => model?.form.body_width_mm || 0;

/** Prednja strana uredjaja. Dok ne odgovara, stanje portova je staro, pa se ne prikazuje. */
export function DeviceFace({ dev, node, status, selected, onPick, small }) {
  const { model, byPort, states, info } = dev, off = status === 'offline';
  const shown = useMemo(() => (off ? Object.fromEntries(Object.keys(states).map(k => [k, 'unknown'])) : states), [states, off]);
  const warn = useMemo(() => new Set(off ? [] : model.ports.filter(p => byPort[p.name]?.iface.warning).map(p => p.key)), [model, byPort, off]);
  // VLAN koji se prati: ostali portovi izblede, a uredjaj koji ne javlja VLAN-ove ostaje kakav jeste
  const c = useContext(VlanContext), own = c?.current && c.vl?.devices[node], vp = own && Object.keys(own.ports).length ? own.ports : null;
  const faded = useMemo(() => (vp ? new Set(model.ports.filter(p => { const e = vp[byPort[p.name]?.iface.if_name]; return e ? !(e.u.includes(c.current) || e.t.includes(c.current)) : ['table', 'mac'].includes(own.how); }).map(p => p.key)) : undefined), [vp, own?.how, c?.current, model, byPort]);
  return <Faceplate model={model} faded={faded} bare numbersInside={!small} showNumbers={false} maxHeight="none" portState={shown} portInfo={info} highlight={warn} statusColor={STATUS_LED[status]}
    selected={selected} onPortClick={onPick ? p => { if (byPort[p.name]) onPick(selected === p.pkey ? null : p.pkey); } : undefined} />;
}

const Facts = ({ rows }) => (
  <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
    {rows.filter(r => r && r[1]).map(([k, x]) => <React.Fragment key={k}><dt className="text-gray-500">{k}</dt><dd className="text-gray-200 break-words min-w-0">{x}</dd></React.Fragment>)}
  </dl>
);

const stateOf = p => (p.oper_status === 'notPresent' ? 'absent' : p.admin_status === 'down' ? 'off' : p.oper_status === 'up' || p.oper_status === 'dormant' ? 'up' : 'down');
const STATE_TEXT = { up: 'text-green-400', down: 'text-gray-400', off: 'text-red-400', absent: 'text-gray-500', stale: 'text-gray-500' };

// Stanje jednog porta: isto u kartici uredjaja i u panelu veze
export function PortFacts({ port, node, flow = true, linked, onShow, off }) {
  const { t } = useTranslation(), vlanRows = useVlanRows(node, port.if_name);
  const s = off ? 'stale' : stateOf(port), err = (port.in_errors || 0) + (port.out_errors || 0), disc = (port.in_discards || 0) + (port.out_discards || 0);
  return (
    <div className="space-y-1 text-xs">
      <Facts rows={[
        [t('topology.port.state'), <span className={STATE_TEXT[s]}>{t(`topology.port.${s}`)}{s === 'up' && port.if_speed_bps > 0 && ` · ${speedText(port.if_speed_bps)}`}</span>],
        [t('topology.port.note'), port.if_alias],
        linked?.length > 0 && [t('topology.port.linked'), linked.map(x => <button key={x.node.id} type="button" className="block text-left text-brand-400 hover:text-brand-300 break-words" onClick={() => onShow(x.node)}>{x.name}</button>)],
        ...vlanRows,
        flow && s === 'up' && port.last_metric_at && [t('topology.flow'), <><span className="whitespace-nowrap" title={t('topology.port.in')}>↓ {formatNetSpeed(port.in_kbps)}</span> <span className="whitespace-nowrap ml-1.5" title={t('topology.port.out')}>↑ {formatNetSpeed(port.out_kbps)}</span></>],
        s !== 'stale' && err > 0 && [t('topology.port.errors'), <span className="text-orange-400">{err}{port.warning === 'errors' && ` (${t('status.warning').toLowerCase()})`}</span>],
        s !== 'stale' && disc > 0 && [t('topology.port.discards'), <span className="text-yellow-500">{disc}</span>],
      ]} />
      {port.warning && !off && !(port.warning === 'errors' && err > 0) && <div className="text-orange-400">{t(`topology.warn.${port.warning}`)}</div>}
    </div>
  );
}

function End({ tid, node, name, port, onShow }) {
  const { t } = useTranslation();
  const dev = useDevice(tid, node), [I, c] = KIND[kindOf(node)], cur = port && dev.rows?.find(p => p.if_name === port), key = cur && portKey(dev, port);
  return (
    <Section>
      <button type="button" className="flex items-start gap-2 text-left text-brand-400 hover:text-brand-300" onClick={() => onShow(node)}><I size={15} color={c} className="flex-shrink-0 mt-0.5" /><span className="break-words min-w-0">{name}</span></button>
      {key && <div className="mt-2 mx-auto" style={{ maxWidth: faceWidth(dev.model) * 1.6 }}><DeviceFace dev={dev} node={node.id} status={node.status} selected={key} small /></div>}
      <div className="mt-2 text-xs">
        <Facts rows={[[t('topology.d.port'), port || <span className="text-gray-500">{t('topology.port.unknown')}</span>]]} />
        {cur ? <div className="mt-1"><PortFacts port={cur} node={node.id} flow={false} off={node.status === 'offline'} /></div> : port && !dev.ready ? <div className="mt-1"><Spinner size={12} /></div> : null}
      </div>
    </Section>
  );
}

// ends: [gornji, donji] = { node, name, port }; items: vise veza na istoj liniji, pa se prvo bira koja
export function LinkPanel({ tid, view, bundle, onShow, onPick, onEdit, onClose }) {
  const { t } = useTranslation(), { items, ends, link, facts, flow, warning } = view;
  return (
    <aside className="topo-panel absolute right-3 top-3 z-20 w-96 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] md:max-h-[calc(100%-190px)] overflow-y-auto p-4 text-sm" aria-label={t('topology.port.link')}>
      <div className="flex items-center -mt-1 -mr-1.5"><h3 className="font-semibold flex-1">{bundle?.whole && items ? bundle.name || t('topology.bundle.title') : t(items ? 'topology.port.lines' : 'topology.port.link', { count: items?.length })}</h3>
        {(items ? bundle?.whole && bundle.onEdit : onEdit) && <IconButton icon={Pencil} label={t(items ? 'topology.bundle.edit' : 'topology.linkEdit')} onClick={items ? bundle.onEdit : onEdit} />}<IconButton icon={X} label={t('common.close')} onClick={onClose} /></div>
      {items ? <><p className="text-xs text-gray-500 mt-1">{t('topology.port.pickLine')}</p><ul className="mt-2">{items.map(x => { const [I, c] = KIND[kindOf(x.node)]; return <LinkRow key={x.key} icon={I} color={c} name={x.name} port={x.port} facts={x.facts} onShow={() => onPick(x.key)} />; })}</ul></> : <>
        {link.name ? <div className="mt-2 text-gray-100 break-words">{link.name}</div> : onEdit && <button type="button" className="mt-2 text-xs text-brand-400 hover:text-brand-300" onClick={onEdit}>{t('topology.linkNameAdd')}</button>}
        <div className="mt-2 text-xs text-gray-400 break-words">{facts.join(' · ')}</div>
        {flow && <div className="text-xs text-gray-300 mt-1">{flow}</div>}
        {warning && <div className="text-xs text-orange-400 mt-1">{t(`topology.warn.${warning}`)}</div>}
        {bundle && <div className="mt-2 text-xs"><button type="button" className="inline-flex items-center gap-1.5 text-left text-brand-400 hover:text-brand-300" onClick={bundle.onOpen || bundle.onEdit}><Cable size={13} className="flex-shrink-0" />{bundle.grouped ? `${bundle.name || t('topology.bundle.title')} (${t('topology.bundle.cables', { count: bundle.count })})` : t('topology.bundle.make')}</button></div>}
        <LinkVlans link={link} ends={ends} />
        {ends.map((e, i) => <End key={`${e.node.id}|${i}`} tid={tid} {...e} onShow={onShow} />)}
      </>}
    </aside>
  );
}
