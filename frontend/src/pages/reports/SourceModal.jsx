// src/pages/reports/SourceModal.jsx -- TV_REPORT_V1, ZM_REPORT_V1 (31.12.2026)
// Podesavanje spoljnog izvora za izvestaj: source = teamviewer | zammad. Veza (token, a kod Zammad-a i adresa) je jedna za aplikaciju, a izbor je za svakog tenanta.
// Samo superadmin. Prevodi: reports.src (zajednicki) i reports.tv / reports.zm.
import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, Modal, ModalFooter, Spinner } from '../../components/ui';
import { fmtDate, fmtDateTime } from '../../utils/dates';

export default function SourceModal({ source, tenant, onClose, onSaved }) {
  const { t } = useTranslation();
  const zm = source === 'zammad', own = k => t(`reports.${zm ? 'zm' : 'tv'}.${k}`);
  const base = `/reports/${source}`, mine = `/tenants/${tenant.id}/reports/${source}/choices`;
  const [st, setSt] = useState(null);                // stanje veze sa izvorom
  const [opt, setOpt] = useState(null);              // ponudjeni korisnici i grupe
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [token, setToken] = useState('');
  const [url, setUrl] = useState(null);              // null = jos nije menjana, pa vazi sacuvana
  const [change, setChange] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const touched = useRef(false);                     // dok korisnik nista nije dirao, izbor prati predlog sa servera
  const alive = useRef(true);
  const fail = (e, k) => { const d = e.response?.data?.detail; setError(typeof d === 'string' ? d : t(k)); };

  const loadOptions = async () => {
    const { data } = await api.get(mine);
    if (!alive.current) return;
    setOpt(data);
    if (!touched.current) { setUsers(data.chosen.users || []); setGroups(data.chosen.groups); }
  };
  useEffect(() => {
    alive.current = true;
    Promise.all([api.get(base).then(r => alive.current && setSt(r.data)), loadOptions()]).catch(e => alive.current && fail(e, 'reports.loadError'));
    return () => { alive.current = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // dok preuzimanje traje, prati ga i na kraju osvezi spisak
  useEffect(() => {
    if (!st?.reading) return undefined;
    const id = setTimeout(async () => {
      try {
        const { data } = await api.get(base);
        if (!alive.current) return;
        if (!data.reading) await loadOptions();
        if (alive.current) setSt(data);
      } catch (e) { if (alive.current) { setSt(s => ({ ...s, reading: false })); fail(e, 'reports.loadError'); } }
    }, 1500);
    return () => clearTimeout(id);
  }, [st]);   // eslint-disable-line react-hooks/exhaustive-deps

  const call = async fn => {
    setBusy(true); setError('');
    try { return await fn(); } catch (e) { fail(e, 'reports.src.error'); return null; } finally { if (alive.current) setBusy(false); }
  };
  const connect = async v => { const r = await call(() => api.put(base, { token: v, ...(zm ? { url: address } : {}) })); if (r) { setSt(r.data); setToken(''); setUrl(null); setChange(false); } };
  const refresh = async () => { const r = await call(() => api.post(`${base}/read`)); if (r) setSt(r.data); };
  const address = (url ?? st?.url ?? '').trim();
  const save = async e => {
    e.preventDefault();
    if (askToken) { if (token.trim() && (!zm || address)) connect(token.trim()); return; }
    if (await call(() => api.put(mine, { users, groups }))) onSaved();
  };
  const flip = (set, k) => { touched.current = true; set(x => (x.includes(k) ? x.filter(y => y !== k) : [...x, k])); };
  const askToken = !!st && (!st.hasToken || change);
  const pick = (title, items, chosen, set, id, extra, empty) => (
    <div className="min-w-0">
      <h3 className="text-sm font-medium text-gray-200 mb-1">{title}</h3>
      {items.length ? (
        <div className="max-h-72 overflow-y-auto divide-y divide-gray-800/60">
          {items.map(x => (
            <label key={x[id]} className="flex items-start gap-2 py-1.5 text-sm text-gray-300 cursor-pointer">
              <input type="checkbox" className="accent-brand-500 w-4 h-4 mt-0.5 flex-shrink-0" checked={chosen.includes(x[id])} onChange={() => flip(set, x[id])} />
              <span className="flex-1 min-w-0 break-words">{x.name || x[id]} {extra?.(x)}</span>
              <span className="text-xs text-gray-500 mt-0.5">{x.n}</span>
            </label>
          ))}
        </div>
      ) : <p className="text-sm text-gray-500">{empty}</p>}
    </div>
  );

  return (
    <Modal open onClose={onClose} title={`${zm ? 'Zammad' : 'TeamViewer'}: ${tenant.name}`} size={askToken || zm ? 'lg' : 'wide'}>
      <form id="report-tv" onSubmit={save} className="space-y-4 text-sm" autoComplete="off">
        {error && <Alert type="error" message={error} />}
        {!st || !opt ? !error && <Spinner /> : askToken ? (
          <div>
            {zm && <div className="mb-4"><label className="label">{t('reports.zm.url')}</label><input className="input" autoFocus maxLength={300} value={url ?? st.url ?? ''} onChange={e => setUrl(e.target.value)} placeholder="https://zammad.firma.rs" aria-label={t('reports.zm.url')} /></div>}
            <label className="label">{own('token')}</label>
            <input className="input" type="password" autoFocus={!zm} autoComplete="new-password" maxLength={500} value={token} onChange={e => setToken(e.target.value)} aria-label={own('token')} />
            <p className="text-xs text-gray-500 mt-1">{own('tokenHint')}</p>
          </div>
        ) : <>
          {st.error && <Alert type="warning" message={st.error} />}
          <div className="flex items-center gap-3 flex-wrap text-xs text-gray-500">
            {st.reading ? <span className="flex items-center gap-2"><Spinner size={13} /> {t('reports.src.reading')}</span>
              : <span>{st.readAt ? t('reports.src.readAt', { at: fmtDateTime(st.readAt) }) : t('reports.src.never')}{st.since && ` ${t('reports.src.since', { d: fmtDate(st.since) })}`}</span>}
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || st.reading} onClick={refresh}><RefreshCw size={13} /> {t('reports.src.refresh')}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setError(''); setChange(true); }}>{t('reports.src.change')}</button>
          </div>
          <p className="text-gray-400">{!opt.saved && `${t('reports.src.suggested')} `}{own('pick')}</p>
          <div className={zm ? '' : 'grid gap-5 md:grid-cols-2'}>
            {!zm && pick(t('reports.tv.users'), opt.users, users, setUsers, 'id', null, t('reports.src.none'))}
            {pick(own('groups'), opt.groups, groups, setGroups, 'key', g => <>{g.managed && <Badge color="blue">managed</Badge>}{g.also.length > 0 && <span className="block text-xs text-yellow-400">{t('reports.src.also', { names: g.also.join(', ') })}</span>}</>, t('reports.src.none'))}
          </div>
        </>}
        <ModalFooter>
          {askToken && st?.hasToken && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => connect(null)}>{t('reports.src.disconnect')}</button>}
          <button type="button" className="btn btn-secondary" onClick={change ? () => { setChange(false); setToken(''); setUrl(null); setError(''); } : onClose}>{t('common.cancel')}</button>
          <button form="report-tv" className="btn btn-primary" disabled={busy || !st || !opt || (askToken ? !token.trim() || (zm && !address) : st.reading)}>{busy ? <Spinner size={14} /> : t(askToken ? 'reports.src.connect' : 'common.save')}</button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
