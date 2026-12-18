// src/pages/admin/ItventarBackups.jsx -- ITVENTAR_BACKUP_V1 (18.12.2026): backup-i ITventar klijenata, deo strane Admin -> Backup
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Database, Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Badge, ConfirmDialog, Empty, Modal, ModalFooter, Select, Spinner } from '../../components/ui';

const LONG = { timeout: 305000 };
const KIND = { auto: 'gray', manual: 'blue', pre: 'yellow', final: 'red' };
const size = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const when = (s) => new Date(s).toLocaleString('sr-Latn-RS', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Restore({ item, firm, onClose, onDone }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ password: '', passphrase: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const other = item.keyMatches === false;
  const go = async () => {
    setBusy(true); setError('');
    try { onDone((await api.post(`/admin/itventar/backups/${item.file}/restore`, { password: f.password, passphrase: f.passphrase || null }, LONG)).data); } catch (e) {
      setError(e.response?.data?.detail || t('common.error')); setBusy(false);
    }
  };
  const ready = f.password && (!other || f.passphrase);
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={t('itvBackup.restoreTitle', { name: item.name })}>
      <div className="space-y-4" onKeyDown={e => { if (e.key === 'Enter' && ready && !busy) go(); }}>
        {error && <Alert type="error" message={error} />}
        <p className="text-sm text-gray-300">{t('itvBackup.from', { when: when(item.createdAt), version: item.version })}</p>
        <div className="flex gap-3 bg-red-900/20 border border-red-800/60 rounded-lg p-3 text-sm text-red-300">
          <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" /><span>{t(firm ? 'itvBackup.warn' : 'itvBackup.warnNew')}</span>
        </div>
        {other && (
          <div><label className="label">{t('admin.backup.oldPw')}</label>
            <input className="input" type="password" autoComplete="off" value={f.passphrase} onChange={e => setF({ ...f, passphrase: e.target.value })} />
            <p className="text-xs text-gray-500 mt-1">{t('itvBackup.otherKey')}</p></div>
        )}
        <div><label className="label">{t('admin.backup.accountPw')}</label>
          <input className="input" type="password" autoFocus autoComplete="current-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></div>
        {busy && <p className="text-xs text-gray-500">{t('itvBackup.restoring')}</p>}
        <ModalFooter>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn-danger" disabled={busy || !ready} onClick={go}>{busy ? <Spinner size={14} /> : t('itvBackup.restoreBtn')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}

export default function ItventarBackups() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState('');       // 'new' | 'upload' | ime fajla koji se preuzima
  const [msg, setMsg] = useState(null);
  const [restore, setRestore] = useState(null);
  const [del, setDel] = useState(null);
  const input = useRef(null);
  const load = useCallback(async () => {
    try { setData((await api.get('/admin/itventar/backups', LONG)).data); } catch (e) { setMsg({ type: 'error', message: e.response?.data?.detail || t('common.error') }); }
  }, [t]);
  useEffect(() => { load(); }, [load]);
  if (!data) return msg ? <Alert {...msg} /> : <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-500" /></div>;

  // klijenti na serveru, pa oni od kojih je ostao samo backup
  const gone = [...new Map(data.items.filter(x => !data.firms.some(f => f.slug === x.slug)).map(x => [x.slug, { slug: x.slug, name: x.name || x.slug, gone: !data.error }])).values()];
  const clients = [...data.firms, ...gone];
  const cur = clients.find(c => c.slug === slug) || clients[0];
  const items = data.items.filter(x => x.slug === cur?.slug);
  const run = async (key, fn, ok) => {
    setBusy(key); setMsg(null);
    try { const r = await fn(); if (ok) setMsg({ type: 'success', message: typeof ok === 'function' ? ok(r) : ok }); await load(); } catch (e) { await load(); setMsg({ type: 'error', message: e.response?.data?.detail || t('common.error') }); }
    setBusy('');
  };
  const download = (file) => run(file, async () => {
    const { data: b } = await api.get(`/admin/itventar/backups/${file}/download`, { responseType: 'blob', ...LONG });
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  const upload = (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    run('upload', async () => { const { data: r } = await api.post('/admin/itventar/backups/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' }, ...LONG }); setSlug(r.slug); }, t('admin.backup.uploaded'));
  };
  const problem = data.problems['*'] || data.problems[cur?.slug];
  return (
    <div className="space-y-4">
      {msg && <Alert {...msg} onClose={() => setMsg(null)} />}
      {data.error && <Alert type="warning" message={`${t('itvBackup.serverDown')} ${data.error}`} />}
      {!data.error && !data.ready && <Alert type="warning" message={t('itventar.firstManual', { version: data.manual })} />}
      {problem && <Alert type="error" message={t('itvBackup.nightFailed', { why: problem })} />}
      <div className="card flex flex-wrap items-end justify-between gap-3">
        <div className="flex-1 basis-56 min-w-0">
          <label className="label">{t('itventar.client')}</label>
          <Select className="input" value={cur?.slug || ''} disabled={!clients.length} onChange={e => setSlug(e.target.value)}>
            {!clients.length && <option value="">—</option>}
            {clients.map(c => <option key={c.slug} value={c.slug}>{c.name}{c.gone ? ` (${t('itvBackup.gone')})` : ''}</option>)}
          </Select>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" disabled={!!busy} onClick={() => input.current?.click()}>{busy === 'upload' ? <Spinner size={14} /> : <Upload size={14} />} {t('admin.backup.uploadBtn')}</button>
          <button className="btn-primary" disabled={!!busy || !data.ready || !data.firms.some(f => f.slug === cur?.slug)} onClick={() => run('new', () => api.post(`/admin/itventar/firms/${cur.slug}/backup`, null, LONG), t('admin.backup.created'))}>
            {busy === 'new' ? <Spinner size={14} /> : <Database size={14} />} {t('admin.backup.backupNow')}</button>
          <input ref={input} type="file" accept=".itvbak" className="hidden" onChange={upload} />
        </div>
      </div>
      <p className="text-xs text-gray-500">{t('itvBackup.info', data.keep)}</p>
      {items.length === 0 ? <Empty icon={Database} title={t('admin.backup.none')} subtitle={t('itvBackup.noneSub')} /> : (
        <div className="card p-0 overflow-hidden divide-y divide-gray-800/50">
          {items.map(b => (
            <div key={b.file} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-200">{when(b.createdAt)}
                  <Badge color={KIND[b.kind]}>{t(`itvBackup.kind.${b.kind}`)}</Badge>
                  {b.invalid && <Badge color="red">{t('admin.backup.kInvalid')}</Badge>}
                  {b.keyMatches === false && <span title={t('admin.backup.kOther')}><Badge color="yellow">{t('admin.backup.kOtherBadge')}</Badge></span>}
                </div>
                <p className="text-xs text-gray-600 mt-0.5">{size(b.size)}{b.version ? ` · v${b.version}` : ''}</p>
              </div>
              <div className="flex items-center gap-1 ml-auto">
                {!b.invalid && <button className="btn-secondary py-1.5 text-xs" disabled={!!busy || !data.ready} onClick={() => setRestore(b)}><RotateCcw size={13} /> {t('itvBackup.restore')}</button>}
                <button className="btn-ghost py-1 px-2" disabled={!!busy} title={t('admin.backup.download')} onClick={() => download(b.file)}>{busy === b.file ? <Spinner size={14} /> : <Download size={14} />}</button>
                <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" disabled={!!busy} title={t('admin.delete')} onClick={() => setDel(b)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {restore && <Restore item={restore} firm={data.firms.find(f => f.slug === restore.slug)} onClose={() => setRestore(null)} onDone={r => {
        setRestore(null); load();
        setMsg(r.problem ? { type: 'warning', message: t('itvBackup.doneNoLink', { name: r.name, why: r.problem }) } : { type: 'success', message: t(r.created ? 'itvBackup.doneNew' : 'itvBackup.done', { name: r.name }) });
      }} />}
      <ConfirmDialog open={!!del} danger title={t('admin.backup.delTitle')} message={t('itvBackup.delMsg', { name: del?.name || del?.slug, when: del ? when(del.createdAt) : '' })} onCancel={() => setDel(null)}
        onConfirm={() => { const b = del; setDel(null); run('', () => api.delete(`/admin/itventar/backups/${b.file}`)); }} />
    </div>
  );
}
