// src/pages/inventory/Writeoff.jsx -- INVENTORY_WRITEOFF_V1: otpis u dva koraka (pravila u services/inventory_writeoff.py)
import React, { useState } from 'react';
import { Archive, PackageX, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, DateInput, Modal, Spinner } from '../../components/ui';
import { fmtDay } from '../../utils/inventoryKinds';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// koraci dostupni za status: [to, ikona, kljuc natpisa]
export const offSteps = (d) => ({
  free: [['writeoff', Archive, 'mark']], service: [['writeoff', Archive, 'mark']], assigned: [['writeoff', Archive, 'mark']],
  writeoff: [['retired', PackageX, 'retire'], ['free', Undo2, 'toFree']], retired: [['writeoff', Undo2, 'undo']],
}[d.status] || []);
export const offReady = (d) => !d.holder;     // zaduzen uredjaj prvo mora da se razduzi
const name = (d) => [d.assetId, [d.manufacturer, d.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || '—';

// what: { to, devices }
export default function WriteoffModal({ base, what, onDone, onClose }) {
  const { t } = useTranslation();
  const { to, devices } = what;
  const back = to === 'free' || (to === 'writeoff' && devices[0].status === 'retired');
  const key = back ? (to === 'free' ? 'toFree' : 'undo') : to === 'retired' ? 'retire' : 'mark';
  const [note, setNote] = useState((devices.length === 1 && devices[0].writeoffNote) || '');
  const [day, setDay] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try {
      await api.post(`${base}/writeoff`, { ids: devices.map(d => d.id), to, ...(back ? {} : { note }), ...(to === 'retired' ? { day } : {}) });
      onDone(to); onClose();
    } catch (e) {
      setError(e.response?.status === 405 || e.response?.data?.detail === 'Not Found' ? t('inventory.off.oldServer') : e.response?.data?.detail || t('inventory.saveError'));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={t(`inventory.off.${key}`)} footer={<>
      <button className="btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
      <button className={to === 'retired' ? 'btn-danger' : 'btn-primary'} onClick={save} disabled={busy || (to === 'retired' && !day)}>{busy ? <Spinner size={14} /> : t(`inventory.off.${key}`)}</button>
    </>}>
      <div className="space-y-4">
        {error && <Alert type="error" message={error} />}
        <p className="text-sm text-gray-400">{t(`inventory.off.${key}Hint`)}</p>
        <ul className="border border-gray-800 rounded-lg divide-y divide-gray-800/60 max-h-[30vh] overflow-y-auto text-sm">
          {devices.map(d => (
            <li key={d.id} className="px-3 py-2 text-gray-200">{name(d)}
              <span className="block text-xs text-gray-500">{[t(`inventory.kind.${d.kind}`), d.location, d.writeoffOn && t('inventory.off.since', { day: fmtDay(d.writeoffOn) }), devices.length > 1 && d.writeoffNote].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
        {to === 'retired' && <div className="max-w-[12rem]">
          <label className="label">{t('inventory.off.date')}</label>
          <DateInput required max={today()} value={day} onChange={e => setDay(e.target.value)} />
        </div>}
        {!back && <div>
          <label className="label">{t('inventory.off.note')}</label>
          <input className="input" maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder={t('inventory.off.notePh')} />
          {devices.length > 1 && <p className="text-xs text-gray-500 mt-1">{t('inventory.off.noteMany')}</p>}
        </div>}
      </div>
    </Modal>
  );
}
