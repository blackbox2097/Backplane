// src/pages/dashboard/Dashboard.jsx
// DASH_V3 (22.12.2026): levo semafori u karticama po grupama (Oprema, Servisi), desno jedna
// lista problema i ispod nje jedna lista zakazanog (skripte, patching, zadaci iz Kalendara); na dnu niska
// tabela dogadjaja koja se izvlaci preko stranice.
// Sve se osvezava uzivo: promena stanja sa WebSocket-a -> ponovno ucitavanje (sa zadrskom), i na 60 s.
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AtSign,
  Server, Wifi, WifiOff, AlertTriangle, CheckCircle2, Mail, FileText, X, Router, BatteryCharging,
  HardDrive, CalendarClock, ShieldCheck, StickyNote, Globe, ChevronUp, ChevronDown
} from 'lucide-react';
import clsx from 'clsx';
import api from '../../services/api';
import ws from '../../services/ws';
import useAuthStore from '../../store/authStore';
import { MeterBar, Spinner, StatusBadge, useDismiss, SlideGroup } from '../../components/ui';   // DASH_BADGE_V1
import { LogLine } from '../servers/Logs';
import { UpsStatusBadge } from '../ups/UpsDevices';
import { describeSchedule, fmtWhen, relTime } from '../../utils/scheduleText';
import { useTranslation } from 'react-i18next';   // I18N_V1
import { nameLocale } from '../../i18n';
import msgT from '../../utils/msgText';   // I18N_V1
import { fmtDate, fmtTime } from '../../utils/dates';   // H24_V1
import fmtBytes from '../../utils/fmtBytes';

// sat i opterecenje masine na kojoj radi sama aplikacija -- u redu sa naslovom
function HostStatus() {
  const { t } = useTranslation();
  const [now, setNow] = useState(new Date());
  const [host, setHost] = useState(null);

  useEffect(() => {
    const clockTimer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(clockTimer);
  }, []);

  useEffect(() => {
    const fetchHost = () => api.get('/dashboard/host-status').then(r => setHost(r.data)).catch(() => {});
    fetchHost();
    const timer = setInterval(fetchHost, 5000);
    return () => clearInterval(timer);
  }, []);

  // HOST_DISK_V1: traka pokazuje najpuniju particiju, a sve su u opisu na prelaz misem
  const disks = host?.disks || [];
  const diskTip = disks.map(d => t('dashboard.diskFree', { mount: d.mount, percent: Math.round(d.percent), free: d.free ? fmtBytes(d.free) : '0 B', total: fmtBytes(d.total) }));
  const meters = host ? [['CPU', host.cpuPercent], ['RAM', host.ramPercent]] : [];
  if (disks.length) meters.push(['Disk', disks[0].percent, diskTip]);

  return (
    <div className="flex items-center gap-5 flex-wrap">
      {meters.map(([lbl, v, tip = []]) => (
        <div key={lbl} className="w-28" title={[`${lbl} (${t('dashboard.appServer')})`, ...tip].join('\n')}>
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>{lbl} <span className="text-gray-600">app</span></span><span className="tabular-nums">{Math.round(v)}%</span>
          </div>
          <MeterBar value={v} />
        </div>
      ))}
      <div className="text-right">
        <p className="text-xl leading-tight font-semibold text-gray-100 tabular-nums">{fmtTime(now, true)}</p>
        <p className="text-xs text-gray-500 capitalize">{now.toLocaleDateString(nameLocale(), { weekday: 'long' })}, {fmtDate(now)}</p>
      </div>
    </div>
  );
}

// ── semafori ──────────────────────────────────────────────────────────────────
function StatCard({ icon: Icon, label, value, color = 'text-gray-100', valueColor, mutedWhenZero = false, onClick }) {
  const muted = mutedWhenZero && !value;
  return (
    <div className="py-1.5 px-2.5 [@media(max-height:780px)]:lg:py-0.5 rounded-lg cursor-pointer hover:bg-gray-800/50 transition-colors min-w-0 flex-1 sm:w-[86px] sm:flex-none" onClick={onClick}>
      <div className="flex items-center justify-center gap-2">
        <Icon size={15} className={muted ? 'text-gray-600' : color} />
        <span className={`text-lg leading-tight font-semibold tabular-nums ${muted ? 'text-gray-500' : (valueColor || 'text-gray-100')}`}>{value}</span>
      </div>
      <div className={`text-xs text-center truncate ${muted ? 'text-gray-600' : 'text-gray-500'}`}>{label}</div>
    </div>
  );
}

// izmedju brojeva: linija koja na krajevima bledi, kao okviri kartica
const StatSep = () => <span aria-hidden="true" className="w-px my-1 flex-shrink-0 bg-gradient-to-b from-transparent via-gray-600 to-transparent" />;

const NET_TYPE_ORDER = ['router', 'switch', 'ap', 'other'];
const NET_TYPE_CHIP_LABELS = { router: 'Router', switch: 'Switch', ap: 'Access Point', other: 'dashboard.other' };   // I18N_V1: other je kljuc

const OS_LABELS = { linux: 'Linux', windows: 'Windows', proxmox: 'Proxmox', hyperv: 'Hyper-V', esxi: 'ESXi' };

const STAT_ACCENTS = {
  sky:    { bar: 'bg-sky-500',    icon: 'text-sky-400' },
  violet: { bar: 'bg-violet-500', icon: 'text-violet-400' },
  teal:   { bar: 'bg-teal-500',   icon: 'text-teal-400' },
  amber:  { bar: 'bg-amber-500',  icon: 'text-amber-400' },   // NAS_V1
  pink:   { bar: 'bg-pink-500',   icon: 'text-pink-400' },    // SERVICES_V1
  cyan:   { bar: 'bg-cyan-500',   icon: 'text-cyan-400' },    // DOMAINS_V1
};

// ukupan broj stoji uz naziv (link na celu listu); tip: raspodela po OS-u / tipu, na prelaz misem
function StatRow({ icon: Icon, title, accent = 'sky', stats, path, statusPath, tip, notes }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const a = STAT_ACCENTS[accent] || STAT_ACCENTS.sky;
  return (
    <div className="px-4 py-2 [@media(max-height:780px)]:lg:py-1 flex-1 lg:max-h-24 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-200 cursor-pointer hover:text-white" title={[`${t('dashboard.total')}: ${stats.total}`, tip].filter(Boolean).join('\n')} onClick={() => navigate(path)}>
          <span className={`w-1 h-5 rounded-full flex-shrink-0 ${a.bar}`} />
          <Icon size={16} className={`flex-shrink-0 ${a.icon}`} />
          <span className="truncate">{title}</span>
          <span className="text-gray-500 font-normal tabular-nums">{stats.total}</span>
        </div>
        {notes}
      </div>
      <div className="flex items-stretch gap-1.5">
        <StatCard icon={Wifi}          label={t('status.online')}   value={stats.online}  color="text-green-400" onClick={() => navigate(statusPath('online'))} />
        <StatSep />
        <StatCard icon={AlertTriangle} label={t('status.warning')}  value={stats.warning} color="text-yellow-400" valueColor="text-yellow-400" mutedWhenZero onClick={() => navigate(statusPath('warning'))} />
        <StatSep />
        <StatCard icon={WifiOff}       label={t('status.offline')}  value={stats.offline} color="text-red-400" valueColor="text-red-400" mutedWhenZero onClick={() => navigate(statusPath('offline'))} />
      </div>
    </div>
  );
}

// Grupa semafora. Visinu od lg daje red mreze (ista kao kartica desno); redovi se razmaknu do 96px, a visak ostaje na dnu.
function StatGroup({ title, className, children }) {
  return (
    <div className={clsx('card !p-0 flex flex-col min-w-0', className)}>
      <h2 className="px-4 py-2.5 [@media(max-height:780px)]:lg:py-2 text-sm font-medium text-gray-300 border-b border-gray-800">{title}</h2>
      <div className="flex flex-col flex-1 divide-y divide-gray-800/60">{children}</div>
    </div>
  );
}

// ── kartica koja se siri preko ostatka stranice ──────────────────────────────
// dir="down": od svog vrha nadole, do dna ekrana; dir="up": od svog dna nagore (Dogadjaji).
// Siri se koliko ima sadrzaja, najvise koliko ima ekrana. Dugme se vidi samo kad ima vise nego sto
// staje. "down" se skroluje samo rasirena; kad tastatura (Tab) dodje do reda koji se ne vidi, sama se siri.
// Omotac (className) drzi mesto u rasporedu, pa se ostale kartice ne pomeraju.
function Drawer({ dir = 'down', className, style, header, moreLabel, floating, children }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(null);      // null = kao omotac
  const [solid, setSolid] = useState(false);       // puna pozadina dok je (i dok se jos) preko sadrzaja
  const [overflow, setOverflow] = useState(false);
  const holder = useRef(null), panel = useRef(null), list = useRef(null), inner = useRef(null);
  useDismiss(open, () => setOpen(false), panel);

  useEffect(() => {
    const main = holder.current.closest('main');
    const fit = () => {
      const box = holder.current.getBoundingClientRect(), m = main.getBoundingClientRect(), cs = getComputedStyle(main);
      const head = list.current.offsetTop, need = head + inner.current.offsetHeight + 2;
      setOverflow(need > box.height + 2);
      if (!open) { setHeight(null); return; }
      const room = dir === 'up' ? box.bottom - m.top - parseFloat(cs.paddingTop) : m.bottom - parseFloat(cs.paddingBottom) - box.top;
      setHeight(Math.max(box.height, Math.min(need, room)));
    };
    let timer = null;
    if (open) setSolid(true);
    else { list.current.scrollTo({ top: 0 }); timer = setTimeout(() => setSolid(false), 350); }   // tek kad se skupi
    fit();
    const ro = new ResizeObserver(fit);
    [main, holder.current, inner.current].forEach(el => ro.observe(el));
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, [open, dir]);

  const button = (overflow || open) && (
    <button className="text-brand-400 hover:text-brand-300 flex items-center gap-1 whitespace-nowrap text-xs" onClick={() => setOpen(o => !o)} aria-expanded={open}>
      {(dir === 'up') !== open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      {open ? t('dashboard.collapse') : moreLabel}
    </button>
  );
  return (
    <div ref={holder} className={clsx('relative', className, solid && 'z-30')} style={style}>
      <div ref={panel} className={clsx('card p-0 overflow-hidden flex flex-col', dir === 'up' ? 'drawer-up' : 'drawer-down', (solid || floating) && 'drawer-solid')}
        style={{ height: height ?? '100%' }}>
        <div className="px-4 py-2.5 border-b border-gray-800 flex items-center justify-between gap-x-3 gap-y-1 flex-wrap flex-shrink-0">{header(button)}</div>
        <div ref={list} className={clsx('flex-1 min-h-0', dir === 'up' || open ? 'overflow-y-auto' : 'overflow-hidden')}
          onScroll={e => { if (dir === 'down' && !open && e.currentTarget.scrollTop > 0) setOpen(true); }}><div ref={inner}>{children}</div></div>
      </div>
    </div>
  );
}

// ── problemi ──────────────────────────────────────────────────────────────────
const KINDS = {
  server:  { icon: Server,          color: 'text-sky-400',    path: '/servers',         label: 'dashboard.servers' },
  network: { icon: Router,          color: 'text-violet-400', path: '/network-devices', label: 'dashboard.network' },
  ups:     { icon: BatteryCharging, color: 'text-teal-400',   path: '/ups',             label: 'dashboard.ups' },
  nas:     { icon: HardDrive,       color: 'text-amber-400',  path: '/nas',             label: 'dashboard.nas' },
  service: { icon: Globe,           color: 'text-pink-400',   path: '/services',        label: 'dashboard.services' },   // SERVICES_V1
  domain:  { icon: AtSign,          color: 'text-cyan-400',   path: '/domains',         label: 'nav.domains' },          // DOMAINS_V1
};

function ProblemList({ problems, onOpen, onDismiss }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState('');
  const counts = problems.reduce((m, p) => ({ ...m, [p.kind]: (m[p.kind] || 0) + 1 }), {});
  const active = counts[kind] ? kind : '';      // poslednji problem te vrste je resen -> sve
  const groups = [];
  for (const p of problems) {
    if (active && p.kind !== active) continue;
    const g = groups[groups.length - 1];
    if (g?.id === p.tenant_id) g.items.push(p); else groups.push({ id: p.tenant_id, name: p.tenant_name, items: [p] });
  }
  return (
    <Drawer className="h-80 lg:h-auto lg:min-h-[10rem] lg:col-start-2 lg:row-start-1" moreLabel={t('dashboard.showAll')} header={button => <>
      <h2 className="text-sm font-medium text-gray-300">{t('dashboard.problems')}</h2>
      <div className="flex items-center gap-3">
        {Object.keys(counts).length > 1 && (
          <SlideGroup className="gap-1" value={active} onChange={setKind}
            items={[['', `${t('common.all')} ${problems.length}`], ...Object.keys(KINDS).filter(k => counts[k]).map(k => [k, `${t(KINDS[k].label)} ${counts[k]}`])]}
            item="px-2 py-0.5 rounded text-xs" on="text-white" off="text-gray-500 hover:text-gray-300 hover:bg-gray-800" marker="rounded bg-brand-600" />
        )}
        {button}
      </div>
    </>}>
      {problems.length === 0 ? (
        <div className="py-16 text-center text-gray-600 text-sm flex flex-col items-center gap-2">
          <CheckCircle2 size={24} className="text-green-600" />
          {t('dashboard.allGood')}
        </div>
      ) : (
        <div>
          {groups.map(g => (
            <div key={g.id}>
              <div className="px-4 py-1 bg-gray-900 text-[11px] font-medium text-gray-500 uppercase tracking-wider sticky top-0 z-10">{g.name}</div>
              <div className="divide-y divide-gray-800/50">
                {g.items.map(p => {
                  const K = KINDS[p.kind];
                  const reason = msgT(p.last_error) || t('common.unavailable');
                  return (
                    <div key={`${p.kind}-${p.id}`} onClick={() => onOpen(p)}
                      className="flex items-center gap-3 px-4 py-2 hover:bg-gray-800/30 transition-colors cursor-pointer">
                      <K.icon size={15} className={`flex-shrink-0 ${K.color}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-2">
                          <span className="text-sm font-medium text-gray-200 truncate">{p.name}</span>
                          <span className="text-xs text-gray-600 truncate">{p.address}</span>
                        </div>
                        <div className="text-xs text-gray-500 truncate" title={reason}>{reason}</div>
                      </div>
                      {p.kind === 'ups' ? <UpsStatusBadge status={p.status} /> : <StatusBadge status={p.status} />}
                      <span className="text-xs text-gray-600 w-16 text-right whitespace-nowrap" title={p.since ? t('dashboard.since', { when: fmtWhen(p.since) }) : ''}>
                        {relTime(p.since) || '—'}
                      </span>
                      <button className="btn-ghost py-1 px-1 text-gray-600 hover:text-gray-300 flex-shrink-0"
                        onClick={e => { e.stopPropagation(); onDismiss(p); }} title={t('dashboard.dismiss')}>
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}

// ── zakazano: skripte, patching i zadaci iz Kalendara, jedna lista po vremenu ──
const LAST_CLS = { done: 'text-green-500', failed: 'text-red-500', running: 'text-yellow-500', cancelled: 'text-gray-500' };
const SCHED_CATS = {
  script: { icon: CalendarClock, color: 'text-sky-400',    label: 'schedule.cat.script' },
  patch:  { icon: ShieldCheck,   color: 'text-orange-400', label: 'schedule.cat.patch' },
  entry:  { icon: StickyNote,    color: 'text-violet-400', label: 'calendar.item.cats' },
};

// zadatak za ceo dan pocinje u ponoc, pa se broji u danima a ne u satima
function taskWhen(s, t) {
  if (s.overdue) return relTime(s.ends_at);
  const at = new Date(s.at), now = new Date();
  if (at <= now) return t(s.all_day ? 'dashboard.today' : 'dashboard.now');
  if (!s.all_day) return relTime(s.at);
  const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  return days <= 1 ? t('dashboard.tomorrow') : t('common.inTime', { value: `${days}d` });
}

function schedRow(s, t) {
  if (s.category !== 'entry') {
    const text = describeSchedule(s.cron_expression, s.run_once_at);
    return {
      tenant: s.tenant_name, plan: text, next: relTime(s.next_run_at) || '—', nextTip: s.next_run_at ? fmtWhen(s.next_run_at) : '',
      sub: s.category === 'patch'
        ? [t(`schedule.action.${s.action}`), s.server_count ? t('dashboard.serverCount', { count: s.server_count }) : t('dashboard.allServers')].join(' · ')
        : [s.script_name, t('dashboard.serverCount', { count: s.server_count })].filter(Boolean).join(' · '),
    };
  }
  const time = s.all_day ? t('calendar.item.allDay') : fmtTime(s.at);
  return {
    tenant: s.tenant_name || t('calendar.item.onlyMe'), sub: s.tenant_id && s.author ? t('calendar.item.author', { name: s.author }) : t('calendar.item.cat'),
    plan: `${s.rec_unit ? t(`calendar.item.rec.${s.rec_unit}`, { count: s.rec_every }) : fmtDate(s.at)}, ${s.all_day ? time.toLowerCase() : time}`,
    next: taskWhen(s, t), nextTip: s.all_day ? fmtDate(s.at) : fmtWhen(s.at),
  };
}

function ScheduleCard({ items, chips, onOpen, onTitle }) {
  const { t } = useTranslation();
  const [cat, setCat] = useState('');
  const counts = items.reduce((m, s) => ({ ...m, [s.category]: (m[s.category] || 0) + 1 }), {});
  const active = counts[cat] ? cat : '';
  const rows = active ? items.filter(s => s.category === active) : items;
  return (
    <Drawer className="h-80 lg:h-auto lg:min-h-[10rem] lg:col-start-2 lg:row-start-2" moreLabel={t('dashboard.showAll')} header={button => <>
      <h2 className="text-sm font-medium text-gray-300 hover:text-white whitespace-nowrap cursor-pointer" onClick={() => onTitle(active)}>{t('dashboard.scheduled')}</h2>
      <div className="flex items-center gap-3">
        {Object.keys(counts).length > 1 && (
          <SlideGroup className="gap-1" value={active} onChange={setCat}
            items={[['', `${t('schedule.all')} ${items.length}`], ...Object.keys(SCHED_CATS).filter(k => counts[k]).map(k => [k, `${t(SCHED_CATS[k].label)} ${counts[k]}`])]}
            item="px-2 py-0.5 rounded text-xs" on="text-white" off="text-gray-500 hover:text-gray-300 hover:bg-gray-800" marker="rounded bg-brand-600" />
        )}
        {button}
      </div>
      {chips.length > 0 && active !== 'script' && active !== 'entry' && <div className="w-full flex flex-wrap gap-x-4 text-xs">{chips}</div>}
    </>}>
      {rows.length === 0 ? (
        <div className="py-8 text-center text-gray-600 text-sm">{t('dashboard.noSchedules')}</div>
      ) : (
        <table className="w-full text-xs table-fixed">
          <thead>
            <tr className="text-left text-gray-500 uppercase tracking-wider">
              {[['name', 'w-[38%]'], ['schedule', 'w-[24%]'], ['next', 'w-[19%]'], ['last', 'w-[19%]']].map(([k, w]) => (
                <th key={k} className={`${w} sticky top-0 z-10 bg-gray-900 font-medium py-1.5 px-2 first:pl-4 truncate`}>{t(`schedule.col.${k}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(s => {
              const C = SCHED_CATS[s.category], r = schedRow(s, t);
              return (
                <tr key={s.id} className="border-t border-gray-800/50 cursor-pointer hover:bg-gray-800/30 transition-colors" onClick={() => onOpen(s)}>
                  <td className="py-2 pl-4 pr-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex-shrink-0" title={t(C.label)}><C.icon size={15} className={C.color} /></span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm text-gray-200 truncate" title={s.name}>{s.name}</div>
                        <div className="text-gray-600 truncate" title={`${r.tenant} · ${r.sub}`}><span className="text-gray-400">{r.tenant}</span> · {r.sub}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2 px-2 text-gray-400 truncate" title={r.plan}>{r.plan}</td>
                  <td className={clsx('py-2 px-2 truncate', s.overdue ? 'text-red-400' : 'text-gray-300')} title={r.nextTip}>
                    {r.next}
                    {s.overdue && <div className="truncate">{t('calendar.item.overdue')}</div>}
                  </td>
                  <td className="py-2 px-2 truncate" title={s.last_run_at ? fmtWhen(s.last_run_at) : ''}>
                    {s.last_run_at ? <>
                      <div className="text-gray-500 truncate">{relTime(s.last_run_at)}</div>
                      {s.last_status && <div className={LAST_CLS[s.last_status]}>{t(`schedule.last.${s.last_status}`)}</div>}
                    </> : <span className="text-gray-600">{s.category === 'entry' ? '—' : t('common.never')}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Drawer>
  );
}

// ── dogadjaji: niska tabela, uvek na dnu ekrana ──────────────────────────────
function EventsCard({ logs, onAll, onReport, reporting }) {
  const { t } = useTranslation();
  const probe = useRef(null);
  // nizak ekran: stranica skroluje, a kartica stoji preko sadrzaja -- tada joj treba puna pozadina
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const main = probe.current.closest('main');
    const check = () => setFloating(main.scrollHeight > main.clientHeight + 4);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(main); ro.observe(probe.current.parentElement);
    return () => ro.disconnect();
  }, []);
  return (
    <>
      <span ref={probe} className="hidden" />
      <Drawer dir="up" className="flex-shrink-0 lg:!sticky lg:bottom-0 z-20" style={{ height: 'clamp(124px, 19vh, 190px)' }} floating={floating}
        moreLabel={t('dashboard.expand')} header={button => <>
          <h2 className="text-sm font-medium text-gray-300 flex items-center gap-1.5"><FileText size={14} /> {t('dashboard.events')}</h2>
          <div className="flex items-center gap-4 text-xs">
            <button className="text-brand-400 hover:text-brand-300" onClick={onAll}>{t('dashboard.allLogs')}</button>
            {button}
          </div>
        </>}>
        {logs.length === 0 ? (
          <div className="py-8 text-center text-gray-600 text-sm">{t('dashboard.noActivity')}</div>
        ) : logs.map(log => (
          <LogLine key={log.id} log={log} action={log.action === 'script.execute' && log.resource_id && log.tenant_id && (
            <button className="btn-ghost py-0.5 px-1" title={t('dashboard.sendReport')} disabled={reporting === log.resource_id}
              onClick={e => { e.stopPropagation(); onReport(log); }}>
              {reporting === log.resource_id ? <Spinner size={13} /> : <Mail size={13} />}
            </button>
          )} />
        ))}
      </Drawer>
    </>
  );
}

const ZERO = { total: 0, online: 0, warning: 0, offline: 0 };
const REFRESH_DELAY_MS = 1500;   // audit zapis ("od kada") stize odmah posle poruke o stanju
const REFRESH_EVERY_MS = 60000;

export default function Dashboard() {
  const { accessToken, user, tenants, setActiveTenant } = useAuthStore();
  const navigate = useNavigate();
  const { t } = useTranslation();   // I18N_V1
  const [d, setD] = useState(null);
  const [reporting, setReporting] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());   // sakriveno ovde, dok server ne potvrdi

  const fetchAll = useCallback(async () => {
    // sve u istom talasu -- kartica koja stigne kasnije izranja posle ostalih (DASH_NAS_SYNC_V1)
    const get = (u, def) => api.get(`/dashboard/${u}`).then(r => r.data).catch(() => def);
    const [stats, net, ups, nas, services, domains, problems, sched, logs] = await Promise.all([
      get('stats'), get('network-stats'), get('ups-stats'), get('nas-stats'), get('service-stats'), get('domain-stats'), get('problems'), get('schedules'), get('logs?limit=100'),
    ]);
    // neuspeo zahtev ne brise ono sto je vec prikazano
    setD(prev => ({
      stats: stats || prev?.stats || ZERO, net: net || prev?.net || ZERO, ups: ups || prev?.ups || ZERO, nas: nas || prev?.nas || ZERO,
      services: services || prev?.services || ZERO, domains: domains || prev?.domains || ZERO,
      problems: problems || prev?.problems || [], sched: sched || prev?.sched || { items: [], tasks: [], patch: {} }, logs: logs || prev?.logs || [],
    }));
  }, []);

  // poslednje poznato stanje po uredjaju: merenja stizu stalno, ponovo se ucitava samo na promenu
  const seen = useRef(new Map());
  const shownRef = useRef(null);
  shownRef.current = d && new Set(d.problems.map(p => `${p.kind}:${p.id}`));
  useEffect(() => {
    let timer = null;
    const soon = () => { if (!timer) timer = setTimeout(() => { timer = null; fetchAll(); }, REFRESH_DELAY_MS); };
    fetchAll();
    const every = setInterval(fetchAll, REFRESH_EVERY_MS);
    const onStatus = (kind, idKey) => (m) => {
      const key = `${kind}:${m[idKey]}`, val = `${m.status}|${m.status === 'online' ? '' : m.error || ''}`;
      const old = seen.current.get(key);
      seen.current.set(key, val);
      // prva poruka za uredjaj poredi se sa onim sto je prikazano (pad moze biti bas prva poruka)
      const shown = shownRef.current;
      if (old !== undefined ? old !== val : shown && shown.has(key) !== (m.status !== 'online')) soon();
    };
    const off = [
      ws.on('metrics', onStatus('server', 'serverId')), ws.on('network_status', onStatus('network', 'deviceId')),
      ws.on('ups_status', onStatus('ups', 'upsId')), ws.on('nas_status', onStatus('nas', 'nasId')),
      ws.on('service_status', onStatus('service', 'serviceId')), ws.on('domain_status', onStatus('domain', 'domainId')),
      ws.on('exec_finished', soon), ws.on('patch_run', soon),
    ];
    return () => { clearTimeout(timer); clearInterval(every); off.forEach(f => f()); };
  }, [accessToken, fetchAll]);

  const open = (item, path) => {
    const tenant = tenants.find(x => x.id === item.tenant_id);
    if (tenant) setActiveTenant(tenant);
    navigate(path);
  };
  const dismiss = async (p) => {
    const key = `${p.kind}-${p.id}`;
    setHidden(h => new Set(h).add(key));
    try {
      await api.post(`/dashboard/dismiss/${p.kind}/${p.id}`);
      await fetchAll();
    } catch {}
    setHidden(h => { const n = new Set(h); n.delete(key); return n; });
  };
  const sendReport = async (log) => {
    setReporting(log.resource_id);
    try { await api.post(`/tenants/${log.tenant_id}/executions/${log.resource_id}/send-report`); }
    catch (err) { alert(err.response?.data?.detail || t('dashboard.sendReportFailed')); }
    finally { setReporting(null); }
  };

  if (!d) return <div className="flex items-center justify-center h-64"><Spinner size={32} className="text-brand-500" /></div>;
  if (!user) return null;

  const { stats, net, ups, nas, services, domains, sched } = d;
  const online = services.total + domains.total > 0;
  const tip = (counts, label) => Object.entries(counts || {}).map(([k, n]) => `${label(k)}: ${n}`).join('\n');
  const netTypes = Object.fromEntries(Object.entries(net.typeCounts || {})
    .sort(([a], [b]) => (NET_TYPE_ORDER.indexOf(a) + 99) % 99 - (NET_TYPE_ORDER.indexOf(b) + 99) % 99));
  const overview = (type) => (st) => `/status-overview/${type}?status=${st}`;
  const patchChips = [['approval', 'text-orange-300'], ['reboot', 'text-orange-300']]
    .filter(([k]) => sched.patch?.[k] > 0)
    .map(([k, cls]) => <span key={k} className={`${cls} whitespace-nowrap`} title={t(`dashboard.patch.${k}Tip`)}>{t(`dashboard.patch.${k}`, { count: sched.patch[k] })}</span>);
  // propusteni zadaci su prvi, ostalo ide po vremenu; bez sledeceg pokretanja na kraj
  const when = (s) => (s.category === 'entry' ? s.at : s.next_run_at);
  const rank = (s) => (s.overdue ? 0 : 1);
  const scheduled = [...(sched.tasks || []), ...sched.items].sort((a, b) => rank(a) - rank(b)
    || (when(a) ? Date.parse(when(a)) : Infinity) - (when(b) ? Date.parse(when(b)) : Infinity) || a.name.localeCompare(b.name));
  const openSchedule = (s) => (s.category === 'entry' ? navigate(`/calendar?day=${s.occ}`) : open(s, `/schedules?category=${s.category}&focus=${s.id}`));

  return (
    // od lg stranica je visoka tacno koliko ekran i ne skroluje: kolone uzimaju sve izmedju zaglavlja
    // i dogadjaja (redovi skroluju u kartici); na niskom ekranu (do 780 px) semafori su zbijeniji po visini
    <div className="flex flex-col gap-4 lg:min-h-full">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-100">Dashboard</h1>
          <p className="text-sm text-gray-500 mt-0.5">{t('dashboard.subtitle')}</p>
        </div>
        <HostStatus />
      </div>

      {/* mreza 2x2: Oprema | Problemi, Servisi | Zakazano -- kartice u istom redu su uvek iste visine.
          Na nizem ekranu gornji red uzima koliko mu treba, a donji ostatak, da stranica ne skroluje. */}
      <div className={clsx('grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-[repeat(2,minmax(min-content,1fr))] gap-4 lg:flex-1',
        online && '[@media(max-height:960px)]:lg:grid-rows-[min-content_minmax(10rem,1fr)]')}>
          <StatGroup title={t('dashboard.equipment')} className={clsx('lg:col-start-1 lg:row-start-1', !online && 'lg:row-span-2')}>
          <StatRow icon={Server} title={t('dashboard.servers')} accent="sky" stats={stats} path="/servers" statusPath={overview('servers')}
            tip={tip(stats.osCounts, k => OS_LABELS[k] || k)} />
          {net.total > 0 && (
            <StatRow icon={Router} title={t('dashboard.networkDevices')} accent="violet" stats={net} path="/network-devices" statusPath={overview('network-devices')}
              tip={tip(netTypes, k => t(NET_TYPE_CHIP_LABELS[k] || k))} />
          )}
          {ups.total > 0 && (
            <StatRow icon={BatteryCharging} title="UPS" accent="teal" stats={ups} path="/ups" statusPath={st => (st === 'warning' ? '/ups' : `/ups?status=${st}`)}
              notes={<>
                {ups.onBattery > 0 && <div className="text-xs text-orange-300 mt-0.5 pl-3">{t('dashboard.onBattery', { count: ups.onBattery })}</div>}
                {ups.replaceBattery > 0 && <div className="text-xs text-orange-300 mt-0.5 pl-3">{t('dashboard.replaceBattery', { count: ups.replaceBattery })}</div>}
              </>} />
          )}
          {nas.total > 0 && (
            <StatRow icon={HardDrive} title="NAS" accent="amber" stats={nas} path="/nas" statusPath={st => `/nas?status=${st}`}
              notes={nas.poolProblem > 0 && <div className="text-xs text-red-400 mt-0.5 pl-3">{t('dashboard.poolProblem', { count: nas.poolProblem })}</div>} />
          )}
          </StatGroup>
          {online && (
            <StatGroup title={t('dashboard.services')} className="lg:col-start-1 lg:row-start-2">
              {services.total > 0 && <StatRow icon={Globe} title={t('nav.webServices')} accent="pink" stats={services} path="/services" statusPath={st => `/services?status=${st}`}
                tip={tip(services.typeCounts, k => t(`services.kind.${k}`))} />}
              {domains.total > 0 && <StatRow icon={AtSign} title={t('nav.domains')} accent="cyan" stats={domains} path="/domains" statusPath={st => `/domains?status=${st}`} />}
            </StatGroup>
          )}
        <ProblemList problems={d.problems.filter(p => !hidden.has(`${p.kind}-${p.id}`))} onDismiss={dismiss}
          onOpen={p => open(p, `${KINDS[p.kind].path}?focus=${p.id}`)} />
        <ScheduleCard items={scheduled} chips={patchChips} onOpen={openSchedule}
          onTitle={cat => navigate(cat && cat !== 'entry' ? `/schedules?category=${cat}` : '/calendar')} />
      </div>

      <EventsCard logs={d.logs} onAll={() => navigate('/logs')} onReport={sendReport} reporting={reporting} />
    </div>
  );
}
