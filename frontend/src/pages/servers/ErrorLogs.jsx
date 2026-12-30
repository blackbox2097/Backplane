// src/pages/servers/ErrorLogs.jsx -- ERRORLOG_V1 (30.12.2026)
// Logovi gresaka: isti problem na istom serveru je jedan red. Hitnost racuna baza (error_log_view), ovde se samo prikazuje i menja.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Eye, RefreshCw, RotateCcw, ScrollText, Search, SlidersHorizontal, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert, Badge, Empty, Modal, ModalFooter, Select, SlideGroup, Spinner, Switch, Table } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import msgT from '../../utils/msgText';
import useLiveList from '../../utils/useLiveList';
import { fmtDateTime } from '../../utils/dates';

const LEVELS = ['critical', 'important', 'watch', 'noise'];
const COLOR = { critical: 'red', important: 'yellow', watch: 'blue', noise: 'gray' };
const CATEGORIES = ['disk', 'hardware', 'memory', 'service', 'login', 'app', 'other'];
const tabOf = p => (p.state === 'resolved' ? 'resolved' : p.level === 'noise' ? 'noise' : 'open');
// hitnost, pa neviđeno, pa poslednji put
const order = p => LEVELS.indexOf(p.level) * 1e14 + (p.state === 'new' ? 0 : 1e13) - new Date(p.lastAt).getTime();
const detail = e => { const d = e.response?.data?.detail; return typeof d === 'string' ? d : null; };

function LevelForm({ item, preset, tenantId, superadmin, onClose, onSaved }) {
  const { t } = useTranslation();
  const [level, setLevel] = useState(preset || (item.scope ? item.level : ''));
  const [scope, setScope] = useState(item.scope && (item.scope !== 'all' || superadmin) ? item.scope : 'server');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try { await api.put(`/tenants/${tenantId}/error-logs/${item.id}/level`, { level: level || null, scope }); onSaved(); }
    catch (x) { setError(detail(x) || t('errorLogs.saveError')); setBusy(false); }
  };
  return (
    <form id="errorlog-level" onSubmit={save} className="space-y-4 text-sm">
      {error && <Alert type="error" message={error} />}
      <div>
        <label className="label">{t('errorLogs.col.level')}</label>
        <Select className="input" value={level} onChange={e => setLevel(e.target.value)}>
          <option value="">{t('errorLogs.levelAuto', { level: t(`errorLogs.level.${item.autoLevel}`) })}</option>
          {LEVELS.map(l => <option key={l} value={l}>{t(`errorLogs.level.${l}`)}</option>)}
        </Select>
        <p className="text-xs text-gray-500 mt-1">{t('errorLogs.levelHint')}</p>
      </div>
      <div>
        <label className="label">{t('errorLogs.forWhat')}</label>
        <Select className="input" value={scope} onChange={e => setScope(e.target.value)}>
          {['server', 'tenant', ...(superadmin ? ['all'] : [])].map(s => <option key={s} value={s}>{t(`errorLogs.scope.${s}`)}</option>)}
        </Select>
      </div>
      <ModalFooter>
        <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button form="errorlog-level" className="btn btn-primary" disabled={busy}>{busy ? <Spinner size={14} /> : t('common.saveChanges')}</button>
      </ModalFooter>
    </form>
  );
}

function Context({ item, n, tenantId }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    api.get(`/tenants/${tenantId}/error-logs/${item.id}/context`, { params: { n }, timeout: 200000 })
      .then(r => on && setData(r.data)).catch(x => on && setError(detail(x) || t('errorLogs.loadError')));
    return () => { on = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Alert type="error" message={error} />;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">{t('errorLogs.contextHint')}</p>
      {!data.lines.length && <p className="text-sm text-gray-500">{t('errorLogs.contextNone')}</p>}
      <ul className="font-mono text-xs space-y-1 max-h-[60vh] overflow-y-auto">
        {data.lines.map((l, i) => (
          <li key={i} className={`flex gap-3 px-1 ${Math.abs(new Date(l.at) / 1000 - data.at) < 1 ? 'bg-yellow-500/10' : ''}`}>
            <span className="text-gray-500 whitespace-nowrap">{fmtDateTime(l.at, true).slice(-8)}</span>
            <span className="break-words min-w-0"><span className="text-gray-400">{l.source}: </span>{l.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ErrorLogs() {
  const { t, i18n } = useTranslation();
  const { activeTenant, user, hasPerm } = useAuthStore();
  const tenantId = activeTenant?.id;
  const manage = hasPerm('perm_servers_manage');
  const [params, setParams] = useSearchParams();
  const server = params.get('server') || '';
  const setServer = v => setParams(v ? { server: v } : {}, { replace: true });
  const [tab, setTab] = useState('open');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [level, setLevel] = useState(null);          // { item, preset }
  const [context, setContext] = useState(null);      // { item, n }
  const [waiting, setWaiting] = useState(false);

  const reload = useLiveList(tenantId, () => api.get(`/tenants/${tenantId}/error-logs`).then(r => ({ tenantId, ...r.data })),
    d => { if (d) { setData(d); setError(''); } else setError(t('errorLogs.loadError')); });
  useEffect(() => { setData(null); }, [tenantId]);
  // dok citanje traje, cesce osvezavaj
  const reading = waiting || !!data?.reading;
  useEffect(() => {
    if (!reading) return undefined;
    const i = setInterval(async () => { await reload(); setWaiting(false); }, 4000);
    return () => clearInterval(i);
  }, [reading, reload]);

  const title = useCallback(p => (p.rule && i18n.exists(`errorLogs.rule.${p.rule}`) ? t(`errorLogs.rule.${p.rule}`) : p.samples.at(-1)?.text || p.msg), [t, i18n]);
  const list = useMemo(() => (data?.tenantId === tenantId ? data.items : []).map(p => ({ ...p, title: title(p) })), [data, tenantId, title]);
  const q = query.trim().toLowerCase();
  const match = useMemo(() => list.filter(p => (!server || p.serverId === server) && (!category || p.category === category)
    && (!q || [p.title, p.serverName, p.source, ...p.samples.map(s => s.text)].some(v => v.toLowerCase().includes(q)))), [list, server, category, q]);
  const rows = useMemo(() => match.filter(p => tabOf(p) === tab), [match, tab]);
  if (!data || data.tenantId !== tenantId) return error ? <Alert type="error" message={error} /> : <Spinner />;

  const act = async (f) => { setError(''); try { await f(); } catch (x) { setError(detail(x) || t('errorLogs.saveError')); } reload(); };
  const setState = (p, state) => act(() => api.put(`/tenants/${tenantId}/error-logs/state`, { ids: [p.id], state }));
  const readNow = () => { setWaiting(true); act(() => api.post(`/tenants/${tenantId}/error-logs/read`)); };
  const count = k => match.filter(p => tabOf(p) === k).length;
  const bad = data.servers.filter(s => s.enabled && s.error);
  const levelBadge = p => <Badge color={COLOR[p.level]}>{t(`errorLogs.level.${p.level}`)}</Badge>;
  const mark = p => p.state === 'new' && p.level !== 'noise' && <Badge color="purple">{t(p.reopened ? 'errorLogs.again' : 'errorLogs.new')}</Badge>;
  const cat = p => (p.rule ? t(`errorLogs.category.${p.category}`) : t('errorLogs.unknown'));
  const columns = [
    { key: 'level', label: t('errorLogs.col.level'), sortValue: order, render: levelBadge },
    { key: 'title', label: t('errorLogs.col.problem'), width: 420, render: p => (
      <div className="w-[25rem] min-w-0">
        <div className="flex items-center gap-2"><span className={`truncate ${p.state === 'new' ? 'text-gray-100' : ''}`} title={p.title}>{p.title}</span>{mark(p)}</div>
        <div className="text-xs text-gray-500 truncate" title={p.samples.at(-1)?.text}>{p.source}{p.title !== p.samples.at(-1)?.text ? `: ${p.samples.at(-1)?.text || ''}` : ''}</div>
      </div>) },
    { key: 'serverName', label: t('errorLogs.col.server') },
    { key: 'category', label: t('errorLogs.col.category'), sortValue: cat, render: cat },
    { key: 'count', label: t('errorLogs.col.count'), render: p => <span>{p.count}{p.recent > 0 && p.recent !== p.count && <span className="block text-xs text-gray-500 whitespace-nowrap">{t('errorLogs.recent', { n: p.recent })}</span>}</span> },
    { key: 'lastAt', label: t('errorLogs.col.last'), render: p => <span className="whitespace-nowrap">{fmtDateTime(p.lastAt)}</span> },
  ];
  const open = p => (
    <div className="space-y-3 text-sm max-w-[60rem]">
      {p.rule && i18n.exists(`errorLogs.tip.${p.rule}`) && <p className="text-gray-300">{t(`errorLogs.tip.${p.rule}`)}</p>}
      <p className="text-xs text-gray-500">
        {t('errorLogs.first', { at: fmtDateTime(p.firstAt) })}{p.quiet > 0 && ` · ${t('errorLogs.quiet', { n: p.quiet })}`}{p.scope && ` · ${t('errorLogs.changed', { scope: t(`errorLogs.scope.${p.scope}`) })}`}
      </p>
      <ul className="divide-y divide-gray-800/60">
        {p.samples.map((s, n) => (
          <li key={n} className="py-1.5 flex gap-3 items-start">
            <span className="text-gray-500 whitespace-nowrap text-xs pt-0.5">{fmtDateTime(new Date(s.at * 1000), true)}</span>
            <span className="flex-1 min-w-0 break-words font-mono text-xs pt-0.5">{s.text}</span>
            {manage && <button className="btn btn-ghost btn-sm p-1.5 -my-1" title={t('errorLogs.context')} aria-label={t('errorLogs.context')} onClick={() => setContext({ item: p, n })}><ScrollText size={14} /></button>}
          </li>
        )).reverse()}
      </ul>
      {manage && (
        <div className="flex flex-wrap gap-2">
          {p.state === 'resolved'
            ? <button className="btn btn-secondary btn-sm" onClick={() => setState(p, 'seen')}><RotateCcw size={14} /> {t('errorLogs.reopen')}</button>
            : <>
              {p.state === 'new' && <button className="btn btn-secondary btn-sm" onClick={() => setState(p, 'seen')}><Eye size={14} /> {t('errorLogs.seen')}</button>}
              <button className="btn btn-secondary btn-sm" onClick={() => setState(p, 'resolved')}><Check size={14} /> {t('errorLogs.resolve')}</button>
            </>}
          <button className="btn btn-secondary btn-sm" onClick={() => setLevel({ item: p })}><SlidersHorizontal size={14} /> {t('errorLogs.change')}</button>
          {p.level !== 'noise' && <button className="btn btn-secondary btn-sm" onClick={() => setLevel({ item: p, preset: 'noise' })}><VolumeX size={14} /> {t('errorLogs.mute')}</button>}
        </div>
      )}
    </div>
  );
  const status = s => (!s.enabled ? t('errorLogs.off') : s.error ? msgT(s.error) : !s.readAt ? (s.status === 'offline' ? t('errorLogs.offline') : t('errorLogs.never')) : t('errorLogs.readAt', { at: fmtDateTime(s.readAt) }));
  const never = data.servers.some(s => s.enabled && !s.readAt && !s.error && s.status !== 'offline');

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap sticky top-0 z-10 py-2 page-bar">
        <h1 className="text-xl font-semibold">{t('errorLogs.title')}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Select className="input py-1.5 text-sm w-48 flex-shrink-0 glass" value={server} onChange={e => setServer(e.target.value)}>
            <option value="">{t('errorLogs.allServers')}</option>
            {data.servers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select className="input py-1.5 text-sm w-44 flex-shrink-0 glass" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">{t('errorLogs.allCategories')}</option>
            {CATEGORIES.map(c => <option key={c} value={c}>{t(`errorLogs.category.${c}`)}</option>)}
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-44 glass" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          {manage && <button className="btn btn-secondary whitespace-nowrap" disabled={reading} onClick={readNow}>{reading ? <Spinner size={14} /> : <RefreshCw size={15} />} {t(reading ? 'errorLogs.reading' : 'errorLogs.read')}</button>}
        </div>
      </div>
      <HelpBox topic="errorLogs" />
      {error && <Alert type="error" message={error} />}
      <SlideGroup className="gap-1 border-b border-gray-800" value={tab} onChange={setTab}
        item="px-3 py-2 text-sm border-b-2 border-transparent" on="text-brand-400" off="text-gray-500 hover:text-gray-300" marker="border-b-2 border-brand-400"
        items={['open', 'noise', 'resolved'].map(k => [k, `${t(`errorLogs.tab.${k}`)} (${count(k)})`])} />
      <details className="text-sm card p-3">
        <summary className="cursor-pointer text-gray-400">{t('errorLogs.servers')}{bad.length > 0 && <span className="text-yellow-400"> · {t('errorLogs.serversBad', { n: bad.length })}</span>}</summary>
        <ul className="divide-y divide-gray-800/60 mt-2 max-h-72 overflow-y-auto">
          {data.servers.map(s => (
            <li key={s.id} className="py-1.5 flex items-center gap-3">
              <span className="w-56 truncate" title={s.name}>{s.name}</span>
              <span className={`flex-1 min-w-0 text-xs break-words ${s.enabled && s.error ? 'text-yellow-400' : 'text-gray-500'}`}>
                {status(s)}{s.enabled && s.limited && <span className="block text-yellow-400">{t('errorLogs.limited')}</span>}{s.enabled && s.skipped > 0 && <span className="block">{t('errorLogs.skipped', { n: s.skipped })}</span>}
              </span>
              {manage && <Switch checked={s.enabled} onChange={() => act(() => api.put(`/tenants/${tenantId}/error-logs/servers/${s.id}`, { enabled: !s.enabled }))} title={`${s.name}: ${t(s.enabled ? 'errorLogs.on' : 'errorLogs.off')}`} />}
            </li>
          ))}
        </ul>
      </details>
      {rows.length ? (
        <Table key={tab} fill columns={columns} rows={rows} resizeKey="errorlogs" defaultSort={{ key: 'level', dir: 'asc' }} renderExpanded={open}
          card={p => ({ title: p.title, sub: `${p.serverName} · ${fmtDateTime(p.lastAt)} · ${p.count}×`, badge: levelBadge(p), meta: mark(p), shown: ['level', 'title', 'serverName', 'count', 'lastAt'] })} />
      ) : (
        <Empty icon={ScrollText} title={t(never ? 'errorLogs.waiting' : list.length ? 'errorLogs.noMatch' : 'errorLogs.none')} subtitle={t('errorLogs.noneSub')} />
      )}
      <Modal open={!!level} onClose={() => setLevel(null)} title={t(level?.preset ? 'errorLogs.mute' : 'errorLogs.change')}>
        {level && <LevelForm {...level} tenantId={tenantId} superadmin={user?.role === 'superadmin'} onClose={() => setLevel(null)} onSaved={() => { setLevel(null); reload(); }} />}
      </Modal>
      <Modal open={!!context} onClose={() => setContext(null)} size="xl" title={context ? t('errorLogs.contextTitle', { at: fmtDateTime(new Date(context.item.samples[context.n].at * 1000), true) }) : ''}>
        {context && <Context {...context} tenantId={tenantId} />}
      </Modal>
    </div>
  );
}
