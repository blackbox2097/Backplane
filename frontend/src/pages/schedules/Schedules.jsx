// src/pages/schedules/Schedules.jsx -- SCHED_UNIFIED_V1 (3.12.2026)
// Objedinjeno zakazivanje (Operacije -> Zakazivanje): jedna lista i jedna forma za sve kategorije.
// Zamenjuje "Zakazano" za skripte i tab "Zakazano" na stranici Patching.
// ONE_CAL_V1 (21.12.2026): kalendar je samo jedan (pages/calendar); dugme ga otvara za izabrani tenant. Forma je u ScheduleForm.jsx.
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Edit, Copy, Play, CalendarClock, Search, CalendarDays } from 'lucide-react';   // RULE_COPY_V1
import clsx from 'clsx';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { ConfirmDialog, Alert, Spinner, Empty, Table, Select, copyName, Switch, useRowFocus } from '../../components/ui';   // SWITCH_V1
import HelpBox from '../../components/HelpBox';
import { CATEGORIES, ScheduleModal, manageable } from './ScheduleForm';
import { describeSchedule, relTime, fmtWhen } from '../../utils/scheduleText';
import { useTranslation } from 'react-i18next';   // I18N_V1
import i18n from '../../i18n';

const actionLabel = (a) => i18n.t(`schedule.action.${a}`);
const LAST = {
  done: ['schedule.last.done', 'text-green-500'], failed: ['schedule.last.failed', 'text-red-500'],
  running: ['schedule.last.running', 'text-yellow-500'], cancelled: ['schedule.last.cancelled', 'text-gray-400'],
};

function subline(s) {
  const t = i18n.t.bind(i18n);   // I18N_V1
  if (s.category === 'script') {
    const srv = s.server_names.length > 3 ? t('schedule.sub.servers', { count: s.server_names.length }) : s.server_names.join(', ');
    return `${s.script_name || '—'} · ${srv || t('schedule.sub.noServers')}`;
  }
  // PATCH_MULTI_V1: prazna lista = svi serveri tenanta
  const n = s.server_names.length;
  const scope = n === 0 ? t('schedule.sub.allServers')
    : n > 3 ? t('schedule.sub.servers', { count: n }) : t('schedule.sub.only', { name: s.server_names.join(', ') });
  return `${actionLabel(s.action)}${s.auto_reboot ? ' + restart' : ''} · ${scope} · ${t('schedule.sub.upTo', { min: s.duration_min })}`;
}

export default function Schedules() {
  const { activeTenant, hasPerm, user } = useAuthStore();
  const tenantId = activeTenant?.id;
  const navigate = useNavigate();
  const { t } = useTranslation();   // I18N_V1
  const [params, setParams] = useSearchParams();
  const catFilter = CATEGORIES[params.get('category')] ? params.get('category') : '';
  const allowed = manageable(user, activeTenant);

  const [list, setList] = useState(null);
  const [modal, setModal] = useState(null);          // null | 'add' | schedule
  const [delConfirm, setDelConfirm] = useState(null);
  const [running, setRunning] = useState(null);
  const [msg, setMsg] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const load = useCallback(async () => {
    if (!tenantId) return;
    try { const { data } = await api.get(`/tenants/${tenantId}/schedules`); setList(data); } catch { setList([]); }
  }, [tenantId]);
  useEffect(() => { load(); }, [load]);
  useRowFocus(!!list);   // ROW_FOCUS_V1

  const err = (e, def) => setMsg({ type: 'error', text: e.response?.data?.detail || def });
  const handleToggle = async (s) => {
    try { await api.post(`/tenants/${tenantId}/schedules/${s.id}/toggle`); load(); } catch (e) { err(e, t('common.error')); }
  };
  const handleRunNow = async (s) => {
    setRunning(s.id);
    try {
      await api.post(`/tenants/${tenantId}/schedules/${s.id}/run-now`);
      setMsg({ type: 'info', text: s.category === 'patch'
        ? t('schedule.startedPatch', { name: s.name })
        : t('schedule.startedScript', { name: s.name }) });
      load();
    } catch (e) { err(e, t('schedule.startError')); }
    finally { setRunning(null); }
  };
  const handleDelete = async (s) => {
    try { await api.delete(`/tenants/${tenantId}/schedules/${s.id}`); setDelConfirm(null); load(); }
    catch (e) { setDelConfirm(null); err(e, t('common.deleteError')); }
  };
  const setCat = (c) => { const p = new URLSearchParams(params); c ? p.set('category', c) : p.delete('category'); setParams(p, { replace: true }); };

  if (!list) return <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>;
  const q = searchQuery.trim().toLowerCase();
  const filtered = list.filter(s =>
    (!catFilter || s.category === catFilter) &&
    (!statusFilter || (statusFilter === 'active' ? s.active : !s.active)) &&
    (!q || [s.name, subline(s), describeSchedule(s.cron_expression, s.run_once_at), s.cron_expression]
      .filter(Boolean).some(v => String(v).toLowerCase().includes(q))));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-100 flex items-center gap-2"><CalendarClock size={18} /> {t('schedule.title')}</h1>
          <p className="text-sm text-gray-500">
            {(q || statusFilter || catFilter) ? t('schedule.countFiltered', { shown: filtered.length, count: list.length }) : t('schedule.count', { count: list.length })}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-lg border border-gray-800 overflow-hidden text-sm">
            {[['', t('schedule.all')], ...Object.entries(CATEGORIES).map(([k, v]) => [k, t(v.label)])].map(([k, l]) => (
              <button key={k || 'all'} onClick={() => setCat(k)}
                className={clsx('px-3 py-1.5', catFilter === k ? 'bg-gray-800 text-gray-100' : 'text-gray-500 hover:text-gray-300')}>{l}</button>
            ))}
          </div>
          <Select className="input py-1.5 text-sm w-32 glass" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">{t('common.allStatuses')}</option><option value="active">{t('schedule.active')}</option><option value="paused">{t('schedule.paused')}</option>
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-48 glass" placeholder={t('common.search')} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <button className="btn-secondary" title={t('schedule.openCalendar')} onClick={() => navigate(`/calendar?tenant=${tenantId}`)}><CalendarDays size={15} /> {t('schedule.calendar')}</button>
          {allowed.length > 0 && <button className="btn-primary" onClick={() => setModal('add')}><Plus size={16} /> {t('schedule.new')}</button>}
        </div>
      </div>

      <HelpBox topic="schedules" />

      {msg && <Alert type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      {list.length === 0 ? (
        <Empty icon={CalendarClock} title={t('schedule.emptyTitle')}
          subtitle={t('schedule.emptySubtitle')}
          action={allowed.length > 0 && <button className="btn-primary" onClick={() => setModal('add')}><Plus size={14} /> {t('schedule.new')}</button>} />
      ) : filtered.length === 0 ? (
        <div className="text-center text-sm text-gray-500 py-8">{t('schedule.noMatch')}</div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <Table
            resizeKey="schedules"
            defaultSort={{ key: 'name' }}
            columns={[
              { key: 'name', label: t('schedule.col.name'), render: s => (
                <div className="min-w-0">
                  <div className="font-medium text-gray-200">{s.name}</div>
                  <div className="text-xs text-gray-600 truncate max-w-md">{subline(s)}</div>
                </div>
              )},
              { key: 'category', label: t('schedule.col.category'), sortValue: s => t(CATEGORIES[s.category].label), render: s => (
                <span className={CATEGORIES[s.category].badge}>{t(CATEGORIES[s.category].label)}</span>
              )},
              { key: 'cron', label: t('schedule.col.schedule'), sortable: false, render: s => (
                <span className="text-xs text-gray-300" title={s.cron_expression || ''}>{describeSchedule(s.cron_expression, s.run_once_at)}</span>
              )},
              { key: 'active', label: t('schedule.col.status'), sortValue: s => (s.active ? 0 : 1), render: s => (
                hasPerm(CATEGORIES[s.category].manage)
                  ? <Switch checked={s.active} onChange={() => handleToggle(s)}
                      title={s.active ? t('schedule.pause') : t('schedule.activate')}
                      label={s.active ? t('schedule.statusActive') : t('schedule.statusPaused')} />
                  : <span className={s.active ? 'badge-green' : 'badge-gray'}>{s.active ? t('schedule.statusActive') : t('schedule.statusPaused')}</span>
              )},
              { key: 'next_run_at', label: t('schedule.col.next'), render: s => (
                <div className="text-xs" title={s.next_run_at ? fmtWhen(s.next_run_at) : ''}>
                  <span className="text-gray-400">{s.active ? (relTime(s.next_run_at) || '—') : '—'}</span>
                </div>
              )},
              { key: 'last_run_at', label: t('schedule.col.last'), render: s => (
                <div className="text-xs">
                  {s.last_run_at ? (
                    <>
                      <div className="text-gray-500" title={fmtWhen(s.last_run_at)}>{relTime(s.last_run_at)}</div>
                      {s.last_status && <span className={LAST[s.last_status]?.[1]}>{LAST[s.last_status] ? t(LAST[s.last_status][0]) : s.last_status}</span>}
                    </>
                  ) : <span className="text-gray-600">{t('common.never')}</span>}
                </div>
              )},
              { key: 'actions', label: '', sortable: false, render: s => {
                const canManage = hasPerm(CATEGORIES[s.category].manage);
                const canRun = hasPerm(CATEGORIES[s.category].run);
                return (
                  <div className="flex items-center gap-1 justify-end">
                    {canRun && (
                      <button className="btn-ghost py-1 px-2" onClick={() => handleRunNow(s)} disabled={running === s.id} title={t('schedule.runNow')}>
                        {running === s.id ? <Spinner size={13} /> : <Play size={13} />}
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button className="btn-ghost py-1 px-2" onClick={() => setModal(s)} title={t('common.edit')}><Edit size={13} /></button>
                        <button className="btn-ghost py-1 px-2" title={t('common.copy')}
                          onClick={() => setModal({ ...s, id: undefined, _copyOf: s.name, name: copyName(s.name, (list || []).map(x => x.name)) })}>
                          <Copy size={13} />
                        </button>
                        <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" onClick={() => setDelConfirm(s)} title={t('common.delete')}><Trash2 size={13} /></button>
                      </>
                    )}
                  </div>
                );
              }},
            ]}
            rows={filtered}
          />
        </div>
      )}

      {modal && (
        <ScheduleModal tenant={activeTenant} schedule={modal === 'add' ? null : modal} presetCategory={catFilter}
          title={modal === 'add' ? t('schedule.new') : modal._copyOf ? t('common.copyTitle', { name: modal._copyOf }) : t('common.editTitle', { name: modal.name })}
          onSave={() => { setModal(null); load(); }} onClose={() => setModal(null)} />
      )}

      <ConfirmDialog open={!!delConfirm} title={t('schedule.deleteTitle')}
        message={t('schedule.deleteMsg', { name: delConfirm?.name })} danger
        onConfirm={() => handleDelete(delConfirm)} onCancel={() => setDelConfirm(null)} />
    </div>
  );
}
