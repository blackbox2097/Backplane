// src/pages/calendar/CalendarView.jsx -- SCHED_CAL_V1 (3.12.2026), GLOBAL_CAL_V1, ONE_CAL_V1 (21.12.2026)
// Prikaz kalendara: Mesec (kockice u boji tenanta, detalji dana na prelazak mišem) i Nedelja (blokovi po satima; patching
// blok dug koliko traje). Ikonica = ishod, a za buduće termine vrsta. Kolizija na istom serveru (racuna je backend,
// services/collisions.py) = crveni okvir. PLANNER_V1: ručne stavke (cat 'entry') su
// kockice sa svojom ikonicom, a za ceo dan stoje u nedelji iznad satnice. Klik otvara bočni panel dana. `picked` = izabrani tenanti ([] = svi).
import React, { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { AtSign, ChevronLeft, ChevronRight, X, Play, Edit, CheckCircle2, XCircle, Loader2, AlertTriangle, BookOpen, PackageCheck, Plus, StickyNote, AlertCircle, Bell, Trash2, Undo2, Repeat, Check } from 'lucide-react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Spinner, useDismiss, usePhone, SlideGroup } from '../../components/ui';
import { describeSchedule, DAYS, dayShort } from '../../utils/scheduleText';
import { useTranslation } from 'react-i18next';   // I18N_V1
import i18n, { nameLocale } from '../../i18n';
import msgT from '../../utils/msgText';   // I18N_V1
import { ME } from './ItemForm';
import { collisionText, isNote } from '../../utils/collisions';
import { fmtDate, fmtDayMonth } from '../../utils/dates';   // H24_V1

// I18N_V1: label je kljuc prevoda
const CAT = {
  script: { label: 'schedule.cat.script', icon: BookOpen },
  patch:  { label: 'schedule.cat.patch',  icon: PackageCheck },
  entry:  { label: 'calendar.item.cat',   icon: StickyNote },
  domain: { label: 'calendar.domain',     icon: AtSign },   // DOMAINS_V1: istek registracije
};
const STATE = {
  done:      { label: 'schedule.cal.successful', icon: CheckCircle2, cls: 'text-green-400' },
  failed:    { label: 'schedule.cal.error',   icon: XCircle,      cls: 'text-red-400' },
  running:   { label: 'schedule.last.running',   icon: Loader2,     cls: 'text-yellow-300' },
  cancelled: { label: 'schedule.last.cancelled', icon: XCircle,      cls: 'text-gray-400' },
  overdue:   { label: 'calendar.item.overdue', icon: AlertCircle, cls: 'text-red-400' },
  planned:   { label: 'schedule.cal.planned', icon: null,         cls: 'text-gray-400' },
};
// I18N_V1: kratki nazivi dana (Pon..Ned) i meseca po jeziku interfejsa
const wd = (i) => dayShort(DAYS[i]);
const monthName = (d) => d.toLocaleDateString(nameLocale(), { month: 'long' });
const VIEW_KEY = 'sm-gcal-view';
const HOUR_PX = 32;      // najmanja visina sata; na visokom ekranu ceo dan staje bez skrola
const FREQUENT = 12;     // više istih termina dnevno = jedna stavka (backend tako šalje i planirane, sa count i lastAt)
const SCRIPT_MIN = 30;   // skripta nema trajanje -- u nedeljnom prikazu blok od 30 min

const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

function rangeFor(view, anchor) {
  if (view === 'week') { const s = mondayOf(anchor); return [s, addDays(s, 7)]; }
  const s = mondayOf(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  return [s, addDays(s, 42)];
}

// mesecni prikaz: jedna kockica po rasporedu i ishodu (npr. "na svakih 6 sati" = jedna)
const groupKey = (it) => `${it.entry ? it.id : ''}${it.tenant.id}|${it.cat}|${it.name}|${it.state}`;
function groupDay(list) {
  const g = [];
  list.forEach(it => {
    const k = groupKey(it);
    const ex = g.find(x => x.k === k);
    if (ex) { ex.times.push(it.at); ex.n += it.count || 1; ex.last = it.last || it.at; ex.conflict ||= it.conflict; }
    else g.push({ k, ...it, times: [it.at], n: it.count || 1, last: it.last || it.at });
  });
  const rank = (x) => (x.entry ? 0 : x.n > FREQUENT ? 2 : 1);
  return g.sort((a, b) => rank(a) - rank(b));   // ručne stavke prve, a česti rasporedi na kraj, da ne zaklone ostale
}
const whenText = (g) => (g.allDay ? i18n.t('calendar.item.allDay') : g.n > FREQUENT ? `${hm(g.at)}–${hm(g.last)} ×${g.n}` : g.times.map(hm).join(', '));

// na šta se odnosi: izabrani serveri, ili svi serveri tenanta (patching)
function targetText(s) {
  const n = s.server_names.length;
  if (s.category === 'patch' && !n) return `${i18n.t('schedule.sub.allServers')} (${s.target_ids.length})`;
  return n > 3 ? i18n.t('schedule.sub.servers', { count: n }) : s.server_names.join(', ');
}

const tint = (color) => ({ background: `color-mix(in srgb, ${color} 24%, #0b1120)`, borderColor: `color-mix(in srgb, ${color} 65%, transparent)` });

// mesec: kockica u boji tenanta; ikonica = ishod, a za buduće vrsta
function Cube({ it }) {
  const S = STATE[it.state], I = S?.icon || CAT[it.cat].icon;
  return (
    <span className={clsx('inline-flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 rounded border flex-shrink-0', it.conflict && 'ring-1 ring-red-500 ring-offset-1 ring-offset-gray-900')}
      style={{ background: `color-mix(in srgb, ${it.tenant.color} 38%, #0b1120)`, borderColor: it.tenant.color }}>
      <I size={12} strokeWidth={2.5} className={S?.icon ? S.cls : 'text-gray-200'} />
    </span>
  );
}

// Detalji dana uz ćeliju. U body-ju (portal): kartica ima svoj sloj, pa bi „fixed“ u njoj bio pomeren.
function HoverBox({ rect, children }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    const below = rect.bottom + 4, above = rect.top - 4 - h;
    setPos({ left: Math.max(8, Math.min(rect.left, window.innerWidth - w - 8)),
      top: below + h <= window.innerHeight - 8 ? below : above >= 8 ? above : Math.max(8, window.innerHeight - h - 8) });
  }, [rect, children]);
  return createPortal(
    <div ref={ref} className="fixed z-40 w-80 rounded-lg border border-gray-700 bg-gray-900 shadow-xl p-2 text-xs pointer-events-none"
      style={pos || { left: 0, top: 0, visibility: 'hidden' }}>{children}</div>, document.body);
}

// termin sa nazivom: česti rasporedi u nedelji
function Chip({ it }) {
  const I = CAT[it.cat].icon, S = STATE[it.state];
  return (
    <div className={clsx('flex items-center gap-1 rounded border-l-[3px] px-1 py-px text-[11px] leading-4 min-w-0 text-gray-200', it.conflict && 'ring-1 ring-red-500')}
      title={`${whenText(it)} ${it.name} · ${it.tenant.name} ${it.target && ` · ${it.target}`}${it.conflict ? i18n.t('schedule.cal.overlapTitle') : ''}`} style={tint(it.tenant.color)}>
      {S?.icon ? <S.icon size={11} className={clsx('flex-shrink-0', S.cls)} /> : <I size={11} className="flex-shrink-0 opacity-60" />}
      <span className="truncate"><span className="text-gray-400">{it.n > FREQUENT || it.allDay ? '' : hm(it.at)}{it.n > 1 && ` ×${it.n}`}</span> {it.name}</span>
    </div>
  );
}

// CAL_FILL_V1: kalendar zauzima ceo slobodan prostor, a broj kockica i visina sata prate velicinu
function useSize(dep) {
  const ref = useRef(null), [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const o = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    o.observe(ref.current);
    return () => o.disconnect();
  }, [dep]);
  return [ref, size];
}

export default function CalendarView({ tenants, picked, category, reloadKey, canManage, canRun, onNew, onEdit, onRunNow, onNewItem, onItem, goTo }) {
  const phone = usePhone();
  const { t } = useTranslation();   // I18N_V1
  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'month'; } catch { return 'month'; } });
  const [gridRef, size] = useSize(view);
  // koliko kockica staje u dan: ćelija bez razmaka i reda sa brojem dana, po 24 px
  const max = Math.max(phone ? 3 : 9, Math.floor((size.w / 7 - 9) / 24) * Math.floor((size.h / 6 - 35) / 24) - 1);
  const hourPx = Math.max(HOUR_PX, size.h / 24);
  const [anchor, setAnchor] = useState(() => new Date());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState(null);       // { key, x, y }
  const [panelDay, setPanelDay] = useState(null); // Date
  const [focusId, setFocusId] = useState(null);
  const weekRef = useRef(null);
  const [start, end] = useMemo(() => rangeFor(view, anchor), [view, anchor]);

  const reqNo = useRef(0);
  const load = useCallback(async (silent) => {
    const no = ++reqNo.current;
    if (silent !== true) setLoading(true);
    let next = null;
    try {
      next = (await api.get('/calendar', { params: { start: start.toISOString(), end: end.toISOString() } })).data;
    } catch { /* tiho osvežavanje zadržava prikazano */ }
    if (no !== reqNo.current) return;         // u međuvremenu izabran drugi mesec
    if (next || silent !== true) setData(next || { schedules: {}, items: [] });
    setLoading(false);
  }, [start, end]);
  useEffect(() => { load(); }, [load, reloadKey]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load(true); }, 60000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch {} }, [view]);
  useEffect(() => {
    if (view === 'week' && weekRef.current) weekRef.current.scrollTop = Math.max(0, (new Date().getHours() - 2) * hourPx);
  }, [view, !data]);   // eslint-disable-line react-hooks/exhaustive-deps -- osvežavanje ne pomera prikaz

  // normalizovani termini po danu
  const byDay = useMemo(() => {
    const m = {};
    if (!data) return m;
    data.items.forEach((x, i) => {
      const s = x.scheduleId ? data.schedules[x.scheduleId] : null;
      const cat = s?.category || x.category;
      if (!cat || (category && cat !== category)) return;
      const tenant = tenants.find(y => y.id === (x.tenantId || ME));
      if (!tenant || (picked.length && !picked.includes(tenant.id))) return;
      const at = new Date(x.at);
      if (cat === 'entry') {
        const it = { id: `${x.itemId}-${x.occ}`, at, ends: new Date(x.endsAt), cat, state: x.state, name: x.name, tenant, allDay: x.allDay, entry: x,
          target: '', conflicts: x.conflicts, conflict: false };
        // vise dana: stoji u svakom od njih
        for (let d = new Date(at.getFullYear(), at.getMonth(), at.getDate()); d < (x.allDay ? it.ends : at) || dayKey(d) === dayKey(at); d = addDays(d, 1)) (m[dayKey(d)] ||= []).push(it);
        return;
      }
      if (cat === 'domain') {
        (m[dayKey(at)] ||= []).push({ id: `d-${x.domainId}`, at, ends: new Date(x.endsAt), cat, state: x.state, name: x.name, tenant, allDay: true, domainId: x.domainId,
          target: '', conflicts: [], conflict: false });
        return;
      }
      let ends = x.endsAt ? new Date(x.endsAt) : null;
      // zakazana skripta nema trajanje; prosli termini imaju stvarni kraj (min. 15 min za prikaz)
      if (!ends || ends <= at || (cat === 'script' && x.state === 'planned')) ends = new Date(at.getTime() + SCRIPT_MIN * 60000);
      if (x.lastAt) ends = new Date(new Date(x.lastAt).getTime() + SCRIPT_MIN * 60000);
      else if (ends - at < 15 * 60000) ends = new Date(at.getTime() + 15 * 60000);
      const it = { id: `${x.runId || x.scheduleId}-${i}`, at, ends, count: x.count, last: x.lastAt && new Date(x.lastAt), cat, state: x.state, sched: s,
        name: s?.name || x.name, tenant, target: s ? targetText(s) : x.serverName || '', conflicts: x.conflicts || [], conflict: !!x.conflicts?.some(c => !isNote(c)),
        runId: x.runId, executionId: x.executionId, summary: x.summary, manual: x.manual };
      (m[dayKey(at)] ||= []).push(it);
    });
    Object.values(m).forEach(list => list.sort((a, b) => !!b.allDay - !!a.allDay || a.at - b.at));
    return m;
  }, [data, category, tenants, picked]);

  const weekFreq = useMemo(() => (view !== 'week' ? {} : Object.fromEntries(Object.entries(byDay).map(([k, l]) => [k, groupDay(l).filter(x => x.n > FREQUENT || x.allDay)]))), [byDay, view]);
  const move = (n) => setAnchor(a => view === 'week' ? addDays(a, 7 * n) : new Date(a.getFullYear(), a.getMonth() + n, 1));
  const today = dayKey(new Date());
  const title = view === 'week'
    ? `${fmtDayMonth(start)} – ${fmtDate(addDays(end, -1))}`
    : `${monthName(anchor)} ${anchor.getFullYear()}${i18n.language === 'sr' ? '.' : ''}`;
  // REMINDERS_V1: dan iz podsetnika (?day=)
  useEffect(() => {
    if (goTo) { setAnchor(goTo); setPanelDay(goTo); setFocusId(null); setHover(null); }
  }, [goTo]);
  const openDay = (d, id = null) => { setPanelDay(d); setFocusId(id); setHover(null); };

  return (
    <div className="flex-1 flex flex-col space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <button className="btn-ghost py-1 px-2" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <button className="btn-ghost py-1 px-2" onClick={() => move(1)}><ChevronRight size={16} /></button>
          <button className="btn-secondary py-1 px-3 text-xs" onClick={() => setAnchor(new Date())}>{t('schedule.cal.today')}</button>
          <span className="text-gray-200 font-medium ml-2 first-letter:uppercase">{title}</span>
          {loading && <Spinner size={14} className="text-brand-500" />}
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden md:flex items-center gap-3 text-xs text-gray-500">
              {Object.values(CAT).map(c => <span key={c.label} className="flex items-center gap-1"><c.icon size={12} /> {t(c.label)}</span>)}
              {[STATE.done, STATE.failed].map(s => <span key={s.label} className="flex items-center gap-1"><s.icon size={12} className={s.cls} /> {t(s.label)}</span>)}
            <span className="flex items-center gap-1"><span className="w-3 h-2 border-2 border-red-500 rounded-sm" /> {t('schedule.cal.overlap')}</span>
          </div>
          <SlideGroup className="rounded-lg border border-gray-800 overflow-hidden text-sm" value={view} onChange={setView}
            items={[['month', t('schedule.cal.month')], ['week', t('schedule.cal.week')]]}
            item="px-3 py-1" on="text-gray-100" off="text-gray-500 hover:text-gray-300" marker="bg-gray-800" />
        </div>
      </div>

      {view === 'month' ? (
        <div className="card p-0 overflow-visible flex-1 flex flex-col">
          <div className="grid grid-cols-7 border-b border-gray-800">
            {Array.from({ length: 7 }, (_, i) => <div key={i} className="px-2 py-1.5 text-xs text-gray-500 uppercase">{wd(i)}</div>)}
          </div>
          <div ref={gridRef} className="grid grid-cols-7 flex-1" style={{ gridTemplateRows: 'repeat(6, minmax(5rem, 1fr))' }}>
            {Array.from({ length: 42 }, (_, i) => {
              const d = addDays(start, i);
              const k = dayKey(d);
              const list = groupDay(byDay[k] || []);
              const other = d.getMonth() !== anchor.getMonth();
              return (
                <div key={k} onClick={() => openDay(d)}
                  onMouseEnter={(e) => list.length && setHover({ key: k, rect: e.currentTarget.getBoundingClientRect() })}
                  onMouseLeave={() => setHover(null)}
                  className={clsx('relative min-w-0 border-b border-r border-gray-800/70 p-1.5 cursor-pointer hover:bg-gray-800/40',
                    other && 'bg-gray-950/40', i % 7 === 6 && 'border-r-0')}>
                  <div className={clsx('text-xs mb-1.5', k === today
                    ? 'inline-flex w-5 h-5 items-center justify-center rounded-full bg-brand-600 text-white'
                    : other ? 'text-gray-700' : 'text-gray-400')}>{d.getDate()}</div>
                  <div className="flex flex-wrap items-center gap-1">
                    {list.slice(0, list.length === max + 1 ? max + 1 : max).map(it => <Cube key={it.id} it={it} />)}
                    {list.length > max + 1 && <span className="text-[10px] text-gray-500">+{list.length - max}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {hover && byDay[hover.key] && (() => {
            const g = groupDay(byDay[hover.key]);
            return (
              <HoverBox rect={hover.rect}>
                {g.slice(0, 10).map(it => (
                  <div key={it.k} className="flex items-start gap-2 py-1">
                    <span className="mt-px"><Cube it={it} /></span>
                    <div className="min-w-0">
                      <div className="text-gray-200 truncate"><span className="text-gray-400">{whenText(it)}</span> {it.name}</div>
                      <div className="text-gray-500 truncate"><span className="text-gray-400">{it.tenant.name} · </span>{t(CAT[it.cat].label)}{it.target && ` · ${it.target}`}
                        {it.state !== 'planned' && <span className={STATE[it.state]?.cls}> · {STATE[it.state] && t(STATE[it.state].label)}</span>}</div>
                    </div>
                  </div>
                ))}
                {g.length > 10 && <div className="text-gray-500 pt-1">{t('schedule.cal.more', { count: g.length - 10 })}</div>}
              </HoverBox>
            );
          })()}
        </div>
      ) : (
        <div className="card p-0 overflow-hidden flex-1 flex flex-col">
          <div className="grid border-b border-gray-800" style={{ gridTemplateColumns: '48px repeat(7, 1fr)' }}>
            <div />
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDays(start, i);
              return (
                <div key={i} className={clsx('px-2 py-1.5 text-xs border-l border-gray-800', dayKey(d) === today ? 'text-brand-400' : 'text-gray-500')}>
                  {wd(i)} {fmtDayMonth(d)}
                </div>
              );
            })}
          </div>
          {Object.values(weekFreq).some(l => l.length) && (   /* česti rasporedi: jedna stavka po danu, iznad satnice */
            <div className="grid border-b border-gray-800" style={{ gridTemplateColumns: '48px repeat(7, 1fr)' }}>
              <div />
              {Array.from({ length: 7 }, (_, i) => {
                const d = addDays(start, i);
                return (
                  <div key={i} className="border-l border-gray-800 p-0.5 space-y-0.5 min-w-0 cursor-pointer" onClick={() => openDay(d)}>
                    {(weekFreq[dayKey(d)] || []).map(it => <Chip key={it.id} it={it} />)}
                  </div>
                );
              })}
            </div>
          )}
          <div ref={gridRef} className="relative flex-1 min-h-[420px]"><div ref={weekRef} className="absolute inset-0 overflow-y-auto">
            <div className="grid relative" style={{ gridTemplateColumns: '48px repeat(7, 1fr)', height: 24 * hourPx }}>
              <div className="relative">
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="absolute right-1 text-[10px] text-gray-600" style={{ top: h * hourPx - 6 }}>{h ? `${pad(h)}:00` : ''}</div>
                ))}
              </div>
              {Array.from({ length: 7 }, (_, i) => {
                const d = addDays(start, i);
                const freq = new Set((weekFreq[dayKey(d)] || []).map(x => x.k));
                const list = (byDay[dayKey(d)] || []).filter(x => !freq.has(groupKey(x)));
                // trake samo unutar grupe blokova koji se preklapaju (ostali ostaju pune sirine)
                const placed = [];
                let cluster = [], lanes = [], clusterEnd = null;
                const flush = () => { cluster.forEach(p => { p.n = lanes.length; placed.push(p); }); cluster = []; lanes = []; };
                list.forEach(it => {
                  if (clusterEnd && it.at >= clusterEnd) { flush(); clusterEnd = null; }
                  let l = lanes.findIndex(endT => endT <= it.at);
                  if (l === -1) { l = lanes.length; lanes.push(it.ends); } else lanes[l] = it.ends;
                  cluster.push({ it, lane: l });
                  clusterEnd = clusterEnd && clusterEnd > it.ends ? clusterEnd : it.ends;
                });
                flush();
                const dayEnd = addDays(d, 1);
                return (
                  <div key={i} className="relative border-l border-gray-800" onClick={() => openDay(d)}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h} className="absolute left-0 right-0 border-t border-gray-800/50" style={{ top: h * hourPx }} />
                    ))}
                    {placed.map(({ it, lane, n }) => {
                      const top = (it.at.getHours() + it.at.getMinutes() / 60) * hourPx;
                      const endT = it.ends > dayEnd ? dayEnd : it.ends;
                      const h = Math.max(18, ((endT - it.at) / 3600000) * hourPx);
                      const S = STATE[it.state];
                      return (
                        <div key={it.id} onClick={(e) => { e.stopPropagation(); openDay(d, it.id); }}
                          title={`${hm(it.at)} ${it.name} · ${it.tenant.name} · ${t(CAT[it.cat].label)} · ${it.target}${it.conflict ? t('schedule.cal.overlapTitle') : ''}`}
                          className={clsx('absolute rounded border px-1 py-0.5 text-[10px] leading-tight overflow-hidden cursor-pointer hover:brightness-125',
                            'text-gray-100', it.conflict && 'border-2 border-red-500', it.state !== 'planned' && 'opacity-80')}
                          style={{ ...tint(it.tenant.color), ...(it.conflict && { borderColor: undefined }), top, height: h, left: `calc(${(lane / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` }}>
                          <div className="flex items-center gap-1">
                            {S?.icon ? <S.icon size={10} className={clsx('flex-shrink-0', S.cls)} /> : (() => { const I = CAT[it.cat].icon; return <I size={10} className="flex-shrink-0 opacity-70" />; })()}
                            <span className="font-medium truncate">{hm(it.at)} {it.name}</span>
                          </div>
                          {h > 30 && <div className="truncate opacity-75">{it.tenant.name}</div>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div></div>
        </div>
      )}

      {panelDay && (
        <DayPanel day={panelDay} items={byDay[dayKey(panelDay)] || []} focusId={focusId}
          onClose={() => setPanelDay(null)} onNew={onNew} onNewItem={onNewItem} onItem={async (...a) => { await onItem(...a); }} onEdit={onEdit} onRunNow={async (s) => { await onRunNow(s); load(); }}
          canManage={canManage} canRun={canRun} />
      )}
    </div>
  );
}

// I18N_V1: tekst u patching.result.*
const RESULT = {
  updated: 'text-green-400', rebooted: 'text-green-400', up_to_date: 'text-green-400',
  checked: 'text-yellow-300', failed: 'text-red-400', skipped: 'text-gray-400',
};

function RunDetail({ tenantId, it }) {
  const { t } = useTranslation();   // I18N_V1
  const [exec, setExec] = useState(null);
  useEffect(() => {
    if (it.executionId) api.get(`/tenants/${tenantId}/executions/${it.executionId}`).then(r => setExec(r.data)).catch(() => setExec(false));
  }, [tenantId, it.executionId]);
  if (it.cat === 'patch') {
    const sum = it.summary || [];
    if (!sum.length) return <p className="text-xs text-gray-500">{t('schedule.cal.noServer')}</p>;
    return (
      <table className="w-full text-xs mt-1">
        <tbody>
          {sum.map((x, i) => (
            <tr key={i} className="border-t border-gray-800/60">
              <td className="py-1 pr-2 text-gray-300">{x.server}</td>
              <td className={clsx('py-1 pr-2', RESULT[x.result])}>{RESULT[x.result] ? t(`patching.result.${x.result}`) : x.result}</td>
              <td className="py-1 text-gray-500">{msgT(x.note)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const notes = (it.summary || []).map((x, i) => <p key={i} className="text-xs text-red-400">{x.server}: {msgT(x.note)}</p>);   // COLLISIONS_V1
  if (!it.executionId) return notes.length ? <div>{notes}</div> : null;
  if (exec === null) return <Spinner size={14} className="text-brand-500" />;
  if (!exec) return <p className="text-xs text-gray-500">{t('schedule.cal.execNotFound')}</p>;
  return (<>
    {notes}
    <table className="w-full text-xs mt-1">
      <tbody>
        {(exec.results || []).map(r => (
          <tr key={r.id} className="border-t border-gray-800/60">
            <td className="py-1 pr-2 text-gray-300">{r.server_name}</td>
            <td className={clsx('py-1 pr-2', r.status === 'success' ? 'text-green-400' : r.status === 'running' ? 'text-yellow-300' : 'text-red-400')}>{r.status}</td>
            <td className="py-1 text-gray-500 truncate max-w-[10rem]" title={(r.stderr || '').slice(0, 300)}>
              {r.exit_code !== null && r.exit_code !== undefined ? `exit ${r.exit_code}` : ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </>);
}

// PLANNER_V1: rucna stavka u panelu dana
function EntryCard({ it, onItem, onClose }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const e = it.entry, done = it.state === 'done', S = STATE[it.state];
  const last = addDays(it.ends, -1);
  const when = !it.allDay ? `${hm(it.at)}–${hm(it.ends)}` : dayKey(last) === dayKey(it.at) ? t('calendar.item.allDay')
    : `${fmtDayMonth(it.at)} – ${fmtDayMonth(last)}`;
  const R = e.item;
  return (
    <div className="rounded-lg border border-gray-800 p-3">
      <div className="flex items-start gap-2">
        <span className="mt-px"><Cube it={it} /></span>
        <div className="flex-1 min-w-0">
          <div className="text-sm text-gray-200 break-words"><span className="font-medium whitespace-nowrap mr-2">{when}</span>
            <span className={clsx(done && 'line-through text-gray-500')}>{it.name}</span></div>
          <div className="text-xs text-gray-300">{it.tenant.name}</div>
          {R.recUnit && <div className="text-xs text-gray-500 flex items-center gap-1"><Repeat size={11} /> {t(`calendar.item.rec.${R.recUnit}`, { count: R.recEvery })}
            {R.recUntil && ` · ${t('calendar.item.until')} ${fmtDate(R.recUntil)}`}</div>}
          {!done && R.reminders.length > 0 && <div className="text-xs text-gray-500 flex items-start gap-1"><Bell size={11} className="mt-0.5 flex-shrink-0" />
            {[...R.reminders].sort((a, b) => b - a).map(x => t(`calendar.item.${it.allDay ? 'remindDay' : 'remindAt'}.${x}`)).join(', ')}</div>}
          {S?.icon && <div className={clsx('text-xs flex items-center gap-1 mt-0.5', S.cls)}><S.icon size={12} /> {done ? t('calendar.item.doneBy', { name: e.doneBy }) : t(S.label)}</div>}
          {e.notes && <p className="text-xs text-gray-400 mt-1.5 whitespace-pre-wrap break-words">{e.notes}</p>}
          {it.conflicts.map((c, i) => (
            <div key={i} className="text-xs text-yellow-300 flex items-start gap-1 mt-1"><AlertTriangle size={12} className="mt-0.5 flex-shrink-0" /> <span>{collisionText(c, 'entry')}</span></div>
          ))}
          {e.tenantId && <div className="text-xs text-gray-600 mt-1">{t('calendar.item.author', { name: e.author })}</div>}
          <div className="flex flex-wrap gap-2 mt-2">
            <button className="btn-secondary py-1 px-2 text-xs" disabled={busy} onClick={async () => { setBusy(true); await onItem('done', e, !done); setBusy(false); }}>
              {busy ? <Spinner size={12} /> : done ? <Undo2 size={12} /> : <Check size={12} />} {t(done ? 'calendar.item.undone' : 'calendar.item.done')}
            </button>
            {e.canEdit && <>
              <button className="btn-secondary py-1 px-2 text-xs" onClick={() => { onClose(); onItem('edit', e); }}><Edit size={12} /> {t('common.edit')}</button>
              <button className="btn-secondary py-1 px-2 text-xs !text-red-400" onClick={() => onItem('delete', e)}><Trash2 size={12} /> {t('common.delete')}</button>
            </>}
          </div>
        </div>
      </div>
    </div>
  );
}

// DOMAINS_V1: dan isteka registracije
function DomainCard({ it }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { tenants, setActiveTenant } = useAuthStore();
  const open = () => {
    const x = tenants.find(y => y.id === it.tenant.id);
    if (x) setActiveTenant(x);
    navigate(`/domains?focus=${it.domainId}`);
  };
  return (
    <button className="w-full text-left rounded-lg border border-gray-800 p-3 flex items-start gap-2 hover:bg-gray-800/30" onClick={open}>
      <span className="mt-px"><Cube it={it} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-gray-200 truncate">{it.name}</span>
        <span className="block text-xs text-gray-300">{it.tenant.name}</span>
        <span className="block text-xs text-gray-500">{t('calendar.domain')}</span>
      </span>
    </button>
  );
}

function DayPanel({ day, items, focusId, onClose, onNew, onEdit, onRunNow, canManage, canRun, onNewItem, onItem }) {
  const { t } = useTranslation();   // I18N_V1
  const [open, setOpen] = useState(focusId);
  const [busy, setBusy] = useState(null);
  useEffect(() => setOpen(focusId), [focusId, day]);
  useDismiss(true, onClose);            // Esc; klik van table hvata pozadina
  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div className="absolute right-0 top-0 h-full w-full max-w-md bg-gray-900 border-l border-gray-700 shadow-2xl flex flex-col"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-gray-800">
          <h3 className="font-semibold text-gray-100">
            {wd((day.getDay() + 6) % 7)}, {fmtDate(day)}
          </h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <div className="flex gap-2 [&>button]:flex-1 [&>button]:justify-center">
            <button className="btn-secondary" onClick={() => { onClose(); onNewItem(day); }}><StickyNote size={15} /> {t('calendar.item.add')}</button>
            {onNew && dayKey(day) >= dayKey(new Date()) && (
              <button className="btn-secondary" onClick={() => { onClose(); onNew(day); }}><Plus size={15} /> {t('schedule.new')}</button>
            )}
          </div>
          {items.length === 0 && <p className="text-sm text-gray-500 p-2">{t('schedule.cal.noItems')}</p>}
          {[...items.filter(x => x.entry), ...items.filter(x => !x.entry)].map(it => {
            if (it.entry) return <EntryCard key={it.id} it={it} onItem={onItem} onClose={onClose} />;
            if (it.domainId) return <DomainCard key={it.id} it={it} />;
            const S = STATE[it.state];
            const isOpen = open === it.id;
            return (
              <div key={it.id} className={clsx('rounded-lg border p-3', it.conflict ? 'border-red-600' : 'border-gray-800', isOpen && 'bg-gray-800/30')}>
                <div className="flex items-start gap-2 cursor-pointer" onClick={() => setOpen(isOpen ? null : it.id)}>
                  <span className="mt-px"><Cube it={it} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-gray-200 font-medium whitespace-nowrap">{it.count ? `${hm(it.at)}–${hm(it.last)} ×${it.count}` : hm(it.at)}</span>
                      <span className="text-sm text-gray-200 truncate">{it.name}</span>
                    </div>
                    <div className="text-xs text-gray-300">{it.tenant.name}</div>
                    <div className="text-xs text-gray-500">
                      {t(CAT[it.cat].label)} · {it.target}
                      {it.cat === 'patch' && t('schedule.cal.upTo', { time: hm(it.ends) })}
                      {it.manual && ` · ${t('common.manual')}`}
                    </div>
                    <div className={clsx('text-xs flex items-center gap-1 mt-0.5', S?.cls)}>
                      {S?.icon && <S.icon size={12} />} {S && t(S.label)}
                      {it.sched && it.state === 'planned' && <span className="text-gray-600"> · {describeSchedule(it.sched.cron_expression, it.sched.run_once_at)}</span>}
                    </div>
                    {it.conflicts.map((c, i) => (
                      <div key={i} className={clsx('text-xs flex items-start gap-1 mt-1', isNote(c) ? 'text-yellow-300' : 'text-red-400')}>
                        <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" /> <span>{collisionText(c, it.cat)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                {isOpen && (
                  <div className="mt-2 pl-4 space-y-2">
                    {it.state !== 'planned' && <RunDetail tenantId={it.tenant.id} it={it} />}
                    {it.sched && (
                      <div className="flex gap-2">
                        {canRun(it.cat, it.tenant) && (
                          <button className="btn-secondary py-1 px-2 text-xs" disabled={busy === it.id}
                            onClick={async () => { setBusy(it.id); try { await onRunNow(it.sched); } finally { setBusy(null); } }}>
                            {busy === it.id ? <Spinner size={12} /> : <Play size={12} />} {t('schedule.runNow')}
                          </button>
                        )}
                        {canManage(it.cat, it.tenant) && (
                          <button className="btn-secondary py-1 px-2 text-xs" onClick={() => { onClose(); onEdit(it.sched, it.tenant); }}>
                            <Edit size={12} /> {t('schedule.cal.editSchedule')}
                          </button>
                        )}
                      </div>
                    )}
                    {!it.sched && <p className="text-xs text-gray-600">{t('schedule.cal.deleted')}</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
