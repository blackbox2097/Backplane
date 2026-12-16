// src/pages/inventory/Inventory.jsx -- INVENTORY_V1 (16.12.2026): inventar racunara po tenantu
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Search, Boxes, Pencil, Trash2, Copy, Download, Upload, ListTree, User, MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { Alert, Badge, ConfirmDialog, Empty, Modal, Select, Spinner, Table } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import DeviceForm from './DeviceForm';
import RefsModal from './RefsModal';
import ImportModal from './ImportModal';
import { buildWorkbook, KINDS, STATUSES } from '../../utils/inventoryXlsx';

export const STATUS_COLOR = { assigned: 'green', free: 'blue', service: 'yellow', retired: 'gray' };
const DASH = <span className="text-gray-600">—</span>;
// datum bez vremena: 2026-12-16 -> 16. 12. 2026. (isti oblik na oba jezika, bez pomeranja zbog vremenske zone)
export const fmtDay = (d) => (d ? String(d).slice(0, 10).split('-').reverse().map(Number).join('. ') + '.' : null);

export function Holder({ name, kind }) {
  if (!name) return DASH;
  const Icon = kind === 'place' ? MapPin : User;
  return <span className="inline-flex items-center gap-1.5"><Icon size={13} className="text-gray-500 flex-shrink-0" />{name}</span>;
}

function Details({ base, device }) {
  const { t } = useTranslation();
  const [hist, setHist] = useState(null);
  useEffect(() => {
    let off = false;
    api.get(`${base}/devices/${device.id}/history`).then(r => !off && setHist(r.data)).catch(() => !off && setHist([]));
    return () => { off = true; };
  }, [base, device.id, device.updatedAt]);
  const period = (h) => `${fmtDay(h.fromOn) || t('inventory.unknownDate')} – ${h.open ? t('inventory.now') : fmtDay(h.toOn) || t('inventory.unknownDate')}`;
  return (
    <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2 text-xs max-w-[66rem]">
      <div className="space-y-1.5 text-gray-400">
        <div>{t('inventory.f.serialNumber')}: {device.serialNumber ? <span className="text-gray-200">{device.serialNumber}</span> : DASH}</div>
        <div>{t('inventory.f.enteredOn')}: {device.enteredOn ? <span className="text-gray-200">{fmtDay(device.enteredOn)}</span> : DASH}</div>
        <div>{t('inventory.f.notes')}: {device.notes ? <span className="text-gray-200 whitespace-pre-line">{device.notes}</span> : DASH}</div>
      </div>
      <div>
        <div className="text-gray-400 mb-1">{t('inventory.history')}</div>
        {!hist ? <Spinner size={14} /> : hist.length === 0 ? <div className="text-gray-600">{t('inventory.noHistory')}</div> : (
          <ul className="space-y-1">
            {hist.map(h => (
              <li key={h.id} className="flex flex-wrap gap-x-3 text-gray-300">
                <Holder name={h.holder} kind={h.holderKind} />
                <span className="text-gray-500">{period(h)}</span>
                {(h.location || h.department) && <span className="text-gray-600">{[h.location, h.department].filter(Boolean).join(' · ')}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function Inventory() {
  const { t, i18n } = useTranslation();
  const { activeTenant, hasPerm } = useAuthStore();
  const tenantId = activeTenant?.id;
  const canManage = hasPerm('perm_inventory_manage');
  const base = `/tenants/${tenantId}/inventory`;

  const [devices, setDevices] = useState([]);
  const [refs, setRefs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('active');
  const [kind, setKind] = useState('');
  const [location, setLocation] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null);       // null | { device?, copy? }
  const [modal, setModal] = useState(null);     // null | 'refs' | 'import'
  const [delConfirm, setDelConfirm] = useState(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [d, r] = await Promise.all([api.get(`${base}/devices`), api.get(`${base}/refs`)]);
      if (useAuthStore.getState().activeTenant?.id !== tenantId) return;   // tenant promenjen u medjuvremenu
      setDevices(d.data); setRefs(r.data); setError('');
    } catch (e) { setError(e.response?.data?.detail || t('inventory.loadError')); }
    setLoading(false);
  }, [tenantId, base, t]);
  useEffect(() => { setLoading(true); setDevices([]); setRefs([]); setLocation(''); load(); }, [load]);

  const rows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return devices.filter(d => {
      if (status === 'active' ? d.status === 'retired' : status && d.status !== status) return false;
      if (kind && d.kind !== kind) return false;
      if (location && d.location !== location) return false;
      const text = [d.assetId, d.holder, d.location, d.department, d.manufacturer, d.model, d.serialNumber, d.cpu, d.ram, d.disk, d.os, d.notes]
        .filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [devices, status, kind, location, query]);
  const counts = useMemo(() => Object.fromEntries(STATUSES.map(s => [s, devices.filter(d => d.status === s).length])), [devices]);
  const filtered = !!(query.trim() || kind || location || status !== 'active');

  const exportXlsx = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const buf = await buildWorkbook(ExcelJS, rows, refs, i18n.language === 'sr' ? 'sr' : 'en').xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(x => String(x).padStart(2, '0')).join('-');
    a.href = url;
    a.download = `${t('inventory.fileName')}_${activeTenant.name.replace(/[^\p{L}\p{N}]+/gu, '_')}_${day}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async () => {
    const d = delConfirm;
    setDelConfirm(null);
    try { await api.delete(`${base}/devices/${d.id}`); } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); }
    load();
  };
  const done = () => { setForm(null); load(); };

  if (!tenantId) return <div className="text-gray-500 text-sm p-4">{t('common.selectTenant')}</div>;
  if (loading) return <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>;

  const two = (a, b) => (a || b ? <div><div>{a || DASH}</div>{b && <div className="text-xs text-gray-500">{b}</div>}</div> : DASH);
  const columns = [
    { key: 'assetId', label: t('inventory.f.assetId'), render: d => d.assetId || DASH },
    { key: 'holder', width: 185, label: t('inventory.f.holder'), render: d => <Holder name={d.holder} kind={d.holderKind} /> },
    { key: 'status', label: t('inventory.f.status'), sortValue: d => STATUSES.indexOf(d.status), render: d => <Badge color={STATUS_COLOR[d.status]}>{t(`inventory.status.${d.status}`)}</Badge> },
    { key: 'location', label: t('inventory.f.location'), sortValue: d => [d.location, d.department].filter(Boolean).join(' ') || null, render: d => two(d.location, d.department) },
    { key: 'model', label: t('inventory.f.model'), sortValue: d => [d.manufacturer, d.model].filter(Boolean).join(' ') || null,
      render: d => two([d.manufacturer, d.model].filter(Boolean).join(' '), t(`inventory.kind.${d.kind}`)) },
    { key: 'cpu', label: t('inventory.config'), render: d => (d.cpu || d.ram || d.disk
      ? <div><div>{d.cpu || DASH}</div>{[d.ram, d.disk].filter(Boolean).map((x, i) => <div key={i}>{x}</div>)}</div> : DASH) },
    { key: 'os', label: t('inventory.f.os'), render: d => d.os || DASH },
    ...(canManage ? [{ key: 'actions', label: '', sortable: false, render: d => (
      <div className="flex justify-end">
        <button className="btn-ghost py-1 px-2" title={t('common.edit')} onClick={() => setForm({ device: d })}><Pencil size={14} /></button>
        <button className="btn-ghost py-1 px-2" title={t('inventory.copy')} onClick={() => setForm({ device: d, copy: true })}><Copy size={14} /></button>
        <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDelConfirm(d)}><Trash2 size={14} /></button>
      </div>
    ) }] : []),
  ];
  const addButton = <button className="btn-primary flex-shrink-0" onClick={() => setForm({})}><Plus size={15} /> {t('inventory.add')}</button>;
  const importButton = <button className="btn-secondary flex-shrink-0" onClick={() => setModal('import')}><Upload size={15} /> {t('inventory.import')}</button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 sticky top-0 z-10 py-2 page-bar">
        <div>
          <h1 className="text-lg font-semibold text-gray-100">{t('inventory.title')}</h1>
          <p className="text-sm text-gray-500">
            {filtered ? t('inventory.countFiltered', { shown: rows.length, total: devices.length }) : t('inventory.count', { count: rows.length })}
            {devices.length > 0 && ` · ${t('inventory.countFree', { count: counts.free })} · ${t('inventory.countRetired', { count: counts.retired })}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select className="input py-1.5 text-sm w-40 glass" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="active">{t('inventory.filter.active')}</option>
            {STATUSES.map(s => <option key={s} value={s}>{t(`inventory.status.${s}`)}</option>)}
            <option value="">{t('inventory.filter.allStatuses')}</option>
          </Select>
          <Select className="input py-1.5 text-sm w-32 glass" value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">{t('inventory.filter.allKinds')}</option>
            {KINDS.map(k => <option key={k} value={k}>{t(`inventory.kind.${k}`)}</option>)}
          </Select>
          <Select className="input py-1.5 text-sm w-40 glass" value={location} onChange={e => setLocation(e.target.value)}>
            <option value="">{t('inventory.filter.allLocations')}</option>
            {refs.filter(r => r.kind === 'location').map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-48 glass" placeholder={t('common.search')} title={t('inventory.searchTitle')}
              value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <button className="btn-secondary" title={t('inventory.refs.title')} onClick={() => setModal('refs')}><ListTree size={15} /></button>
          <button className="btn-secondary" title={t(devices.length ? 'inventory.exportTitle' : 'inventory.template')} onClick={exportXlsx}><Download size={15} /></button>
          {canManage && <>{importButton}{addButton}</>}
        </div>
      </div>

      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      <HelpBox topic="inventory" />

      {devices.length === 0 ? (
        <Empty icon={Boxes} title={t('inventory.emptyTitle')} subtitle={t('inventory.emptySubtitle')}
          action={canManage && <div className="flex gap-2">{importButton}{addButton}</div>} />
      ) : rows.length === 0 ? (
        <Empty icon={Search} title={t('inventory.noMatch')} />
      ) : (
        <div className="card p-0 overflow-hidden">
          <Table resizeKey="inventory" resizeWrap={['holder']} columns={columns} rows={rows} renderExpanded={d => <Details base={base} device={d} />} />
        </div>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} size="xl"
        title={t(form?.device && !form.copy ? 'inventory.editTitle' : form?.copy ? 'inventory.copyTitle' : 'inventory.addTitle')}>
        {form && <DeviceForm base={base} device={form.device} copy={form.copy} refs={refs} onSave={done} onClose={() => setForm(null)} />}
      </Modal>
      {modal === 'refs' && <RefsModal base={base} refs={refs} canManage={canManage} reload={load} onClose={() => setModal(null)} />}
      {modal === 'import' && <ImportModal base={base} onDone={load} onClose={() => setModal(null)} />}
      <ConfirmDialog open={!!delConfirm} danger title={t('inventory.deleteTitle')}
        message={t('inventory.deleteMsg', { name: delConfirm?.assetId || delConfirm?.model || '—' })}
        onConfirm={remove} onCancel={() => setDelConfirm(null)} />
    </div>
  );
}
