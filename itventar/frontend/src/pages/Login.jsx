import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { LANGUAGES } from '../i18n';
import api from '../services/api';
import { takeWhy } from '../services/session';
import { CodeInput, QrStep, RecoveryCodes, errText } from '../components/Mfa';
import { Alert, Spinner, SlideGroup } from '../components/ui';

export default function Login() {
  const { t, i18n } = useTranslation();
  const { signIn } = useAuthStore();
  const [f, setF] = useState({ u: '', p: '' });
  const [remember, setRemember] = useState(false);   // SESSION_LIMIT_V1
  const [why] = useState(takeWhy);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // korak: null = lozinka, { kind: 'code' | 'setup', challenge, qr } = drugi korak, { kind: 'codes', data } = rezervni kodovi pre ulaska
  const [step, setStep] = useState(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const back = (msg = '') => { setStep(null); setCode(''); setRecovery(false); setF(p => ({ ...p, p: '' })); setError(msg); };
  const submit = async (e) => {
    e.preventDefault();
    if (step?.kind === 'codes') { signIn(step.data); return; }
    setBusy(true); setError('');
    try {
      if (!step) {
        const { data } = await api.post('/auth/login', { username: f.u, password: f.p, remember });
        if (!data.mfa) { signIn(data); return; }
        const qr = data.mfa === 'setup' ? (await api.post('/auth/login/setup', { challenge: data.challenge })).data : null;
        setStep({ kind: data.mfa, challenge: data.challenge, qr }); setCode('');
      } else {
        const { data } = await api.post(`/auth/login/${step.kind === 'setup' ? 'enable' : 'code'}`, { challenge: step.challenge, code, remember });
        if (!data.recoveryCodes) { signIn(data); return; }
        setStep({ kind: 'codes', data });
      }
    } catch (err) {
      setCode('');
      if (step && err.response?.status === 401) back(errText(err, t)); else setError(errText(err, t));
    }
    setBusy(false);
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
          {why && !error && !step && <Alert type="info" message={t(`login.why_${why}`)} />}
          {error && <Alert type="error" message={error} onClose={() => setError('')} />}
          {!step && <>
          <div><label className="label">{t('login.username')}</label>
            <input className="input" autoFocus autoComplete="username" value={f.u} onChange={e => setF({ ...f, u: e.target.value })} /></div>
          <div><label className="label">{t('login.password')}</label>
            <div className="relative">
              <input className="input pr-10" type={show ? 'text' : 'password'} autoComplete="current-password" value={f.p} onChange={e => setF({ ...f, p: e.target.value })} />
              <button type="button" tabIndex={-1} className="absolute right-3 top-2.5 text-gray-500 hover:text-gray-300" onClick={() => setShow(v => !v)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div></div>
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={remember} onChange={e => setRemember(e.target.checked)} />
              <span className="text-sm text-gray-300">{t('login.remember')}<span className="block text-xs text-gray-500">{t('login.rememberHint')}</span></span>
            </label>
          </>}
          {step?.kind === 'setup' && <><p className="text-sm text-gray-400">{t('mfa.mustSetup')}</p><QrStep data={step.qr} code={code} setCode={setCode} /></>}
          {step?.kind === 'code' && (
            <div className="space-y-3">
              <p className="text-sm text-gray-400">{t(recovery ? 'mfa.enterRecovery' : 'mfa.enterCode')}</p>
              <CodeInput key={recovery} recovery={recovery} value={code} onChange={setCode} autoFocus />
              <button type="button" className="text-xs text-brand-400 hover:text-brand-300" onClick={() => { setRecovery(r => !r); setCode(''); }}>{t(recovery ? 'mfa.useCode' : 'mfa.useRecovery')}</button>
            </div>
          )}
          {step?.kind === 'codes' && <RecoveryCodes codes={step.data.recoveryCodes} />}
          <button className="btn-primary w-full justify-center py-2.5" disabled={busy || (!step ? !f.u || !f.p : step.kind !== 'codes' && !code)}>{busy ? <Spinner size={16} /> : t(step?.kind === 'codes' ? 'mfa.storedEnter' : 'login.submit')}</button>
          {step && step.kind !== 'codes' && <button type="button" className="w-full text-center text-xs text-gray-500 hover:text-gray-300" onClick={() => back()}>{t('mfa.back')}</button>}
        </form>
        <SlideGroup className="justify-center gap-1 mt-6" value={i18n.language} onChange={c => i18n.changeLanguage(c)}
          items={LANGUAGES.map(l => [l.code, l.code])} titles={Object.fromEntries(LANGUAGES.map(l => [l.code, l.label]))}
          item="px-2 py-0.5 rounded text-xs font-medium uppercase" on="text-gray-200" off="text-gray-600 hover:text-gray-300" marker="rounded bg-gray-800" />
        <p className="text-center text-xs text-gray-700 mt-3">ITventar v{__APP_VERSION__}</p>
      </div>
    </div>
  );
}
