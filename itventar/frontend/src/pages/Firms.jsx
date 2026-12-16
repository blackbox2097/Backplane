import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import useAuthStore from '../store/authStore';
import useAdminList from '../utils/useAdminList';
import { Alert, Badge, ConfirmDialog, Modal, Spinner, Switch, Table } from '../components/ui';

function FirmForm({ firm, onDone, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ name: firm.name || '', color: firm.color || '#6366f1', active: firm.active ?? true });
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try { if (firm.id) await api.put(`/admin/firms/${firm.id}`, f); else await api.post('/admin/firms', f); onDone(); }
    catch (e) { setError(e.response?.data?.detail || t('common.error')); }
  };
  return (
    <Modal open onClose={onClose} title={t(firm.id ? 'firms.edit' : 'firms.add')} footer={<>
      <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button className="btn-primary" onClick={save} disabled={!f.name.trim()}>{t('common.save')}</button></>}>
      <div className="space-y-3">
        {error && <Alert type="error" message={error} />}
        <div><label className="label">{t('firms.name')}</label><input autoFocus className="input" maxLength={200} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
        {firm.id && <><Switch checked={f.active} onChange={v => setF({ ...f, active: v })} label={t('firms.active')} />
          {!f.active && <p className="text-xs text-gray-500">{t('firms.offHint')}</p>}</>}
      </div>
    </Modal>
  );
}

export default function Firms() {
  const { t } = useTranslation();
  const { rows, error, setError, run } = useAdminList('/admin/firms');
  const [form, setForm] = useState(null);
  const [del, setDel] = useState(null);
  const refresh = () => run(() => useAuthStore.getState().reload());   // izbor firme u zaglavlju
  if (!rows) return error ? <Alert type="error" message={error} /> : <Spinner size={24} className="text-brand-500" />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between py-2">
        <div><h1 className="text-lg font-semibold text-gray-100">{t('nav.firms')}</h1><p className="text-sm text-gray-500">{t('firms.subtitle')}</p></div>
        <button className="btn-primary" onClick={() => setForm({})}><Plus size={15} /> {t('firms.add')}</button>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      <div className="card p-0 overflow-hidden">
        <Table resizeKey="itv-firms" rows={rows} columns={[
          { key: 'name', label: t('firms.name') },
          { key: 'active', label: t('firms.status'), sortValue: f => (f.active ? 0 : 1), render: f => <Badge color={f.active ? 'green' : 'gray'}>{t(f.active ? 'firms.on' : 'firms.off')}</Badge> },
          { key: 'devices', label: t('firms.devices') },
          { key: 'users', label: t('firms.users') },
          { key: 'actions', label: '', sortable: false, render: f => (
            <div className="flex justify-end">
              <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setForm(f)}><Pencil size={14} /></button>
              <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDel(f)}><Trash2 size={14} /></button>
            </div>) },
        ]} />
      </div>
      {form && <FirmForm firm={form} onClose={() => setForm(null)} onDone={() => { setForm(null); refresh(); }} />}
      <ConfirmDialog open={!!del} danger title={t('common.delete')} message={t('firms.deleteQ', { name: del?.name })} onCancel={() => setDel(null)}
        onConfirm={() => { const id = del.id; setDel(null); run(async () => { await api.delete(`/admin/firms/${id}`); await useAuthStore.getState().reload(); }); }} />
    </div>
  );
}
