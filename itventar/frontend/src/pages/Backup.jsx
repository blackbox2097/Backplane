import React, { useState } from 'react';
import { Database, Download, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { dateLocale } from '../i18n';
import useAdminList from '../utils/useAdminList';
import { Alert, Badge, ConfirmDialog, Empty, Spinner, Table } from '../components/ui';

const size = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

export default function Backup() {
  const { t } = useTranslation();
  const { rows, error, setError, run } = useAdminList('/admin/backups');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const create = async () => { setBusy(true); await run(() => api.post('/admin/backups', null, { timeout: 600000 })); setBusy(false); };
  const download = (b) => run(async () => {
    const { data } = await api.get(`/admin/backups/${b.name}`, { responseType: 'blob', timeout: 600000 });
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url; a.download = b.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  if (!rows) return error ? <Alert type="error" message={error} /> : <Spinner size={24} className="text-brand-500" />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between py-2">
        <div><h1 className="text-lg font-semibold text-gray-100">{t('nav.backup')}</h1><p className="text-sm text-gray-500">{t('backup.subtitle')}</p></div>
        <button className="btn-primary" onClick={create} disabled={busy}>{busy ? <Spinner size={14} /> : <Database size={15} />} {t('backup.create')}</button>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      <Alert type="info" message={t('backup.hint')} />
      {rows.length === 0 ? <Empty icon={Database} title={t('backup.empty')} /> : (
        <div className="card p-0 overflow-hidden">
          <Table resizeKey="itv-backup" rows={rows.map(b => ({ ...b, id: b.name }))} columns={[
            { key: 'createdAt', label: t('backup.time'), render: b => new Date(b.createdAt).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) },
            { key: 'auto', label: t('backup.kind'), sortValue: b => (b.auto ? 1 : 0), render: b => <Badge color={b.auto ? 'gray' : 'blue'}>{t(b.auto ? 'backup.auto' : 'backup.manual')}</Badge> },
            { key: 'size', label: t('backup.size'), render: b => size(b.size) },
            { key: 'actions', label: '', sortable: false, render: b => (
              <div className="flex justify-end">
                <button className="btn-ghost py-1 px-2" title={t('backup.download')} onClick={() => download(b)}><Download size={14} /></button>
                <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDel(b)}><Trash2 size={14} /></button>
              </div>) },
          ]} />
        </div>
      )}
      <ConfirmDialog open={!!del} danger title={t('common.delete')} message={t('backup.deleteQ', { name: del?.name })} onCancel={() => setDel(null)}
        onConfirm={() => { const n = del.name; setDel(null); run(() => api.delete(`/admin/backups/${n}`)); }} />
    </div>
  );
}
