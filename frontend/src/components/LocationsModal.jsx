// src/components/LocationsModal.jsx -- LOCATIONS_V1 (25.12.2026): spisak lokacija, isti prozor na mapi mreze i u Mreznim uredjajima
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { Alert, Modal, ModalFooter, Spinner } from './ui';

// tenant: naziv u naslovu, kad se otvara iz spiska tenanata
// onDone(lista, promenjeni nazivi { stari: novi })
export default function LocationsModal({ tid, tenant, onDone, onClose }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null), [removed, setRemoved] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const next = useRef(0), box = useRef(null);
  const add = () => { next.current += 1; setRows(p => [...(p || []), { key: `+${next.current}`, old: null, name: '', devices: 0 }]); };
  useEffect(() => {
    let on = true;
    api.get(`/tenants/${tid}/locations`).then(({ data }) => {
      if (!on) return;
      setRows(data.map(l => ({ key: l.name, old: l.name, name: l.name, devices: l.devices, title: l.title && l.title !== l.name ? l.title : null })));
      if (!data.length) add();
    }).catch(() => on && setError(t('locations.loadError')));
    return () => { on = false; };
  }, [tid]);   // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = rows?.[rows.length - 1]?.old === null ? rows[rows.length - 1].key : null;
  useEffect(() => { if (fresh) box.current?.querySelector('li:last-child input')?.focus(); }, [fresh]);
  const move = (i, d) => setRows(p => { const n = [...p]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  const drop = r => { setRows(p => p.filter(x => x.key !== r.key)); if (r.old) setRemoved(p => [...p, r.old]); };
  const save = async () => {
    const list = rows.filter(r => r.old || r.name.trim());        // prazan nov red se preskace
    setBusy(true); setError('');
    try {
      const { data } = await api.put(`/tenants/${tid}/locations`, { rows: list.map(r => ({ old: r.old, name: r.name.trim() })), removed });
      onDone(data, Object.fromEntries(list.filter(r => r.old && r.old !== r.name.trim()).map(r => [r.old, r.name.trim()])));
    } catch (e) { const d = e.response?.data?.detail; setError(typeof d === 'string' ? d : t('locations.saveError')); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={tenant ? t('locations.titleOf', { name: tenant }) : t('locations.title')}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (rows && !busy) save(); }}>
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        <p className="text-xs text-gray-500">{t('locations.hint')}</p>
        {!rows ? !error && <Spinner /> : <ul ref={box} className="space-y-2">{rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <input className="input" maxLength={80} value={r.name} placeholder={t('locations.namePh')} aria-label={t('locations.name')} onChange={e => setRows(p => p.map(x => (x.key === r.key ? { ...x, name: e.target.value } : x)))} />
              {r.title && <p className="text-xs text-gray-500 mt-1">{t('locations.onMap', { name: r.title })}</p>}
            </div>
            <span className="w-20 flex-shrink-0 text-right text-xs text-gray-500 max-sm:hidden">{t('topology.devices', { count: r.devices })}</span>
            <button type="button" className="btn-secondary !p-2" disabled={!i} aria-label={t('topology.mapUp')} title={t('topology.mapUp')} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
            <button type="button" className="btn-secondary !p-2" disabled={i === rows.length - 1} aria-label={t('topology.mapDown')} title={t('topology.mapDown')} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
            <span title={r.devices ? t('locations.notEmpty') : t('common.delete')}><button type="button" className="btn-secondary !p-2 text-red-400" disabled={r.devices > 0} aria-label={t('common.delete')} onClick={() => drop(r)}><Trash2 size={14} /></button></span>
          </li>))}</ul>}
        {rows && <button type="button" className="btn-secondary" onClick={add}><Plus size={16} /> {t('locations.add')}</button>}
        <ModalFooter>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy || !rows} onClick={save}>{busy && <Spinner size={14} />} {t('common.save')}</button>
        </ModalFooter>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
