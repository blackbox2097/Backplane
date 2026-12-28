// src/pages/inventory/AllFirms.jsx -- INVENTORY_FIRMS_V1: uredjaji svih firmi klijenta u jednoj listi; klik otvara uredjaj u njegovoj firmi
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Boxes, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, Empty, Select, Spinner, Table, usePhone, useTablet } from '../../components/ui';
import { specList } from '../../utils/inventoryKinds';

const DASH = <span className="text-gray-600">—</span>;

export default function AllFirms({ firms, baseOf, statusColor, Holder, cardHead, onOpen, onClose }) {
  const { t } = useTranslation();
  const phone = usePhone(), tablet = useTablet();      // bez autoFocus: tastatura bi prekrila listu
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('active');
  const key = firms.map(f => f.id).join();
  useEffect(() => {
    let off = false;
    Promise.all(firms.map(f => api.get(`${baseOf(f.id)}/devices`).then(r => r.data.map(d => ({ ...d, firm: f.name, firmId: f.id })))))
      .then(x => !off && setData(x.flat()), e => { if (!off) { setData([]); setError(e.response?.data?.detail || t('inventory.loadError')); } });
    return () => { off = true; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (data || []).filter(d => {
      if (status === 'active' ? ['writeoff', 'retired', 'moved'].includes(d.status) : d.status !== status) return false;
      const text = [d.firm, d.assetId, t(`inventory.kind.${d.kind}`), d.holder, d.location, d.department, d.manufacturer, d.model, d.serialNumber, ...specList(d, t), d.notes].filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [data, query, status, t]);
  const columns = [
    { key: 'firm', label: t('inventory.firm.one') },
    { key: 'assetId', label: t('inventory.f.assetId'), render: d => d.assetId || DASH },
    ...(tablet ? [] : [{ key: 'kind', label: t('inventory.f.kind'), sortValue: d => t(`inventory.kind.${d.kind}`), render: d => t(`inventory.kind.${d.kind}`) }]),   // na tabletu je vrsta ispod modela
    { key: 'model', label: t('inventory.f.model'), sortValue: d => [d.manufacturer, d.model].filter(Boolean).join(' ') || null, render: d => <div>{[d.manufacturer, d.model].filter(Boolean).join(' ') || DASH}{tablet && <div className="text-xs text-gray-500">{t(`inventory.kind.${d.kind}`)}</div>}</div> },
    { key: 'holder', label: t('inventory.f.holder'), render: d => <Holder name={d.holder} kind={d.holderKind} /> },
    { key: 'status', label: t('inventory.f.status'), render: d => <Badge color={statusColor[d.status]}>{t(`inventory.status.${d.status}`)}</Badge> },
  ];
  return (
    <div className="touch space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 sticky top-0 z-10 py-2 page-bar">
        <div>
          <h1 className="text-lg font-semibold text-gray-100">{t('inventory.firm.all')}</h1>
          <p className="text-sm text-gray-500">{data ? t('inventory.count', { count: rows.length }) : ' '} · {t('inventory.firm.allHint')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select className="input py-1.5 text-sm w-40 glass" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="active">{t('inventory.filter.active')}</option>
            {['assigned', 'free', 'service', 'writeoff', 'retired'].map(s => <option key={s} value={s}>{t(`inventory.status.${s}`)}</option>)}
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-48 glass" autoFocus={!phone && !tablet} placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <button className="btn-secondary" onClick={onClose}><ArrowLeft size={15} /> {t('inventory.firm.back')}</button>
        </div>
      </div>
      {error && <Alert type="error" message={error} />}
      {!data ? <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>
        : rows.length === 0 ? <Empty icon={Boxes} title={t('inventory.noMatch')} />
          : <div className="card p-0 overflow-hidden"><Table fill resizeKey="inventory-all" columns={columns} rows={rows}
            card={d => ({ ...cardHead(d, t, d.firm, t(`inventory.kind.${d.kind}`)), meta: d.holder && <Holder name={d.holder} kind={d.holderKind} />, badge: <Badge color={statusColor[d.status]}>{t(`inventory.status.${d.status}`)}</Badge>, shown: [] })}
            onRowClick={d => onOpen(d.firmId, d)} /></div>}
    </div>
  );
}
