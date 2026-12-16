// src/pages/inventory/DeviceForm.jsx -- INVENTORY_V1: dodavanje, izmena i kopiranje uredjaja
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Select, Spinner } from '../../components/ui';
import { KINDS, STATUSES } from '../../utils/inventoryXlsx';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const EMPTY = { assetId: '', kind: 'LT', status: 'free', holder: '', holderKind: 'person', location: '', department: '', manufacturer: '',
  model: '', serialNumber: '', cpu: '', ram: '', disk: '', os: '', enteredOn: '', notes: '' };

export default function DeviceForm({ base, device, copy, refs, onSave, onClose }) {
  const { t } = useTranslation();
  const isEdit = !!device && !copy;
  const [f, setF] = useState(() => {
    const d = device ? Object.fromEntries(Object.keys(EMPTY).map(k => [k, device[k] ?? EMPTY[k]])) : { ...EMPTY };
    if (d.enteredOn) d.enteredOn = String(d.enteredOn).slice(0, 10);
    // kopija: ista konfiguracija, nov ID, bez serijskog broja i korisnika
    return isEdit ? d : { ...d, assetId: '', serialNumber: '', holder: '', holderKind: 'person', status: 'free', enteredOn: today() };
  });
  const [autoId, setAutoId] = useState(!isEdit);   // predlozen ID prati vrstu i datum dok ga korisnik ne promeni
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!autoId || !f.enteredOn) return undefined;
    let off = false;
    api.get(`${base}/next-id`, { params: { kind: f.kind, day: f.enteredOn } })
      .then(r => { if (!off) set('assetId', r.data.assetId); }).catch(() => {});
    return () => { off = true; };
  }, [autoId, f.kind, f.enteredOn, base]);

  const setHolder = (v) => setF(p => {
    const hit = refs.find(r => ['person', 'place'].includes(r.kind) && r.name.toLowerCase() === v.trim().toLowerCase());
    return { ...p, holder: v, holderKind: hit?.kind || p.holderKind, status: v.trim() && p.status === 'free' ? 'assigned' : p.status };
  });
  const noHolder = f.status === 'free' || f.status === 'retired';
  const setStatus = (v) => setF(p => ({ ...p, status: v, ...(v === 'free' || v === 'retired' ? { holder: '' } : {}) }));
  const known = (k) => refs.some(r => (k === 'holder' ? r.kind === f.holderKind : r.kind === k) && r.name.toLowerCase() === f[k].trim().toLowerCase());

  const save = async () => {
    setSaving(true); setError('');
    try {
      if (isEdit) await api.put(`${base}/devices/${device.id}`, f); else await api.post(`${base}/devices`, f);
      onSave();
    } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false); }
  };

  const input = (k, props = {}) => (
    <div>
      <label className="label">{t(`inventory.f.${k}`)}</label>
      <input className="input" value={f[k]} maxLength={200} onChange={e => set(k, e.target.value)} {...props} />
    </div>
  );
  const pick = (k, kinds, props = {}) => (
    <div>
      {input(k, { list: `inv-${k}`, autoComplete: 'off', ...props })}
      <datalist id={`inv-${k}`}>{refs.filter(r => kinds.includes(r.kind)).map(r => <option key={r.id} value={r.name} />)}</datalist>
      {f[k].trim() && !known(k) && <p className="text-xs text-gray-500 mt-1">{t('inventory.willAdd')}</p>}
    </div>
  );

  return (
    <div className="space-y-4">
      {error && <Alert type="error" message={error} />}
      <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('inventory.f.kind')}</label>
              <Select className="input" value={f.kind} onChange={e => set('kind', e.target.value)}>
                {KINDS.map(k => <option key={k} value={k}>{t(`inventory.kind.${k}`)}</option>)}
              </Select>
            </div>
            {input('enteredOn', { type: 'date' })}
          </div>
          {input('assetId', { onChange: e => { setAutoId(false); set('assetId', e.target.value); } })}
          <div className="grid grid-cols-2 gap-3">{input('manufacturer')}{input('model')}</div>
          {input('serialNumber')}
          <div className="grid grid-cols-2 gap-3">{input('cpu')}{input('ram')}{input('disk')}{input('os')}</div>
        </div>
        <div className="space-y-3">
          <div>
            <label className="label">{t('inventory.f.status')}</label>
            <Select className="input" value={f.status} onChange={e => setStatus(e.target.value)}>
              {STATUSES.map(s => <option key={s} value={s}>{t(`inventory.status.${s}`)}</option>)}
            </Select>
            {noHolder && <p className="text-xs text-gray-500 mt-1">{t('inventory.noHolderHint')}</p>}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">{pick('holder', ['person', 'place'], { onChange: e => setHolder(e.target.value), disabled: f.status === 'retired' })}</div>
            <div>
              <label className="label">{t('inventory.f.holderKind')}</label>
              <Select className="input" value={f.holderKind} disabled={noHolder} onChange={e => set('holderKind', e.target.value)}>
                <option value="person">{t('inventory.holderKind.person')}</option>
                <option value="place">{t('inventory.holderKind.place')}</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">{pick('location', ['location'])}{pick('department', ['department'])}</div>
          <div>
            <label className="label">{t('inventory.f.notes')}</label>
            <textarea className="input h-24 resize-none" value={f.notes} maxLength={4000} onChange={e => set('notes', e.target.value)} />
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={14} /> : t('common.save')}</button>
      </div>
    </div>
  );
}
