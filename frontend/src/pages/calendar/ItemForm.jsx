// src/pages/calendar/ItemForm.jsx -- PLANNER_V1 (21.12.2026)
// Rucna stavka kalendara: prozor za dodavanje i izmenu, i pitanje "samo ovaj termin / svi" kod stavki koje se ponavljaju.
import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert, Modal, Select, Spinner } from '../../components/ui';
import { collisionText } from '../../utils/collisions';

export const ME = 'me';      // "samo za mene": stavka bez tenanta
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toMin = (s) => { const [h, m] = (s || '0:0').split(':').map(Number); return h * 60 + m; };
const fromMin = (n) => `${pad(Math.floor(n / 60) % 24)}:${pad(n % 60)}`;
const addDay = (s, n) => { const d = new Date(`${s}T12:00`); d.setDate(d.getDate() + n); return ymd(d); };
const dayDiff = (a, b) => Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / 86400000);
// minuta pre pocetka; za ceo dan se racuna od 08:00 prvog dana (services/reminders.py)
const REMIND = [0, 10, 30, 60, 120, 1440, 2880, 10080], REMIND_DAY = [0, 1440, 2880, 10080];
const UNITS = ['day', 'week', 'month', 'year'];

// { entry?: termin iz kalendara, scope?: 'one' | 'all' } = izmena; bez entry = nova stavka
export default function ItemModal({ tenants, tenantId, day, entry, scope = 'all', onSave, onClose }) {
  const { t } = useTranslation();
  const src = entry?.item;
  const [f, setF] = useState(() => {
    const date = src?.date || ymd(day || new Date());
    const now = new Date();       // danas posle 9: sledeci pun sat
    const from = src?.time || (!src && date === ymd(now) && now.getHours() >= 9 ? `${pad(Math.min(now.getHours() + 1, 23))}:00` : '09:00');
    return { title: src?.title || '', notes: src?.notes || '', tenant: src ? src.tenantId || ME : tenantId || ME, date, allDay: !!src && !src.time,
      to: addDay(date, (src?.days || 1) - 1), from, until: fromMin(toMin(from) + (src?.time ? src.durationMin : 60)),
      unit: src?.recUnit || '', every: src?.recEvery || 1, recUntil: src?.recUntil || '', reminders: src?.reminders || [], users: src?.remindUsers || [] };
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [hits, setHits] = useState([]);
  const [people, setPeople] = useState([]);       // ko vidi stavke izabranog tenanta
  const me = useAuthStore(s => s.user?.id);
  const author = entry ? entry.authorId : me;
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const one = scope === 'one';
  // kraj pre pocetka = zavrsava se sutradan; isto vreme = ceo dan (24 h)
  const minutes = ((toMin(f.until) - toMin(f.from) + 1440) % 1440) || 1440;
  const body = { title: f.title, notes: f.notes, tenantId: f.tenant === ME ? null : f.tenant, date: f.date, time: f.allDay ? null : f.from,
    durationMin: f.allDay ? 60 : minutes, days: f.allDay ? Math.max(1, dayDiff(f.date, f.to) + 1) : 1,
    recUnit: one ? null : f.unit || null, recEvery: parseInt(f.every, 10) || 1, recUntil: (!one && f.unit && f.recUntil) || null,
    reminders: f.reminders.filter(x => (f.allDay ? REMIND_DAY : REMIND).includes(x)), remindUsers: f.tenant === ME ? [] : f.users };

  useEffect(() => {
    if (f.tenant === ME) { setPeople([]); return undefined; }
    let off = false;
    api.get('/calendar/recipients', { params: { tenantId: f.tenant } }).then(r => !off && setPeople(r.data), () => !off && setPeople([]));
    return () => { off = true; };
  }, [f.tenant]);
  const [myEmail, setMyEmail] = useState(true);
  useEffect(() => { api.get('/auth/me').then(r => setMyEmail(!!r.data.user.email), () => {}); }, []);
  const flip = (k, v) => set(k, f[k].includes(v) ? f[k].filter(x => x !== v) : [...f[k], v]);
  const chip = (on) => clsx('text-xs px-2.5 py-1 rounded-md border transition-colors',
    on ? 'bg-brand-900/50 border-brand-700 text-brand-300' : 'bg-gray-800 border-gray-700 text-gray-400 hover:bg-gray-700');
  const others = people.filter(x => x.id !== author);

  const probe = !body.tenantId || f.allDay || !f.date ? null : JSON.stringify({ ...body, title: '', notes: null, reminders: [], remindUsers: [] });
  useEffect(() => {
    if (!probe) { setHits([]); return undefined; }
    let off = false;
    const timer = setTimeout(() => api.post('/calendar/items/collisions', JSON.parse(probe)).then(r => !off && setHits(r.data), () => !off && setHits([])), 500);
    return () => { off = true; clearTimeout(timer); };
  }, [probe]);

  const save = async () => {
    if (!f.title.trim()) { setError(t('calendar.item.titleRequired')); return; }
    if (!f.date) { setError(t('calendar.item.dateRequired')); return; }
    setSaving(true); setError('');
    try {
      if (entry) await api.put(`/calendar/items/${entry.itemId}`, body, { params: { occ: entry.occ, scope } });
      else await api.post('/calendar/items', body);
      onSave(f.date);
    } catch (e) {
      const d = e.response?.data?.detail;
      setError((Array.isArray(d) ? d[0]?.msg : d) || t('common.saveFailed')); setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={entry ? t('common.editTitle', { name: src.title }) : t('calendar.item.new')} footer={<>
      <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={14} /> : t('common.save')}</button>
    </>}>
      <div className="space-y-4">
        {error && <Alert type="error" message={error} />}
        {one && <p className="text-xs text-gray-400">{t('calendar.item.oneHint')}</p>}
        <div>
          <label className="label">{t('calendar.item.title')} *</label>
          <input className="input" autoFocus={!entry} maxLength={200} value={f.title} placeholder={t('calendar.item.titlePh')} onChange={e => set('title', e.target.value)} />
        </div>
        <div>
          <label className="label">{t('calendar.item.who')}</label>
          <Select className="input" value={f.tenant} onChange={e => set('tenant', e.target.value)}>
            <option value={ME}>{t('calendar.item.onlyMe')}</option>
            {tenants.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          <p className="text-xs text-gray-500 mt-1">{t(f.tenant === ME ? 'calendar.item.onlyMeHint' : 'calendar.item.tenantHint')}</p>
        </div>
        <label className="flex items-center gap-2 cursor-pointer w-fit">
          <input type="checkbox" className="accent-brand-500" checked={f.allDay} onChange={e => set('allDay', e.target.checked)} />
          <span className="text-sm text-gray-300">{t('calendar.item.allDay')}</span>
        </label>
        <div className={clsx('grid gap-3 grid-cols-2', !f.allDay && 'sm:grid-cols-3')}>
          <div className={clsx(!f.allDay && 'max-sm:col-span-2')}>
            <label className="label">{t(f.allDay ? 'calendar.item.from' : 'calendar.item.date')}</label>
            <input type="date" className="input" value={f.date} onChange={e => { const v = e.target.value; setF(p => ({ ...p, date: v, to: v && p.date && p.to ? addDay(v, Math.max(0, dayDiff(p.date, p.to))) : v })); }} />
          </div>
          {f.allDay ? (
            <div><label className="label">{t('calendar.item.to')}</label><input type="date" className="input" min={f.date} value={f.to} onChange={e => set('to', e.target.value || f.date)} /></div>
          ) : <>
            <div><label className="label">{t('calendar.item.from')}</label>
              <input type="time" className="input" value={f.from} onChange={e => { const v = e.target.value || '00:00'; setF(p => ({ ...p, from: v, until: fromMin(toMin(v) + minutes) })); }} /></div>
            <div><label className="label">{t('calendar.item.to')}</label>
              <input type="time" className="input" value={f.until} onChange={e => set('until', e.target.value || '00:00')} /></div>
          </>}
        </div>
        {!f.allDay && toMin(f.until) <= toMin(f.from) && <p className="text-xs text-gray-500 !mt-1">{t('calendar.item.nextDay')}</p>}
        {!one && (
          <div>
            <div className={clsx('grid gap-3', f.unit && 'grid-cols-2 sm:grid-cols-3')}>
              <div className={clsx(f.unit && 'max-sm:col-span-2')}>
                <label className="label">{t('calendar.item.repeat')}</label>
                <Select className="input" value={f.unit} onChange={e => set('unit', e.target.value)}>
                  <option value="">{t('calendar.item.never')}</option>
                  {UNITS.map(u => <option key={u} value={u}>{t(`calendar.item.unit.${u}`)}</option>)}
                </Select>
              </div>
              {f.unit && <>
                <div><label className="label">{t(`calendar.item.every.${f.unit}`)}</label>
                  <input type="number" min={1} max={99} className="input" value={f.every} onChange={e => set('every', e.target.value)} /></div>
                <div><label className="label">{t('calendar.item.untilDate')}</label>
                  <input type="date" className="input" min={f.date} value={f.recUntil} onChange={e => set('recUntil', e.target.value)} /></div>
              </>}
            </div>
            {f.unit && !f.recUntil && <p className="text-xs text-gray-500 mt-1">{t('calendar.item.untilHint')}</p>}
          </div>
        )}
        <div>
          <label className="label">{t('calendar.item.remind')}</label>
          <div className="flex flex-wrap gap-1.5">
            {(f.allDay ? REMIND_DAY : REMIND).map(x => (
              <button key={x} type="button" className={chip(f.reminders.includes(x))} aria-pressed={f.reminders.includes(x)} onClick={() => flip('reminders', x)}>
                {t(`calendar.item.${f.allDay ? 'remindDay' : 'remindAt'}.${x}`)}
              </button>
            ))}
          </div>
          {body.reminders.length > 0 && (
            <div className="mt-2 space-y-1.5">
              {others.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-gray-400 mr-1">{author === me ? t('calendar.item.remindMe') : t('calendar.item.remindAuthor', { name: entry?.author })}</span>
                  {others.map(x => (
                    <button key={x.id} type="button" className={chip(f.users.includes(x.id))} aria-pressed={f.users.includes(x.id)} onClick={() => flip('users', x.id)}
                      title={x.hasEmail ? '' : t('calendar.item.noEmail')}>{x.username}{!x.hasEmail && ` (${t('calendar.item.bellOnly')})`}</button>
                  ))}
                </div>
              )}
              <p className={clsx('text-xs', author === me && !myEmail ? 'text-yellow-300' : 'text-gray-500')}>{t(author === me && !myEmail ? 'calendar.item.myNoEmail' : 'calendar.item.remindHint')}</p>
            </div>
          )}
        </div>
        {hits.length > 0 && (
          <div className="rounded-lg border border-yellow-700/60 bg-yellow-900/20 p-3 space-y-1.5 text-xs text-yellow-200" role="status">
            {hits.slice(0, 5).map((c, i) => <p key={i} className="flex items-start gap-1.5"><AlertTriangle size={13} className="flex-shrink-0 mt-px" /> <span>{collisionText(c, 'entry')}</span></p>)}
            {hits.length > 5 && <p>{t('schedule.cal.more', { count: hits.length - 5 })}</p>}
          </div>
        )}
        <div>
          <label className="label">{t('calendar.item.notes')}</label>
          <textarea className="input h-24 resize-none" maxLength={5000} value={f.notes} onChange={e => set('notes', e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

// Stavka koja se ponavlja: da li se radnja odnosi na taj termin ili na sve
export function ScopeDialog({ title, message, danger, onPick, onClose }) {
  const { t } = useTranslation();
  return (
    <Modal open onClose={onClose} title={title} center footer={<>
      <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button className="btn-secondary" onClick={() => onPick('one')}>{t('calendar.item.scopeOne')}</button>
      <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={() => onPick('all')}>{t('calendar.item.scopeAll')}</button>
    </>}>
      <p className="text-sm text-gray-300">{message}</p>
    </Modal>
  );
}
