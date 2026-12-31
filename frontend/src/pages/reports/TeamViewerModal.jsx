// src/pages/reports/TeamViewerModal.jsx -- TV_REPORT_V1 (31.12.2026)
// Token je jedan za aplikaciju, a korisnici i grupe se biraju za svakog tenanta. Samo superadmin.
import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, Modal, ModalFooter, Spinner } from '../../components/ui';
import { fmtDate, fmtDateTime } from '../../utils/dates';

export default function TeamViewerModal({ tenant, onClose, onSaved }) {
  const { t } = useTranslation();
  const [st, setSt] = useState(null);                // stanje veze sa TeamViewer-om
  const [opt, setOpt] = useState(null);              // ponudjeni korisnici i grupe
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [token, setToken] = useState('');
  const [change, setChange] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const touched = useRef(false);                     // dok korisnik nista nije dirao, izbor prati predlog sa servera
  const alive = useRef(true);
  const fail = (e, k) => { const d = e.response?.data?.detail; setError(typeof d === 'string' ? d : t(k)); };

  const loadOptions = async () => {
    const { data } = await api.get(`/tenants/${tenant.id}/reports/teamviewer`);
    if (!alive.current) return;
    setOpt(data);
    if (!touched.current) { setUsers(data.chosen.users); setGroups(data.chosen.groups); }
  };
  useEffect(() => {
    alive.current = true;
    Promise.all([api.get('/reports/teamviewer').then(r => alive.current && setSt(r.data)), loadOptions()]).catch(e => alive.current && fail(e, 'reports.loadError'));
    return () => { alive.current = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // dok preuzimanje traje, prati ga i na kraju osvezi spisak
  useEffect(() => {
    if (!st?.reading) return undefined;
    const id = setTimeout(async () => {
      try {
        const { data } = await api.get('/reports/teamviewer');
        if (!alive.current) return;
        if (!data.reading) await loadOptions();
        if (alive.current) setSt(data);
      } catch (e) { if (alive.current) { setSt(s => ({ ...s, reading: false })); fail(e, 'reports.loadError'); } }
    }, 1500);
    return () => clearTimeout(id);
  }, [st]);   // eslint-disable-line react-hooks/exhaustive-deps

  const call = async fn => {
    setBusy(true); setError('');
    try { return await fn(); } catch (e) { fail(e, 'reports.tv.error'); return null; } finally { if (alive.current) setBusy(false); }
  };
  const connect = async v => { const r = await call(() => api.put('/reports/teamviewer', { token: v })); if (r) { setSt(r.data); setToken(''); setChange(false); } };
  const refresh = async () => { const r = await call(() => api.post('/reports/teamviewer/read')); if (r) setSt(r.data); };
  const save = async e => {
    e.preventDefault();
    if (askToken) { if (token.trim()) connect(token.trim()); return; }
    if (await call(() => api.put(`/tenants/${tenant.id}/reports/teamviewer`, { users, groups }))) onSaved();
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
    <Modal open onClose={onClose} title={t('reports.tv.modal', { name: tenant.name })} size={askToken ? 'lg' : 'wide'}>
      <form id="report-tv" onSubmit={save} className="space-y-4 text-sm" autoComplete="off">
        {error && <Alert type="error" message={error} />}
        {!st || !opt ? !error && <Spinner /> : askToken ? (
          <div>
            <label className="label">{t('reports.tv.token')}</label>
            <input className="input" type="password" autoFocus autoComplete="new-password" maxLength={500} value={token} onChange={e => setToken(e.target.value)} aria-label={t('reports.tv.token')} />
            <p className="text-xs text-gray-500 mt-1">{t('reports.tv.tokenHint')}</p>
          </div>
        ) : <>
          {st.error && <Alert type="warning" message={st.error} />}
          <div className="flex items-center gap-3 flex-wrap text-xs text-gray-500">
            {st.reading ? <span className="flex items-center gap-2"><Spinner size={13} /> {t('reports.tv.reading')}</span>
              : <span>{st.readAt ? t('reports.tv.readAt', { at: fmtDateTime(st.readAt) }) : t('reports.tv.never')}{st.since && ` ${t('reports.tv.since', { d: fmtDate(st.since) })}`}</span>}
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || st.reading} onClick={refresh}><RefreshCw size={13} /> {t('reports.tv.refresh')}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setError(''); setChange(true); }}>{t('reports.tv.change')}</button>
          </div>
          <p className="text-gray-400">{t(opt.saved ? 'reports.tv.pick' : 'reports.tv.pickNew')}</p>
          <div className="grid gap-5 md:grid-cols-2">
            {pick(t('reports.tv.users'), opt.users, users, setUsers, 'id', null, t('reports.tv.none'))}
            {pick(t('reports.tv.groups'), opt.groups, groups, setGroups, 'key', g => <>{g.managed && <Badge color="blue">managed</Badge>}{g.also.length > 0 && <span className="block text-xs text-yellow-400">{t('reports.tv.also', { names: g.also.join(', ') })}</span>}</>, t('reports.tv.none'))}
          </div>
        </>}
        <ModalFooter>
          {askToken && st?.hasToken && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => connect(null)}>{t('reports.tv.disconnect')}</button>}
          <button type="button" className="btn btn-secondary" onClick={change ? () => { setChange(false); setToken(''); setError(''); } : onClose}>{t('common.cancel')}</button>
          <button form="report-tv" className="btn btn-primary" disabled={busy || !st || !opt || (askToken ? !token.trim() : st.reading)}>{busy ? <Spinner size={14} /> : t(askToken ? 'reports.tv.connect' : 'common.save')}</button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
