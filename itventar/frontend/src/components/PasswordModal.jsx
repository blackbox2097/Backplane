import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import useAuthStore from '../store/authStore';
import { Alert, Modal, Spinner } from './ui';

export default function PasswordModal({ onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ cur: '', a: '', b: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const save = async () => {
    if (f.a !== f.b) { setError(t('password.mismatch')); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword: f.cur, newPassword: f.a });
      useAuthStore.setState({ refreshToken: data.refreshToken });
      setDone(true);
    } catch (e) { setError(e.response?.data?.detail || t('common.error')); }
    setBusy(false);
  };
  const field = (k, label, auto) => (
    <div><label className="label">{t(label)}</label>
      <input className="input" type="password" autoComplete={auto} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></div>
  );
  return (
    <Modal open onClose={onClose} title={t('password.title')} footer={done
      ? <button className="btn-primary" onClick={onClose}>{t('common.close')}</button>
      : <><button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={busy || !f.cur || !f.a}>{busy ? <Spinner size={14} /> : t('common.save')}</button></>}>
      {done ? <Alert type="success" message={t('password.changed')} /> : (
        <div className="space-y-3">
          {error && <Alert type="error" message={error} />}
          {field('cur', 'password.current', 'current-password')}
          {field('a', 'password.new', 'new-password')}
          {field('b', 'password.confirm', 'new-password')}
        </div>
      )}
    </Modal>
  );
}
