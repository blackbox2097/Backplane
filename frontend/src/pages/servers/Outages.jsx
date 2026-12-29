// src/pages/servers/Outages.jsx -- OUTAGES_V1 (29.12.2026)
// Prekidi: sta je palo, kada i koliko je trajalo, za sve vrste uredjaja. Evidencija je trajna (Logovi se brisu); razlog se upisuje rucno.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquarePlus, Search, Unplug } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert, Badge, Empty, Modal, ModalFooter, Select, Spinner, Table } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import msgT from '../../utils/msgText';
import { fmtDate, fmtDateTime } from '../../utils/dates';

const DAYS = [7, 30, 90, 365];
const KINDS = ['server', 'network_device', 'nas', 'ups', 'service'];
const DAY = 86400000;
// OUTAGE_UPTIME_V1: ran = da li je uredjaj radio za vreme prekida, po uptime-u
const kindOf = r => (r.state === 'battery' ? 'battery' : r.ran === true ? 'link' : r.ran === false ? 'restart' : 'offline');
const lasted = (r, now) => (r.endedAt ? new Date(r.endedAt) : now) - new Date(r.startedAt);

export function span(t, ms) {
  const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60), h = Math.floor(m / 60);
  if (s < 60) return t('outages.span.s', { s });
  if (h < 1) return t('outages.span.m', { m });
  if (h < 24) return (m % 60 ? t('outages.span.h', { h, m: m % 60 }) : t('outages.span.hh', { h }));
  return t('outages.span.d', { d: Math.floor(h / 24), h: h % 24 });
}

function NoteForm({ rows, tenantId, onSave, onClose }) {
  const { t } = useTranslation();
  const same = f => rows.every(r => r[f] === rows[0][f]);
  const [note, setNote] = useState(same('note') ? rows[0].note || '' : '');
  const [planned, setPlanned] = useState(same('planned') ? rows[0].planned : null);
  const mode = r => (r.counts == null ? 'auto' : r.counts ? 'yes' : 'no');
  const [counts, setCounts] = useState(rows.every(r => mode(r) === mode(rows[0])) ? mode(rows[0]) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async e => {
    e.preventDefault();
    setSaving(true); setError('');
    try { await api.put(`/tenants/${tenantId}/outages/note`, { ids: rows.map(r => r.id), note, planned, counts: counts || null }); onSave(); }
    catch (x) { const d = x.response?.data?.detail; setError(typeof d === 'string' ? d : t('outages.saveError')); setSaving(false); }
  };
  return (
    <form id="outage-note" onSubmit={save} className="space-y-4">
      {error && <Alert type="error" message={error} />}
      <p className="text-sm text-gray-400 max-h-24 overflow-y-auto break-words">{[...new Set(rows.map(r => r.name))].join(', ')}</p>
      <div>
        <label className="label">{t('outages.reason')}</label>
        <input className="input" autoFocus maxLength={200} value={note} onChange={e => setNote(e.target.value)} placeholder={t('outages.reasonPh')} />
      </div>
      <div>
        <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
          <input type="checkbox" className="accent-brand-500 w-4 h-4" checked={!!planned} ref={el => { if (el) el.indeterminate = planned === null; }} onChange={e => setPlanned(e.target.checked)} />
          {t('outages.plannedLabel')}
        </label>
        <p className="text-xs text-gray-500 mt-1 ml-6">{t('outages.plannedHint')}</p>
      </div>
      <div>
        <label className="label">{t('outages.inReport')}</label>
        <Select className="input" value={counts} onChange={e => setCounts(e.target.value)}>
          {!counts && <option value="">{t('outages.counts.mixed')}</option>}
          {['auto', 'yes', 'no'].map(k => <option key={k} value={k}>{t(`outages.counts.${k}`)}</option>)}
        </Select>
        <p className="text-xs text-gray-500 mt-1">{t('outages.countsHint')}</p>
      </div>
      <ModalFooter>
        <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button form="outage-note" className="btn btn-primary" disabled={saving}>{saving ? <Spinner size={14} /> : t('common.saveChanges')}</button>
      </ModalFooter>
    </form>
  );
}

export default function Outages() {
  const { t } = useTranslation();
  const tenantId = useAuthStore(s => s.activeTenant?.id);
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState('');
  const [what, setWhat] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [edit, setEdit] = useState(null);           // redovi kojima se upisuje razlog
  const want = useRef('');
  want.current = `${tenantId}|${days}`;

  const load = useCallback(async () => {
    if (!tenantId) return;
    const key = `${tenantId}|${days}`;
    try {
      const r = await api.get(`/tenants/${tenantId}/outages`, { params: { dateFrom: new Date(Date.now() - days * DAY).toISOString() } });
      if (want.current === key) { setData(r.data); setError(false); }
    } catch { if (want.current === key) setError(true); }
  }, [tenantId, days]);
  useEffect(() => { setPicked(new Set()); load(); const i = setInterval(load, 60000); return () => clearInterval(i); }, [load]);
  useEffect(() => { setData(null); }, [tenantId]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => (data?.items || []).filter(r => (!kind || r.kind === kind) && (!what || kindOf(r) === what) && (!q || [r.name, r.location, r.note].some(v => v && v.toLowerCase().includes(q)))), [data, kind, what, q]);
  if (!data) return error ? <Alert type="error" message={t('outages.loadError')} /> : <Spinner />;

  const now = new Date();
  const chosen = rows.filter(r => picked.has(r.id));
  const all = rows.length > 0 && chosen.length === rows.length;
  const pick = id => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const box = (on, change, label) => <input type="checkbox" className="accent-brand-500 w-4 h-4 align-middle" checked={on} onChange={change} aria-label={label} />;
  const stateBadge = r => <span title={['link', 'restart'].includes(kindOf(r)) ? t(`outages.why.${kindOf(r)}`) : undefined}><Badge color={{ battery: 'yellow', link: 'blue' }[kindOf(r)] || 'red'}>{t(`outages.state.${kindOf(r)}`)}</Badge></span>;
  const partly = r => r.planned && r.plannedUntil && (r.endedAt ? new Date(r.endedAt) : now) > new Date(r.plannedUntil);
  const planned = r => r.planned && <span title={partly(r) ? t('outages.plannedOver', { at: fmtDateTime(r.plannedUntil) }) : undefined}><Badge color={partly(r) ? 'yellow' : 'gray'}>{t('outages.planned')}</Badge></span>;
  const end = r => (r.endedAt ? fmtDateTime(r.endedAt) : <span className="text-red-400">{t('outages.ongoing')}</span>);
  const act = r => <button className="btn btn-ghost btn-sm p-1.5" title={t('outages.write')} onClick={() => setEdit([r])}><MessageSquarePlus size={14} /></button>;
  const columns = [
    { key: 'pick', label: '', sortable: false, width: 34, render: r => box(picked.has(r.id), () => pick(r.id), r.name) },
    { key: 'name', label: t('outages.col.name'), render: r => <div className="min-w-0"><div className="truncate" title={r.name}>{r.name}</div><div className="text-xs text-gray-500 truncate">{t(`outages.kind.${r.kind}`)}{r.location ? ` · ${r.location}` : ''}</div></div> },
    { key: 'state', label: t('outages.col.state'), render: r => <div className="flex gap-1.5" title={r.error ? msgT(r.error) : undefined}>{stateBadge(r)}{planned(r)}{r.counts != null && <Badge color="gray">{t(r.counts ? 'outages.inYes' : 'outages.inNo')}</Badge>}</div> },
    { key: 'startedAt', label: t('outages.col.start'), render: r => <span className="whitespace-nowrap">{fmtDateTime(r.startedAt)}</span> },
    { key: 'endedAt', label: t('outages.col.end'), sortValue: r => r.endedAt || '9', render: r => <span className="whitespace-nowrap">{end(r)}</span> },
    { key: 'lasted', label: t('outages.col.lasted'), sortValue: r => lasted(r, now), render: r => <span className="whitespace-nowrap">{span(t, lasted(r, now))}</span> },
    { key: 'note', label: t('outages.reason'), fold: true, render: r => (r.note ? <span title={r.noteBy || undefined}>{r.note}</span> : <span className="text-gray-600">—</span>) },
    { key: 'actions', label: '', sortable: false, render: act },
  ];

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap sticky top-0 z-10 py-2 page-bar">
        <h1 className="text-xl font-semibold">{t('outages.title')}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {chosen.length > 0 && <button className="btn btn-primary btn-sm whitespace-nowrap" onClick={() => setEdit(chosen)}><MessageSquarePlus size={14} /> {t('outages.writeFor', { n: chosen.length })}</button>}
          {rows.length > 0 && <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer whitespace-nowrap">{box(all, () => setPicked(all ? new Set() : new Set(rows.map(r => r.id))), t('outages.all'))}{t('outages.all')}</label>}
          <Select className="input py-1.5 text-sm w-40 flex-shrink-0 glass" value={days} onChange={e => setDays(Number(e.target.value))}>
            {DAYS.map(d => <option key={d} value={d}>{t(`outages.days.${d}`)}</option>)}
          </Select>
          <Select className="input py-1.5 text-sm w-44 flex-shrink-0 glass" value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">{t('outages.allKinds')}</option>
            {KINDS.map(k => <option key={k} value={k}>{t(`outages.kinds.${k}`)}</option>)}
          </Select>
          <Select className="input py-1.5 text-sm w-44 flex-shrink-0 glass" value={what} onChange={e => setWhat(e.target.value)}>
            <option value="">{t('outages.allStates')}</option>
            {['restart', 'link', 'offline', 'battery'].map(k => <option key={k} value={k}>{t(`outages.state.${k}`)}</option>)}
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-44 glass" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
        </div>
      </div>
      <HelpBox topic="outages" />
      {error && <Alert type="error" message={t('outages.loadError')} />}
      {data.more && <Alert type="warning" message={t('outages.more', { n: data.items.length })} />}
      {data.gaps.length > 0 && (
        <div className="text-xs text-gray-500">
          {t('outages.gaps')}{' '}
          {data.gaps.slice(0, 5).map(g => `${fmtDateTime(g.startedAt)}, ${span(t, new Date(g.endedAt) - new Date(g.startedAt))} (${t(`outages.gap.${g.kind}`)})`).join('; ')}
          {data.gaps.length > 5 && ` ${t('outages.gapsMore', { n: data.gaps.length - 5 })}`}
        </div>
      )}
      {rows.length ? (
        <Table fill columns={columns} rows={rows} resizeKey="outages" defaultSort={{ key: 'startedAt', dir: 'desc' }}
          card={r => ({ title: r.name, sub: `${fmtDateTime(r.startedAt)} · ${r.endedAt ? span(t, lasted(r, now)) : t('outages.ongoing')}`, badge: stateBadge(r), meta: r.note, shown: ['pick', 'name'] })} />
      ) : (
        <Empty icon={Unplug} title={t(data.items.length ? 'outages.noMatch' : 'outages.none')} subtitle={data.since ? t('outages.since', { date: fmtDate(data.since) }) : undefined} />
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.length > 1 ? t('outages.writeFor', { n: edit.length }) : t('outages.write')}>
        {edit && <NoteForm rows={edit} tenantId={tenantId} onClose={() => setEdit(null)} onSave={() => { setEdit(null); setPicked(new Set()); load(); }} />}
      </Modal>
    </div>
  );
}
