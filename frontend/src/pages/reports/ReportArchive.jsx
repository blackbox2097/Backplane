// src/pages/reports/ReportArchive.jsx -- REPORT_ARCHIVE_V1 (31.12.2026): ranije napravljeni izvestaji izabranog tenanta, godinu dana unazad
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, FileDown, FileText, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { LANGUAGES } from '../../i18n';
import { Alert, ConfirmDialog, Empty, Spinner, Table } from '../../components/ui';
import { fmtDate, fmtDateTime } from '../../utils/dates';
import { isYear, reportFile, savePdf, WEEKS } from './files';

export default function ReportArchive() {
  const { t, i18n } = useTranslation();
  const { activeTenant } = useAuthStore();
  const tenantId = activeTenant?.id;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [drop, setDrop] = useState(null);
  const want = useRef(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    want.current = tenantId;
    setRows(null); setError('');
    try { const r = await api.get(`/tenants/${tenantId}/reports/archive`); if (want.current === tenantId) setRows(r.data); }
    catch { if (want.current === tenantId) setError(t('reports.archive.loadError')); }
  }, [tenantId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const pdf = async r => (await api.get(`/tenants/${tenantId}/reports/archive/${r.id}`, { responseType: 'blob', timeout: 60000 })).data;
  const open = async r => {
    const tab = window.open('', '_blank');           // pre zahteva, inace ga pregledac blokira
    setError('');
    try {
      const url = URL.createObjectURL(await pdf(r));
      if (tab) tab.location.href = url; else savePdf(await pdf(r), name(r));
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { tab?.close(); setError(t('reports.archive.openError')); }
  };
  const save = async r => { setError(''); try { savePdf(await pdf(r), name(r)); } catch { setError(t('reports.archive.openError')); } };
  const remove = async () => {
    const id = drop.id;
    setDrop(null); setError('');
    try { await api.delete(`/tenants/${tenantId}/reports/archive/${id}`); setRows(x => x.filter(r => r.id !== id)); } catch { setError(t('reports.archive.deleteError')); }
  };
  const name = r => reportFile(r.period, r.lang, activeTenant.name, r.to);
  const kind = p => t(p === WEEKS ? 'reports.twoWeeks' : isYear(p) ? 'reports.yearly' : 'reports.monthly');
  const dot = i18n.language?.startsWith('en') ? '' : '.';
  const label = r => r.period === WEEKS ? `${fmtDate(r.from)} – ${fmtDate(r.to)}` : isYear(r.period) ? `${r.period}${dot}` : `${t(`reports.months.${Number(r.period.slice(5))}`)} ${r.period.slice(0, 4)}${dot}`;
  // mesec ili godina koji jos nisu bili gotovi kad je PDF napravljen
  const early = r => r.period !== WEEKS && !(isYear(r.period) ? r.to.endsWith('-12-31') : new Date(`${r.to}T12:00`).getMonth() !== new Date(new Date(`${r.to}T12:00`).getTime() + 86400000).getMonth());
  const btn = (Icon, title, fn) => <button className="btn btn-ghost btn-sm p-1.5" title={title} aria-label={title} onClick={fn}><Icon size={15} /></button>;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap sticky top-0 z-10 py-2 page-bar">
        <h1 className="text-xl font-semibold">{t('reports.archive.title')}</h1>
      </div>
      <p className="text-sm text-gray-500">{t('reports.archive.hint')}</p>
      {error && <Alert type="error" message={error} />}
      {!rows ? !error && <Spinner /> : !rows.length ? <Empty icon={FileText} title={t('reports.archive.empty')} subtitle={t('reports.archive.emptyHint')} /> : (
        <div className="card overflow-hidden">
          <Table resizeKey="report-archive" rows={rows} onRowClick={open} columns={[
            { key: 'to', label: t('reports.month'), render: r => <div><span className="text-gray-200">{label(r)}</span>{early(r) && <span className="block text-xs text-gray-500">{t('reports.archive.until', { d: fmtDate(r.to) })}</span>}</div> },
            { key: 'period', label: t('reports.archive.kind'), render: r => kind(r.period) },
            { key: 'lang', label: t('reports.lang'), render: r => LANGUAGES.find(l => l.code === r.lang)?.label || r.lang },
            { key: 'createdAt', label: t('reports.archive.created'), render: r => fmtDateTime(r.createdAt) },
            { key: 'createdBy', label: t('reports.archive.by'), render: r => r.createdBy || '–' },
            { key: 'actions', label: '', sortable: false, render: r => <div className="flex gap-1 justify-end" onClick={e => e.stopPropagation()}>{btn(ExternalLink, t('reports.archive.open'), () => open(r))}{btn(FileDown, t('reports.download'), () => save(r))}{btn(Trash2, t('common.delete'), () => setDrop(r))}</div> },
          ]} />
        </div>
      )}
      <ConfirmDialog open={!!drop} danger title={t('reports.archive.delete')} message={drop ? t('reports.archive.deleteText', { what: `${kind(drop.period)}, ${label(drop)}` }) : ''} onConfirm={remove} onCancel={() => setDrop(null)} />
    </div>
  );
}
