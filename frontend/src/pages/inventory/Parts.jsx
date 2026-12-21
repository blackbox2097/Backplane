// src/pages/inventory/Parts.jsx -- INVENTORY_PARTS_V1 (17.12.2026): rezervni delovi po kolicini
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, Package, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, ConfirmDialog, Empty, Modal, ModalFooter, Select, Spinner, Table } from '../../components/ui';
import { fmtDay } from '../../utils/inventoryKinds';
import PurchaseStep, { Steps } from './PurchaseStep';
import DeviceInput, { findDevice, today } from './DeviceInput';

const DASH = <span className="text-gray-600">—</span>;
const EMPTY = { name: '', category: '', manufacturer: '', partNumber: '', serialNumber: '', location: '', quantity: '', minQty: '', notes: '' };
export const isLow = (p) => p.minQty != null && p.quantity < p.minQty;

// promene stanja; i za otvoren red dela i za uredjaj ("Ugradjeni delovi")
export function Moves({ url, stamp, byDevice }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let off = false;
    api.get(url).then(r => !off && setRows(r.data)).catch(() => !off && setRows([]));
    return () => { off = true; };
  }, [url, stamp]);
  if (!rows) return byDevice ? null : <Spinner size={14} />;
  if (!rows.length) return byDevice ? null : <div className="text-gray-600">{t('inventory.part.noMoves')}</div>;
  return (
    <div>
      <div className="text-gray-400 mb-1">{t(byDevice ? 'inventory.part.installed' : 'inventory.part.moves')}</div>
      <ul className="space-y-1">
        {rows.map(m => (
          <li key={m.id} className="flex flex-wrap gap-x-3 text-gray-300">
            <span className="text-gray-500">{fmtDay(m.movedOn)}</span>
            {byDevice ? <span>{-m.delta} × {m.part}</span> : <>
              <span className={m.delta < 0 ? 'text-yellow-400' : 'text-green-400'}>{t(`inventory.part.kind.${m.kind}`)} {m.delta > 0 ? `+${m.delta}` : m.delta}</span>
              <span className="text-gray-500">{t('inventory.part.after', { n: m.quantityAfter })}</span>
              {m.deviceId && <span>→ {[m.assetId, m.device].filter(Boolean).join(' · ') || '—'}</span>}
            </>}
            {m.note && <span>{m.note}</span>}
            {m.createdBy && <span className="text-gray-600">{m.createdBy}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PartForm({ base, part, parts, refs, purchases, reload, onSave, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState(() => Object.fromEntries(Object.keys(EMPTY).map(k => [k, part?.[k] ?? EMPTY[k]])));
  const [step, setStep] = useState(1);
  const buy = useRef({});
  const buys = !part && Number(f.quantity) > 0;   // pocetno stanje je ulaz, pa trazi i korak nabavke
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const cats = [...new Set([...parts.map(p => p.category).filter(Boolean), ...t('inventory.sug.partCategory').split('|')])];
  const save = async () => {
    setSaving(true); setError('');
    try {
      if (buys) { await api.post(`${base}/parts`, f, { params: { check: true } }); setStep(2); setSaving(false); return; }
      if (part) await api.put(`${base}/parts/${part.id}`, { ...f, baseRev: part.rev }); else await api.post(`${base}/parts`, f);
      onSave();
    } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false); }
  };
  const input = (k, props = {}) => (
    <div>
      <label className="label">{t(`inventory.f.${k}`)}</label>
      <input className="input" maxLength={200} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...props} />
    </div>
  );
  const num = { type: 'number', min: 0, step: 1 };
  if (step === 2) return (
    <PurchaseStep memo={buy} base={base} purchases={purchases} reload={reload} onBack={() => setStep(1)} onDone={onSave}
      summary={`${t('inventory.buy.type.part')} · ${f.name} · +${f.quantity}`} submit={purchaseId => api.post(`${base}/parts`, { ...f, purchaseId })} />
  );
  return (
    <div className="space-y-4">
      {buys && <Steps at={1} />}
      {error && <Alert type="error" message={error} />}
      <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
        <div className="space-y-3">
          {input('name', { autoFocus: true })}
          {input('category', { list: 'part-cat', autoComplete: 'off' })}
          <datalist id="part-cat">{cats.map(c => <option key={c} value={c} />)}</datalist>
          <div className="grid grid-cols-2 gap-3">{input('manufacturer')}{input('partNumber')}</div>
          {input('serialNumber')}
        </div>
        <div className="space-y-3">
          {input('location', { list: 'part-loc', autoComplete: 'off' })}
          <datalist id="part-loc">{refs.filter(r => r.kind === 'location').map(r => <option key={r.id} value={r.name} />)}</datalist>
          <div className="grid grid-cols-2 gap-3">
            {part ? <div><label className="label">{t('inventory.f.quantity')}</label><div className="py-2 text-sm text-gray-300">{part.quantity}</div></div> : input('quantity', num)}
            {input('minQty', num)}
          </div>
          <p className="text-xs text-gray-500">{t('inventory.part.minHint')}</p>
          <div>
            <label className="label">{t('inventory.f.notes')}</label>
            <textarea className="input h-20 resize-none" maxLength={4000} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
          </div>
        </div>
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || !f.name.trim()}>{saving ? <Spinner size={14} /> : t(buys ? 'inventory.step.next' : 'common.save')}</button>
      </ModalFooter>
    </div>
  );
}

function MoveForm({ base, part, start, devices, purchases, reload, onSave, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ kind: start, quantity: start === 'count' ? String(part.quantity) : '1', day: today(), device: '', note: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const [step, setStep] = useState(1);
  const buy = useRef({});
  const dev = findDevice(devices, f.device);
  const unknown = f.kind === 'out' && f.device.trim() && !dev;
  const n = /^\d+$/.test(f.quantity) ? Number(f.quantity) : null;
  const after = n == null ? null : { in: part.quantity + n, out: part.quantity - n, count: n }[f.kind];
  const post = (purchaseId) => api.post(`${base}/parts/${part.id}/moves`, { kind: f.kind, quantity: f.quantity, day: f.day, note: f.note, deviceId: dev?.id, purchaseId });
  const save = async () => {
    if (f.kind === 'in') { setStep(2); return; }
    setSaving(true); setError('');
    try { await post(null); onSave(); } catch (e) {
      setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false);
    }
  };
  if (step === 2) return (
    <PurchaseStep memo={buy} base={base} purchases={purchases} reload={reload} prefill={{ purchasedOn: f.day }} onBack={() => setStep(1)} onDone={onSave} summary={`${part.name} · +${f.quantity}`} submit={post} />
  );
  return (
    <div className="space-y-3">
      {f.kind === 'in' && <Steps at={1} />}
      {error && <Alert type="error" message={error} />}
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="label">{t('inventory.part.change')}</label>
          <Select className="input" value={f.kind} onChange={e => setF(p => ({ ...p, kind: e.target.value, quantity: e.target.value === 'count' ? String(part.quantity) : '1' }))}>
            {['in', 'out', 'count'].map(k => <option key={k} value={k}>{t(`inventory.part.kind.${k}`)}</option>)}
          </Select>
        </div>
        <div>
          <label className="label">{t(f.kind === 'count' ? 'inventory.part.counted' : 'inventory.f.quantity')}</label>
          <input className="input" type="number" min={f.kind === 'count' ? 0 : 1} step={1} autoFocus value={f.quantity} onChange={e => set('quantity', e.target.value)} />
        </div>
        <div>
          <label className="label">{t('inventory.doc.date')}</label>
          <input className="input" type="date" max={today()} value={f.day} onChange={e => set('day', e.target.value)} />
        </div>
      </div>
      {after != null && <p className={after < 0 ? 'text-xs text-red-400' : 'text-xs text-gray-500'}>{after < 0 ? t('inventory.part.tooMany', { n: part.quantity }) : t('inventory.part.result', { from: part.quantity, to: after })}</p>}
      {f.kind === 'out' && <DeviceInput title={t('inventory.part.device')} devices={devices} value={f.device} onChange={v => set('device', v)} />}
      <div>
        <label className="label">{t('inventory.f.notes')}</label>
        <input className="input" maxLength={200} value={f.note} onChange={e => set('note', e.target.value)} />
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || unknown || after == null || after < 0 || (f.kind !== 'count' && n < 1) || !f.day}>{saving ? <Spinner size={14} /> : t(f.kind === 'in' ? 'inventory.step.next' : 'common.save')}</button>
      </ModalFooter>
    </div>
  );
}

// form: null | { part? } -- otvara je i dugme "Dodaj deo" iz zaglavlja stranice
export default function Parts({ base, rows, parts, purchases, refs, devices, canManage, reload, form, setForm, onError, onMove, addButton }) {
  const { t } = useTranslation();
  const [mv, setMv] = useState(null);     // { part, kind }
  const [del, setDel] = useState(null);
  const remove = async () => {
    const p = del;
    setDel(null);
    let err = '';
    try { await api.delete(`${base}/parts/${p.id}`); } catch (e) { err = e.response?.data?.detail || t('inventory.saveError'); }
    await reload();
    if (err) onError(err);
  };
  const columns = [
    { key: 'name', label: t('inventory.f.name'), render: p => <div><div>{p.name}</div>{(p.manufacturer || p.partNumber) && <div className="text-xs text-gray-500">{[p.manufacturer, p.partNumber].filter(Boolean).join(' · ')}</div>}</div> },
    { key: 'category', label: t('inventory.f.category'), render: p => p.category || DASH },
    { key: 'quantity', label: t('inventory.f.quantity'), render: p => (isLow(p) ? <Badge color="yellow">{p.quantity}</Badge> : p.quantity) },
    { key: 'minQty', label: t('inventory.f.minQty'), render: p => p.minQty ?? DASH },
    { key: 'location', label: t('inventory.f.location'), render: p => p.location || DASH },
    { key: 'serialNumber', label: t('inventory.f.serialNumber'), render: p => p.serialNumber || DASH },
    ...(canManage ? [{ key: 'actions', label: '', sortable: false, render: p => (
      <div className="flex justify-end">
        <button className="btn-ghost py-1 px-2" title={t('inventory.part.kind.in')} onClick={() => setMv({ part: p, kind: 'in' })}><ArrowDownToLine size={14} /></button>
        <button className="btn-ghost py-1 px-2 disabled:opacity-30" disabled={!p.quantity} title={t('inventory.part.kind.out')} onClick={() => setMv({ part: p, kind: 'out' })}><ArrowUpFromLine size={14} /></button>
        {onMove && <button className="btn-ghost py-1 px-2 disabled:opacity-30" disabled={!p.quantity} title={t('inventory.firm.move')} onClick={() => onMove(p)}><ArrowRightLeft size={14} /></button>}
        <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setForm({ part: p })}><Pencil size={14} /></button>
        <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDel(p)}><Trash2 size={14} /></button>
      </div>
    ) }] : []),
  ];
  return (
    <>
      {rows.length === 0 ? <Empty icon={Package} title={t(parts.length ? 'inventory.part.noMatch' : 'inventory.part.empty')} subtitle={parts.length ? null : t('inventory.part.emptySub')} action={!parts.length && addButton} /> : (
        <div className="card p-0 overflow-hidden">
          <Table resizeKey="inventory-parts" columns={columns} rows={rows}
            card={p => ({ title: p.name, sub: [p.manufacturer, p.partNumber, p.category].filter(Boolean).join(' · '), meta: p.location, badge: <Badge color={isLow(p) ? 'yellow' : 'gray'}>{p.quantity}</Badge>, shown: ['name', 'category', 'quantity', 'location'] })}
            renderExpanded={p => (
            <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2 text-xs max-w-[66rem]">
              <div className="text-gray-400">{t('inventory.f.notes')}: {p.notes ? <span className="text-gray-200 whitespace-pre-line">{p.notes}</span> : DASH}</div>
              <Moves url={`${base}/parts/${p.id}/moves`} stamp={p.updatedAt} />
            </div>
          )} />
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} size="xl" title={t(form?.part ? 'inventory.part.edit' : 'inventory.part.addTitle')}>
        {form && <PartForm base={base} purchases={purchases} reload={reload} part={form.part} parts={parts} refs={refs} onSave={() => { setForm(null); reload(); }} onClose={() => setForm(null)} />}
      </Modal>
      <Modal open={!!mv} onClose={() => setMv(null)} title={mv?.part.name}>
        {mv && <MoveForm base={base} purchases={purchases} reload={reload} part={parts.find(p => p.id === mv.part.id) || mv.part} start={mv.kind} devices={devices} onSave={() => { setMv(null); reload(); }} onClose={() => setMv(null)} />}
      </Modal>
      <ConfirmDialog open={!!del} danger title={t('inventory.part.deleteTitle')} message={t('inventory.part.deleteMsg', { name: del?.name })} onConfirm={remove} onCancel={() => setDel(null)} />
    </>
  );
}
