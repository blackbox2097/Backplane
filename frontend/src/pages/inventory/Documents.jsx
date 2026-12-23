// src/pages/inventory/Documents.jsx -- INVENTORY_DOCS_V1: spisak izdatih dokumenata
import React, { useState } from 'react';
import { Ban, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, ConfirmDialog, Empty, Table } from '../../components/ui';
import { openPdf } from './documents';

export default function Documents({ base, rows, all, canManage, reload, fmtDay, Holder }) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState(null);
  const [error, setError] = useState('');
  const pdf = (d) => openPdf(base, d.id).catch(() => setError(t('inventory.doc.pdfError')));
  const doVoid = async () => {
    const d = ask;
    setAsk(null); setError('');
    try { await api.post(`${base}/documents/${d.id}/void`); } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); }
    reload();
  };
  const name = (i) => [i.assetId, [i.manufacturer, i.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const columns = [
    { key: 'number', label: t('inventory.doc.number'), render: d => <span className={d.voidedAt ? 'line-through text-gray-500' : ''}>{d.number}</span> },
    { key: 'kind', label: t('inventory.doc.kind'), render: d => (
      <span className="inline-flex gap-1.5">
        <Badge color={d.kind === 'issue' ? 'green' : 'blue'}>{t(`inventory.doc.${d.kind}`)}</Badge>
        {d.voidedAt && <Badge color="red">{t('inventory.doc.voided')}</Badge>}
      </span>
    ) },
    { key: 'docDate', label: t('inventory.doc.date'), render: d => fmtDay(d.docDate) },
    { key: 'holder', label: t('inventory.doc.user'), render: d => <Holder name={d.holder} kind={d.holderKind} /> },
    { key: 'items', label: t('inventory.doc.devices'), sortValue: d => d.items.length, render: d => (
      <div>
        {d.items.slice(0, 3).map((i, n) => <div key={n}>{name(i)}</div>)}
        {d.items.length > 3 && <div className="text-xs text-gray-500" title={d.items.slice(3).map(name).join('\n')}>+{d.items.length - 3}</div>}
      </div>
    ) },
    { key: 'createdBy', label: t('inventory.doc.createdBy') },
    { key: 'actions', label: '', sortable: false, render: d => (
      <div className="flex justify-end">
        <button className="btn-ghost py-1 px-2" title={t('inventory.doc.open')} onClick={() => pdf(d)}><FileText size={14} /></button>
        {canManage && !d.voidedAt && <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('inventory.doc.void')} onClick={() => setAsk(d)}><Ban size={14} /></button>}
      </div>
    ) },
  ];
  return (
    <>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {rows.length === 0 ? <Empty icon={FileText} title={t(all ? 'inventory.noMatch' : 'inventory.doc.empty')} subtitle={!all && canManage ? t('inventory.doc.emptySub') : null} /> : (
        <div className="card p-0 overflow-hidden"><Table fill resizeKey="inventory-docs" columns={columns} rows={rows}
          card={d => ({ title: <span className={d.voidedAt ? 'line-through text-gray-500' : ''}>{d.number}</span>, sub: fmtDay(d.docDate), meta: <Holder name={d.holder} kind={d.holderKind} />, badge: columns[1].render(d), shown: ['number', 'kind', 'docDate', 'holder'] })} /></div>
      )}
      <ConfirmDialog open={!!ask} danger title={t('inventory.doc.voidTitle')} message={t('inventory.doc.voidMsg', { number: ask?.number })} onConfirm={doVoid} onCancel={() => setAsk(null)} />
    </>
  );
}
