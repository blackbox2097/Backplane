// src/pages/inventory/DocumentForm.jsx -- INVENTORY_DOCS_V1: izdavanje reversa i razduzenja
import React, { useMemo, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { ModalFooter, Alert, Select, Spinner, DateInput } from '../../components/ui';
import { openPdf } from './documents';
import { specList } from '../../utils/inventoryKinds';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

// device (opciono) = uredjaj iz liste od kog je forma otvorena
export default function DocumentForm({ base, kind, device, devices, refs, company, onDone, onClose }) {
  const { t } = useTranslation();
  const issue = kind === 'issue';
  const [f, setF] = useState({ holder: device?.holder || '', holderKind: device?.holderKind || 'person', date: today(), location: '', department: '', after: 'free' });
  const [picked, setPicked] = useState(() => (device ? [device.id] : []));
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [doc, setDoc] = useState(null);
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const mine = (d) => !!f.holder.trim() && same(d.holder, f.holder) && d.holderKind === f.holderKind;

  const holders = useMemo(() => {   // za razduzenje: samo ko trenutno ima uredjaj
    const m = new Map();
    devices.forEach(d => d.holder && m.set(`${d.holderKind}:${d.holder}`, [d.holder, d.holderKind, (m.get(`${d.holderKind}:${d.holder}`)?.[2] || 0) + 1]));
    return [...m.entries()].sort((a, b) => a[1][0].localeCompare(b[1][0], 'sr'));
  }, [devices]);
  const pool = devices.filter(d => (issue ? !['writeoff', 'retired', 'moved'].includes(d.status) && (!d.holder || mine(d)) : mine(d)));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = pool.filter(d => {
    const text = [d.assetId, t(`inventory.kind.${d.kind}`), d.manufacturer, d.model, ...specList(d, t), d.location, d.serialNumber].filter(Boolean).join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  }).sort((a, b) => (b.id === device?.id) - (a.id === device?.id));   // uredjaj iz reda je na vrhu
  const ids = picked.filter(id => pool.some(d => d.id === id));   // promena korisnika moze da iskljuci vec izabrane
  const toggle = (id) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  const setHolder = (v) => {
    const hit = refs.find(r => ['person', 'place'].includes(r.kind) && same(r.name, v));
    setF(p => ({ ...p, holder: v, holderKind: hit?.kind || p.holderKind }));
  };
  const save = async () => {
    setSaving(true); setError('');
    try {
      const { data } = await api.post(`${base}/documents`, { kind, ...f, deviceIds: ids });
      setDoc(data); onDone();
    } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); }
    setSaving(false);
  };
  const pdf = () => openPdf(base, doc.id).catch(() => setError(t('inventory.doc.pdfError')));

  if (doc) return (
    <div className="space-y-4">
      {error && <Alert type="error" message={error} />}
      <Alert type="success" message={t('inventory.doc.created', { kind: t(`inventory.doc.${kind}`), number: doc.number })} />
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.close')}</button>
        <button className="btn-primary" onClick={pdf}><FileText size={15} /> {t('inventory.doc.open')}</button>
      </ModalFooter>
    </div>
  );

  const ref = (k) => (
    <div>
      <label className="label">{t(`inventory.f.${k}`)}</label>
      <input className="input" list={`doc-${k}`} autoComplete="off" maxLength={200} value={f[k]} onChange={e => set(k, e.target.value)} />
      <datalist id={`doc-${k}`}>{refs.filter(r => r.kind === k).map(r => <option key={r.id} value={r.name} />)}</datalist>
    </div>
  );
  return (
    <div className="space-y-4">
      {error && <Alert type="error" message={error} />}
      {!company?.saved && <Alert type="warning" message={t('inventory.doc.noCompany')} />}
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-5">
        <div className="space-y-3 lg:col-span-2">
          <p className="text-xs text-gray-500">{t(issue ? 'inventory.doc.issueHint' : 'inventory.doc.returnHint')}</p>
          {issue ? <>
            <div>
              <label className="label">{t('inventory.doc.user')}</label>
              <input autoFocus className="input" list="doc-holder" autoComplete="off" maxLength={200} value={f.holder} onChange={e => setHolder(e.target.value)} />
              <datalist id="doc-holder">{refs.filter(r => ['person', 'place'].includes(r.kind)).map(r => <option key={r.id} value={r.name} />)}</datalist>
              {f.holder.trim() && !refs.some(r => r.kind === f.holderKind && same(r.name, f.holder)) && <p className="text-xs text-gray-500 mt-1">{t('inventory.willAdd')}</p>}
            </div>
            <div>
              <label className="label">{t('inventory.f.holderKind')}</label>
              <Select className="input" value={f.holderKind} onChange={e => set('holderKind', e.target.value)}>
                <option value="person">{t('inventory.holderKind.person')}</option>
                <option value="place">{t('inventory.holderKind.place')}</option>
              </Select>
            </div>
          </> : (
            <div>
              <label className="label">{t('inventory.doc.user')}</label>
              <Select className="input" value={f.holder ? `${f.holderKind}:${f.holder}` : ''} onChange={e => {
                const h = holders.find(([k]) => k === e.target.value)?.[1];
                setF(p => ({ ...p, holder: h?.[0] || '', holderKind: h?.[1] || 'person' })); setPicked([]);
              }}>
                <option value="">{t('inventory.doc.pickUser')}</option>
                {holders.map(([k, [name, , n]]) => <option key={k} value={k}>{`${name} (${n})`}</option>)}
              </Select>
            </div>
          )}
          <div>
            <label className="label">{t('inventory.doc.date')}</label>
            <DateInput required max={today()} value={f.date} onChange={e => set('date', e.target.value)} />
          </div>
          {issue ? <div>
            <div className="grid grid-cols-2 gap-3">{ref('location')}{ref('department')}</div>
            <p className="text-xs text-gray-500 mt-1">{t('inventory.doc.keepLoc')}</p>
          </div> : (
            <div>
              <label className="label">{t('inventory.doc.after')}</label>
              <Select className="input" value={f.after} onChange={e => set('after', e.target.value)}>
                <option value="free">{t('inventory.status.free')}</option>
                <option value="service">{t('inventory.status.service')}</option>
                <option value="writeoff">{t('inventory.status.writeoff')}</option>
              </Select>
            </div>
          )}
        </div>
        <div className="lg:col-span-3 space-y-2">
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
              <input className="input pl-8 py-1.5 text-sm" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            {!issue && pool.length > 1 && <button className="btn-secondary py-1.5 text-xs" onClick={() => setPicked(pool.map(d => d.id))}>{t('inventory.doc.all')}</button>}
            <span className="text-sm text-gray-400 whitespace-nowrap">{t('inventory.doc.selected', { count: ids.length })}</span>
          </div>
          <div className="border border-gray-800 rounded-lg h-[42vh] overflow-y-auto divide-y divide-gray-800/60">
            {shown.length === 0 && <p className="text-sm text-gray-600 p-3">{!issue && !f.holder ? t('inventory.doc.pickUser') : t('inventory.doc.noFree')}</p>}
            {shown.map(d => (
              <label key={d.id} className="flex items-start gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-800/50">
                <input type="checkbox" className="mt-1" checked={ids.includes(d.id)} onChange={() => toggle(d.id)} />
                <span className="min-w-0">
                  <span className="text-gray-200">{d.assetId || '—'} · {[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}</span>
                  <span className="block text-xs text-gray-500">
                    {[t(`inventory.kind.${d.kind}`), ...specList(d, t)].join(' · ')}
                    {issue && d.holder && <span className="text-yellow-400"> · {t('inventory.doc.already')}</span>}
                    {issue && d.status === 'service' && <span className="text-yellow-400"> · {t('inventory.status.service')}</span>}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || !ids.length || !f.holder.trim() || !f.date}>
          {saving ? <Spinner size={14} /> : t('inventory.doc.create')}
        </button>
      </ModalFooter>
    </div>
  );
}
