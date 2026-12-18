// src/pages/inventory/ImportModal.jsx -- INVENTORY_V1: uvoz Excela; prvo pregled, pa upis izabranih redova
import React, { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, Modal, Select, Spinner } from '../../components/ui';
import { parseWorkbook } from '../../utils/inventoryXlsx';

const COLOR = { new: 'green', update: 'blue', same: 'gray', error: 'red' };

export default function ImportModal({ base, codes, onDone, onClose }) {
  const { t } = useTranslation();
  const [file, setFile] = useState(null);       // { name, format, rows, parts }
  const [res, setRes] = useState(null);         // odgovor pregleda
  const [skip, setSkip] = useState(() => new Set());
  const [show, setShow] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const open = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true); setError(''); setRes(null); setSkip(new Set());
    try {
      let parsed;
      try {
        const ExcelJS = (await import('exceljs')).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        parsed = parseWorkbook(wb, codes);
      } catch { throw new Error(t('inventory.imp.notXlsx')); }
      if (!parsed.format) throw new Error(t('inventory.imp.unknownFormat'));
      const { data } = await api.post(`${base}/import`, { rows: parsed.rows, parts: parsed.parts, apply: false });
      if (parsed.parts.length && data.parts == null) throw new Error(t('inventory.imp.oldItventar'));   // ITventar bez uvoza delova
      setFile({ name: f.name, ...parsed }); setRes(data);
      setShow(data.rows.some(r => r.error || r.warnings.length) ? 'check' : 'all');
    } catch (err) { setError(err.response?.data?.detail || err.message); }
    setBusy(false);
  };

  const picked = (res?.rows || []).filter(r => (r.action === 'new' || r.action === 'update') && !skip.has(r.row));
  const apply = async () => {
    const want = new Set(picked.map(r => r.row));
    const revs = Object.fromEntries(picked.map(r => [r.row, r.rev]));   // INVENTORY_REV_V1: stanje iz pregleda
    const pick = (list) => list.filter(r => want.has(r.row)).map(r => ({ ...r, baseRev: revs[r.row] ?? null }));
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`${base}/import`, { rows: pick(file.rows), parts: pick(file.parts), apply: true });
      setDone(data.counts); onDone();
    } catch (err) { setError(err.response?.data?.detail || t('inventory.saveError')); }
    setBusy(false);
  };

  const val = (f, v) => {
    if (v == null || v === '') return '—';
    if (f === 'status' || f === 'kind' || f === 'holderKind') return t(`inventory.${f}.${v}`);
    return String(v);
  };
  const rows = (res?.rows || []).filter(r => show === 'all' || (show === 'check' ? r.error || r.warnings.length : r.action === show));
  const nCheck = (res?.rows || []).filter(r => r.error || r.warnings.length).length;

  return (
    <Modal open onClose={busy ? () => {} : onClose} size="xl" title={t('inventory.imp.title')}
      footer={done ? <button className="btn-primary" onClick={onClose}>{t('common.close')}</button> : <>
        <button className="btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={apply} disabled={busy || !picked.length}>
          {busy ? <Spinner size={14} /> : t('inventory.imp.apply', { count: picked.length })}
        </button>
      </>}>
      <div className="space-y-3 text-sm">
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}
        {done ? <Alert type="success" message={t('inventory.imp.done', { added: done.new, updated: done.update })} /> : <>
          <p className="text-gray-400">{t('inventory.imp.intro')}</p>
          <label className="btn-secondary inline-flex cursor-pointer w-max">
            <FileSpreadsheet size={15} /> {file ? file.name : t('inventory.imp.choose')}
            <input type="file" accept=".xlsx" className="hidden" onChange={open} disabled={busy} />
          </label>
          {busy && !res && <Spinner size={18} className="text-brand-500" />}
        </>}
        {res && !done && <>
          {file.format === 'legacy' && <Alert type="info" message={t('inventory.imp.legacy')} />}
          <div className="flex flex-wrap items-center gap-2">
            {['new', 'update', 'same', 'error'].map(a => <Badge key={a} color={COLOR[a]}>{t(`inventory.imp.${a}`)}: {res.counts[a]}</Badge>)}
            <Select className="input py-1 text-sm w-56 ml-auto" value={show} onChange={e => setShow(e.target.value)}>
              <option value="all">{t('inventory.imp.showAll', { n: res.rows.length })}</option>
              <option value="check">{t('inventory.imp.showCheck', { n: nCheck })}</option>
              <option value="update">{t('inventory.imp.showUpdate', { n: res.counts.update })}</option>
            </Select>
          </div>
          <div className="border border-gray-800 rounded-lg max-h-[45vh] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-gray-900 text-gray-500"><tr>
                <th className="p-2 w-8" />
                <th className="p-2 text-left">{t('inventory.imp.row')}</th><th className="p-2 text-left">{t('inventory.f.assetId')}</th>
                <th className="p-2 text-left">{t('inventory.f.holder')}</th><th className="p-2 text-left">{t('inventory.f.model')}</th>
                <th className="p-2 text-left">{t('inventory.f.status')}</th><th className="p-2 text-left">{t('inventory.imp.what')}</th>
              </tr></thead>
              <tbody>
                {rows.map(r => {
                  const can = r.action === 'new' || r.action === 'update';
                  return (
                    <tr key={r.row} className="border-t border-gray-800/60 align-top text-gray-300">
                      <td className="p-2">{can && <input type="checkbox" checked={!skip.has(r.row)} onChange={() => setSkip(p => { const n = new Set(p); if (!n.delete(r.row)) n.add(r.row); return n; })} />}</td>
                      <td className="p-2 text-gray-500 whitespace-nowrap">{r.row}</td>
                      <td className="p-2 whitespace-nowrap">{(r.part ? r.partNumber : r.assetId) || '—'}</td>
                      <td className="p-2">{r.holder || '—'}</td>
                      <td className="p-2">{(r.part ? [r.manufacturer, r.name].filter(Boolean).join(' · ') : r.model) || '—'}</td>
                      <td className="p-2 whitespace-nowrap">{r.part && r.quantity != null ? t('inventory.imp.qty', { n: r.quantity }) : r.status ? t(`inventory.status.${r.status}`) : '—'}</td>
                      <td className="p-2 space-y-0.5">
                        <div><Badge color={COLOR[r.action]}>{t(`inventory.imp.${r.action}`)}</Badge></div>
                        {r.error && <div className="text-red-400">{r.error}</div>}
                        {r.warnings.map(w => <div key={w} className="text-yellow-400">{t(`inventory.warn.${w}`)}</div>)}
                        {r.changes.map(c => <div key={c.field} className="text-gray-400">{t(`inventory.f.${c.field}`)}: {val(c.field, c.old)} → <span className="text-gray-200">{val(c.field, c.new)}</span></div>)}
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td colSpan={7} className="p-3 text-gray-600">{t('inventory.noMatch')}</td></tr>}
              </tbody>
            </table>
          </div>
        </>}
      </div>
    </Modal>
  );
}
