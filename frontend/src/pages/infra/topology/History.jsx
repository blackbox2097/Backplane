// src/pages/infra/topology/History.jsx -- TOPOLOGY_HISTORY_V1 (25.12.2026): ranije veze, u panelu uredjaja i na spisku iznad mape
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, History as HistoryIcon, Link2, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../../services/api';
import { Alert, Empty, Modal, Spinner } from '../../../components/ui';
import { fmtDateTime } from '../../../utils/dates';
import { IconButton, Section } from './PanelParts';

// Forma veze popunjena starom vezom. Ako drugog uredjaja vise nema, bira se novi na istom portu
export const reconnect = (r, node) => {
  const flip = node ? r.a === node : !r.b, [down, own, up, port] = flip ? [r.a, r.pa, r.b, r.pb] : [r.b, r.pb, r.a, r.pa];
  return { up: up || '', port: port || '', down, own: own || '', medium: r.medium };
};

const plain = s => String(s ?? '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const end = (name, port) => `${name || '?'}${port ? ` (${port})` : ''}`;

function When({ r }) {
  const { t } = useTranslation();
  return (
    <div className="text-xs text-gray-500">
      {r.since ? t('topology.past.period', { from: fmtDateTime(r.since), to: fmtDateTime(r.ended) }) : t('topology.past.until', { to: fmtDateTime(r.ended) })}
      {' · '}{t(`topology.past.why.${r.reason || 'other'}`)}{r.by && r.reason !== 'scan' ? ` (${r.by})` : ''}
    </div>
  );
}

// U panelu: samo kad ih ima, zatvoreno dok se ne trazi. stamp se menja kad se veze uredjaja promene
export function PastLinks({ tid, node, stamp, canEdit, onReconnect }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]), [open, setOpen] = useState(false);
  useEffect(() => {
    let on = true;
    api.get(`/tenants/${tid}/topology/history`, { params: { node } }).then(r => { if (on) setRows(r.data.rows); }).catch(() => {});
    return () => { on = false; };
  }, [tid, node, stamp]);
  if (!rows.length) return null;
  return (
    <Section title={<button type="button" className="inline-flex items-center gap-1 hover:text-gray-300" aria-expanded={open} onClick={() => setOpen(o => !o)}>
      <ChevronRight size={13} className={`transition-transform ${open ? 'rotate-90' : ''}`} /> {t('topology.past.panel')} ({rows.length})</button>}>
      {open && <ul>{rows.map(r => { const mine = r.a === node; return (
        <li key={r.id} className="flex items-start gap-2 py-1.5">
          <div className="flex-1 min-w-0"><div className="text-gray-300 break-words">{mine ? end(r.bn, r.pb) : end(r.an, r.pa)}</div>
            {(mine ? r.pa : r.pb) && <div className="text-xs text-gray-500">{t('topology.d.port')} {mine ? r.pa : r.pb}</div>}<When r={r} /></div>
          {canEdit && <IconButton icon={Link2} label={t('topology.past.again')} onClick={() => onReconnect(reconnect(r, node))} />}
        </li>); })}</ul>}
    </Section>
  );
}

export function HistoryList({ tid, location, locName, canEdit, onReconnect, onClose }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null), [error, setError] = useState(''), [q, setQ] = useState(''), [all, setAll] = useState(false);
  useEffect(() => { api.get(`/tenants/${tid}/topology/history`).then(r => setData(r.data)).catch(() => setError(t('topology.loadError'))); }, [tid, t]);
  const rows = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return (data?.rows || []).filter(r => (all || r.al === location || r.bl === location || (r.al == null && r.bl == null))
      && words.every(w => plain([r.an, r.pa, r.bn, r.pb].join(' ')).includes(w)));
  }, [data, q, all, location]);
  return (
    <Modal open onClose={onClose} title={t('topology.past.title')}>
      <div className="space-y-3 text-sm">
        {error && <Alert type="error" message={error} />}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[12rem]"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input autoFocus className="input !pl-8" value={q} onChange={e => setQ(e.target.value)} placeholder={t('topology.past.search')} aria-label={t('topology.past.search')} /></div>
          <label className="flex items-center gap-2 text-gray-400 cursor-pointer"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> {t('topology.past.all')}</label>
        </div>
        {!data && !error ? <div className="py-6 grid place-items-center"><Spinner size={18} /></div> : !rows.length ? <Empty icon={HistoryIcon} title={t(data?.rows.length ? 'common.noResults' : 'topology.past.none')} /> : (
          <ul className="divide-y divide-gray-800 max-h-[55vh] overflow-y-auto pr-1">{rows.map(r => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <div className="flex-1 min-w-0"><div className="text-gray-200 break-words">{end(r.an, r.pa)} – {end(r.bn, r.pb)}</div><When r={r} />
                {all && (r.al ?? r.bl) != null && <div className="text-xs text-gray-600">{[...new Set([r.al, r.bl].filter(x => x != null))].map(locName).join(' – ')}</div>}</div>
              {canEdit && (r.a || r.b) && <button type="button" className="btn-secondary !text-xs flex-shrink-0" onClick={() => onReconnect(reconnect(r))}><Link2 size={14} /> {t('topology.past.again')}</button>}
            </li>))}</ul>)}
        {data && <p className="text-xs text-gray-500">{t('topology.past.hint', { count: data.days })}</p>}
      </div>
    </Modal>
  );
}
