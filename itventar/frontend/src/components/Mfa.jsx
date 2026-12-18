// LOGIN_MFA_V1: podesavanje drugog koraka, rezervni kodovi (prijava i meni naloga) i prozor „Prijava u dva koraka“
import React, { useEffect, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import useAuthStore from '../store/authStore';
import { Alert, Badge, Modal, ModalFooter, Spinner } from './ui';

export const errText = (e, t) => e.response?.data?.detail || t('common.error');

export function CodeInput({ value, onChange, recovery, ...rest }) {
  return <input className="input text-center tracking-widest text-lg" autoComplete="one-time-code" inputMode={recovery ? 'text' : 'numeric'} maxLength={recovery ? 14 : 7}
    placeholder={recovery ? 'xxxxx-xxxxx' : '000000'} value={value} onChange={e => onChange(e.target.value)} {...rest} />;
}

// data = { secret, qr } sa servera
export function QrStep({ data, code, setCode }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 text-sm text-gray-300">
      <p>1. {t('mfa.scan')}</p>
      <div className="flex justify-center"><img src={data.qr} alt="QR" className="w-48 h-48 rounded-lg" /></div>
      <p className="text-xs text-gray-500">{t('mfa.manual')}<br /><code className="text-gray-300 select-all break-all">{data.secret}</code></p>
      <p>2. {t('mfa.first')}</p>
      <CodeInput value={code} onChange={setCode} autoFocus />
    </div>
  );
}

export function RecoveryCodes({ codes }) {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const copy = async (e) => {
    const box = e.currentTarget.closest('[data-codes]').querySelector('pre');
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch {      // bez https nema clipboard API-ja
      window.getSelection().selectAllChildren(box); setCopied(document.execCommand('copy'));
    }
  };
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`ITventar ${window.location.host}${user ? ` · ${user.username}` : ''}\n\n${text}\n`], { type: 'text/plain' }));
    a.download = 'itventar-rezervni-kodovi.txt'; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-3" data-codes>
      <Alert type="warning" message={t('mfa.codesHint')} />
      <pre className="bg-gray-950 border border-gray-800 rounded-lg p-3 text-sm text-gray-200 text-center" style={{ columns: 2 }}>{text}</pre>
      <div className="flex gap-2 justify-center">
        <button type="button" className="btn-secondary" onClick={copy}><Copy size={14} /> {t(copied ? 'mfa.copied' : 'mfa.copy')}</button>
        <button type="button" className="btn-secondary" onClick={save}><Download size={14} /> {t('mfa.save')}</button>
      </div>
    </div>
  );
}

export default function MfaModal({ onClose }) {
  const { t } = useTranslation();
  const [s, setS] = useState(null);             // { enabled, required, codesLeft }
  const [act, setAct] = useState(null);         // 'setup' | 'codes' | 'disable': trazi lozinku (i kod)
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [qr, setQr] = useState(null);
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api.get('/account/mfa').then(r => setS(r.data), e => setError(errText(e, t)));
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const reset = () => { setAct(null); setQr(null); setCodes(null); setPw(''); setCode(''); setError(''); };
  const call = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(errText(e, t)); } setBusy(false); };
  const confirm = () => call(async () => {
    const { data } = await api.post(`/account/mfa/${act}`, { password: pw, code });
    setCode(''); setPw('');
    if (act === 'setup') setQr(data); else if (act === 'codes') { setCodes(data.recoveryCodes); load(); } else { reset(); await load(); }
  });
  const enable = () => call(async () => {
    const { data } = await api.post('/account/mfa/enable', { code });
    useAuthStore.setState({ refreshToken: data.refreshToken });
    setQr(null); setCodes(data.recoveryCodes); await load();
  });
  const go = (x) => { reset(); setAct(x); };
  const ready = qr ? code : pw && (!s?.enabled || code);
  const enter = (e) => { if (e.key === 'Enter' && ready && !busy) { if (qr) enable(); else confirm(); } };
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={t('mfa.title')}>
      <div className="space-y-4" onKeyDown={enter}>
        {error && <Alert type="error" message={error} />}
        {!s ? !error && <Spinner size={22} className="text-brand-500" /> : codes ? (
          <><RecoveryCodes codes={codes} /><ModalFooter><button className="btn-primary" onClick={onClose}>{t('mfa.stored')}</button></ModalFooter></>
        ) : qr ? (
          <><QrStep data={qr} code={code} setCode={setCode} />
            <ModalFooter><button className="btn-secondary" onClick={reset}>{t('common.cancel')}</button>
              <button className="btn-primary" disabled={busy || !ready} onClick={enable}>{busy ? <Spinner size={14} /> : t('mfa.turnOn')}</button></ModalFooter></>
        ) : act ? (
          <>
            <p className="text-sm text-gray-400">{t(`mfa.ask.${act}`)}</p>
            <div><label className="label">{t('password.current')}</label><input className="input" type="password" autoFocus autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></div>
            {s.enabled && <div><label className="label">{t('mfa.codeOrRecovery')}</label><CodeInput recovery value={code} onChange={setCode} /></div>}
            <ModalFooter><button className="btn-secondary" onClick={reset}>{t('common.cancel')}</button>
              <button className={act === 'disable' ? 'btn-danger' : 'btn-primary'} disabled={busy || !ready} onClick={confirm}>{busy ? <Spinner size={14} /> : t(act === 'disable' ? 'mfa.turnOff' : 'mfa.next')}</button></ModalFooter>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2"><Badge color={s.enabled ? 'green' : 'gray'}>{t(s.enabled ? 'mfa.on' : 'mfa.off')}</Badge>{s.required && <span className="text-xs text-gray-500">{t('mfa.required')}</span>}</div>
            <p className="text-sm text-gray-400">{t('mfa.about')}</p>
            {s.enabled && <p className={s.codesLeft < 3 ? 'text-sm text-yellow-400' : 'text-sm text-gray-400'}>{t('mfa.codesLeft', { n: s.codesLeft })}</p>}
            <ModalFooter>
              {s.enabled && !s.required && <button className="btn-danger mr-auto" onClick={() => go('disable')}>{t('mfa.turnOff')}</button>}
              {s.enabled && <button className="btn-secondary" onClick={() => go('codes')}>{t('mfa.newCodes')}</button>}
              <button className={s.enabled ? 'btn-secondary' : 'btn-primary'} onClick={() => go('setup')}>{t(s.enabled ? 'mfa.newPhone' : 'mfa.turnOn')}</button>
            </ModalFooter>
          </>
        )}
      </div>
    </Modal>
  );
}
