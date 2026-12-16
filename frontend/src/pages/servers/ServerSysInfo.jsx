// src/pages/servers/ServerSysInfo.jsx -- SYSINFO_V1 (16.12.2026)
// Otvoreni red u listi servera: hardver i sistem (procesor, jezgra, RAM, diskovi, particije, tacan OS).
// Podatke cuva backend (services/sysinfo.py, jednom dnevno); ako ih jos nema, citaju se pri otvaranju.
// Proizvodjac, model i serijski broj NAMERNO nisu ovde (inventarni modul).
import React, { memo, useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { dateLocale } from '../../i18n';
import { MeterBar, Spinner, StatusBadge } from '../../components/ui';
import fmtBytes from '../../utils/fmtBytes';
import msgT from '../../utils/msgText';

const DASH = <span className="text-gray-600">—</span>;
const TH = ({ children, r }) => <th className={`py-1.5 px-2 font-medium text-gray-500 ${r ? 'text-right' : 'text-left'}`}>{children}</th>;

// POOL_BADGE_V1: isti bedzevi za ZFS, Windows RAID i Storage Spaces (Online / Upozorenje / Offline); izvorni
// naziv stanja (DEGRADED, Failed Redundancy…) je u opisu na prelaz misem. Upozorenje je zuto kad sve radi
// (greske na disku, obnavljanje), a crveno kad nema rezerve. level racuna backend (ok | warn | bad).
const DOWN = ['FAULTED', 'UNAVAIL', 'OFFLINE', 'REMOVED', 'SUSPENDED', 'Failed', 'Missing', 'Offline', 'Detached'];
function StateBadge({ state, level = 'ok', note }) {
  const status = level === 'ok' ? 'online' : DOWN.includes(state) ? 'offline' : 'warning';
  return <StatusBadge status={status} severe={level === 'bad'} title={[state, note].filter(Boolean).join(' — ')} />;
}

const hasErrors = d => (d.errors || []).some(Boolean);
const diskLevel = d => ((d.level || 'ok') === 'ok' && hasErrors(d) ? 'warn' : d.level || 'ok');

function cpuCount(t, cpu, virtual) {
  const n = cpu.threads || cpu.cores;
  if (!n) return null;
  if (virtual) return `${n} vCPU`;
  const parts = [];
  if (cpu.sockets > 1) parts.push(t('servers.sys.sockets', { count: cpu.sockets }));
  if (cpu.cores) parts.push(t('servers.sys.cores', { count: cpu.cores }));
  if (cpu.threads && cpu.threads !== cpu.cores) parts.push(t('servers.sys.threads', { count: cpu.threads }));
  return parts.join(' · ');
}

export default memo(function ServerSysInfo({ tenantId, serverId, osType, usage }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState('');
  const url = `/tenants/${tenantId}/servers/${serverId}/sysinfo`;

  const refresh = useCallback(async () => {
    setBusy(true); setFailed('');
    try { setData((await api.post(url)).data); }
    catch (e) { setFailed(e.response?.data?.detail || t('common.loadError')); }
    setBusy(false);
  }, [url]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    api.get(url).then(r => {
      if (!live) return;
      setData(r.data);
      // Proxmox: zauzece storage-a nije u merenjima -- pri otvaranju se osvezi ako je starije od 5 min
      const old = osType === 'proxmox' && Date.now() - new Date(r.data.collectedAt) > 5 * 60000;
      if (r.data.info && !old) setBusy(false); else refresh();
    }).catch(() => { if (live) { setFailed(t('common.loadError')); setBusy(false); } });
    return () => { live = false; };
  }, [url, refresh]);   // eslint-disable-line react-hooks/exhaustive-deps

  const info = data?.info;
  const err = failed || data?.error;
  const button = (
    <button className="btn-ghost p-1.5" title={t('common.refresh')} onClick={refresh} disabled={busy}>
      {busy ? <Spinner size={13} /> : <RefreshCw size={13} />}
    </button>
  );
  if (!info) return (
    <div className="text-xs flex items-center gap-2 min-h-[2rem]">
      {busy ? <><Spinner size={14} /><span className="text-gray-500">{t('servers.sys.reading')}</span></>
        : <><span className="text-yellow-400">{t('servers.sys.failed', { msg: msgT(err || '') })}</span>{button}</>}
    </div>
  );

  const storage = ['proxmox', 'esxi'].includes(osType);
  const { os, cpu, disks = [], volumes = [] } = info;
  const withPool = disks.some(d => d.pool);
  const withDiskState = disks.some(d => d.state && diskLevel(d) !== 'ok');   // samo kad ima sta da se pokaze
  const withState = volumes.some(v => v.state);
  const spaces = (info.pools || []).filter(p => p.kind === 'spaces');
  const live = Object.fromEntries((usage || []).map(d => [d.name, d.percent]));
  const used = Object.fromEntries(volumes.map(v => [v.name, live[v.name] ?? (v.used != null && v.size ? v.used / v.size * 100 : null)]));
  // SYSINFO_ROW_V1: prvi red je hardver, drugi softver
  const hardware = [
    [t('servers.sys.arch'), os.arch],
    [t('servers.sys.cpu'), cpu.model],
    [t('servers.sys.coresLabel'), cpuCount(t, cpu, info.virtual)],
    ['RAM', info.ramBytes ? fmtBytes(info.ramBytes) : null],
  ];
  const software = [
    [t('servers.sys.os'), [os.name, os.version].filter(Boolean).join(' · ')],
    [t('servers.sys.kernel'), os.kernel],
  ];
  const row = list => (
    <div className="flex flex-wrap gap-x-6 gap-y-1">
      {list.filter(([k, v]) => v || k === 'RAM').map(([k, v]) => <span key={k}>{k}: {v ? <span className="text-gray-200">{v}</span> : DASH}</span>)}
    </div>
  );
  return (
    // max-w: lista ume da bude sira od ekrana (horizontalni skrol) -- panel ostaje u vidljivom delu
    <div className="space-y-4 text-xs max-w-[66rem]">
      <div className="flex items-start gap-3">
        <div className="space-y-1.5 text-gray-400 flex-1 min-w-0 pt-1">
          {row(hardware)}
          {row(software)}
        </div>
        <div className="flex items-center gap-1 text-gray-600 whitespace-nowrap">
          {data.collectedAt && t('servers.sys.readAt', { when: new Date(data.collectedAt).toLocaleString(dateLocale(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
          {button}
        </div>
      </div>
      {err && <div className="text-yellow-400">{t('servers.sys.stale', { msg: msgT(err) })}</div>}
      {info.raidUnread && <div className="text-yellow-400">{t('servers.sys.raidUnread', { msg: msgT(info.raidUnread) })}</div>}
      {spaces.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-400">Storage Spaces:
          {spaces.map(p => <span key={p.name} className="text-gray-200">{p.name} <span className="text-gray-500">({p.layout || 'Simple'})</span> <StateBadge state={(p.detail || '').includes('Detached') ? 'Detached' : p.state} level={p.level} note={p.detail} /></span>)}
        </div>
      )}
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2 items-start">
        <div>
          <p className="text-gray-400 font-medium mb-1">{t('servers.sys.disks')}</p>
          {disks.length === 0 ? <p className="text-gray-600 py-1.5">{t('common.noData')}</p> : (
            <table className="w-full">
              <thead><tr className="border-b border-gray-800"><TH>{t('servers.sys.disk')}</TH><TH>{t('servers.sys.type')}</TH>{withPool && <TH>{t('servers.sys.pool')}</TH>}{withPool && <TH>{t('servers.sys.raid')}</TH>}{withDiskState && <TH>{t('servers.sys.status')}</TH>}<TH r>{t('servers.sys.size')}</TH></tr></thead>
              <tbody>
                {disks.map((d, i) => (
                  <tr key={i} className="border-b border-gray-800/30">
                    <td className="py-1.5 px-2 text-gray-200">{d.name}</td>
                    <td className="py-1.5 px-2 text-gray-400">{d.type === 'virtual' ? t('servers.sys.virtualDisk') : d.type || DASH}</td>
                    {withPool && <td className="py-1.5 px-2 text-gray-300">{d.pool || DASH}</td>}
                    {withPool && <td className="py-1.5 px-2 text-gray-300 whitespace-nowrap" title={d.vdev || ''}>{d.raid || DASH}</td>}
                    {withDiskState && (
                      <td className="py-1.5 px-2 whitespace-nowrap">
                        {d.state || d.pool ? <StateBadge state={d.state || 'Online'} level={diskLevel(d)} /> : DASH}
                        {hasErrors(d) && <div className="text-yellow-400 mt-0.5">{t('servers.sys.errors', { rwc: d.errors.join('/') })}</div>}
                      </td>
                    )}
                    <td className="py-1.5 px-2 text-right text-gray-300 whitespace-nowrap">{fmtBytes(d.size)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div>
          <p className="text-gray-400 font-medium mb-1">{t(storage ? 'servers.sys.storage' : 'servers.sys.volumes')}</p>
          {volumes.length === 0 ? <p className="text-gray-600 py-1.5">{t('common.noData')}</p> : (
            <table className="w-full">
              <thead><tr className="border-b border-gray-800"><TH>{t(storage ? 'servers.sys.name' : 'servers.sys.volume')}</TH>{withState && <TH>{t('servers.sys.status')}</TH>}<TH>{t(storage ? 'servers.sys.type' : 'servers.sys.fs')}</TH><TH r>{t('servers.sys.size')}</TH><TH>{t('servers.sys.used')}</TH></tr></thead>
              <tbody>
                {volumes.map(v => (
                  <tr key={v.name} className="border-b border-gray-800/30">
                    <td className="py-1.5 px-2 text-gray-200 break-all">{v.name}{v.label && <span className="text-gray-500"> ({v.label})</span>}</td>
                    {withState && <td className="py-1.5 px-2 whitespace-nowrap">{v.state ? <StateBadge state={v.state} level={v.level} note={v.note} /> : DASH}</td>}
                    <td className="py-1.5 px-2 text-gray-400">{v.fs || DASH}</td>
                    <td className="py-1.5 px-2 text-right text-gray-300 whitespace-nowrap">{fmtBytes(v.size)}</td>
                    <td className="py-1.5 px-2 w-40">{used[v.name] != null
                      ? <div className="flex items-center gap-2"><div className="w-24"><MeterBar value={used[v.name]} /></div>{Math.round(used[v.name])}%</div> : DASH}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
});
