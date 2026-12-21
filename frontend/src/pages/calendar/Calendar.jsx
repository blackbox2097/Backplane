// src/pages/calendar/Calendar.jsx -- GLOBAL_CAL_V1, ONE_CAL_V1 (21.12.2026)
// Kalendar: zakazivanja svih tenanata kojima korisnik ima pristup, i mesto gde se dodaju i menjaju. Boja oznacava tenant.
// Izbor tenanata se pamti u pregledacu; prazan izbor = svi. ?tenant=<id> (dugme u Zakazivanju) otvara samo taj tenant,
// bez menjanja zapamcenog izbora.
// PLANNER_V1: rucne stavke (ItemForm.jsx). "Samo za mene" se u izboru ponasa kao jos jedan tenant (ME).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, CalendarDays, ChevronDown, Plus, StickyNote } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert, ConfirmDialog, useDismiss } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import CalendarView from './CalendarView';
import ItemModal, { ME, ScopeDialog } from './ItemForm';
import { CATEGORIES, ScheduleModal, canIn, manageable } from '../schedules/ScheduleForm';

const KEY = 'sm-gcal-tenants';
const saved = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(x) ? x : []; } catch { return []; } };

export default function Calendar() {
  const { t } = useTranslation();
  const { tenants: all, user, activeTenant } = useAuthStore();
  const [params, setParams] = useSearchParams();
  const tenants = useMemo(() => all.map(x => ({ ...x, color: x.color || '#6366f1' })), [all]);
  const shown = useMemo(() => [...tenants, { id: ME, name: t('calendar.item.onlyMe'), color: '#94a3b8' }], [tenants, t]);
  const [stored, setStored] = useState(() => (params.get('tenant') ? [params.get('tenant')] : saved()));
  const picked = useMemo(() => stored.filter(id => shown.some(x => x.id === id)), [stored, shown]);
  const [category, setCategory] = useState('');
  const [msg, setMsg] = useState(null);
  const [modal, setModal] = useState(null);       // null | { tenant, schedule?, day? }
  const [reloadKey, setReloadKey] = useState(0);
  const [item, setItem] = useState(null);         // null | { day } | { entry, scope }
  const [ask, setAsk] = useState(null);           // null | { kind: 'edit' | 'delete', entry }
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useDismiss(menu, () => setMenu(false), menuRef);
  const reload = () => { setReloadKey(k => k + 1); window.dispatchEvent(new Event('sm-alerts')); };
  // REMINDERS_V1: podsetnik otvara svoj dan; filteri se privremeno sklanjaju, da stavka ne ostane skrivena
  const [goTo, setGoTo] = useState(null);
  const dayParam = params.get('day');
  useEffect(() => {
    if (!/^\d{4}-\d\d-\d\d$/.test(dayParam || '')) return;
    setGoTo(new Date(`${dayParam}T12:00`)); setStored([]); setCategory('');
    setParams({}, { replace: true });
  }, [dayParam]);   // eslint-disable-line react-hooks/exhaustive-deps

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
  const newItem = (day) => setItem({ day, tenantId: picked.find(id => id !== ME) || (picked.includes(ME) ? null : activeTenant?.id) });
  const remove = async (entry, scope) => {
    setAsk(null);
    try { await api.delete(`/calendar/items/${entry.itemId}`, { params: { occ: entry.occ, scope } }); }
    catch (e) { setMsg({ type: 'error', text: e.response?.data?.detail || t('common.deleteFailed') }); }
    reload();
  };
  const onItem = async (kind, entry, done) => {
    if (kind === 'done') {
      try { await api.post(`/calendar/items/${entry.itemId}/done`, { occ: entry.occ, done }); }
      catch (e) { setMsg({ type: 'error', text: e.response?.data?.detail || t('common.error') }); }
      reload();
    } else if (kind === 'edit' && !entry.item.recUnit) setItem({ entry, scope: 'all' });
    else setAsk({ kind, entry });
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
        <div className="flex items-center gap-2 flex-wrap">
        <div className="flex rounded-lg border border-gray-800 overflow-hidden text-sm">
          {[['', t('schedule.all')], ...Object.entries(CATEGORIES).map(([k, v]) => [k, t(v.label)]), ['entry', t('calendar.item.cats')]].map(([k, l]) => (
            <button key={k || 'all'} onClick={() => setCategory(k)}
              className={clsx('px-3 py-1.5', category === k ? 'bg-gray-800 text-gray-100' : 'text-gray-500 hover:text-gray-300')}>{l}</button>
          ))}
        </div>
        <div className="relative" ref={menuRef}>
          <button className="btn-primary" aria-haspopup="menu" aria-expanded={menu} onClick={() => (editable.length ? setMenu(m => !m) : newItem())}>
            <Plus size={16} /> {t('calendar.new')} {editable.length > 0 && <ChevronDown size={14} />}
          </button>
          {menu && (
            <div className="dropdown-down absolute top-full right-0 max-sm:right-auto max-sm:left-0 mt-1 z-20 min-w-[230px]" role="menu"><div className="rounded-lg overflow-hidden">
              {[[StickyNote, 'item', () => newItem()], [CalendarClock, 'schedule', () => addNew()]].map(([I, k, go]) => (
                <button key={k} role="menuitem" className="w-full flex items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-700/60" onClick={() => { setMenu(false); go(); }}>
                  <I size={16} className="text-gray-400 mt-0.5" />
                  <span><span className="block text-sm text-gray-200">{t(`calendar.menu.${k}`)}</span><span className="block text-xs text-gray-500">{t(`calendar.menu.${k}Hint`)}</span></span>
                </button>
              ))}
            </div></div>
          )}
        </div>
        </div>
      </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('calendar.tenants')}>
          <button className={chip(!picked.length)} aria-pressed={!picked.length} onClick={() => pick([])}>{t('calendar.allTenants')}</button>
          {shown.map(x => (
            <button key={x.id} className={chip(picked.includes(x.id))} aria-pressed={picked.includes(x.id)} onClick={() => toggle(x.id)}>
              <span className="w-2 h-2 rounded-full" style={{ background: x.color }} /> {x.name}
            </button>
          ))}
        </div>

      <HelpBox topic="calendar" />
      {msg && <Alert type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      <CalendarView goTo={goTo} tenants={shown} onNewItem={newItem} onItem={onItem} picked={picked} category={category} reloadKey={reloadKey} onRunNow={runNow}
        onNew={editable.length ? addNew : null} onEdit={(schedule, tenant) => setModal({ schedule, tenant })}
        canRun={(c, tenant) => canIn(user, tenant, CATEGORIES[c].run)} canManage={(c, tenant) => canIn(user, tenant, CATEGORIES[c].manage)} />

      {modal && (
        <ScheduleModal tenant={modal.tenant} schedule={modal.schedule} presetCategory={category} presetDate={modal.day}
          tenants={modal.schedule ? null : editable} onTenant={id => setModal(m => ({ ...m, tenant: editable.find(x => x.id === id) }))}
          title={modal.schedule ? `${t('common.editTitle', { name: modal.schedule.name })} · ${modal.tenant.name}` : t('schedule.new')}
          onSave={() => { setModal(null); reload(); }} onClose={() => setModal(null)} />
      )}
      {item && <ItemModal tenants={tenants} {...item} onSave={() => { setItem(null); reload(); }} onClose={() => setItem(null)} />}
      {ask?.entry.item.recUnit && (
        <ScopeDialog title={ask.entry.name} danger={ask.kind === 'delete'} message={t(ask.kind === 'delete' ? 'calendar.item.askDelete' : 'calendar.item.askEdit')}
          onPick={scope => { if (ask.kind === 'delete') remove(ask.entry, scope); else { setItem({ entry: ask.entry, scope }); setAsk(null); } }} onClose={() => setAsk(null)} />
      )}
      <ConfirmDialog open={!!ask && !ask.entry.item.recUnit} danger title={t('calendar.item.deleteTitle')} message={t('calendar.item.deleteMsg', { name: ask?.entry.name })}
        onConfirm={() => remove(ask.entry, 'all')} onCancel={() => setAsk(null)} />
    </div>
  );
}
