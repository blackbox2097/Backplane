// src/pages/reports/MonthlyReport.jsx -- REPORTS_V1 (29.12.2026)
// Mesecni izvestaj za klijenta: pregled podataka, sredjivanje preporuka, pa PDF. Logo je jedan za sve tenante (superadmin).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileDown, Image, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { LANGUAGES } from '../../i18n';
import { Alert, Modal, ModalFooter, Select, Spinner } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import { fmtDate, fmtDateTime } from '../../utils/dates';
import { span } from '../servers/Outages';

const file = s => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
let key = 0;
const LANG_KEY = 'bp-report-lang';
const withKeys = list => list.map(a => ({ ...a, k: ++key }));

function LogoModal({ onClose, onSaved }) {
  const { t } = useTranslation();
  const [logo, setLogo] = useState(undefined);        // undefined = ucitava se
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const src = r => (r.data.logo ? `data:image/png;base64,${r.data.logo}` : null);
  useEffect(() => { api.get('/reports/logo').then(r => setLogo(src(r))).catch(() => { setLogo(null); setError(t('reports.loadError')); }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const save = async v => {
    setBusy(true); setError('');
    try { const r = await api.put('/reports/logo', { logo: v }); setLogo(src(r)); onSaved(!!r.data.logo); }
    catch (e) { const d = e.response?.data?.detail; setError(typeof d === 'string' ? d : t('reports.logoError')); }
    setBusy(false);
  };
  const pick = e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const r = new FileReader();
    r.onload = () => save(r.result);
    r.readAsDataURL(f);
  };
  return (
    <Modal open onClose={onClose} title={t('reports.logo')}>
      <div className="space-y-4 text-sm">
        {error && <Alert type="error" message={error} />}
        <p className="text-gray-400">{t('reports.logoText')}</p>
        <div className="flex items-center gap-3 min-h-20">
          {(logo === undefined || busy) ? <Spinner size={16} /> : logo ? <img src={logo} alt="" className="h-20 max-w-60 object-contain bg-white rounded p-2" /> : <span className="text-gray-500">{t('reports.noLogo')}</span>}
        </div>
        <ModalFooter>
          {logo && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save(null)}><X size={15} /> {t('reports.removeLogo')}</button>}
          <label className="btn btn-secondary cursor-pointer"><Image size={15} /> {t('reports.pickLogo')}<input type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} /></label>
          <button type="button" className="btn btn-primary" onClick={onClose}>{t('common.close')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}

export default function MonthlyReport() {
  const { t, i18n } = useTranslation();
  const { activeTenant, user } = useAuthStore();
  const tenantId = activeTenant?.id;
  const [month, setMonth] = useState('');
  // jezik izvestaja: poslednji izabran (pamti se), a dok nije biran prati jezik aplikacije
  const [picked, setPicked] = useState(() => { try { return localStorage.getItem(LANG_KEY); } catch { return null; } });
  const lang = LANGUAGES.some(l => l.code === picked) ? picked : i18n.language?.startsWith('en') ? 'en' : 'sr';
  const setLang = v => { setPicked(v); try { localStorage.setItem(LANG_KEY, v); } catch {} };
  const [data, setData] = useState(null);
  const [tips, setTips] = useState([]);
  const [list, setList] = useState(false);            // spisak svih incidenata ide klijentu samo kad se izabere
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [logo, setLogo] = useState(false);
  const want = useRef('');

  const load = useCallback(async () => {
    if (!tenantId) return;
    const me = `${tenantId}|${month}|${lang}`;
    want.current = me;
    setError(''); setData(null);
    try {
      const r = await api.get(`/tenants/${tenantId}/reports/monthly`, { params: { lang, ...(month ? { month } : {}) } });
      if (want.current !== me) return;
      setData(r.data);
      setTips(withKeys(r.data.saved || r.data.suggested));
    } catch (e) { if (want.current === me) { const d = e.response?.data?.detail; setError(typeof d === 'string' ? d : t('reports.loadError')); } }
  }, [tenantId, month, lang]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tenant = useRef(tenantId);
  useEffect(() => {
    if (tenant.current !== tenantId) { tenant.current = tenantId; if (month) { setMonth(''); return; } }      // drugi tenant: opet od predlozenog meseca
    load();
  }, [load, tenantId, month]);

  const name = m => `${t(`reports.months.${Number(m.slice(5))}`)} ${m.slice(0, 4)}${i18n.language?.startsWith('en') ? '' : '.'}`;
  const was = v => `${t(`reports.months.${Number(data.previous.month.slice(5))}`)}: ${v}`;
  const pct = v => (v == null ? '–' : `${v.toFixed(2).replace('.', i18n.language?.startsWith('en') ? '.' : ',')} %`);
  const download = async () => {
    setBusy(true); setError('');
    try {
      const { data: pdf } = await api.post(`/tenants/${tenantId}/reports/monthly/pdf`, { month: data.month, lang, incidents: list, advice: tips.map(({ title, text }) => ({ title, text })) }, { responseType: 'blob', timeout: 60000 });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(pdf);
      a.download = `${lang === 'en' ? 'Monthly_report' : 'Mesecni_izvestaj'}_${file(activeTenant.name)}_${data.month}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setData(d => ({ ...d, saved: tips.map(({ title, text }) => ({ title, text })) }));
    } catch { setError(t('reports.pdfError')); }
    setBusy(false);
  };
  const edit = (k, f, v) => setTips(x => x.map(a => (a.k === k ? { ...a, [f]: v } : a)));
  const bare = data?.incidents.filter(i => !i.reason).length || 0;
  const row = i => (
    <li key={i.ids[0]} className="py-2 flex gap-3">
      <span className="text-gray-500 whitespace-nowrap w-28 flex-shrink-0">{fmtDateTime(i.start)}</span>
      <span className="flex-1 min-w-0 break-words">{i.location ? `${i.location}: ` : ''}{i.what}<span className="block text-xs text-gray-500">{i.reason || t('reports.noReason')}</span></span>
      <span className="text-gray-400 whitespace-nowrap">{i.ongoing ? t('outages.ongoing') : span(t, i.seconds * 1000)}</span>
    </li>
  );
  const tile = (label, value, sub) => <div className="card p-4 min-w-0"><div className="text-xs text-gray-500">{label}</div><div className="text-2xl font-semibold mt-1 truncate">{value}</div><div className="text-xs text-gray-500 mt-1">{sub || '\u00a0'}</div></div>;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap sticky top-0 z-10 py-2 page-bar">
        <h1 className="text-xl font-semibold">{t('reports.monthly')}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {user?.role === 'superadmin' && <button className="btn btn-secondary" onClick={() => setLogo(true)}><Image size={15} /> {t('reports.logo')}</button>}
          <Select className="input py-1.5 text-sm w-32 flex-shrink-0 glass" value={lang} onChange={e => setLang(e.target.value)} title={t('reports.lang')}>{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</Select>
          {data && <Select className="input py-1.5 text-sm w-44 flex-shrink-0 glass" value={data.month} onChange={e => setMonth(e.target.value)} title={t('reports.month')}>{data.months.map(m => <option key={m} value={m}>{name(m)}</option>)}</Select>}
          <button className="btn btn-primary whitespace-nowrap" disabled={!data || busy} onClick={download}>{busy ? <Spinner size={14} /> : <FileDown size={16} />} {t('reports.download')}</button>
        </div>
      </div>
      <HelpBox topic="reports" />
      {error && <Alert type="error" message={error} />}
      {!data ? !error && <Spinner /> : <>
        {!data.full && <p className="text-xs text-yellow-400">{t('reports.partial')}</p>}
        {data.late && <p className="text-xs text-yellow-400">{t('reports.late', { date: fmtDate(data.start) })}</p>}
        {!data.hasLogo && user?.role === 'superadmin' && <p className="text-xs text-yellow-400">{t('reports.noLogoYet')}</p>}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {tile(t('reports.availability'), pct(data.availability), data.previous && was(pct(data.previous.availability)))}
          {tile(t('reports.incidents'), data.incidents.length, data.previous && was(data.previous.incidents))}
          {tile(t('reports.total'), data.incidents.length ? span(t, data.seconds * 1000) : '–', data.incidents.length ? t('reports.longest', { v: span(t, data.longest * 1000) }) : null)}
          {tile(t('reports.works'), data.works.length, data.works.length ? t('reports.worksTotal', { v: span(t, data.workSeconds * 1000) }) : null)}
        </div>
        <div className="grid gap-4 lg:grid-cols-2 items-start">
          <section className="card p-4 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-medium">{t('reports.advice')}</h2>
              <div className="flex gap-1">
                <button className="btn btn-ghost btn-sm" title={t('reports.resetHint')} onClick={() => setTips(withKeys(data.suggested))}><RotateCcw size={14} /> {t('reports.reset')}</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setTips(x => [...x, { title: '', text: '', k: ++key }])} disabled={tips.length >= 20}><Plus size={14} /> {t('reports.add')}</button>
              </div>
            </div>
            <p className="text-xs text-gray-500">{t(data.saved ? 'reports.adviceSaved' : 'reports.adviceHint')}</p>
            {tips.map(a => (
              <div key={a.k} className="flex gap-2 items-start">
                <div className="flex-1 min-w-0 space-y-1.5">
                  <input className="input py-1.5 text-sm" maxLength={200} value={a.title} placeholder={t('reports.titlePh')} aria-label={t('reports.titlePh')} onChange={e => edit(a.k, 'title', e.target.value)} />
                  <textarea className="input text-sm h-14 resize-none" maxLength={600} value={a.text} placeholder={t('reports.textPh')} aria-label={t('reports.textPh')} onChange={e => edit(a.k, 'text', e.target.value)} />
                </div>
                <button className="btn btn-ghost btn-sm p-1.5" title={t('common.delete')} onClick={() => setTips(x => x.filter(y => y.k !== a.k))}><Trash2 size={14} /></button>
              </div>
            ))}
            {!tips.length && <p className="text-sm text-gray-500">{t('reports.noAdvice')}</p>}
          </section>
          <section className="card p-4 space-y-3 min-w-0">
            <h2 className="font-medium">{t('reports.incidents')}</h2>
            <label className="flex items-start gap-2 text-sm text-gray-300 cursor-pointer">
              <input type="checkbox" className="accent-brand-500 w-4 h-4 mt-0.5" checked={list} onChange={e => setList(e.target.checked)} />
              <span>{t('reports.withList')}<span className="block text-xs text-gray-500 mt-0.5">{t('reports.withListHint')}</span></span>
            </label>
            {bare > 0 && <p className="text-xs text-yellow-400">{t('reports.bare', { n: bare })} <Link className="text-brand-400 hover:text-brand-300" to="/outages">{t('reports.toOutages')}</Link></p>}
            <ul className="divide-y divide-gray-800/60 text-sm max-h-[28rem] overflow-y-auto">
              {data.incidents.map(row)}
            </ul>
            {!data.incidents.length && <p className="text-sm text-gray-500">{t('reports.noIncidents')}</p>}
            {data.links.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-gray-400">{t('reports.links', { n: data.links.length })}</summary>
                <p className="text-xs text-gray-500 mt-2">{t('reports.linksHint')}</p>
                <ul className="divide-y divide-gray-800/60 max-h-72 overflow-y-auto mt-1">{data.links.map(row)}</ul>
              </details>
            )}
          </section>
        </div>
      </>}
      {logo && <LogoModal onClose={() => setLogo(false)} onSaved={has => setData(d => d && ({ ...d, hasLogo: has }))} />}
    </div>
  );
}
