// src/pages/admin/AdminLogs.jsx
import React, { useState, useEffect } from 'react';
import { FileText, Search, Download, ChevronDown, ChevronUp, Filter, X } from 'lucide-react';
import api from '../../services/api';
import { Spinner, Empty, Select, DateInput, SlideGroup } from '../../components/ui';
import { LogRow } from '../servers/Logs';
import { useTranslation } from 'react-i18next';   // I18N_V1

// I18N_V1: label je kljuc prevoda (logs.cat.*)
const CATEGORIES = [
  { label: 'all',       prefix: ''               },
  { label: 'servers',   prefix: 'server.'        },
  { label: 'network',   prefix: 'networkdevice.' },
  { label: 'ups',       prefix: 'ups.'           },
  { label: 'nas',       prefix: 'nas.'           },
  { label: 'services',  prefix: 'service.'       },   // SERVICES_V1
  { label: 'topology',  prefix: 'topology.'      },   // TOPOLOGY_V1
  { label: 'domains',   prefix: 'domain.'        },   // DOMAINS_V1
  { label: 'inventory', prefix: 'inventory.'     },
  { label: 'itventar',  prefix: 'itventar.'      },
  { label: 'patching',  prefix: 'patch.'         },
  { label: 'scripts',   prefix: 'script.'        },
  { label: 'schedules', prefix: 'schedule.'      },
  { label: 'calendar',  prefix: 'calendar.'      },   // PLANNER_V1
  { label: 'auth',      prefix: 'auth.'          },
  { label: 'terminal',  prefix: 'terminal.'      },
  { label: 'tenants',   prefix: 'tenant.'        },
  { label: 'backup',    prefix: 'backup.'        },
];

export default function AdminLogs() {
  const { t } = useTranslation();   // I18N_V1
  const [logs,     setLogs]     = useState([]);
  const [tenants,  setTenants]  = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore,  setHasMore]  = useState(true);
  const [exporting, setExporting] = useState(false);

  const [category, setCategory]   = useState('');
  const [tenantId, setTenantId]   = useState('');
  const [successFilter, setSuccessFilter] = useState('');
  const [search,   setSearch]     = useState('');
  const [dateFrom, setDateFrom]   = useState('');
  const [dateTo,   setDateTo]     = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const PAGE_SIZE = 50;

  useEffect(() => {
    api.get('/admin/tenants').then(({ data }) => setTenants(data)).catch(() => {});
  }, []);

  const buildParams = (offset) => {
    const p = new URLSearchParams();
    if (category)      p.set('action', category);
    if (tenantId)       p.set('tenantId', tenantId);
    if (successFilter) p.set('success', successFilter);
    if (search)          p.set('search', search);
    // LOGS_DATES_V1: granice dana po vremenu korisnika, ne servera
    if (dateFrom) p.set('dateFrom', new Date(`${dateFrom}T00:00:00`).toISOString());
    if (dateTo) p.set('dateTo', new Date(`${dateTo}T23:59:59.999`).toISOString());
    p.set('limit', PAGE_SIZE);
    p.set('offset', offset);
    return p;
  };

  // LOGS_MORE_V1: bez useCallback - pamtio je staru duzinu liste, pa je offset stalno bio isti
  const fetchLogs = async (reset = true) => {
    reset ? setLoading(true) : setLoadingMore(true);
    try {
      // novi dogadjaji u medjuvremenu pomeraju offset: vec prikazane redove preskoci
      const seen = new Set(reset ? [] : logs.map(l => l.id));
      let offset = seen.size, data, fresh;
      do {
        ({ data } = await api.get(`/admin/audit?${buildParams(offset)}`));
        fresh = data.filter(l => !seen.has(l.id));
        offset += data.length;
      } while (!fresh.length && data.length === PAGE_SIZE);
      setLogs(prev => reset ? fresh : [...prev, ...fresh]);
      setHasMore(data.length === PAGE_SIZE);
    } catch {}
    setLoading(false);
    setLoadingMore(false);
  };

  useEffect(() => { fetchLogs(true); }, [category, tenantId, successFilter, dateFrom, dateTo]); // eslint-disable-line

  useEffect(() => {
    const tm = setTimeout(() => fetchLogs(true), 400);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const params = buildParams(0);
      params.delete('limit'); params.delete('offset');
      const res = await api.get(`/admin/audit/export?${params}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${t('logs.exportFileAll')}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      alert(t('logs.exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const activeFilterCount = [category, tenantId, successFilter, search, dateFrom, dateTo].filter(Boolean).length;
  const clearFilters = () => { setCategory(''); setTenantId(''); setSuccessFilter(''); setSearch(''); setDateFrom(''); setDateTo(''); };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between sticky top-0 z-10 py-2 page-bar">
        <div>
          <h1 className="text-lg font-semibold text-gray-100 flex items-center gap-2">
            <FileText size={18} /> {t('logs.titleAll')}
          </h1>
          <p className="text-sm text-gray-500">{t('logs.subtitleAll')}</p>
        </div>
        <button className="btn-secondary glass" onClick={handleExport} disabled={exporting}>
          {exporting ? <Spinner size={14} /> : <><Download size={14} /> {t('logs.exportCsv')}</>}
        </button>
      </div>

      <SlideGroup className="flex-wrap gap-1.5" value={category} onChange={setCategory} items={CATEGORIES.map(c => [c.prefix, t(`logs.cat.${c.label}`)])}
        item="text-xs px-2.5 py-1 rounded-md border" on="border-transparent text-brand-300" off="bg-gray-800 border-gray-700 text-gray-400 hover:bg-gray-700"
        marker="rounded-md bg-brand-900/50 border border-brand-700" />

      <div className="card p-0 overflow-hidden">
        <button
          className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-gray-400 hover:bg-gray-800/30"
          onClick={() => setShowFilters(v => !v)}>
          <span className="flex items-center gap-2">
            <Filter size={14} /> {t('logs.advanced')}
            {activeFilterCount > 0 && <span className="badge-gray text-xs">{activeFilterCount}</span>}
          </span>
          {showFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {showFilters && (
          <div className="border-t border-gray-800 p-4 grid grid-cols-2 md:grid-cols-5 gap-3">
            <div>
              <label className="label">{t('logs.tenant')}</label>
              <Select className="input" value={tenantId} onChange={e => setTenantId(e.target.value)}>
                <option value="">{t('logs.all')}</option>
                {tenants.map(tn => <option key={tn.id} value={tn.id}>{tn.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="label">{t('logs.search')}</label>
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-2.5 text-gray-600" />
                <input className="input pl-7" placeholder={t('logs.searchPh')}
                  value={search} onChange={e => setSearch(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label">{t('logs.status')}</label>
              <Select className="input" value={successFilter} onChange={e => setSuccessFilter(e.target.value)}>
                <option value="">{t('logs.all')}</option>
                <option value="true">{t('logs.success')}</option>
                <option value="false">{t('logs.failure')}</option>
              </Select>
            </div>
            <div>
              <label className="label">{t('logs.dateFrom')}</label>
              <DateInput value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            </div>
            <div>
              <label className="label">{t('logs.dateTo')}</label>
              <DateInput value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>
            {activeFilterCount > 0 && (
              <button className="btn-ghost text-xs col-span-2 md:col-span-5 justify-center" onClick={clearFilters}>
                <X size={13} /> {t('logs.clear')}
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>
      ) : logs.length === 0 ? (
        <Empty icon={FileText} title={t('logs.emptyTitle')} subtitle={t('logs.emptySubtitle')} />
      ) : (
        <div className="card p-0 overflow-hidden">
          {logs.map(log => <LogRow key={log.id} log={log} showTenant />)}
          {hasMore && (
            <div className="p-3 flex justify-center border-t border-gray-800">
              <button className="btn-secondary text-sm" onClick={() => fetchLogs(false)} disabled={loadingMore}>
                {loadingMore ? <Spinner size={14} /> : t('logs.loadMore')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
