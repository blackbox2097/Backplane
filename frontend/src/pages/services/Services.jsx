// src/pages/services/Services.jsx -- SERVICES_V1 (22.12.2026)
// Sajtovi i servisi: sajt (http), port (tcp) i DNS zapis. Obrazac liste i forme kao NasDevices.jsx.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, Edit, ExternalLink, Globe, PlugZap, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import ws from '../../services/ws';
import useAuthStore from '../../store/authStore';
import { Alert, COL_SPACER, ColumnsResetButton, ConfirmDialog, Empty, ExpandPanel, Modal, ModalFooter, ResizeTh, Select, SlideGroup, Spinner, StatusBadge,
  useClosing, useColumnWidths, useRowFocus } from '../../components/ui';
import AreaHistory, { CHART_COLORS, RangePicker } from '../../components/charts/AreaHistory';
import HelpBox from '../../components/HelpBox';
import msgT from '../../utils/msgText';
import { fmtDate, fmtDateTime } from '../../utils/dates';

const KINDS = ['http', 'tcp', 'dns'];
const KIND_BADGE = { http: 'badge-blue', tcp: 'badge-gray', dns: 'badge-gray' };
const RECORDS = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];
const STATUSES = ['online', 'warning', 'offline', 'unknown'];
const address = s => (s.kind === 'http' ? s.target.replace(/^https?:\/\//, '').replace(/\/$/, '') : s.kind === 'tcp' ? `${s.target}:${s.port}` : `${s.target} · ${s.record_type}`);
// 99,995 ne sme da se zaokruzi na 100
const pct = v => (v == null ? '—' : v === 100 || v === 0 ? `${v}%` : `${(Math.floor(v * 100) / 100).toFixed(2)}%`);
const pctCls = v => (v == null ? 'text-gray-600' : v >= 99.9 ? 'text-green-400' : v >= 99 ? 'text-yellow-400' : 'text-red-400');

const certText = (t, at, days) => (days < 0 ? `${t('services.expired')} (${fmtDate(at)})` : t('services.certUntil', { date: fmtDate(at), count: days }));

function F({ label, hint, children }) {
  return <div><label className="label">{label}</label>{children}{hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}</div>;
}

// ── forma ─────────────────────────────────────────────────────────────────────
function ServiceForm({ service, tenantId, defaults, onSave, onClose }) {
  const { t } = useTranslation();
  const isEdit = !!service;
  const [f, setF] = useState(() => ({
    kind: service?.kind || 'http', name: service?.name || '', description: service?.description || '', target: service?.target || '',
    port: service?.port ?? '', recordType: service?.record_type || 'A', keyword: service?.keyword || '', expectedStatus: service?.expected_status || '',
    verifyTls: service?.verify_tls ?? true, certWarnDays: service?.cert_warn_days ?? '',
    dns: !service?.dns_server ? '' : service.dns_server === 'public' ? 'public' : 'own', dnsIp: service?.dns_server && service.dns_server !== 'public' ? service.dns_server : '',
    pollIntervalSec: service?.poll_interval_sec ?? 60, timeoutSec: service?.timeout_sec ?? 10, emailAlerts: service?.email_alerts ?? true,
    serverIds: service?.server_ids || [],
  }));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [servers, setServers] = useState(null);     // null = ucitava se, false = greska
  useEffect(() => {
    let off = false;
    api.get(`/tenants/${tenantId}/servers`).then(r => !off && setServers(r.data)).catch(() => !off && setServers(false));
    return () => { off = true; };
  }, [tenantId]);
  const toggleServer = id => setF(x => ({ ...x, serverIds: x.serverIds.includes(id) ? x.serverIds.filter(v => v !== id) : [...x.serverIds, id] }));
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); setRes(null); };
  const http = f.kind === 'http';
  const https = http && !/^http:\/\//i.test(f.target.trim());

  const body = () => ({
    name: f.name, description: f.description, kind: f.kind, target: f.target, port: f.port === '' ? null : parseInt(f.port, 10), recordType: f.recordType,
    keyword: f.keyword, expectedStatus: f.expectedStatus, verifyTls: f.verifyTls, certWarnDays: f.certWarnDays === '' ? null : parseInt(f.certWarnDays, 10),
    dnsServer: f.dns === 'own' ? f.dnsIp.trim() : f.dns || null, pollIntervalSec: parseInt(f.pollIntervalSec, 10) || 0, timeoutSec: parseInt(f.timeoutSec, 10) || 0,
    emailAlerts: f.emailAlerts, serverIds: f.serverIds,
  });
  const fail = (e, def) => { const d = e.response?.data?.detail; return typeof d === 'string' ? d : def; };
  const checked = () => {
    if (!f.target.trim()) return t('services.form.targetRequired');
    if (f.dns === 'own' && !f.dnsIp.trim()) return t('services.form.dnsRequired');
    return null;
  };
  const test = async () => {
    const miss = checked();
    if (miss) { setRes({ ok: false, error: miss }); return; }
    setTesting(true); setRes(null);
    try { setRes((await api.post(`/tenants/${tenantId}/services/test`, body())).data); }
    catch (e) { setRes({ ok: false, error: fail(e, t('services.form.testError')) }); }
    finally { setTesting(false); }
  };
  const save = async () => {
    const miss = !f.name.trim() ? t('services.form.nameRequired') : checked();
    if (miss) { setError(miss); return; }
    setSaving(true); setError('');
    try {
      if (isEdit) await api.put(`/tenants/${tenantId}/services/${service.id}`, body());
      else await api.post(`/tenants/${tenantId}/services`, body());
      onSave();
    } catch (e) { setError(fail(e, t('services.form.saveError'))); setSaving(false); }
  };

  return (
    <div className="space-y-4">
      {error && <Alert type="error" message={error} />}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-4">
          <div>
            <span className="label">{t('services.form.kind')}</span>
            <SlideGroup className="rounded-lg border border-gray-800 overflow-hidden text-sm w-max max-w-full" value={f.kind} onChange={k => set('kind', k)}
              items={KINDS.map(k => [k, t(`services.kind.${k}`)])} item="px-4 py-1.5" on="text-gray-100" off="text-gray-500 hover:text-gray-300" marker="bg-gray-800" />
            <p className="text-xs text-gray-500 mt-1">{t(`services.kindHint.${f.kind}`)}</p>
          </div>
          <F label={t('services.form.name')}><input className="input" value={f.name} onChange={e => set('name', e.target.value)} placeholder={t('services.form.namePh')} /></F>
          <div className={f.kind === 'http' ? '' : 'grid grid-cols-[minmax(0,1fr)_110px] gap-3'}>
            <F label={t(`services.form.target.${f.kind}`)}>
              <input className="input" value={f.target} onChange={e => set('target', e.target.value)} placeholder={{ http: 'https://www.firma.rs', tcp: 'mail.firma.rs', dns: 'firma.rs' }[f.kind]} />
            </F>
            {f.kind === 'tcp' && <F label={t('services.form.port')}><input className="input" type="number" min={1} max={65535} value={f.port} onChange={e => set('port', e.target.value)} placeholder="443" /></F>}
            {f.kind === 'dns' && (
              <F label={t('services.form.record')}>
                <Select className="input" value={f.recordType} onChange={e => set('recordType', e.target.value)}>{RECORDS.map(r => <option key={r} value={r}>{r}</option>)}</Select>
              </F>
            )}
          </div>
          {f.kind !== 'tcp' && (
            <F label={t(`services.form.keyword.${f.kind}`)} hint={t(`services.form.keywordHint.${f.kind}`)}>
              <input className="input" value={f.keyword} onChange={e => set('keyword', e.target.value)} />
            </F>
          )}
          <F label={t('services.form.description')}><input className="input" value={f.description} onChange={e => set('description', e.target.value)} /></F>
          <div>
            <span className="label">{t('services.form.servers', { count: f.serverIds.length })}</span>
            <div className="border border-gray-800 rounded-lg max-h-40 overflow-y-auto divide-y divide-gray-800/60">
              {!servers || !servers.length ? (
                <div className="px-3 py-2 text-sm text-gray-500">{servers === null ? <Spinner size={14} /> : t(servers ? 'services.form.noServers' : 'services.form.serversError')}</div>
              ) : servers.map(s => (
                <label key={s.id} className="flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-gray-800/50">
                  <input type="checkbox" className="accent-brand-500" checked={f.serverIds.includes(s.id)} onChange={() => toggleServer(s.id)} />
                  <span className="text-sm text-gray-300 truncate">{s.name}</span>
                  <span className="text-xs text-gray-600">{s.ip_address}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-1">{t('services.form.serversHint')}</p>
          </div>
        </div>

        <div className="space-y-4">
          {http && (
            <div className="grid grid-cols-2 gap-3">
              <F label={t('services.form.status')} hint={t('services.form.statusHint')}><input className="input" value={f.expectedStatus} onChange={e => set('expectedStatus', e.target.value)} placeholder="200–399" /></F>
              {https && (
                <F label={t('services.form.certDays')} hint={t('services.form.certDaysHint')}>
                  <input className="input" type="number" min={0} max={365} value={f.certWarnDays} onChange={e => set('certWarnDays', e.target.value)} placeholder={String(defaults.certWarnDays)} />
                </F>
              )}
            </div>
          )}
          {https && (
            <div>
              <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
                <input type="checkbox" className="accent-brand-500 w-4 h-4" checked={f.verifyTls} onChange={e => set('verifyTls', e.target.checked)} /> {t('services.form.verifyTls')}
              </label>
              <p className="text-xs text-gray-500 mt-1 ml-6">{t('services.form.verifyTlsHint')}</p>
            </div>
          )}
          <div className={f.dns === 'own' ? 'grid grid-cols-2 gap-3' : ''}>
            <F label={t('services.form.dns')} hint={f.dns === 'own' ? null : t('services.form.dnsHint')}>
              <Select className="input" value={f.dns} onChange={e => set('dns', e.target.value)}>
                <option value="">{t('services.form.dnsSystem')}</option>
                <option value="public">{t('services.form.dnsPublic')}</option>
                <option value="own">{t('services.form.dnsOwn')}</option>
              </Select>
            </F>
            {f.dns === 'own' && <F label={t('services.form.dnsIp')}><input className="input" value={f.dnsIp} onChange={e => set('dnsIp', e.target.value)} placeholder="192.168.1.10" /></F>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <F label={t('services.form.interval')}><input className="input" type="number" min={30} value={f.pollIntervalSec} onChange={e => set('pollIntervalSec', e.target.value)} /></F>
            <F label={t('services.form.timeout')}><input className="input" type="number" min={1} max={30} value={f.timeoutSec} onChange={e => set('timeoutSec', e.target.value)} /></F>
          </div>
          {https && (
            <div>
              <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
                <input type="checkbox" className="accent-brand-500 w-4 h-4" checked={f.emailAlerts} onChange={e => set('emailAlerts', e.target.checked)} /> {t('services.form.emailAlerts')}
              </label>
              <p className="text-xs text-gray-500 mt-1 ml-6">{t('services.form.emailAlertsHint')}</p>
            </div>
          )}
          <div className="flex items-start gap-3 flex-wrap">
            <button type="button" className="btn btn-secondary" onClick={test} disabled={testing}>{testing ? <Spinner size={14} /> : <PlugZap size={16} />} {t('services.form.test')}</button>
            <div className="text-xs min-w-0 flex-1 basis-48 pt-2 break-words" aria-live="polite">
              {res && (res.ok ? (
                <div className="text-gray-300 space-y-1">
                  <div><span className="badge-green mr-1.5">OK</span>{[res.httpStatus && `HTTP ${res.httpStatus}`, `${res.ms} ms`, res.ip].filter(Boolean).join(' · ')}</div>
                  {res.answers && <div className="text-gray-400">{res.answers.join(', ')}</div>}
                  {res.chain && <div className="text-yellow-400">{msgT(res.chain)}</div>}
                  {res.certExpiresAt && <div className={res.warning ? 'text-yellow-400' : 'text-gray-400'}>{certText(t, res.certExpiresAt, res.certDays)}</div>}
                </div>
              ) : <span className="text-red-400">{msgT(res.error)}{res.ip ? ` (${res.ip})` : ''}</span>)}
            </div>
          </div>
        </div>
      </div>
      <ModalFooter>
        <button className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={14} /> : isEdit ? t('common.saveChanges') : t('services.add')}</button>
      </ModalFooter>
    </div>
  );
}

// ── istorija ──────────────────────────────────────────────────────────────────
const RANGES = [[24, '24 h'], [24 * 7, '7 d'], [24 * 30, '30 d'], [24 * 90, '90 d'], [24 * 365, '1 g']];
const BARS = 60;

function History({ tenantId, id, stamp }) {
  const { t, i18n } = useTranslation();
  const [hours, setHours] = useState(24);
  const [data, setData] = useState(null);      // { hours, at, points, uptime, checks, failed }
  const [err, setErr] = useState(false);
  useEffect(() => {
    let off = false;
    api.get(`/tenants/${tenantId}/services/${id}/history`, { params: { hours } })
      .then(r => { if (!off) { setData({ ...r.data, hours, at: Date.now() }); setErr(false); } }).catch(() => !off && setErr(true));
    return () => { off = true; };
  }, [tenantId, id, hours, stamp]);

  const view = useMemo(() => {
    if (!data) return null;
    const range = [data.at - data.hours * 3600000, data.at], step = (range[1] - range[0]) / BARS;
    const bars = Array.from({ length: BARS }, (_, i) => ({ from: range[0] + i * step, n: 0, ok: 0 }));
    for (const p of data.points) {
      const b = bars[Math.min(BARS - 1, Math.max(0, Math.floor((Date.parse(p.t) - range[0]) / step)))];
      b.n += p.n; b.ok += p.ok;
    }
    return { range, bars, line: data.points.filter(p => p.ms_max != null).map(p => ({ t: Date.parse(p.t), max: p.ms_max, avg: p.ms_avg })) };
  }, [data]);
  const ms = v => `${Math.round(v)} ms`;
  const busy = data && data.hours !== hours;

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <p className="text-gray-400 font-medium">{t('services.hist.title')}</p>
        <RangePicker value={hours} options={i18n.language === 'sr' ? RANGES : RANGES.map(([h, l]) => [h, l === '1 g' ? '1 y' : l])} onChange={setHours} busy={busy} />
      </div>
      {err ? <div className="text-red-400">{t('services.hist.error')}</div> : !view ? <div className="h-[230px] flex items-center justify-center"><Spinner size={14} /></div> : (
        <div className={`space-y-4 transition-opacity ${busy ? 'opacity-60' : ''}`}>
          <div>
            <div className="flex flex-wrap gap-x-4 text-gray-500 mb-1.5">
              <span>{t('services.hist.uptime')}: <span className={pctCls(data.uptime)}>{pct(data.uptime)}</span></span>
              <span>{t('services.hist.checks', { count: data.checks })}</span>
              {data.failed > 0 && <span className="text-red-400">{t('services.hist.failed', { count: data.failed })}</span>}
            </div>
            <div className="flex gap-[2px] h-6" role="img" aria-label={`${t('services.hist.uptime')}: ${pct(data.uptime)}`}>
              {view.bars.map(b => (
                <span key={b.from} title={`${fmtDateTime(b.from)}\n${b.n ? pct(100 * b.ok / b.n) : t('services.hist.none')}`}
                  className={`flex-1 rounded-sm ${!b.n ? 'bg-gray-800' : b.ok === b.n ? 'bg-green-600' : b.ok ? 'bg-yellow-500' : 'bg-red-600'}`} />
              ))}
            </div>
          </div>
          <div>
            <p className="text-gray-500 mb-1">{t('services.hist.response')}</p>
            {view.line.length > 1 ? (
              <AreaHistory data={view.line} range={view.range} height={170} yDomain={[0, 'auto']} yFormat={ms} valueFormat={ms} yWidth={62}
                series={[{ key: 'max', label: t('services.hist.max'), color: CHART_COLORS[1], fillOpacity: 0.12 }, { key: 'avg', label: t('services.hist.avg'), color: CHART_COLORS[0] }]} />
            ) : <div className="text-gray-600 py-6">{t('monitoring.noDataPeriod')}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function Details({ s, tenantId }) {
  const { t } = useTranslation();
  const info = s.info || {};
  const dash = <span className="text-gray-600">—</span>;
  const rows = [
    [t('services.d.address'), s.kind === 'http'
      ? <a className="text-brand-400 hover:text-brand-300 inline-flex items-center gap-1 break-all" href={s.target} target="_blank" rel="noreferrer noopener">{s.target} <ExternalLink size={11} /></a>
      : <span className="text-gray-200">{address(s)}</span>],
    s.kind !== 'dns' && [t('services.d.ip'), info.ip],
    s.kind === 'http' && [t('services.d.code'), info.http_status],
    s.kind === 'http' && info.final_url && info.final_url.replace(/\/$/, '') !== s.target.replace(/\/$/, '') && [t('services.d.redirect'), info.final_url],
    s.kind === 'dns' && [t('services.d.answers'), info.answers?.join(', ')],
    s.keyword && [t(`services.form.keyword.${s.kind}`), s.keyword],
    s.cert_expires_at && [t('services.d.cert'), `${certText(t, s.cert_expires_at, s.cert_days)}${s.cert_issuer ? ` · ${s.cert_issuer}` : ''}`],
    [t('services.form.dns'), !s.dns_server ? t('services.form.dnsSystem') : s.dns_server === 'public' ? t('services.form.dnsPublic') : s.dns_server],
    s.server_names?.length > 0 && [t('services.d.servers'), s.server_names.join(', ')],
    [t('services.d.checked'), s.last_checked_at && fmtDateTime(s.last_checked_at, true)],
    s.status === 'offline' && [t('services.d.lastOk'), s.last_seen_at ? fmtDateTime(s.last_seen_at, true) : t('common.never')],
  ].filter(Boolean);
  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-gray-400">{rows.map(([k, v]) => <span key={k} className="break-words min-w-0">{k}: {v ? <span className="text-gray-200">{v}</span> : dash}</span>)}</div>
      {s.last_error && <div className="text-yellow-400">{msgT(s.last_error)}</div>}
      <History tenantId={tenantId} id={s.id} stamp={Math.floor(Date.parse(s.last_checked_at || 0) / 300000)} />
    </div>
  );
}

// ── lista ─────────────────────────────────────────────────────────────────────
const ORDER = ['expand', 'name', 'target', 'status', 'response', 'uptime', 'cert', COL_SPACER, 'actions'];
const WIDTHS = { expand: 28, name: 175, target: 200, status: 180, response: 78, uptime: 106, cert: 118, actions: 100 };

export default function Services() {
  const { t } = useTranslation();
  const { activeTenant, hasPerm } = useAuthStore();
  const tenantId = activeTenant?.id;
  const canManage = hasPerm('perm_services_manage');
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [defaults, setDefaults] = useState({ certWarnDays: 14 });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);         // null | {} (nov) | { service }
  const [del, setDel] = useState(null);
  const [delError, setDelError] = useState('');
  const [checking, setChecking] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [closing, closeRow] = useClosing();
  const current = useRef(tenantId);
  current.current = tenantId;

  const load = useCallback(async () => {
    if (!tenantId) return;
    try {
      const { data } = await api.get(`/tenants/${tenantId}/services`);
      if (current.current !== tenantId) return;      // tenant je promenjen dok je odgovor stizao
      setItems(data.services); setDefaults(data.defaults);
    } catch {}
    setLoading(false);
  }, [tenantId]);
  useEffect(() => { load(); const i = setInterval(load, 60000); return () => clearInterval(i); }, [load]);
  useRowFocus(!loading, id => setExpanded(id));
  const later = useRef(null);
  useEffect(() => {
    // stanje odmah, a brojke (odziv, dostupnost) sa jednim ucitavanjem posle talasa poruka
    const off = ws.on('service_status', d => {
      if (d.tenantId !== current.current) return;
      setItems(prev => prev.map(x => (x.id === d.serviceId ? { ...x, status: d.status, last_error: d.error || null } : x)));
      if (!later.current) later.current = setTimeout(() => { later.current = null; load(); }, 3000);
    });
    return () => { off(); clearTimeout(later.current); later.current = null; };
  }, [load]);

  const checkNow = async s => {
    setChecking(s.id);
    try { const { data } = await api.post(`/tenants/${tenantId}/services/${s.id}/check`); setItems(prev => prev.map(x => (x.id === s.id ? data : x))); } catch {}
    finally { setChecking(null); }
  };
  const remove = async () => {
    const s = del;
    setDel(null);
    try { await api.delete(`/tenants/${tenantId}/services/${s.id}`); setDelError(''); }
    catch (e) { setDelError(e.response?.data?.detail || t('common.deleteFailed')); }
    load();
  };
  const setParam = (k, v) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; });

  const q = query.trim().toLowerCase(), status = params.get('status') || '', kind = params.get('kind') || '';
  const filtered = useMemo(() => items.filter(s => (!status || s.status === status) && (!kind || s.kind === kind)
    && (!q || [s.name, s.target, s.description, s.port].some(v => v != null && String(v).toLowerCase().includes(q)))), [items, q, status, kind]);
  const colw = useColumnWidths('services', WIDTHS, { filler: COL_SPACER, fixed: ['expand', 'actions'], deps: [filtered, expanded, closing] });
  if (loading) return <Spinner />;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap sticky top-0 z-10 py-2 page-bar">
        <h1 className="text-xl font-semibold">{t('services.title')}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Select className="input py-1.5 text-sm w-36 flex-shrink-0 glass" value={kind} onChange={e => setParam('kind', e.target.value)}>
            <option value="">{t('services.allKinds')}</option>
            {KINDS.map(k => <option key={k} value={k}>{t(`services.kind.${k}`)}</option>)}
          </Select>
          <Select className="input py-1.5 text-sm w-40 flex-shrink-0 glass" value={status} onChange={e => setParam('status', e.target.value)}>
            <option value="">{t('common.allStatuses')}</option>
            {STATUSES.map(k => <option key={k} value={k}>{t(`status.${k}`)}</option>)}
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-44 glass" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <ColumnsResetButton colw={colw} />
          {canManage && <button className="btn btn-primary flex-shrink-0 whitespace-nowrap" onClick={() => setModal({})}><Plus size={16} /> {t('services.add')}</button>}
        </div>
      </div>
      <HelpBox topic="services" />
      {delError && <Alert type="error" message={delError} onClose={() => setDelError('')} />}

      {!items.length ? (
        <Empty icon={Globe} title={t('services.emptyTitle')} subtitle={t('services.emptySubtitle')}
          action={canManage && <button className="btn btn-primary" onClick={() => setModal({})}><Plus size={16} /> {t('services.add')}</button>} />
      ) : !filtered.length ? (
        <Empty icon={Search} title={t('common.noResults')} subtitle={q ? t('servers.noMatchSearch', { q: query }) : t('services.noMatchFilter')} />
      ) : (
        <div className="card p-0 overflow-hidden"><div className="overflow-x-auto" ref={colw.rootRef}>
          <table className="w-full text-sm table-fixed" style={{ minWidth: colw.tableMinWidth }}>
            <colgroup>{ORDER.map(k => <col key={k} style={{ width: colw.width(k) }} />)}</colgroup>
            <thead>
              <tr className="border-b border-gray-800">
                <ResizeTh colw={colw} k="expand" />
                {['name', 'target', 'status', 'response', 'uptime', 'cert'].map(k => <ResizeTh key={k} colw={colw} k={k}>{t(`services.col.${k}`)}</ResizeTh>)}
                <th /><ResizeTh colw={colw} k="actions" />
              </tr>
            </thead>
            <tbody>
              {filtered.map(s => {
                const isOpen = expanded === s.id, isClosing = closing.has(s.id);
                const toggle = () => (isOpen ? !isClosing && closeRow(s.id, () => setExpanded(e => (e === s.id ? null : e))) : setExpanded(s.id));
                return (
                  <React.Fragment key={s.id}>
                    <tr data-row-id={s.id} className="border-b border-gray-800/50 cursor-pointer hover:bg-gray-800/50 transition-colors" onClick={toggle}>
                      <td className="py-2.5 pl-3 text-gray-500">{isOpen && !isClosing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                      <td className="py-2.5 px-3">
                        <div className="text-gray-200 font-medium truncate" title={s.name}><span data-cw="name" className="inline-block w-max">{s.name}</span></div>
                        {s.description && <div className="text-xs text-gray-500 truncate" title={s.description}>{s.description}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-gray-400"><div data-cw="target" className="flex items-center gap-2 w-max max-w-full">
                        <span className={`${KIND_BADGE[s.kind]} flex-shrink-0`}>{t(`services.kind.${s.kind}`)}</span>
                        <span className="truncate" title={address(s)}>{address(s)}</span>
                      </div></td>
                      <td className="py-2.5 px-3">
                        <div data-cw="status" className="w-max flex items-center gap-1.5"><StatusBadge status={s.status} />{s.muted && <span className="badge-gray" title={t('services.mutedHint')}>{t('services.muted')}</span>}</div>
                        {s.last_error && <div className="text-xs text-gray-500 mt-0.5 truncate" title={msgT(s.last_error)}>{msgT(s.last_error)}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-gray-300 tabular-nums"><div data-cw="response" className="w-max">{s.response_ms != null ? `${s.response_ms} ms` : <span className="text-gray-600">—</span>}</div></td>
                      <td className="py-2.5 px-3 text-xs tabular-nums"><div data-cw="uptime" className="w-max">
                        <div><span className="text-gray-600 inline-block w-8">24 h</span> <span className={pctCls(s.up_24h)}>{pct(s.up_24h)}</span></div>
                        <div><span className="text-gray-600 inline-block w-8">30 d</span> <span className={pctCls(s.up_30d)}>{pct(s.up_30d)}</span></div>
                      </div></td>
                      <td className="py-2.5 px-3 text-xs"><div data-cw="cert" className="w-max">
                        {s.cert_expires_at ? <>
                          <div className={s.cert_days < 0 ? 'text-red-400' : s.cert_warn ? 'text-yellow-400' : 'text-gray-300'}>{s.cert_days < 0 ? t('services.expired') : t('services.days', { count: s.cert_days })}</div>
                          <div className="text-gray-600">{fmtDate(s.cert_expires_at)}</div>
                        </> : <span className="text-gray-600">—</span>}
                      </div></td>
                      <td />
                      <td className="py-2.5 px-3" onClick={e => e.stopPropagation()}>
                        <div data-cw="actions" className="flex items-center gap-1 w-max ml-auto">
                          <button className="btn-ghost p-1.5" title={t('services.checkNow')} onClick={() => checkNow(s)} disabled={checking === s.id}>{checking === s.id ? <Spinner size={14} /> : <RefreshCw size={14} />}</button>
                          {canManage && <>
                            <button className="btn-ghost p-1.5" title={t('common.edit')} onClick={() => setModal({ service: s })}><Edit size={14} /></button>
                            <button className="btn-ghost p-1.5 text-red-400" title={t('common.delete')} onClick={() => setDel(s)}><Trash2 size={14} /></button>
                          </>}
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-gray-800/50 bg-gray-900/40"><td /><td colSpan={ORDER.length - 1} className="px-3">
                        <ExpandPanel closing={isClosing} className="py-3"><Details s={s} tenantId={tenantId} /></ExpandPanel>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div></div>
      )}

      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.service ? t('common.editTitle', { name: modal.service.name }) : t('services.add')} size="xl">
        {modal && <ServiceForm service={modal.service} tenantId={tenantId} defaults={defaults} onSave={() => { setModal(null); load(); setTimeout(load, 2500); }} onClose={() => setModal(null)} />}
      </Modal>
      <ConfirmDialog open={!!del} danger title={t('services.deleteTitle')} message={t('services.deleteMsg', { name: del?.name })} onConfirm={remove} onCancel={() => setDel(null)} />
    </div>
  );
}
