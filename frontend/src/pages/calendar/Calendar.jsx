// src/pages/calendar/Calendar.jsx -- GLOBAL_CAL_V1 (21.12.2026)
// Globalni kalendar: zakazivanja svih tenanata kojima korisnik ima pristup. Prikaz je isti kao u Zakazivanju
// (ScheduleCalendar), a boja oznacava tenant. Izbor tenanata se pamti u pregledacu; prazan izbor = svi.
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import ScheduleCalendar from '../schedules/ScheduleCalendar';
import { CATEGORIES } from '../schedules/Schedules';

const KEY = 'sm-gcal-tenants';
const saved = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(x) ? x : []; } catch { return []; } };

export default function Calendar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { tenants: all, user, setActiveTenant } = useAuthStore();
  const tenants = useMemo(() => all.map(x => ({ ...x, color: x.color || '#6366f1' })), [all]);
  const [stored, setStored] = useState(saved);
  const picked = useMemo(() => stored.filter(id => tenants.some(x => x.id === id)), [stored, tenants]);
  const [category, setCategory] = useState('');
  const [msg, setMsg] = useState(null);

  const pick = (ids) => { setStored(ids); try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch {} };
  const toggle = (id) => pick(picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]);
  const can = (perm, tenant) => user?.role === 'superadmin' || !!tenant?.[perm];
  const runNow = async (s) => {
    try {
      await api.post(`/tenants/${s.tenant_id}/schedules/${s.id}/run-now`);
      setMsg({ type: 'info', text: t(s.category === 'patch' ? 'schedule.startedPatch' : 'schedule.startedScript', { name: s.name }) });
    } catch (e) { setMsg({ type: 'error', text: e.response?.data?.detail || t('schedule.startError') }); }
  };
  const open = (s, tenant) => {
    setActiveTenant(all.find(x => x.id === tenant.id));
    navigate(`/schedules?view=list&focus=${s.id}`);
  };
  const chip = (on) => clsx('flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors',
    on ? 'border-gray-600 bg-gray-800 text-gray-100' : 'border-gray-800 text-gray-500 hover:text-gray-300');

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-100 flex items-center gap-2"><CalendarDays size={18} /> {t('calendar.title')}</h1>
          <p className="text-sm text-gray-500">{t('calendar.subtitle')}</p>
        </div>
        <div className="flex rounded-lg border border-gray-800 overflow-hidden text-sm">
          {[['', t('schedule.all')], ...Object.entries(CATEGORIES).map(([k, v]) => [k, t(v.label)])].map(([k, l]) => (
            <button key={k || 'all'} onClick={() => setCategory(k)}
              className={clsx('px-3 py-1.5', category === k ? 'bg-gray-800 text-gray-100' : 'text-gray-500 hover:text-gray-300')}>{l}</button>
          ))}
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

      <ScheduleCalendar tenants={tenants} picked={picked} category={category} onRunNow={runNow} onOpen={open}
        canRun={(c, tenant) => can(CATEGORIES[c].run, tenant)} />
    </div>
  );
}
