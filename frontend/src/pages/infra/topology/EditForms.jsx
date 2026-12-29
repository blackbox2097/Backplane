// src/pages/infra/topology/EditForms.jsx -- TOPOLOGY_EDIT_V1 (24.12.2026): forme za rucne izmene mape (veza, uredjaj, spisak izmena)
import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, Equal, EyeOff, Link2, Minus, Pencil, Plus, RotateCcw, ScanSearch, Trash2, Ungroup, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../../services/api';
import { Alert, Empty, Modal, ModalFooter, Select, SlideGroup, Spinner } from '../../../components/ui';

export const MANUAL_KINDS = ['switch', 'router', 'ap', 'internet', 'server', 'nas', 'ups', 'other'];
const MEDIA = ['copper', 'dac', 'fiber', 'wifi', 'vpn'];
const SPEEDS = [1e8, 1e9, 2.5e9, 5e9, 1e10, 2.5e10, 4e10, 1e11];
const speedName = b => (b >= 1e9 ? `${+(b / 1e9).toFixed(1)}G` : `${Math.round(b / 1e6)}M`);

// Slanje sa porukom o gresci u samoj formi
function useSend(onDone) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), on = useRef(false);
  const send = async fn => {
    if (on.current) return;                    // drugi Enter pre odgovora
    on.current = true; setBusy(true); setError('');
    try { const r = await fn(); await onDone(r?.data); }
    catch (e) { const d = e?.response?.data?.detail; setError(typeof d === 'string' ? d : t('topology.saveError')); setBusy(false); }
    finally { on.current = false; }
  };
  return { busy, error, setError, send };
}

// Naziv porta: predlog iz nadzora, ali moze i slobodan unos
function PortInput({ tid, node, value, onChange, label, virtual = false }) {
  const id = useId(), { t } = useTranslation();
  const [ports, setPorts] = useState([]);
  useEffect(() => {
    let on = true;
    setPorts([]);
    if (node?.startsWith('n:')) api.get(`/tenants/${tid}/topology/ports`, { params: { node, virtual } }).then(r => { if (on) setPorts(r.data); }).catch(() => {});
    return () => { on = false; };
  }, [tid, node, virtual]);
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input" maxLength={100} value={value} onChange={e => onChange(e.target.value)} list={ports.length ? `${id}-l` : undefined} placeholder={t('common.optional')} autoComplete="off" />
      {ports.length > 0 && <datalist id={`${id}-l`}>{ports.map(p => <option key={p} value={p} />)}</datalist>}
    </div>
  );
}

// Portovi se popunjavaju sami kad skeniranje zna na kom portu se ova dva uredjaja vide; upisano se ne menja
function usePorts(tid, a, b, fill) {
  useEffect(() => {
    if (!a || !b || (!a.startsWith('n:') && !b.startsWith('n:'))) return undefined;
    let on = true;
    api.get(`/tenants/${tid}/topology/seen`, { params: { a, b } }).then(r => { if (on) fill(r.data); }).catch(() => {});
    return () => { on = false; };
  }, [tid, a, b]);   // eslint-disable-line react-hooks/exhaustive-deps
}

// Uredjaji sa mapa, grupisani po lokaciji (otvorena mapa prva)
function deviceOptions(targets, skip) {
  return targets.map(([loc, list]) => { const l = list.filter(n => n.id !== skip); return l.length ? <optgroup key={loc} label={loc}>{l.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</optgroup> : null; });
}

// form: { up, port, down, own, speed, medium, old, n, edited, move, moveN, moveName }; old = veza koja se menja (bez nje se dodaje nova),
// n = koji kabl izmedju istih uredjaja, move = postojeca veza koju nova moze da zameni
// up je gornji uredjaj i moze da se promeni, down je uredjaj cija je veza
export function LinkForm({ tid, form, targets, nameOf, onDone, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ up: form.up || '', port: form.port || '', own: form.own || '', speed: form.speed ? String(form.speed) : '', medium: form.medium || '', move: false, name: form.name || '' }), touched = useRef(false);
  const { busy, error, setError, send } = useSend(onDone);
  const set = k => v => { if (k !== 'name') touched.current = true; setF(p => ({ ...p, [k]: v })); };
  const base = `/tenants/${tid}/topology/links`;
  const twin = !!f.up && !form.old && (form.linked || []).includes(f.up);          // jos jedan kabl: portove zna samo korisnik
  usePorts(tid, twin ? '' : f.up, form.down, p => setF(q => (q.up === f.up ? { ...q, port: q.port || p.a || '', own: q.own || p.b || '' } : q)));
  const save = () => {
    if (!f.up) { setError(t('topology.pickTarget')); return; }
    // promenjen je samo naziv: skenirana veza ostaje skenirana (LINK_NAME_V1)
    if (form.old && !touched.current) { send(() => api.put(`${base}/name`, { a: form.old[0], b: form.old[1], n: form.n || 0, name: f.name.trim() })); return; }
    send(() => api.put(base, { a: f.up, b: form.down, pa: f.port.trim() || null, pb: f.own.trim() || null, speed: f.speed ? Number(f.speed) : null, medium: f.medium || null, old: form.old || (f.move ? form.move : null), n: (form.old ? form.n : f.move ? form.moveN : 0) || 0, name: f.move && !f.name.trim() ? undefined : f.name.trim() }));
  };
  return (
    <Modal open onClose={onClose} title={t(form.old ? 'topology.linkEdit' : 'topology.linkAdd')}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save(); }}>
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        <div><label className="label" htmlFor="topo-link-name">{t('topology.linkName')}</label><input id="topo-link-name" className="input" maxLength={80} value={f.name} onChange={e => set('name')(e.target.value)} placeholder={t('topology.linkNamePh')} autoComplete="off" /></div>
        <div className="grid sm:grid-cols-[1fr_9rem] gap-3">
          <div><label className="label">{t('topology.connectedTo')}</label>
            <Select search className="input" value={f.up} onChange={e => { touched.current = true; setF(p => ({ ...p, up: e.target.value, port: e.target.value === form.up ? form.port || '' : '' })); }}><option value="">{t('topology.pickDevice')}</option>{deviceOptions(targets, form.down)}</Select></div>
          <PortInput tid={tid} node={f.up} value={f.port} onChange={set('port')} label={t('topology.d.port')} virtual={f.medium === 'vpn'} />
          <div className="min-w-0"><span className="label">{t('topology.device')}</span><div className="input bg-transparent truncate" title={nameOf(form.down)}>{nameOf(form.down)}</div></div>
          <PortInput tid={tid} node={form.down} value={f.own} onChange={set('own')} label={t('topology.d.port')} virtual={f.medium === 'vpn'} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="label">{t('topology.d.media')}</label>
            <Select className="input" value={f.medium} onChange={e => set('medium')(e.target.value)}><option value="">{t('topology.auto')}</option>{MEDIA.map(m => <option key={m} value={m}>{t(`topology.medium.${m}`)}</option>)}</Select></div>
          <div><label className="label">{t('topology.d.speed')}</label>
            <Select className="input" value={f.speed} onChange={e => set('speed')(e.target.value)} disabled={f.medium === 'wifi'}><option value="">{t('topology.auto')}</option>{SPEEDS.map(s => <option key={s} value={String(s)}>{speedName(s)}</option>)}</Select></div>
        </div>
        {form.move && <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer"><input type="checkbox" checked={f.move} onChange={e => set('move')(e.target.checked)} /> {t('topology.moveFrom', { name: form.moveName })}</label>}
        <p className="text-xs text-gray-500">{t(f.medium === 'vpn' ? 'topology.linkVpn' : twin && !f.move ? 'topology.linkTwin' : 'topology.linkHint')}</p>
        <ModalFooter>
          {form.old && <div className="flex gap-2 mr-auto">
            <button type="button" className="btn-danger" disabled={busy} onClick={() => send(() => api.post(`${base}/delete`, { a: form.old[0], b: form.old[1], n: form.n || 0 }))}><Trash2 size={16} /> {t('topology.linkDelete')}</button>
            {form.edited && <button type="button" className="btn-secondary" disabled={busy} onClick={() => send(() => api.post(`${base}/reset`, { a: form.old[0], b: form.old[1], n: form.n || 0 }))} title={t('topology.resetHint')}><RotateCcw size={16} /> {t('topology.reset')}</button>}
          </div>}
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner size={14} />} {t('common.save')}</button>
        </ModalFooter>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

// form: { id?, name, kind, ip, to, port, replace } ; free = uredjaji iz nadzora koji nemaju mesto na mapi
export function DeviceForm({ tid, location, form, targets, free, onDone, onClose }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState(form.pick ? 'own' : 'new');
  const [f, setF] = useState({ name: form.name || '', kind: form.kind || 'switch', ip: form.ip || '', to: form.to || '', port: '', own: '', pick: form.pick || '' });
  const { busy, error, setError, send } = useSend(onDone);
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  usePorts(tid, f.to, tab === 'own' ? f.pick : '', p => setF(q => (q.to === f.to && q.pick === f.pick ? { ...q, port: q.port || p.a || '' } : q)));
  const base = `/tenants/${tid}/topology`, fresh = !form.id && !form.replace, own = fresh && tab === 'own';
  const save = () => {
    if (own) {
      if (!f.pick || !f.to) { setError(t(f.pick ? 'topology.pickTarget' : 'topology.pickFree')); return; }
      send(() => api.put(`${base}/links`, { a: f.to, b: f.pick, pa: f.port.trim() || null, pb: f.own.trim() || null }).then(() => ({ data: { id: f.pick } })));
      return;
    }
    if (!f.name.trim()) { setError(t('topology.nameNeeded')); return; }
    const body = { location, name: f.name, kind: f.kind, ip: f.ip || null };
    send(() => (form.id ? api.put(`${base}/devices/${form.id.slice(2)}`, body) : api.post(`${base}/devices`, { ...body, to: f.to || null, port: f.port.trim() || null, replace: form.replace || null })));
  };
  return (
    <Modal open onClose={onClose} title={t(form.id ? 'topology.deviceEdit' : 'topology.deviceAdd')}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save(); }}>
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        {fresh && <SlideGroup className="rounded-lg border border-gray-800 text-sm w-max max-w-full" value={tab} onChange={v => { setTab(v); setError(''); }} label={t('topology.deviceAdd')}
          items={[['new', t('topology.unmonitored')], ['own', <>{t('topology.monitored')} <span className="text-xs opacity-60">{free.length}</span></>]]}
          item="px-3 py-1.5 whitespace-nowrap" on="text-gray-100" off="text-gray-500 hover:text-gray-300" marker="bg-gray-800" />}
        {own ? (free.length ? <div><label className="label">{t('topology.device')}</label>
          <Select search className="input" value={f.pick} onChange={e => set('pick')(e.target.value)}><option value="">{t('topology.pickDevice')}</option>{free.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</Select>
          <p className="text-xs text-gray-500 mt-1.5">{t('topology.freeHint')}</p></div> : <p className="text-sm text-gray-400">{t('topology.freeNone')}</p>) : <>
          <div className="grid sm:grid-cols-[1fr_11rem] gap-3">
            <div><label className="label" htmlFor="topo-dev-name">{t('topology.groupName')}</label><input id="topo-dev-name" autoFocus className="input" maxLength={100} value={f.name} onChange={e => set('name')(e.target.value)} placeholder={t('topology.deviceNamePh')} /></div>
            <div><label className="label">{t('topology.kindLabel')}</label><Select className="input" value={f.kind} onChange={e => set('kind')(e.target.value)}>{(form.listed ? ['router', 'switch', 'ap', 'other'] : MANUAL_KINDS).map(k => <option key={k} value={k}>{t(`topology.kind.${k}`)}</option>)}</Select></div>
          </div>
          <div><label className="label" htmlFor="topo-dev-ip">{t('topology.d.ip')}</label><input id="topo-dev-ip" className="input" maxLength={100} value={f.ip} onChange={e => set('ip')(e.target.value)} placeholder={t('common.optional')} /></div>
        </>}
        {fresh && !(own && !free.length) && <>
          <div className="grid sm:grid-cols-[1fr_9rem] gap-3">
            <div><label className="label">{t('topology.connectedTo')}</label><Select search className="input" value={f.to} onChange={e => setF(p => ({ ...p, to: e.target.value, port: '' }))}><option value="">{own ? t('topology.pickDevice') : t('topology.notConnected')}</option>{deviceOptions(targets)}</Select></div>
            <PortInput tid={tid} node={f.to} value={f.port} onChange={set('port')} label={t('topology.d.port')} />
          </div>
          {!own && <p className="text-xs text-gray-500">{t('topology.takeoverHint')}</p>}
          {!own && ['router', 'switch', 'ap'].includes(f.kind) && <p className="text-xs text-gray-500">{t('topology.listedHint')}</p>}
        </>}
        {form.replace && <p className="text-xs text-gray-500">{t('topology.replaceHint')}</p>}
        <ModalFooter>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy || (own && !free.length)} onClick={save}>{busy && <Spinner size={14} />} {t(form.id ? 'common.save' : 'common.add')}</button>
        </ModalFooter>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

// Naziv uredjaja u panelu, menja se na mestu
// LINK_BUNDLE_V1: koji kablovi izmedju ova dva uredjaja rade zajedno
export function BundleForm({ tid, form, nameOf, onDone, onClose }) {
  const { t } = useTranslation();
  const [name, setName] = useState(form.name), [n, setN] = useState(() => new Set(form.n));
  const { busy, error, setError, send } = useSend(onDone);
  const base = `/tenants/${tid}/topology/links/bundle`;
  const save = () => { if (n.size < 2) { setError(t('topology.bundle.two')); return; } send(async () => { await api.put(base, { id: form.id || null, a: form.a, b: form.b, n: [...n], name: name.trim() }); }); };
  return (
    <Modal open onClose={onClose} title={t(form.id ? 'topology.bundle.edit' : 'topology.bundle.make')}>
      <div className="space-y-4 text-sm">
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        <p className="text-gray-400">{t('topology.bundle.text', { a: nameOf(form.a), b: nameOf(form.b) })}</p>
        <div><label className="label" htmlFor="topo-bundle-name">{t('topology.bundle.name')}</label><input id="topo-bundle-name" className="input" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t('topology.bundle.namePh')} autoComplete="off" /></div>
        <div className="space-y-2"><span className="label">{t('topology.bundle.which')}</span>
          {form.cables.map(c => { const k = c.n || 0; return (
            <label key={k} className="flex items-start gap-2 text-gray-300 cursor-pointer"><input type="checkbox" className="mt-0.5" checked={n.has(k)} onChange={e => setN(p => { const s = new Set(p); if (e.target.checked) s.add(k); else s.delete(k); return s; })} />
              <span>{`${t('topology.d.port')} ${c.pa || '?'} – ${c.pb || '?'}`}{c.name && <span className="text-gray-500"> · {c.name}</span>}</span></label>); })}</div>
        <ModalFooter>
          {form.id && <button type="button" className="btn-secondary mr-auto" disabled={busy} title={t('topology.bundle.dropHint')} onClick={() => send(async () => { await api.delete(`${base}/${form.id}`); })}><Ungroup size={16} /> {t('topology.ungroup')}</button>}
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner size={14} />} {t('common.save')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}

export function NameEdit({ name, onSave }) {
  const { t } = useTranslation();
  const [v, setV] = useState(null), [busy, setBusy] = useState(false);
  if (v === null) return (
    <button type="button" className="group flex items-start gap-1.5 text-left font-semibold leading-tight hover:text-brand-300" title={t('topology.rename')} onClick={() => setV(name)}>
      <span className="min-w-0 break-words">{name}</span><Pencil size={13} className="mt-0.5 flex-shrink-0 text-gray-500 group-hover:text-brand-300" /></button>
  );
  const save = async () => {
    if (!v.trim() || v.trim() === name) { setV(null); return; }
    setBusy(true); if (await onSave(v.trim())) setV(null); setBusy(false);
  };
  return (
    <div className="flex gap-1.5">
      <input autoFocus className="input !py-1 !px-2 flex-1 min-w-0" maxLength={100} value={v} aria-label={t('topology.rename')} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); setV(null); } }} />
      <button type="button" className="btn-primary !p-1.5" disabled={busy} aria-label={t('common.save')} title={t('common.save')} onClick={save}>{busy ? <Spinner size={14} /> : <Check size={14} />}</button>
      <button type="button" className="btn-secondary !p-1.5" aria-label={t('common.cancel')} title={t('common.cancel')} onClick={() => setV(null)}><X size={14} /></button>
    </div>
  );
}

// Potvrda pre svakog skeniranja. Prinudno (samo superadmin) brise rucne izmene mape
export function ScanDialog({ location, own, layout, superadmin, onScan, onClose }) {
  const { t } = useTranslation();
  const [force, setForce] = useState(false);
  return (
    <Modal open onClose={onClose} title={t('topology.scanTitle', { location })}>
      <div className="space-y-4 text-sm">
        <p className="text-gray-300">{t('topology.scanText', { location })}</p>
        {superadmin && <label className="flex items-start gap-2 text-gray-300 cursor-pointer"><input type="checkbox" className="mt-0.5" checked={force} onChange={e => setForce(e.target.checked)} />
          <span>{t('topology.scanForce')}<span className="block text-xs text-gray-500 mt-0.5">{t('topology.scanForceHint')}</span></span></label>}
        {force && <div className="flex gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-red-200"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div><p>{t('topology.scanLoses')}</p><ul className="list-disc pl-4 mt-1 space-y-0.5">
            <li>{t('topology.loseLinks', { n: own.links })}</li><li>{t('topology.loseDevices', { n: own.devices })}</li><li>{t('topology.loseMoved', { n: own.moved })}</li><li>{t(layout ? 'topology.loseLayout' : 'topology.loseRoot')}</li></ul></div></div>}
        <ModalFooter>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className={force ? 'btn-danger' : 'btn-primary'} onClick={() => onScan(force)}><ScanSearch size={16} /> {t(force ? 'topology.scanForceGo' : 'topology.scan')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}

export function EditsList({ tid, rows, over, locName, nameOf, onChanged, onClose }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(null), [error, setError] = useState('');
  const back = async r => {
    setBusy(r); setError('');
    try {
      if (r.type) await api.put(`/tenants/${tid}/topology/node`, { node: r.node, ...{ hidden: { hidden: false }, moved: { location: null }, same: { same: null } }[r.type] });
      else await api.post(`/tenants/${tid}/topology/links/reset`, { a: r.a, b: r.b, n: r.n });
      await onChanged(); } catch { setError(t('topology.saveError')); }
    setBusy(null);
  };
  return (
    <Modal open onClose={onClose} title={t('topology.edits')}>
      <div className="space-y-3 text-sm">
        {error && <Alert type="error" message={error} />}
        <p className="text-xs text-gray-500">{t('topology.editsHint')}</p>
        {!rows.length && !over.length && <p className="text-gray-400">{t('topology.editsNone')}</p>}
        <ul className="divide-y divide-gray-800">{over.map(o => { const I = { hidden: EyeOff, moved: ArrowLeftRight, same: Equal }[o.type]; return (
          <li key={`${o.type}|${o.node}`} className="flex items-center gap-3 py-2">
            <I size={14} className="text-brand-400 flex-shrink-0" />
            <div className="flex-1 min-w-0"><div className="break-words">{o.name}</div><div className="text-xs text-gray-500">{t(`topology.over.${o.type}`, { map: locName(o.location ?? ''), name: o.target })}</div></div>
            <button type="button" className="btn-secondary !text-xs flex-shrink-0" disabled={!!busy} onClick={() => back(o)}>{busy === o ? <Spinner size={13} /> : <RotateCcw size={14} />} {t('topology.reset')}</button>
          </li>); })}{rows.map(r => (
          <li key={`${r.a}|${r.b}|${r.n}`} className="flex items-center gap-3 py-2">
            {r.hidden ? <Trash2 size={14} className="text-red-400 flex-shrink-0" /> : <Link2 size={14} className="text-brand-400 flex-shrink-0" />}
            <div className="flex-1 min-w-0"><div className="break-words">{nameOf(r.a)}{r.pa ? ` (${r.pa})` : ''} – {nameOf(r.b)}{r.pb ? ` (${r.pb})` : ''}</div><div className="text-xs text-gray-500">{t(r.hidden ? 'topology.linkHidden' : 'topology.proof.manual')}</div></div>
            <button type="button" className="btn-secondary !text-xs flex-shrink-0" disabled={!!busy} onClick={() => back(r)}>{busy === r ? <Spinner size={13} /> : <RotateCcw size={14} />} {t('topology.reset')}</button>
          </li>))}</ul>
      </div>
    </Modal>
  );
}

// Sta je poslednje skeniranje naslo drugacije od prethodnog
// waits: skeniranje jos nije upisano na mapu, ceka potvrdu (SCAN_REVIEW_V1)
export function ChangesList({ rows, waits, onSettle, canShow, onShow, onClose }) {
  const { t } = useTranslation(), [busy, setBusy] = useState(false);
  const settle = async ok => { setBusy(true); if (await onSettle(ok)) onClose(); else setBusy(false); };
  const icon = { added: [Plus, 'text-green-400'], removed: [Minus, 'text-red-400'], port: [ArrowLeftRight, 'text-yellow-400'] };
  const end = (id, name) => (canShow(id) ? <button type="button" className="text-left text-brand-400 hover:text-brand-300 break-words" onClick={() => onShow(id)}>{name}</button> : <span>{name || t('topology.hiddenSwitch')}</span>);
  return (
    <Modal open onClose={onClose} title={t(waits ? 'topology.review' : 'topology.changes')}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-gray-500">{t(waits ? 'topology.reviewHint' : 'topology.changesHint')}</p>
        <ul className="divide-y divide-gray-800">{rows.map((c, i) => { const [I, cls] = icon[c.type]; return (
          <li key={i} className="flex items-start gap-3 py-2">
            <I size={14} className={`${cls} flex-shrink-0 mt-0.5`} />
            <div className="flex-1 min-w-0">
              <div className="break-words">{end(c.a, c.an)}{c.pa ? ` (${c.pa})` : ''} – {end(c.b, c.bn)}{c.pb ? ` (${c.pb})` : ''}</div>
              <div className="text-xs text-gray-500">{t(`topology.change.${c.type}`)}{c.type === 'port' && `: ${[c.oa !== c.pa && c.oa && `${c.an} ${c.oa} → ${c.pa}`, c.ob !== c.pb && c.ob && `${c.bn} ${c.ob} → ${c.pb}`].filter(Boolean).join(', ')}`}{c.manual && ` · ${t('topology.changeManual')}`}</div>
            </div>
          </li>); })}</ul>
        {!rows.length && <Empty icon={ScanSearch} title={t('topology.changesNone')} />}
        {waits && <ModalFooter>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => settle(false)}>{t('topology.reviewReject')}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => settle(true)}><Check size={16} /> {t('topology.reviewAccept')}</button>
        </ModalFooter>}
      </div>
    </Modal>
  );
}

// Uredjaji van nadzora koje je naslo skeniranje: upis u Mrezne uredjaje (TOPOLOGY_LIST_V1)
const looksAp = n => /^(u|w|i)?ap[-_ ]?\d|[-_ ]ap[-_ ]?\d*$|access point/i.test(n);
export function ListForm({ tid, nodes, location, onDone, onClose }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(() => nodes.map(n => ({ node: n.id, on: true, name: n.name, ip: n.ip, kind: ['router', 'switch', 'ap'].includes(n.kind) ? n.kind : looksAp(n.name) ? 'ap' : 'other' })));
  const { busy, error, setError, send } = useSend(onDone);
  const set = (i, ch) => setRows(p => p.map((r, k) => (k === i ? { ...r, ...ch } : r)));
  const on = rows.filter(r => r.on), all = on.length === rows.length;
  const save = () => {
    if (!on.length) return;
    if (on.some(r => !r.name.trim())) { setError(t('topology.nameNeeded')); return; }
    send(() => api.post(`/tenants/${tid}/topology/list`, { devices: on.map(({ node, name, kind }) => ({ node, name, kind })) }).then(r => ({ data: { id: r.data.ids.length === 1 ? r.data.ids[0] : null } })));
  };
  return (
    <Modal open onClose={onClose} title={t('topology.toList')}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save(); }}>
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        <p className="text-sm text-gray-300">{t('topology.toListText', { location })}</p>
        {rows.length > 1 && <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer w-max"><input type="checkbox" checked={all} onChange={() => setRows(p => p.map(r => ({ ...r, on: !all })))} /> {t('topology.toListAll', { n: on.length, total: rows.length })}</label>}
        <ul className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">{rows.map((r, i) => (
          <li key={r.node} className={`flex items-center gap-3 ${r.on ? '' : 'opacity-50'}`}>
            {rows.length > 1 && <input type="checkbox" checked={r.on} aria-label={r.name} onChange={e => set(i, { on: e.target.checked })} />}
            <input className="input flex-1 min-w-0" maxLength={100} value={r.name} disabled={!r.on} title={r.ip || undefined} aria-label={t('topology.groupName')} onChange={e => set(i, { name: e.target.value })} />
            <div className="w-36 flex-shrink-0"><Select className="input" value={r.kind} disabled={!r.on} aria-label={t('topology.kindLabel')} onChange={e => set(i, { kind: e.target.value })}>{['switch', 'router', 'ap', 'other'].map(k => <option key={k} value={k}>{t(`topology.kind.${k}`)}</option>)}</Select></div>
          </li>))}</ul>
        <p className="text-xs text-gray-500">{t('topology.toListHint')}</p>
        <ModalFooter>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy || !on.length} onClick={save}>{busy && <Spinner size={14} />} {t('topology.toListSave')}{rows.length > 1 && ` (${on.length})`}</button>
        </ModalFooter>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

// Uredjaj van nadzora je zapravo ovaj iz nadzora
export function SameForm({ tid, node, devices, onDone, onClose }) {
  const { t } = useTranslation();
  const [pick, setPick] = useState('');
  const { busy, error, setError, send } = useSend(onDone);
  const save = () => { if (!pick) { setError(t('topology.pickFree')); return; } send(() => api.put(`/tenants/${tid}/topology/node`, { node: node.id, same: pick }).then(() => ({ data: { id: pick } }))); };
  return (
    <Modal open onClose={onClose} title={t('topology.sameTitle', { name: node.name })}>
      <div className="space-y-4">
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        <p className="text-sm text-gray-300">{t('topology.sameText', { name: node.name })}</p>
        <div><label className="label">{t('topology.sameDevice')}</label>
          <Select search className="input" value={pick} onChange={e => setPick(e.target.value)}><option value="">{t('topology.pickDevice')}</option>{devices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>
        <ModalFooter>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner size={14} />} {t('common.save')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}
