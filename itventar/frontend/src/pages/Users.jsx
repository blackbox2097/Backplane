import React, { useEffect, useState } from 'react';
import { Pencil, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import useAuthStore from '../store/authStore';
import useAdminList from '../utils/useAdminList';
import { LANGUAGES, dateLocale } from '../i18n';
import { Alert, Badge, ConfirmDialog, Modal, Select, Spinner, Switch, Table } from '../components/ui';

function UserForm({ user, firms, self, onDone, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ username: user.username || '', fullName: user.fullName || '', role: user.role || 'user', language: user.language || 'sr', active: user.active ?? true, password: '' });
  // { firmId: 'view' | 'edit' }; nova firma i nov korisnik: ako postoji samo jedna firma, odmah je izabrana
  const [acc, setAcc] = useState(() => (user.id ? Object.fromEntries(user.firms.map(x => [x.tenantId, x.canEdit ? 'edit' : 'view'])) : firms.length === 1 ? { [firms[0].id]: 'edit' } : {}));
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const save = async () => {
    setError('');
    const body = { ...f, password: f.password || null, firms: Object.entries(acc).filter(([, v]) => v).map(([tenantId, v]) => ({ tenantId, canEdit: v === 'edit' })) };
    try { if (user.id) await api.put(`/admin/users/${user.id}`, body); else await api.post('/admin/users', body); onDone(); }
    catch (e) { setError(e.response?.data?.detail || t('common.error')); }
  };
  return (
    <Modal open onClose={onClose} title={t(user.id ? 'users.edit' : 'users.add')} footer={<>
      <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button className="btn-primary" onClick={save} disabled={!f.username.trim() || (!user.id && !f.password)}>{t('common.save')}</button></>}>
      <div className="space-y-3">
        {error && <Alert type="error" message={error} />}
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">{t('login.username')}</label><input autoFocus className="input" autoComplete="off" maxLength={50} value={f.username} onChange={e => set('username', e.target.value)} /></div>
          <div><label className="label">{t('users.fullName')}</label><input className="input" autoComplete="off" maxLength={200} value={f.fullName} onChange={e => set('fullName', e.target.value)} /></div>
          <div><label className="label">{t('users.role')}</label>
            <Select className="input" value={f.role} disabled={self} onChange={e => set('role', e.target.value)}>
              <option value="user">{t('role.user')}</option><option value="admin">{t('role.admin')}</option>
            </Select></div>
          <div><label className="label">{t('nav.language')}</label>
            <Select className="input" value={f.language} onChange={e => set('language', e.target.value)}>{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></div>
        </div>
        <div><label className="label">{t(user.id ? 'users.newPassword' : 'login.password')}</label>
          <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={e => set('password', e.target.value)} />
          <p className="text-xs text-gray-500 mt-1">{t(user.id ? 'users.passwordKeep' : 'users.passwordMin')}</p></div>
        {f.role === 'admin' ? <p className="text-xs text-gray-500">{t('users.adminHint')}</p> : (
          <div><label className="label">{t('users.access')}</label>
            <div className="border border-gray-800 rounded-lg divide-y divide-gray-800/60 max-h-56 overflow-y-auto">
              {firms.length === 0 && <p className="p-3 text-sm text-gray-600">{t('firms.noneAdmin')}</p>}
              {firms.map(x => (
                <div key={x.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="flex-1 text-gray-200">{x.name}</span>
                  <Select className="input py-1 text-sm w-40" value={acc[x.id] || ''} onChange={e => setAcc({ ...acc, [x.id]: e.target.value })}>
                    <option value="">{t('users.none')}</option><option value="view">{t('users.view')}</option><option value="edit">{t('users.change')}</option>
                  </Select>
                </div>
              ))}
            </div></div>
        )}
        {user.id && !self && <Switch checked={f.active} onChange={v => set('active', v)} label={t('users.active')} />}
      </div>
    </Modal>
  );
}

export default function Users() {
  const { t } = useTranslation();
  const me = useAuthStore(s => s.user);
  const { rows, error, setError, run } = useAdminList('/admin/users');
  const { rows: firms } = useAdminList('/admin/firms');
  const [form, setForm] = useState(null);
  const [del, setDel] = useState(null);
  const [noMfa, setNoMfa] = useState(null);      // korisnik kome se ponistava drugi korak
  const [mfaAll, setMfaAll] = useState(null);    // drugi korak obavezan za sve
  const [askAll, setAskAll] = useState(false);
  useEffect(() => { api.get('/admin/policy').then(r => setMfaAll(r.data.mfaAll), () => {}); }, []);
  const saveAll = (v) => run(async () => { await api.put('/admin/policy', { mfaAll: v }); setMfaAll(v); });
  if (!rows || !firms) return error ? <Alert type="error" message={error} /> : <Spinner size={24} className="text-brand-500" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 py-2">
        <div><h1 className="text-lg font-semibold text-gray-100">{t('nav.users')}</h1><p className="text-sm text-gray-500">{t('users.subtitle')}</p></div>
        <div className="flex flex-wrap items-center gap-4">
        {mfaAll !== null && <Switch checked={mfaAll} onChange={v => (v ? setAskAll(true) : saveAll(false))} label={t('users.mfaAll')} />}
        <button className="btn-primary" onClick={() => setForm({})}><Plus size={15} /> {t('users.add')}</button>
        </div>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      <div className="card p-0 overflow-hidden">
        <Table resizeKey="itv-users" rows={rows} columns={[
          { key: 'username', label: t('login.username'), render: u => <div><div className="text-gray-200">{u.username}</div>{u.fullName && <div className="text-xs text-gray-500">{u.fullName}</div>}</div> },
          { key: 'role', label: t('users.role'), render: u => <span className="inline-flex gap-1.5"><Badge color={u.role === 'admin' ? 'purple' : 'blue'}>{t(`role.${u.role}`)}</Badge>{!u.active && <Badge color="gray">{t('users.off')}</Badge>}</span> },
          { key: 'mfa', label: t('users.mfa'), render: u => <Badge color={u.mfa ? 'green' : u.role === 'admin' || mfaAll ? 'yellow' : 'gray'}>{t(u.mfa ? 'users.mfaOn' : u.role === 'admin' || mfaAll ? 'users.mfaPending' : 'users.mfaOff')}</Badge> },
          { key: 'firms', label: t('nav.firms'), sortable: false, render: u => (u.role === 'admin' ? t('users.allFirms') : u.firms.length
            ? <div>{u.firms.map(x => <div key={x.tenantId}>{x.name} <span className="text-xs text-gray-500">({t(x.canEdit ? 'users.change' : 'users.view').toLowerCase()})</span></div>)}</div>
            : <span className="text-gray-600">—</span>) },
          { key: 'lastLoginAt', label: t('users.lastLogin'), render: u => (u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : <span className="text-gray-600">—</span>) },
          { key: 'actions', label: '', sortable: false, render: u => (
            <div className="flex justify-end">
              <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setForm(u)}><Pencil size={14} /></button>
              {u.mfa && u.id !== me.id && <button className="btn-ghost py-1 px-2" title={t('users.mfaReset')} onClick={() => setNoMfa(u)}><ShieldOff size={14} /></button>}
              {u.id !== me.id && <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDel(u)}><Trash2 size={14} /></button>}
            </div>) },
        ]} />
      </div>
      {form && <UserForm user={form} firms={firms} self={form.id === me.id} onClose={() => setForm(null)} onDone={() => { setForm(null); run(() => useAuthStore.getState().reload()); }} />}
      <ConfirmDialog open={!!noMfa} danger title={t('users.mfaReset')} message={t('users.mfaResetQ', { name: noMfa?.username })} onCancel={() => setNoMfa(null)}
        onConfirm={() => { const id = noMfa.id; setNoMfa(null); run(() => api.post(`/admin/users/${id}/mfa-reset`)); }} />
      <ConfirmDialog open={askAll} title={t('users.mfaAll')} message={t('users.mfaAllQ')} onCancel={() => setAskAll(false)} onConfirm={() => { setAskAll(false); saveAll(true); }} />
      <ConfirmDialog open={!!del} danger title={t('common.delete')} message={t('users.deleteQ', { name: del?.username })} onCancel={() => setDel(null)}
        onConfirm={() => { const id = del.id; setDel(null); run(() => api.delete(`/admin/users/${id}`)); }} />
    </div>
  );
}
