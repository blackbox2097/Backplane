// src/pages/inventory/Purchases.jsx -- INVENTORY_PURCHASES_V1 (17.12.2026): nabavke sa racunom u PDF-u
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Eye, FileText, FileUp, Link2, Pencil, Receipt, Search, Smartphone, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, DateInput, ConfirmDialog, Empty, Modal, ModalFooter, Spinner, Table } from '../../components/ui';
import { fmtDay } from '../../utils/inventoryKinds';
import { PhoneModal, ScanModal } from '../../components/Scan';   // SCAN_V1
import { openUrl } from './documents';
import { today } from './DeviceInput';

const DASH = <span className="text-gray-600">—</span>;
const MAX = 5 * 1024 * 1024;   // isto kao MAX_FILE na serveru
export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function useItemText() {
  const { t } = useTranslation();
  return (i) => ({
    type: t(i.type === 'device' ? `inventory.kind.${i.kind}` : `inventory.buy.type.${i.type}`),
    title: [i.assetId, i.title].filter(Boolean).join(' · ') || '—',
    info: [i.type === 'part' && `+${i.quantity}`, i.info, fmtDay(i.day)].filter(Boolean).join(' · '),
  });
}

function Details({ base, p, canManage, reload, onError }) {
  const { t } = useTranslation();
  const text = useItemText();
  const [rows, setRows] = useState(null);
  const url = `${base}/purchases/${p.id}/items`;
  const load = useCallback(() => api.get(url).then(r => setRows(r.data)).catch(() => setRows([])), [url]);
  useEffect(() => { load(); }, [load, p.items, p.rev]);
  const remove = async (i) => {
    let err = '';
    try { await api.post(url, { items: [{ type: i.type, id: i.id }], remove: true }); } catch (e) { err = e.response?.data?.detail || t('inventory.saveError'); }
    await Promise.all([load(), reload()]);
    if (err) onError(err);
  };
  return (
    <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2 text-xs max-w-[66rem]">
      <div className="text-gray-400">{t('inventory.f.notes')}: {p.notes ? <span className="text-gray-200 whitespace-pre-line">{p.notes}</span> : DASH}</div>
      <div>
        <div className="text-gray-400 mb-1">{t('inventory.buy.items')}</div>
        {!rows ? <Spinner size={14} /> : !rows.length ? <div className="text-gray-600">{t('inventory.buy.noItems')}</div> : (
          <ul className="space-y-1">{rows.map(i => { const x = text(i); return (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 text-gray-300">
              <span className="text-gray-500">{x.type}</span><span>{x.title}</span><span className="text-gray-500">{x.info}</span>
              {canManage && <button className="btn-ghost py-0.5 px-1.5" title={t('inventory.buy.unlink')} onClick={() => remove(i)}><X size={13} /></button>}
            </li>
          ); })}</ul>
        )}
      </div>
    </div>
  );
}

export const newPurchase = (p) => ({ vendor: p?.vendor || '', number: p?.number || '', purchasedOn: p?.purchasedOn || today(), notes: p?.notes || '' });

// Nabavka pa fajl. cur = vec sacuvana nabavka. Vraca { purchase, error }: nabavka moze da bude sacuvana i kad je fajl odbijen.
export async function storePurchase(base, t, cur, f, file) {
  let purchase = cur;
  try {
    purchase = (cur ? await api.put(`${base}/purchases/${cur.id}`, { ...f, baseRev: cur.rev }) : await api.post(`${base}/purchases`, f)).data;
    if (file === 'remove') await api.delete(`${base}/purchases/${purchase.id}/file`);
    else if (file) {
      await api.put(`${base}/purchases/${purchase.id}/file`, file, { timeout: 120000, headers: { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(file.name) } });
    }
    return { purchase };
  } catch (e) {
    const msg = e.response?.data?.detail || t('inventory.saveError');
    return { purchase, error: purchase && purchase !== cur ? `${t('inventory.buy.savedNoFile')} ${msg}` : msg };
  }
}

// file: null | File | 'remove'
export function PurchaseFields({ f, setF, file, setFile, cur, vendors, onError }) {
  const { t } = useTranslation();
  const [scan, setScan] = useState(null);      // null | 'phone' (QR kod) | [slike] (obrada na ovom uredjaju)
  const [over, setOver] = useState(false);
  const touch = useMemo(() => window.matchMedia('(pointer: coarse)').matches, []);     // telefon i tablet slikaju sami
  // PDF ide pravo u formu, a slike prvo u obradu (SCAN_V1)
  const take = (list) => {
    if (!list.length) return;
    const pdf = list.find(x => x.type === 'application/pdf' || /\.pdf$/i.test(x.name)), images = list.filter(x => x.type.startsWith('image/'));
    if (!pdf && !images.length) { onError(t('inventory.scan.badType')); return; }
    if (pdf && pdf.size > MAX) { onError(t('inventory.buy.tooLarge', { size: fmtSize(pdf.size) })); return; }
    onError('');
    if (pdf) setFile(pdf); else setScan(images);
  };
  const pick = (e) => { const list = [...(e.target.files || [])]; e.target.value = ''; take(list); };
  // fajl moze da se pusti bilo gde u prozoru; bez ovoga bi ga pregledac otvorio i forma bi se izgubila
  const drop = useRef(null);
  drop.current = scan ? null : take;
  useEffect(() => {
    let timer = null;
    const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const on = (e) => { if (!files(e)) return; e.preventDefault(); if (drop.current) setOver(true); clearTimeout(timer); timer = setTimeout(() => setOver(false), 200); };
    const got = (e) => { if (!files(e)) return; e.preventDefault(); setOver(false); drop.current?.([...e.dataTransfer.files]); };
    window.addEventListener('dragover', on); window.addEventListener('drop', got);
    return () => { clearTimeout(timer); window.removeEventListener('dragover', on); window.removeEventListener('drop', got); };
  }, []);
  const preview = () => { const u = URL.createObjectURL(file); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); };
  const input = (k, props = {}) => (
    <div>
      <label className="label">{t(`inventory.f.${k}`)}</label>
      {k === 'purchasedOn' ? <DateInput value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...props} />
       : <input className="input" maxLength={200} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...props} />}
    </div>
  );
  const shown = file && file !== 'remove' ? { name: file.name, size: file.size } : cur?.fileName && !file ? { name: cur.fileName, size: cur.fileSize } : null;
  return <>
    {input('vendor', { autoFocus: true, list: 'buy-vendor', autoComplete: 'off' })}
    <datalist id="buy-vendor">{vendors.map(v => <option key={v} value={v} />)}</datalist>
    <div className="grid grid-cols-2 gap-3">{input('number')}{input('purchasedOn', { required: true, max: today() })}</div>
    <div>
      <label className="label">{t('inventory.buy.file')}</label>
      <div className={`text-sm rounded-lg border border-dashed p-3 space-y-3 transition-colors ${over ? 'border-brand-500 bg-brand-600/10' : 'border-gray-700'}`}>
        {shown && (
          <div className="flex items-center gap-2">
            <FileText size={18} className="flex-shrink-0 text-brand-400" />
            <span className="min-w-0 flex-1 truncate text-gray-200" title={shown.name}>{shown.name}</span>
            <span className="flex-shrink-0 text-xs text-gray-500">{fmtSize(shown.size)}</span>
            <span className="flex flex-shrink-0">
              {file && <button type="button" className="btn-ghost p-1.5" title={t('inventory.scan.preview')} onClick={preview}><Eye size={16} /></button>}
              <button type="button" className="btn-ghost p-1.5" title={t('inventory.buy.removeFile')} onClick={() => setFile(cur?.fileName ? 'remove' : null)}><X size={16} /></button>
            </span>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <label className="btn-secondary cursor-pointer"><FileUp size={15} /> {t(shown ? 'inventory.buy.replaceFile' : 'inventory.buy.pickFile')}
            <input type="file" accept="application/pdf,.pdf,image/*" multiple className="hidden" onChange={pick} /></label>
          <button type="button" className="btn-secondary" onClick={() => setScan(touch ? [] : 'phone')}>{touch ? <><Camera size={15} /> {t('inventory.scan.takeInvoice')}</> : <><Smartphone size={15} /> {t('inventory.scan.phone')}</>}</button>
        </div>
      </div>
      <p className="text-xs text-gray-500 mt-1">{t(touch ? 'inventory.buy.fileHint' : 'inventory.scan.fileHint')}</p>
      {scan === 'phone' ? <PhoneModal onFile={setFile} onClose={() => setScan(null)} /> : scan && <ScanModal files={scan} max={MAX} onFile={setFile} onClose={() => setScan(null)} />}
    </div>
  </>;
}

function PurchaseForm({ base, purchase, vendors, reload, onClose }) {
  const { t } = useTranslation();
  const [cur, setCur] = useState(purchase || null);   // i nova nabavka postaje izmena ako je sacuvana, a fajl odbijen
  const [f, setF] = useState(() => newPurchase(purchase));
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    const r = await storePurchase(base, t, cur, f, file);
    reload();
    if (!r.error) { onClose(); return; }
    setCur(r.purchase); setError(r.error); setSaving(false);
  };
  return (
    <div className="space-y-3">
      {error && <Alert type="error" message={error} />}
      <PurchaseFields f={f} setF={setF} file={file} setFile={setFile} cur={cur} vendors={vendors} onError={setError} />
      <div>
        <label className="label">{t('inventory.f.notes')}</label>
        <textarea className="input h-20 resize-none" maxLength={4000} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || !f.vendor.trim()}>{saving ? <Spinner size={14} /> : t('common.save')}</button>
      </ModalFooter>
    </div>
  );
}

function LinkForm({ base, purchase, onSave, onClose }) {
  const { t } = useTranslation();
  const text = useItemText();
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`${base}/purchase-items`).then(r => setRows(r.data)).catch(() => { setRows([]); setError(t('inventory.loadError')); }); }, [base, t]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (rows || []).map(i => ({ ...i, x: text(i) })).filter(i => { const s = `${i.x.type} ${i.x.title} ${i.x.info}`.toLowerCase(); return words.every(w => s.includes(w)); });
  const allOn = shown.length > 0 && shown.every(i => picked.has(i.id));
  const toggle = (ids, on) => setPicked(p => { const n = new Set(p); ids.forEach(id => (on ? n.add(id) : n.delete(id))); return n; });
  const save = async () => {
    setSaving(true); setError('');
    try { await api.post(`${base}/purchases/${purchase.id}/items`, { items: rows.filter(i => picked.has(i.id)).map(i => ({ type: i.type, id: i.id })) }); onSave(); } catch (e) {
      setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false);
    }
  };
  return (
    <div className="space-y-3">
      {error && <Alert type="error" message={error} />}
      <p className="text-xs text-gray-500">{t('inventory.buy.linkHint')}</p>
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
          <input className="input pl-8 py-1.5 text-sm" autoFocus placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        {words.length > 0 && shown.length > 1 && <button className="btn-secondary py-1.5 text-xs" onClick={() => toggle(shown.map(i => i.id), !allOn)}>{t(allOn ? 'inventory.buy.none' : 'inventory.buy.all', { n: shown.length })}</button>}
        <span className="text-sm text-gray-400 whitespace-nowrap">{t('inventory.doc.selected', { count: picked.size })}</span>
      </div>
      <div className="border border-gray-800 rounded-lg h-[42vh] overflow-y-auto divide-y divide-gray-800/60">
        {!rows ? <div className="p-3"><Spinner size={14} /></div> : shown.length === 0 && <p className="text-sm text-gray-600 p-3">{t('inventory.buy.noFree')}</p>}
        {shown.map(i => (
          <label key={i.id} className="flex items-start gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-800/50">
            <input type="checkbox" className="mt-1" checked={picked.has(i.id)} onChange={() => toggle([i.id], !picked.has(i.id))} />
            <span className="min-w-0"><span className="text-gray-200">{i.x.title}</span><span className="block text-xs text-gray-500">{[i.x.type, i.x.info].filter(Boolean).join(' · ')}</span></span>
          </label>
        ))}
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving || !picked.size}>{saving ? <Spinner size={14} /> : t('inventory.buy.link')}</button>
      </ModalFooter>
    </div>
  );
}

// form: null | { purchase? } -- otvara je i dugme "Dodaj nabavku" iz zaglavlja stranice
export default function Purchases({ base, rows, all, licenses, canManage, reload, form, setForm, onError, addButton }) {
  const { t } = useTranslation();
  const [link, setLink] = useState(null);
  const [del, setDel] = useState(null);
  const vendors = useMemo(() => [...new Set([...all, ...licenses].map(x => x.vendor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'sr')), [all, licenses]);
  const remove = async () => {
    const p = del;
    setDel(null);
    let err = '';
    try { await api.delete(`${base}/purchases/${p.id}`); } catch (e) { err = e.response?.data?.detail || t('inventory.saveError'); }
    await reload();
    if (err) onError(err);
  };
  const columns = [
    { key: 'purchasedOn', label: t('inventory.doc.date'), render: p => fmtDay(p.purchasedOn) },
    { key: 'vendor', label: t('inventory.f.vendor') },
    { key: 'number', label: t('inventory.f.number'), render: p => p.number || DASH },
    { key: 'items', label: t('inventory.buy.items'), render: p => p.items || DASH },
    { key: 'fileSize', label: t('inventory.buy.file'), render: p => (!p.fileName ? DASH : canManage ? (
      <button className="inline-flex items-center gap-1.5 text-brand-400 hover:text-brand-300" title={p.fileName}
        onClick={() => openUrl(`${base}/purchases/${p.id}/file`).catch(() => onError(t('inventory.doc.pdfError')))}><FileText size={14} /> {fmtSize(p.fileSize)}</button>
    ) : <span className="inline-flex items-center gap-1.5 text-gray-500" title={t('inventory.buy.noAccess')}><FileText size={14} /> {fmtSize(p.fileSize)}</span>) },
    ...(canManage ? [{ key: 'actions', label: '', sortable: false, render: p => (
      <div className="flex justify-end">
        <button className="btn-ghost py-1 px-2" title={t('inventory.buy.link')} onClick={() => setLink(p)}><Link2 size={14} /></button>
        <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setForm({ purchase: p })}><Pencil size={14} /></button>
        <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDel(p)}><Trash2 size={14} /></button>
      </div>
    ) }] : []),
  ];
  return (
    <>
      {rows.length === 0 ? <Empty icon={Receipt} title={t(all.length ? 'inventory.buy.noMatch' : 'inventory.buy.empty')} subtitle={all.length ? null : t('inventory.buy.emptySub')} action={!all.length && addButton} /> : (
        <div className="card p-0 overflow-hidden">
          <Table fill resizeKey="inventory-purchases" columns={columns} rows={rows}
            card={p => ({ title: p.vendor || p.number || '—', sub: p.vendor && p.number, badge: fmtDay(p.purchasedOn), shown: ['purchasedOn', 'vendor', 'number'] })}
            renderExpanded={p => <Details base={base} p={p} canManage={canManage} reload={reload} onError={onError} />} />
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={t(form?.purchase ? 'inventory.buy.edit' : 'inventory.buy.addTitle')}>
        {form && <PurchaseForm base={base} purchase={form.purchase} vendors={vendors} reload={reload} onClose={() => setForm(null)} />}
      </Modal>
      <Modal open={!!link} onClose={() => setLink(null)} size="xl" title={link ? `${t('inventory.buy.link')}: ${[link.vendor, link.number].filter(Boolean).join(' · ')}` : ''}>
        {link && <LinkForm base={base} purchase={link} onSave={() => { setLink(null); reload(); }} onClose={() => setLink(null)} />}
      </Modal>
      <ConfirmDialog open={!!del} danger title={t('inventory.buy.deleteTitle')} message={t('inventory.buy.deleteMsg', { name: [del?.vendor, del?.number].filter(Boolean).join(' · ') })} onConfirm={remove} onCancel={() => setDel(null)} />
    </>
  );
}
