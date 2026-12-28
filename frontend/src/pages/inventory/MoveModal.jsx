// src/pages/inventory/MoveModal.jsx -- INVENTORY_FIRMS_V1: prenos uredjaja, rezervnog dela ili licence u drugu firmu
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Modal, ModalFooter, Select, Spinner } from '../../components/ui';
import { specList } from '../../utils/inventoryKinds';

export const canMove = (d) => ['free', 'service'].includes(d.status) && !d.holder;

// what: { device? } = izbor uredjaja (sa vec oznacenim), { part } ili { lic }
export default function MoveModal({ base, what, targets, devices, onDone, onClose }) {
  const { t } = useTranslation();
  const { device, part, lic } = what;
  const [to, setTo] = useState(targets.length === 1 ? targets[0].id : '');
  const [picked, setPicked] = useState(device ? [device.id] : []);
  const [query, setQuery] = useState('');
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const pool = useMemo(() => devices.filter(canMove), [devices]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = pool.filter(d => {
    const text = [d.assetId, t(`inventory.kind.${d.kind}`), d.manufacturer, d.model, ...specList(d, t), d.location, d.serialNumber].filter(Boolean).join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  }).sort((a, b) => (b.id === device?.id) - (a.id === device?.id));
  const ids = picked.filter(id => pool.some(d => d.id === id));
  const n = /^\d+$/.test(qty) ? Number(qty) : 0;
  const ready = to && (part ? n > 0 && n <= part.quantity : lic ? !lic.used : ids.length > 0);
  const go = async () => {
    setBusy(true); setError('');
    const body = part ? { parts: [{ id: part.id, quantity: qty }] } : lic ? { licenses: [lic.id] } : { devices: ids };
    try { setDone((await api.post(`${base}/move`, { to, ...body })).data); onDone(); } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); }
    setBusy(false);
  };
  if (done) return (
    <Modal open onClose={onClose} title={t('inventory.firm.move')}>
      <div className="space-y-3">
        <Alert type="success" message={t('inventory.firm.moved', { to: done.to, items: done.items.join(', ') })} />
        {done.renamed.length > 0 && <Alert type="warning" message={`${t('inventory.firm.renamed')} ${done.renamed.map(x => `${x.from} → ${x.to}`).join(', ')}`} />}
        {done.released > 0 && <p className="text-sm text-gray-400">{t('inventory.firm.released', { n: done.released })}</p>}
        <ModalFooter><button className="btn-primary" onClick={onClose}>{t('common.close')}</button></ModalFooter>
      </div>
    </Modal>
  );
  return (
    <Modal open onClose={busy ? () => {} : onClose} size={part || lic ? undefined : 'xl'} title={part || lic ? `${t('inventory.firm.move')}: ${(part || lic).name}` : t('inventory.firm.move')}>
      <div className="space-y-4">
        {error && <Alert type="error" message={error} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label">{t('inventory.firm.to')}</label>
            <Select className="input" value={to} onChange={e => setTo(e.target.value)}>
              <option value="">—</option>{targets.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select></div>
          {part && <div><label className="label">{t('inventory.f.quantity')}</label>
            <input className="input" type="number" min={1} max={part.quantity} value={qty} onChange={e => setQty(e.target.value)} />
            <p className={n > part.quantity ? 'text-xs text-red-400 mt-1' : 'text-xs text-gray-500 mt-1'}>{t('inventory.firm.stock', { n: part.quantity })}</p></div>}
        </div>
        {!part && !lic && <>
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
              <input className="input pl-8 py-1.5 text-sm" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            <span className="text-sm text-gray-400 whitespace-nowrap">{t('inventory.doc.selected', { count: ids.length })}</span>
          </div>
          <div className="border border-gray-800 rounded-lg h-[36vh] overflow-y-auto divide-y divide-gray-800/60">
            {shown.length === 0 && <p className="text-sm text-gray-600 p-3">{t('inventory.firm.noFree')}</p>}
            {shown.map(d => (
              <label key={d.id} className="flex items-start gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-800/50">
                <input type="checkbox" className="mt-1" checked={ids.includes(d.id)} onChange={() => setPicked(p => (p.includes(d.id) ? p.filter(x => x !== d.id) : [...p, d.id]))} />
                <span className="min-w-0"><span className="text-gray-200">{d.assetId || '—'} · {[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}</span>
                  <span className="block text-xs text-gray-500">{[t(`inventory.kind.${d.kind}`), ...specList(d, t), d.status === 'service' && t('inventory.status.service')].filter(Boolean).join(' · ')}</span></span>
              </label>
            ))}
          </div>
        </>}
        {lic?.used > 0 && <Alert type="warning" message={t('inventory.firm.licUsed', { n: lic.used })} />}
        <p className="text-xs text-gray-500">{t(part ? 'inventory.firm.partHint' : lic ? 'inventory.firm.licHint' : 'inventory.firm.deviceHint')}</p>
        <ModalFooter>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn-primary" disabled={busy || !ready} onClick={go}>{busy ? <Spinner size={14} /> : t('inventory.firm.moveBtn')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}
