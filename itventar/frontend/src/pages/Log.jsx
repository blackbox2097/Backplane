import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle, Search, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { dateLocale } from '../i18n';
import { Alert, Spinner } from '../components/ui';

const val = (t, f, v) => (v == null || v === '' ? '—' : ['status', 'kind', 'holderKind', 'renewal'].includes(f) ? t(`inventory.${f}.${v}`) : String(v));

function text(t, l) {
  const d = l.details || {};
  if (l.action === 'inventory.import') return t('log.import', d);
  const ch = (d.changes || []).map(c => `${t(`inventory.f.${c.field}`)}: ${val(t, c.field, c.old)} → ${val(t, c.field, c.new)}`).join(', ');
  return [d.from && d.from !== d.name ? `${d.from} → ${d.name}` : d.name, ch || d.holder, l.error].filter(Boolean).join(' — ');
}

export default function Log() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const seq = useRef(0);
  const load = useCallback(async (before) => {
    const n = ++seq.current;
    try {
      const { data } = await api.get('/admin/log', { params: { q, before } });
      if (n !== seq.current) return;   // stigao je noviji upit
      setRows(p => (before ? [...p, ...data] : data)); setMore(data.length === 100); setError('');
    } catch (e) { setError(e.response?.data?.detail || t('common.error')); }
  }, [q, t]);
  useEffect(() => { const x = setTimeout(load, 300); return () => clearTimeout(x); }, [load]);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between py-2">
        <div><h1 className="text-lg font-semibold text-gray-100">{t('nav.log')}</h1><p className="text-sm text-gray-500">{t('log.subtitle')}</p></div>
        <div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input className="input pl-8 py-1.5 text-sm w-64" placeholder={t('common.search')} value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>
      {error && <Alert type="error" message={error} />}
      {!rows ? <Spinner size={24} className="text-brand-500" /> : rows.length === 0 ? <p className="text-sm text-gray-600">{t('log.empty')}</p> : (
        <div className="card p-0 divide-y divide-gray-800/60">
          {rows.map(l => (
            <div key={l.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              {l.success ? <CheckCircle size={14} className="text-green-500 mt-1 flex-shrink-0" /> : <XCircle size={14} className="text-red-500 mt-1 flex-shrink-0" />}
              <div className="flex-1 min-w-0">
                <div className="text-gray-200">{t(`logs.action.${l.action}`)}{l.firm && <span className="text-gray-500"> · {l.firm}</span>}</div>
                <div className="text-xs text-gray-500 break-words">{text(t, l)}</div>
              </div>
              <div className="text-xs text-gray-600 text-right whitespace-nowrap">
                <div>{new Date(l.at).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })}</div>
                <div>{[l.username, l.ip].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {more && <button className="btn-secondary mx-auto" onClick={() => load(rows[rows.length - 1].id)}>{t('log.more')}</button>}
    </div>
  );
}
