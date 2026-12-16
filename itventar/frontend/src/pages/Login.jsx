import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import useAuthStore from '../store/authStore';
import { LANGUAGES } from '../i18n';
import { Alert, Spinner } from '../components/ui';

export default function Login() {
  const { t, i18n } = useTranslation();
  const { login } = useAuthStore();
  const [f, setF] = useState({ u: '', p: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(f.u, f.p); } catch (err) { setError(err.response?.data?.detail || t('common.error')); setBusy(false); }
  };
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950 p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <img src="/favicon.svg" alt="" className="w-12 h-12 mb-3" />
          <h1 className="text-xl font-semibold text-gray-100">ITventar</h1>
          <p className="text-sm text-gray-500 mt-1">{t('login.subtitle')}</p>
        </div>
        <form onSubmit={submit} className="card space-y-4">
          {error && <Alert type="error" message={error} onClose={() => setError('')} />}
          <div><label className="label">{t('login.username')}</label>
            <input className="input" autoFocus autoComplete="username" value={f.u} onChange={e => setF({ ...f, u: e.target.value })} /></div>
          <div><label className="label">{t('login.password')}</label>
            <div className="relative">
              <input className="input pr-10" type={show ? 'text' : 'password'} autoComplete="current-password" value={f.p} onChange={e => setF({ ...f, p: e.target.value })} />
              <button type="button" tabIndex={-1} className="absolute right-3 top-2.5 text-gray-500 hover:text-gray-300" onClick={() => setShow(v => !v)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div></div>
          <button className="btn-primary w-full justify-center py-2.5" disabled={busy || !f.u || !f.p}>{busy ? <Spinner size={16} /> : t('login.submit')}</button>
        </form>
        <div className="flex justify-center gap-1 mt-6">
          {LANGUAGES.map(l => <button key={l.code} type="button" title={l.label} onClick={() => i18n.changeLanguage(l.code)}
            className={clsx('px-2 py-0.5 rounded text-xs font-medium uppercase', i18n.language === l.code ? 'bg-gray-800 text-gray-200' : 'text-gray-600 hover:text-gray-300')}>{l.code}</button>)}
        </div>
        <p className="text-center text-xs text-gray-700 mt-3">ITventar v{__APP_VERSION__}</p>
      </div>
    </div>
  );
}
