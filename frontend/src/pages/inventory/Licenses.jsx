// src/pages/inventory/Licenses.jsx -- INVENTORY_LICENSES_V1 (17.12.2026): licence za softver
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Copy, Eye, EyeOff, KeyRound, Pencil, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, ConfirmDialog, Empty, Modal, ModalFooter, Select, Spinner, Table, DateInput } from '../../components/ui';
import { fmtDay } from '../../utils/inventoryKinds';
import PurchaseStep, { Steps } from './PurchaseStep';
import DeviceInput, { findDevice, today } from './DeviceInput';

const DASH = <span className="text-gray-600">—</span>;
const EMPTY = { name: '', manufacturer: '', vendor: '', seats: '', purchasedOn: '', renewal: 'none', expiresOn: '', notes: '' };
const isOver = (l) => l.seats != null && l.used > l.seats;

// licence na uredjaju (otvoren red uredjaja)
export function DeviceLicenses({ url, stamp }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let off = false;
    api.get(url).then(r => !off && setRows(r.data)).catch(() => !off && setRows([]));
    return () => { off = true; };
  }, [url, stamp]);
  if (!rows.length) return null;
  return (
    <div>
      <div className="text-gray-400 mb-1">{t('inventory.tab.licenses')}</div>
      <ul className="space-y-1">{rows.map(a => (
        <li key={a.id} className="flex flex-wrap gap-x-3 text-gray-300"><span>{a.license}</span><span className="text-gray-500">{fmtDay(a.assignedOn)}</span>{a.holder && <span>{a.holder}</span>}</li>
      ))}</ul>
    </div>
  );
}

function Key({ url }) {
  const { t } = useTranslation();
  const [key, setKey] = useState(null);
  const [msg, setMsg] = useState('');
  const toggle = async () => {
    if (key != null) { setKey(null); return; }
    setMsg('');
    try { setKey((await api.get(url)).data.key || ''); } catch (e) { setMsg(e.response?.data?.detail || t('common.error')); }
  };
  // clipboard API ne postoji na http adresi, pa se tekst samo oznaci
  const copy = async (e) => {
    const el = e.currentTarget.parentElement.querySelector('[data-key]');
    try { await navigator.clipboard.writeText(key); setMsg(t('inventory.lic.copied')); } catch {
      window.getSelection().selectAllChildren(el);
      setMsg(document.execCommand('copy') ? t('inventory.lic.copied') : t('inventory.lic.copyManual'));
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {key != null ? <span data-key="" className="font-mono text-gray-200 whitespace-pre-line break-all">{key}</span> : '•••••'}
      <button className="btn-ghost py-0.5 px-1.5" title={t(key == null ? 'inventory.lic.showKey' : 'inventory.lic.hideKey')} onClick={toggle}>{key == null ? <Eye size={13} /> : <EyeOff size={13} />}</button>
      {key != null && <button className="btn-ghost py-0.5 px-1.5" title={t('inventory.lic.copy')} onClick={copy}><Copy size={13} /></button>}
      {msg && <span className="text-gray-500">{msg}</span>}
    </span>
  );
}

function Details({ base, lic, Holder, canManage, reload, onError }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const url = `${base}/licenses/${lic.id}`;
  const load = useCallback(() => api.get(`${url}/assignments`).then(r => setRows(r.data)).catch(() => setRows([])), [url]);
  useEffect(() => { load(); }, [load, lic.used, lic.updatedAt]);
  const release = async (a) => {
    let err = '';
    try { await api.delete(`${url}/assignments/${a.id}`); } catch (e) { err = e.response?.data?.detail || t('inventory.saveError'); }
    await Promise.all([load(), reload()]);
    if (err) onError(err);
  };
  return (
    <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2 text-xs max-w-[66rem]">
      <div className="space-y-1.5 text-gray-400">
        <div>{t('inventory.f.licenseKey')}: {!lic.hasKey ? DASH : canManage ? <Key key={lic.updatedAt} url={`${url}/key`} /> : t('inventory.lic.keyHidden')}</div>
        <div>{t('inventory.buy.one')}: {lic.purchase ? <span className="text-gray-200">{lic.purchase}</span> : DASH}</div>
        <div>{t('inventory.f.notes')}: {lic.notes ? <span className="text-gray-200 whitespace-pre-line">{lic.notes}</span> : DASH}</div>
      </div>
      <div>
        <div className="text-gray-400 mb-1">{t('inventory.lic.assigned')}</div>
        {!rows ? <Spinner size={14} /> : !rows.length ? <div className="text-gray-600">{t('inventory.lic.noAssigned')}</div> : (
          <ul className="space-y-1">{rows.map(a => (
            <li key={a.id} className={`flex flex-wrap items-center gap-x-3 ${a.releasedOn ? 'text-gray-500' : 'text-gray-300'}`}>
              {a.deviceId && <span>{[a.assetId, a.device].filter(Boolean).join(' · ') || '—'}</span>}
              {a.holder && <Holder name={a.holder} kind={a.holderKind} />}
              <span className="text-gray-500">{fmtDay(a.assignedOn)}{a.releasedOn ? ` – ${fmtDay(a.releasedOn)}` : ''}</span>
              {!a.releasedOn && a.deviceStatus === 'retired' && <span className="text-yellow-400">{t('inventory.lic.onRetired')}</span>}
              {canManage && !a.releasedOn && <button className="btn-ghost py-0.5 px-1.5" title={t('inventory.lic.release')} onClick={() => release(a)}><X size={13} /></button>}
            </li>
          ))}</ul>
        )}
      </div>
    </div>
  );
}

function LicenseForm({ base, lic, purchases, reload, onSave, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState(() => ({ ...Object.fromEntries(Object.keys(EMPTY).map(k => [k, lic?.[k] ?? EMPTY[k]])), expiresOn: lic?.nextOn ?? '' }));
  const [step, setStep] = useState(1);
  const buy = useRef({});
  const [key, setKey] = useState(lic?.hasKey ? null : '');   // null = sacuvan kljuc se ne dira
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    if (!lic) {   // sve provere pre drugog koraka, bez upisa
      try { await api.post(`${base}/licenses`, { ...f, key }, { params: { check: true } }); setStep(2); } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); }
      setSaving(false);
      return;
    }
    // datum koji nije diran ostaje pocetni (izracunati sledeci datum bi 31. pretvorio u 28.)
    const body = { ...f, ...(f.expiresOn === (lic.nextOn ?? '') ? { expiresOn: f.renewal === 'none' ? lic.nextOn : lic.expiresOn } : {}), ...(key == null ? {} : { key }) };
    try {
      await api.put(`${base}/licenses/${lic.id}`, { ...body, baseRev: lic.rev });
      onSave();
    } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false); }
  };
  const input = (k, props = {}) => (
    <div>
      <label className="label">{t(`inventory.f.${k}`)}</label>
      {k === 'purchasedOn' ? <DateInput value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...props} />
       : <input className="input" maxLength={200} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...props} />}
    </div>
  );
  if (step === 2) return (
    <PurchaseStep memo={buy} base={base} purchases={purchases} reload={reload} prefill={{ vendor: f.vendor, purchasedOn: f.purchasedOn }} onBack={() => setStep(1)} onDone={onSave}
      summary={[t('inventory.buy.type.license'), f.name].join(' · ')} submit={purchaseId => api.post(`${base}/licenses`, { ...f, key, purchaseId })} />
  );
  return (
    <div className="space-y-4">
      {!lic && <Steps at={1} />}
      {error && <Alert type="error" message={error} />}
      <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
        <div className="space-y-3">
          {input('name', { autoFocus: true, placeholder: t('inventory.lic.namePh') })}
          <div className="grid grid-cols-2 gap-3">{input('manufacturer')}{input('vendor')}</div>
          <div>
            <label className="label">{t('inventory.f.licenseKey')}</label>
            {key == null ? (
              <div className="flex items-center gap-3 text-sm text-gray-400 py-1.5">{t('inventory.lic.keySaved')}
                <button className="btn-secondary py-1 px-2.5 text-xs" onClick={() => setKey('')}>{t('inventory.lic.replaceKey')}</button></div>
            ) : <>
              <textarea className="input h-20 resize-none font-mono text-sm" maxLength={2000} value={key} spellCheck={false} autoComplete="off" onChange={e => setKey(e.target.value)} />
              {lic?.hasKey && !key.trim() && <p className="text-xs text-yellow-400 mt-1">{t('inventory.lic.keyWillClear')} <button className="text-brand-400 hover:text-brand-300" onClick={() => setKey(null)}>{t('inventory.lic.keepKey')}</button></p>}
            </>}
          </div>
        </div>
        <div className="space-y-3">
          {input('seats', { type: 'number', min: 1, step: 1, placeholder: t('inventory.lic.seatsPh') })}
          {input('purchasedOn')}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('inventory.f.renewal')}</label>
              <Select className="input" value={f.renewal} onChange={e => setF({ ...f, renewal: e.target.value })}>
                {['none', 'month', 'year'].map(k => <option key={k} value={k}>{t(`inventory.renewal.${k}`)}</option>)}
              </Select>
            </div>
            <div>
              <label className="label">{t(f.renewal === 'none' ? 'inventory.lic.expires' : 'inventory.lic.next')}</label>
              <DateInput value={f.expiresOn} onChange={e => setF({ ...f, expiresOn: e.target.value })} />
            </div>
          </div>
          <p className="text-xs text-gray-500">{t(f.renewal === 'none' ? 'inventory.lic.expiresHint' : 'inventory.lic.nextHint')}</p>
          <div>
            <label className="label">{t('inventory.f.notes')}</label>
            <textarea className="input h-20 resize-none" maxLength={4000} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
          </div>
        </div>
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || !f.name.trim()}>{saving ? <Spinner size={14} /> : t(lic ? 'common.save' : 'inventory.step.next')}</button>
      </ModalFooter>
    </div>
  );
}

function AssignForm({ base, lic, devices, refs, onSave, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ device: '', holder: '', holderKind: 'person', day: today() });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const people = refs.filter(r => ['person', 'place'].includes(r.kind));
  const same = (r, v) => r.name.toLowerCase() === v.trim().toLowerCase();
  const dev = findDevice(devices, f.device);
  const save = async () => {
    setSaving(true); setError('');
    try { await api.post(`${base}/licenses/${lic.id}/assignments`, { deviceId: dev?.id, holder: f.holder, holderKind: f.holderKind, day: f.day }); onSave(); } catch (e) {
      setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false);
    }
  };
  return (
    <div className="space-y-3">
      {error && <Alert type="error" message={error} />}
      {lic.seats != null && lic.used >= lic.seats && <Alert type="warning" message={t('inventory.lic.full', { used: lic.used, seats: lic.seats })} />}
      <p className="text-xs text-gray-500">{t('inventory.lic.assignHint')}</p>
      <DeviceInput title={t('inventory.lic.device')} devices={devices} value={f.device} onChange={v => setF({ ...f, device: v })} />
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2">
          <label className="label">{t('inventory.doc.user')}</label>
          <input className="input" list="lic-holder" autoComplete="off" maxLength={200} value={f.holder}
            onChange={e => setF({ ...f, holder: e.target.value, holderKind: people.find(r => same(r, e.target.value))?.kind || f.holderKind })} />
          <datalist id="lic-holder">{people.map(r => <option key={r.id} value={r.name} />)}</datalist>
          {f.holder.trim() && !people.some(r => r.kind === f.holderKind && same(r, f.holder)) && <p className="text-xs text-gray-500 mt-1">{t('inventory.willAdd')}</p>}
        </div>
        <div>
          <label className="label">{t('inventory.f.holderKind')}</label>
          <Select className="input" value={f.holderKind} onChange={e => setF({ ...f, holderKind: e.target.value })}>
            <option value="person">{t('inventory.holderKind.person')}</option><option value="place">{t('inventory.holderKind.place')}</option>
          </Select>
        </div>
      </div>
      <div><label className="label">{t('inventory.doc.date')}</label><DateInput required value={f.day} onChange={e => setF({ ...f, day: e.target.value })} /></div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || (!dev && !f.holder.trim()) || (!!f.device.trim() && !dev)}>{saving ? <Spinner size={14} /> : t('inventory.lic.assign')}</button>
      </ModalFooter>
    </div>
  );
}

// form: null | { lic? } -- otvara je i dugme "Dodaj licencu" iz zaglavlja stranice
export default function Licenses({ base, rows, all, purchases, refs, devices, Holder, canManage, reload, form, setForm, onError, onMove, addButton }) {
  const { t } = useTranslation();
  const [assign, setAssign] = useState(null);
  const [del, setDel] = useState(null);
  const remove = async () => {
    const l = del;
    setDel(null);
    let err = '';
    try { await api.delete(`${base}/licenses/${l.id}`); } catch (e) { err = e.response?.data?.detail || t('inventory.saveError'); }
    await reload();
    if (err) onError(err);
  };
  const columns = [
    { key: 'name', label: t('inventory.f.name'), render: l => <div><div className={l.movedOut ? 'text-gray-500' : ''}>{l.name}</div>{l.movedFirm && <div className="text-xs text-gray-500">{t(l.movedOut ? 'inventory.firm.licTo' : 'inventory.firm.licFrom', { firm: l.movedFirm, day: fmtDay(l.movedOn) })}</div>}{l.manufacturer && <div className="text-xs text-gray-500">{l.manufacturer}</div>}</div> },
    { key: 'used', label: t('inventory.lic.seatsCol'), render: l => { const v = l.seats == null ? l.used : `${l.used} / ${l.seats}`; return isOver(l) ? <Badge color="red">{v}</Badge> : v; } },
    { key: 'vendor', fold: true, label: t('inventory.f.vendor'), render: l => l.vendor || DASH },
    { key: 'purchasedOn', fold: true, label: t('inventory.f.purchasedOn'), render: l => fmtDay(l.purchasedOn) || DASH },
    { key: 'nextOn', label: t('inventory.f.expiresOn'), render: l => (l.renewal === 'none' ? fmtDay(l.nextOn) || DASH : (
      <span className="inline-flex items-center gap-1.5" title={t('inventory.lic.renews')}><RefreshCw size={12} className="text-green-400" />{[t(`inventory.renewal.${l.renewal}`), fmtDay(l.nextOn)].filter(Boolean).join(' · ')}</span>
    )) },
    ...(canManage ? [{ key: 'actions', label: '', sortable: false, render: l => (
      <div className="flex justify-end">
        {!l.movedOut && <><button className="btn-ghost py-1 px-2" title={t('inventory.lic.assign')} onClick={() => setAssign(l)}><UserPlus size={14} /></button>
        {onMove && <button className="btn-ghost py-1 px-2" title={t('inventory.firm.move')} onClick={() => onMove(l)}><ArrowRightLeft size={14} /></button>}
        <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setForm({ lic: l })}><Pencil size={14} /></button></>}
        <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDel(l)}><Trash2 size={14} /></button>
      </div>
    ) }] : []),
  ];
  return (
    <>
      {rows.length === 0 ? <Empty icon={KeyRound} title={t(all.length ? 'inventory.lic.noMatch' : 'inventory.lic.empty')} subtitle={all.length ? null : t('inventory.lic.emptySub')} action={!all.length && addButton} /> : (
        <div className="card p-0 overflow-hidden">
          <Table fill resizeKey="inventory-licenses" columns={columns} rows={rows}
            card={l => ({ title: l.name, sub: [l.manufacturer, l.movedFirm && t(l.movedOut ? 'inventory.firm.licTo' : 'inventory.firm.licFrom', { firm: l.movedFirm, day: fmtDay(l.movedOn) })].filter(Boolean).join(' · '), meta: l.nextOn && columns.find(c => c.key === 'nextOn').render(l), badge: columns.find(c => c.key === 'used').render(l), shown: ['name', 'used', 'nextOn'] })}
            renderExpanded={l => <Details base={base} lic={l} Holder={Holder} canManage={canManage} reload={reload} onError={onError} />} />
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} size="xl" title={t(form?.lic ? 'inventory.lic.edit' : 'inventory.lic.addTitle')}>
        {form && <LicenseForm base={base} lic={form.lic} purchases={purchases} reload={reload} onSave={() => { setForm(null); reload(); }} onClose={() => setForm(null)} />}
      </Modal>
      <Modal open={!!assign} onClose={() => setAssign(null)} title={assign ? `${t('inventory.lic.assign')}: ${assign.name}` : ''}>
        {assign && <AssignForm base={base} lic={all.find(l => l.id === assign.id) || assign} devices={devices} refs={refs} onSave={() => { setAssign(null); reload(); }} onClose={() => setAssign(null)} />}
      </Modal>
      <ConfirmDialog open={!!del} danger title={t('inventory.lic.deleteTitle')} message={t('inventory.lic.deleteMsg', { name: del?.name })} onConfirm={remove} onCancel={() => setDel(null)} />
    </>
  );
}
