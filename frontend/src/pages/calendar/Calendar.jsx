// src/pages/calendar/Calendar.jsx -- GLOBAL_CAL_V1, ONE_CAL_V1 (21.12.2026)
// Kalendar: zakazivanja svih tenanata kojima korisnik ima pristup, i mesto gde se dodaju i menjaju. Boja oznacava tenant.
// Izbor tenanata se pamti u pregledacu; prazan izbor = svi. ?tenant=<id> (dugme u Zakazivanju) otvara samo taj tenant,
// bez menjanja zapamcenog izbora.
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, Plus } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import CalendarView from './CalendarView';
import { CATEGORIES, ScheduleModal, canIn, manageable } from '../schedules/ScheduleForm';

const KEY = 'sm-gcal-tenants';
const saved = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(x) ? x : []; } catch { return []; } };

export default function Calendar() {
  const { t } = useTranslation();
  const { tenants: all, user, activeTenant } = useAuthStore();
  const [params, setParams] = useSearchParams();
  const tenants = useMemo(() => all.map(x => ({ ...x, color: x.color || '#6366f1' })), [all]);
  const [stored, setStored] = useState(() => (params.get('tenant') ? [params.get('tenant')] : saved()));
  const picked = useMemo(() => stored.filter(id => tenants.some(x => x.id === id)), [stored, tenants]);
  const [category, setCategory] = useState('');
  const [msg, setMsg] = useState(null);
  const [modal, setModal] = useState(null);       // null | { tenant, schedule?, day? }
  const [reloadKey, setReloadKey] = useState(0);

  const pick = (ids) => { if (params.get('tenant')) setParams({}, { replace: true }); setStored(ids); try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch {} };
  const toggle = (id) => pick(picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]);
  const runNow = async (s) => {
    try {
      await api.post(`/tenants/${s.tenant_id}/schedules/${s.id}/run-now`);
      setMsg({ type: 'info', text: t(s.category === 'patch' ? 'schedule.startedPatch' : 'schedule.startedScript', { name: s.name }) });
    } catch (e) { setMsg({ type: 'error', text: e.response?.data?.detail || t('schedule.startError') }); }
  };
  // nov raspored: podrazumevan je izabrani tenant, inace onaj iz ostatka aplikacije
  const editable = tenants.filter(x => manageable(user, x).length);
  const addNew = (day) => setModal({ day, tenant: editable.find(x => picked.includes(x.id)) || editable.find(x => x.id === activeTenant?.id) || editable[0] });
  const chip = (on) => clsx('flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors',
    on ? 'border-gray-600 bg-gray-800 text-gray-100' : 'border-gray-800 text-gray-500 hover:text-gray-300');

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-100 flex items-center gap-2"><CalendarDays size={18} /> {t('calendar.title')}</h1>
          <p className="text-sm text-gray-500">{t('calendar.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
        <div className="flex rounded-lg border border-gray-800 overflow-hidden text-sm">
          {[['', t('schedule.all')], ...Object.entries(CATEGORIES).map(([k, v]) => [k, t(v.label)])].map(([k, l]) => (
            <button key={k || 'all'} onClick={() => setCategory(k)}
              className={clsx('px-3 py-1.5', category === k ? 'bg-gray-800 text-gray-100' : 'text-gray-500 hover:text-gray-300')}>{l}</button>
          ))}
        </div>
        {editable.length > 0 && <button className="btn-primary" onClick={() => addNew()}><Plus size={16} /> {t('schedule.new')}</button>}
        </div>
      </div>

      {tenants.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('calendar.tenants')}>
          <button className={chip(!picked.length)} aria-pressed={!picked.length} onClick={() => pick([])}>{t('calendar.allTenants')}</button>
          {tenants.map(x => (
            <button key={x.id} className={chip(picked.includes(x.id))} aria-pressed={picked.includes(x.id)} onClick={() => toggle(x.id)}>
              <span className="w-2 h-2 rounded-full" style={{ background: x.color }} /> {x.name}
            </button>
          ))}
        </div>
      )}

      <HelpBox topic="calendar" />
      {msg && <Alert type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      <CalendarView tenants={tenants} picked={picked} category={category} reloadKey={reloadKey} onRunNow={runNow}
        onNew={editable.length ? addNew : null} onEdit={(schedule, tenant) => setModal({ schedule, tenant })}
        canRun={(c, tenant) => canIn(user, tenant, CATEGORIES[c].run)} canManage={(c, tenant) => canIn(user, tenant, CATEGORIES[c].manage)} />

      {modal && (
        <ScheduleModal tenant={modal.tenant} schedule={modal.schedule} presetCategory={category} presetDate={modal.day}
          tenants={modal.schedule ? null : editable} onTenant={id => setModal(m => ({ ...m, tenant: editable.find(x => x.id === id) }))}
          title={modal.schedule ? `${t('common.editTitle', { name: modal.schedule.name })} · ${modal.tenant.name}` : t('schedule.new')}
          onSave={() => { setModal(null); setReloadKey(k => k + 1); }} onClose={() => setModal(null)} />
      )}
    </div>
  );
}
