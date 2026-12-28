// src/pages/inventory/RefsModal.jsx -- INVENTORY_V1: spiskovi (osobe, mesta, lokacije, odeljenja) i oznake vrsta u ID-u
import React, { useState } from 'react';
import { Check, GitMerge, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Modal, ModalFooter, Select, SlideGroup } from '../../components/ui';

const KINDS = ['person', 'place', 'location', 'department'];

// INVENTORY_KINDS_V1: svaka firma moze da ima svoje oznake vrsta u ID-u
function Codes({ base, codes, canManage, reload }) {
  const { t } = useTranslation();
  const [f, setF] = useState(codes);
  const [msg, setMsg] = useState(null);   // { type, message }
  const save = async () => {
    setMsg(null);
    try { setF((await api.put(`${base}/codes`, f)).data); await reload(); setMsg({ type: 'success', message: t('inventory.codes.saved') }); } catch (e) {
      setMsg({ type: 'error', message: e.response?.data?.detail || t('inventory.saveError') });
    }
  };
  return (
    <div className="space-y-3">
      {msg && <Alert {...msg} onClose={() => setMsg(null)} />}
      <p className="text-xs text-gray-500">{t('inventory.codes.hint')}</p>
      <div className="grid grid-cols-3 gap-3">
        {Object.keys(f).map(k => (
          <div key={k}>
            <label className="label">{t(`inventory.kind.${k}`)}</label>
            <input className="input uppercase" value={f[k]} maxLength={6} placeholder={k} disabled={!canManage} onChange={e => setF({ ...f, [k]: e.target.value.toUpperCase() })} />
          </div>
        ))}
      </div>
      {canManage && <ModalFooter><button className="btn-primary" onClick={save}>{t('common.save')}</button></ModalFooter>}
    </div>
  );
}

export default function RefsModal({ base, refs, codes, canManage, reload, onClose }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState('person');
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [act, setAct] = useState(null);   // { id, mode: 'edit' | 'merge' | 'delete', value }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = refs.filter(r => r.kind === kind && r.name.toLowerCase().includes(query.trim().toLowerCase()));
  // osoba i mesto mogu medjusobno da se spoje (pogresno prepoznata vrsta pri uvozu)
  const targets = (r) => refs.filter(x => x.id !== r.id && (x.kind === r.kind || (['person', 'place'].includes(r.kind) && ['person', 'place'].includes(x.kind))));

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); setAct(null); await reload(); return true; } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); return false; } finally { setBusy(false); }
  };
  const add = async () => { if (name.trim() && await run(() => api.post(`${base}/refs`, { kind, name }))) setName(''); };
  const confirm = (r) => run(() => (act.mode === 'delete' ? api.delete(`${base}/refs/${r.id}`)
    : api.put(`${base}/refs/${r.id}`, act.mode === 'merge' ? { mergeInto: act.value } : { name: act.value })));

  return (
    <Modal open onClose={onClose} title={t('inventory.refs.title')}>
      {/* Enter u poljima ovde dodaje ili potvrdjuje red, pa ne sme i da zatvori prozor */}
      <div className="space-y-3" onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); }}>
        <SlideGroup className="flex-wrap gap-1.5" value={kind} onChange={k => { setKind(k); setAct(null); setError(''); }}
          items={[...KINDS.map(k => [k, `${t(`inventory.refs.${k}`)} (${refs.filter(r => r.kind === k).length})`]), ...(codes ? [['codes', t('inventory.codes.title')]] : [])]}
          item="btn-secondary py-1 px-2.5 text-xs" on="!bg-transparent !border-transparent !text-white" marker="rounded-lg bg-brand-600" />
        {kind === 'codes' ? <Codes base={base} codes={codes} canManage={canManage} reload={reload} /> : <>
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          {canManage && <>
            <input className="input py-1.5 text-sm flex-1" placeholder={t('inventory.refs.newPh')} value={name} maxLength={200}
              onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
            <button className="btn-primary py-1.5" title={t('common.add')} onClick={add} disabled={busy || !name.trim()}><Plus size={15} /></button>
          </>}
        </div>
        <div className="max-h-[50vh] overflow-y-auto divide-y divide-gray-800/60">
          {list.length === 0 && <p className="text-sm text-gray-600 py-3">{t('inventory.refs.empty')}</p>}
          {list.map(r => (
            <div key={r.id} className="flex items-center gap-2 py-1.5 text-sm">
              {act?.id === r.id ? <>
                {act.mode === 'edit' && <input autoFocus className="input py-1 text-sm flex-1" value={act.value} maxLength={200}
                  onChange={e => setAct({ ...act, value: e.target.value })} onKeyDown={e => e.key === 'Enter' && confirm(r)} />}
                {act.mode === 'merge' && <>
                  <span className="text-gray-300">{r.name} →</span>
                  <Select className="input py-1 text-sm flex-1" value={act.value} onChange={e => setAct({ ...act, value: e.target.value })}>
                    <option value="">{t('inventory.refs.mergePick')}</option>
                    {targets(r).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                </>}
                {act.mode === 'delete' && <span className="flex-1 text-gray-300">{t('inventory.refs.deleteQ', { name: r.name })}</span>}
                <button className="btn-ghost py-1 px-2 text-green-400" title={t('common.confirm')} disabled={busy || (act.mode !== 'delete' && !act.value.trim())} onClick={() => confirm(r)}><Check size={14} /></button>
                <button className="btn-ghost py-1 px-2" title={t('common.cancel')} onClick={() => setAct(null)}><X size={14} /></button>
              </> : <>
                <span className="flex-1 text-gray-200">{r.name}</span>
                <span className="text-xs text-gray-500">{t('inventory.refs.used', { count: r.used })}</span>
                {canManage && <>
                  <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setAct({ id: r.id, mode: 'edit', value: r.name })}><Pencil size={13} /></button>
                  <button className="btn-ghost py-1 px-2" title={t('inventory.refs.merge')} onClick={() => setAct({ id: r.id, mode: 'merge', value: '' })}><GitMerge size={13} /></button>
                  {r.used === 0 && <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setAct({ id: r.id, mode: 'delete', value: '' })}><Trash2 size={13} /></button>}
                </>}
              </>}
            </div>
          ))}
        </div>
        </>}
      </div>
    </Modal>
  );
}
