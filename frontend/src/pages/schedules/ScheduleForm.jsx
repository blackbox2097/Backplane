// src/pages/schedules/ScheduleForm.jsx -- ONE_CAL_V1 (21.12.2026)
// Forma za zakazivanje i prozor sa njom. Koriste ga Zakazivanje i Kalendar, pa podatke tenanta (skripte, serveri) ucitava sam.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Modal, ModalFooter, Alert, Spinner, Select, OrderedPicker } from '../../components/ui';
import ScheduleBuilder from '../../components/ScheduleBuilder';
import HelpBox from '../../components/HelpBox';
import { defaultState, toSchedule } from '../../utils/scheduleText';
import { collisionText } from '../../utils/collisions';

// I18N_V1: label je kljuc prevoda
export const CATEGORIES = {
  script: { label: 'schedule.cat.script', badge: 'badge-blue',   manage: 'perm_scripts_manage', run: 'perm_scripts_run' },
  patch:  { label: 'schedule.cat.patch',  badge: 'badge-orange', manage: 'perm_servers_manage', run: 'perm_servers_manage' },
};
// dozvola za tenant koji ne mora biti izabrani (Kalendar)
export const canIn = (user, tenant, perm) => user?.role === 'superadmin' || !!tenant?.[perm];
export const manageable = (user, tenant) => Object.keys(CATEGORIES).filter(c => canIn(user, tenant, CATEGORIES[c].manage));

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// novo zakazivanje za izabrani dan: jednom, u 22:00 (danas posle toga: sledeci pun sat)
function onceOn(day) {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 22);
  const now = new Date();
  if (d <= now) d.setTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1).getTime());
  return toLocalInput(d);
}

function ScheduleForm({ tenantId, schedule, presetCategory, presetDate, allowed, scripts, servers, patchServers, isSuperadmin, onSave, onClose }) {
  const isEdit = !!schedule?.id;
  const { t } = useTranslation();   // I18N_V1
  const [category, setCategory] = useState(schedule?.category || presetCategory || allowed[0]);
  const [name, setName] = useState(schedule?.name || '');
  const [when, setWhen] = useState(() => schedule?.run_once_at
    ? { ...defaultState(), mode: 'once', onceAt: toLocalInput(schedule.run_once_at) }
    : { ...defaultState(schedule?.cron_expression || (category === 'patch' ? '0 2 * * 6' : '0 2 * * *')),
      ...(presetDate && { mode: 'once', onceAt: onceOn(presetDate) }) });
  const [active, setActive] = useState(schedule?.active ?? true);
  const [notifyOnFailure, setNotifyOnFailure] = useState(schedule?.notify_on_failure ?? true);
  const [notifyAlways, setNotifyAlways] = useState(schedule?.notify_always ?? false);
  // skripte
  const [scriptId, setScriptId] = useState(schedule?.script_id || '');
  const [selected, setSelected] = useState(new Set(schedule?.server_ids || []));
  // patching
  const [action, setAction] = useState(schedule?.action || 'check_only');
  const [duration, setDuration] = useState(schedule?.duration_min ?? 180);
  const [maxParallel, setMaxParallel] = useState(schedule?.max_parallel ?? 2);
  const [patchScope, setPatchScope] = useState(schedule?.category === 'patch' && schedule?.server_ids?.length ? 'servers' : 'tenant');
  const [autoReboot, setAutoReboot] = useState(schedule?.auto_reboot ?? false);
  const [pauseUpdaters, setPauseUpdaters] = useState(schedule?.pause_updaters ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const applies = action !== 'check_only';
  const patchIds = new Set(patchServers.map(s => s.id));
  const patchSelected = [...selected].filter(id => patchIds.has(id));
  const ownScope = patchScope === 'servers';
  const approvalServers = patchServers.filter(s => s.patch_require_approval && (!ownScope || selected.has(s.id)));
  const toggleServer = (id) => setSelected(prev => {
    const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n;
  });

  // COLLISIONS_V1: sa cime se poklapa ovo sto je trenutno u formi
  const [hits, setHits] = useState([]);
  const w = toSchedule(when);
  const srv = category === 'script' ? [...selected] : ownScope ? patchSelected : [];
  const probe = w.error || (!srv.length && (category === 'script' || ownScope)) ? null
    : JSON.stringify({ id: schedule?.id || null, category, cronExpression: w.cron, runOnceAt: w.runOnceAt, serverIds: srv, action,
      durationMin: parseInt(duration, 10) || 180 });
  useEffect(() => {
    if (!probe) { setHits([]); return undefined; }
    let off = false;
    const timer = setTimeout(() => api.post(`/tenants/${tenantId}/schedules/collisions`, JSON.parse(probe))
      .then(x => !off && setHits(x.data), () => !off && setHits([])), 500);
    return () => { off = true; clearTimeout(timer); };
  }, [tenantId, probe]);

  const handleSave = async () => {
    const w = toSchedule(when);
    if (!name.trim()) { setError(t('schedule.form.nameRequired')); return; }
    if (w.error) { setError(w.error); return; }
    if (category === 'script' && !scriptId) { setError(t('schedule.form.chooseScript2')); return; }
    if (category === 'script' && !selected.size) { setError(t('schedule.form.chooseServer')); return; }
    if (category === 'patch' && ownScope && !patchSelected.length) { setError(t('schedule.form.chooseServer')); return; }
    setSaving(true); setError('');
    const payload = {
      category, name, cronExpression: w.cron, runOnceAt: w.runOnceAt, active, notifyOnFailure, notifyAlways,
      scriptId: scriptId || null,
      serverIds: category === 'script' ? [...selected] : (ownScope ? patchSelected : []),
      action, durationMin: parseInt(duration, 10) || 0,
      maxParallel: parseInt(maxParallel, 10) || 1, autoReboot, pauseUpdaters,
    };
    try {
      if (isEdit) await api.put(`/tenants/${tenantId}/schedules/${schedule.id}`, payload);
      else        await api.post(`/tenants/${tenantId}/schedules`, payload);
      onSave();
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(Array.isArray(d) ? d[0]?.msg : (d || t('schedule.form.saveError')));
    } finally { setSaving(false); }
  };

  const serverList = (list) => (
    <div className="max-h-64 overflow-y-auto space-y-1 border border-gray-800 rounded-lg p-2">
      {list.length === 0 && <p className="text-xs text-gray-600 p-2">{t('schedule.form.noServers')}</p>}
      {list.map(s => (
        <label key={s.id}
          className={clsx('flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors',
            selected.has(s.id) ? 'bg-brand-900/40 border border-brand-700' : 'bg-gray-800/50 border border-transparent hover:bg-gray-800')}>
          <input type="checkbox" className="accent-brand-500" checked={selected.has(s.id)} onChange={() => toggleServer(s.id)} />
          <span className="text-sm text-gray-300">{s.name}</span>
          <span className="text-xs text-gray-600">{s.ip_address}</span>
        </label>
      ))}
    </div>
  );

  const check = (on, set, label, disabled = false) => (
    <label className={clsx('flex items-center gap-2 cursor-pointer', disabled && 'opacity-40')}>
      <input type="checkbox" className="accent-brand-500" disabled={disabled} checked={on && !disabled} onChange={e => set(e.target.checked)} />
      <span className="text-sm text-gray-300">{label}</span>
    </label>
  );

  return (
    <div className="space-y-4">
      {error && <Alert type="error" message={error} />}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* levo: zajednicki deo */}
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('schedule.form.category')}</label>
              <Select className="input" value={category} disabled={isEdit} onChange={e => setCategory(e.target.value)}>
                {(isEdit ? [category] : allowed).map(c => <option key={c} value={c}>{t(CATEGORIES[c].label)}</option>)}
              </Select>
            </div>
            <div>
              <label className="label">{t('schedule.form.name')}</label>
              <input className="input" value={name} onChange={e => setName(e.target.value)}
                placeholder={category === 'patch' ? t('schedule.form.namePhPatch') : t('schedule.form.namePhScript')} />
            </div>
          </div>
          <div>
            <label className="label">{t('schedule.form.schedule')}</label>
            <ScheduleBuilder tenantId={tenantId} value={when} onChange={setWhen} />
          </div>
          {hits.length > 0 && (
            <div className="rounded-lg border border-yellow-700/60 bg-yellow-900/20 p-3 space-y-1.5 text-xs text-yellow-200" role="status">
              <p className="font-medium flex items-center gap-1.5"><AlertTriangle size={13} /> {t('schedule.collision.title')}</p>
              {hits.slice(0, 5).map((c, i) => <p key={i}>{collisionText(c, category)}</p>)}
              {hits.length > 5 && <p>{t('schedule.cal.more', { count: hits.length - 5 })}</p>}
            </div>
          )}
        </div>

        {/* desno: deo kategorije */}
        <div className="space-y-4">
          {category === 'script' ? (
            <>
              <div>
                <label className="label">{t('schedule.form.script')}</label>
                <Select className="input" value={scriptId} onChange={e => setScriptId(e.target.value)}>
                  <option value="">{t('schedule.form.chooseScript')}</option>
                  {scripts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="label">{t('schedule.form.servers', { count: selected.size })}</label>
                {serverList(servers)}
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="label">{t('schedule.form.whatItDoes')}</label>
                <Select className="input" value={action} onChange={e => setAction(e.target.value)}>
                  <option value="check_only">{t('schedule.form.checkOnly')}</option>
                  <option value="auto_security">{t('schedule.form.applySecurity')}</option>
                  <option value="auto_all">{t('schedule.form.applyAll')}</option>
                </Select>
              </div>
              <div>
                <label className="label">{t('schedule.form.scope')}</label>
                <Select className="input" value={patchScope} onChange={e => setPatchScope(e.target.value)}>
                  <option value="tenant">{t('schedule.form.scopeAll')}</option>
                  <option value="servers">{t('schedule.form.scopeSelected')}</option>
                </Select>
                {ownScope && (
                  <div className="mt-2 space-y-1">
                    <p className="text-xs text-gray-500">{t('schedule.form.scopeSelectedN', { count: patchSelected.length })}</p>
                    {/* ORDER_PICK_V1: redosled izabranih servera = red cekanja (sa "paralelno N") */}
                    <OrderedPicker items={patchServers.map(s => ({ id: s.id, name: s.name, sub: s.ip_address }))}
                      value={patchSelected} onChange={ids => setSelected(new Set(ids))} emptyText={t('schedule.form.noServers')} />
                    {patchSelected.length > 1 && <p className="text-xs text-gray-500">{t('schedule.form.orderHint')}</p>}
                  </div>
                )}
                <HelpBox topic="patchScope" className="mt-2" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">{t('schedule.form.duration')}</label>
                  <input className="input" type="number" min={15} max={1440} value={duration} onChange={e => setDuration(e.target.value)} />
                </div>
                <div>
                  <label className="label">{t('schedule.form.parallel')}</label>
                  <input className="input" type="number" min={1} max={20} value={maxParallel} onChange={e => setMaxParallel(e.target.value)} disabled={ownScope && patchSelected.length < 2} />
                </div>
              </div>
              <p className="text-xs text-gray-600 -mt-2">{t('schedule.form.durationHint')}</p>
              <div className="space-y-2">
                {check(autoReboot, setAutoReboot, t('schedule.form.autoReboot'), !applies)}
                {check(pauseUpdaters, setPauseUpdaters, t('schedule.form.pauseUpdaters'), !applies)}
              </div>
              {applies && approvalServers.length > 0 && (
                <div className={clsx('flex items-start gap-2 text-xs', isSuperadmin ? 'text-gray-400' : 'text-purple-300')}>
                  <ShieldAlert size={14} className="mt-0.5 flex-shrink-0" />
                  {isSuperadmin
                    ? t('schedule.form.approveSa', { list: approvalServers.map(s => s.name).join(', ') })
                    : t('schedule.form.approveOp', { list: approvalServers.map(s => s.name).join(', ') })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="border-t border-gray-800 pt-3 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-2">
          {check(active, setActive, t('schedule.form.active'))}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">{t('schedule.form.emailTitle')}</p>
          {check(notifyOnFailure, setNotifyOnFailure, category === 'patch' ? t('schedule.form.notifyFailPatch') : t('schedule.form.notifyFailScript'))}
          {check(notifyAlways, setNotifyAlways, t('schedule.form.notifyAlways'))}
          <p className="text-xs text-gray-600">{t('schedule.form.emailHint')}</p>
        </div>
      </div>

      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={handleSave} disabled={saving}>
          {saving ? <Spinner size={14} /> : (isEdit ? t('common.saveChanges') : t('schedule.form.submit'))}
        </button>
      </ModalFooter>
    </div>
  );
}

// Prozor sa formom. schedule = postojeci ili kopija (bez id); bez njega je nov. tenants = izbor tenanta (samo nov, iz Kalendara).
export function ScheduleModal({ tenant, tenants, onTenant, schedule, title, presetCategory, presetDate, onSave, onClose }) {
  const { t } = useTranslation();
  const user = useAuthStore(s => s.user);
  const [data, setData] = useState(null);     // { id, scripts, servers, patchServers }
  const tid = tenant?.id;
  useEffect(() => {
    if (!tid) return undefined;
    let off = false;
    const get = (p) => api.get(`/tenants/${tid}/${p}`).then(r => r.data, () => []);
    Promise.all(['scripts', 'servers', 'patching/servers'].map(get))
      .then(([scripts, servers, patchServers]) => !off && setData({ id: tid, scripts, servers, patchServers }));
    return () => { off = true; };
  }, [tid]);
  const allowed = manageable(user, tenant);
  return (
    <Modal open onClose={onClose} size="xl" title={title}>
      <div className="space-y-4">
        {tenants && (
          <div className="sm:w-1/2 sm:pr-3">
            <label className="label">{t('calendar.tenant')}</label>
            <Select className="input" value={tid} onChange={e => onTenant(e.target.value)}>
              {tenants.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </div>
        )}
        {data?.id !== tid ? <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div> : (
          <ScheduleForm key={tid} tenantId={tid} schedule={schedule} presetDate={presetDate}
            presetCategory={allowed.includes(presetCategory) ? presetCategory : null} allowed={allowed}
            scripts={data.scripts} servers={data.servers} patchServers={data.patchServers} isSuperadmin={user?.role === 'superadmin'}
            onSave={onSave} onClose={onClose} />
        )}
      </div>
    </Modal>
  );
}
