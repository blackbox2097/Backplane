// src/pages/admin/Itventar.jsx -- ITVENTAR_HOST_V1 (17.12.2026): ITventar server i klijenti na njemu
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, Building2, ClipboardList, CloudUpload, Copy, DatabaseBackup, KeyRound, Link2, Play, Plus, RefreshCw, Settings, Square, Trash2, Unlink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { Alert, Badge, ConfirmDialog, Empty, Modal, ModalFooter, Select, Spinner, Table } from '../../components/ui';

const LONG = { timeout: 305000 };
const STATE = { radi: 'green', ugasen: 'gray', 'pokrece se': 'yellow', greska: 'red' };
const ver = (v) => (v || '0').split('.').map(Number);
const older = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };
const slugify = (s) => s.toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30).replace(/-$/, '');
const when = (s) => (s ? new Date(s).toLocaleString('sr-RS', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null);

function CopyText({ text }) {
  const { t } = useTranslation();
  const [msg, setMsg] = useState('');
  const copy = async (e) => {
    const el = e.currentTarget.parentElement.querySelector('code');
    try { await navigator.clipboard.writeText(text); setMsg(t('itventar.copied')); } catch {   // na http adresi nema clipboard API-ja
      window.getSelection().selectAllChildren(el);
      setMsg(document.execCommand('copy') ? t('itventar.copied') : t('itventar.copyManual'));
    }
  };
  return (
    <div className="flex items-start gap-2">
      <code className="flex-1 text-xs bg-gray-950 border border-gray-800 rounded-lg p-2.5 break-all text-gray-200">{text}</code>
      <button className="btn-secondary py-1.5" title={t('itventar.copy')} onClick={copy}><Copy size={14} /></button>
      {msg && <span className="text-xs text-gray-500 self-center">{msg}</span>}
    </div>
  );
}

function HostForm({ data, onDone }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ host: data.host || '', port: data.port || 22 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const changed = f.host.trim() !== (data.host || '') || Number(f.port) !== data.port;
  const check = async (save) => {
    setBusy(true); setMsg(null);
    try {
      if (save) await api.put('/admin/itventar/host', { host: f.host.trim(), port: Number(f.port) });
      const { data: r } = await api.get('/admin/itventar/firms', LONG);
      setMsg({ type: 'success', message: t('itventar.connected', { version: r.installed }) });
      onDone();
    } catch (e) { setMsg({ type: 'error', message: e.response?.data?.detail || t('common.error') }); }
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <div>
        <div className="text-sm text-gray-200 mb-1">1. {t('itventar.stepKey')}</div>
        <CopyText text={data.command} />
        <p className="text-xs text-gray-500 mt-1">{t('itventar.stepKeyHint')}</p>
      </div>
      <div>
        <div className="text-sm text-gray-200 mb-1">2. {t('itventar.stepHost')}</div>
        <div className="flex gap-3">
          <div className="flex-1"><label className="label">{t('itventar.address')}</label><input className="input" value={f.host} placeholder="192.168.104.101" onChange={e => setF({ ...f, host: e.target.value })} /></div>
          <div className="w-28"><label className="label">{t('itventar.sshPort')}</label><input className="input" type="number" value={f.port} onChange={e => setF({ ...f, port: e.target.value })} /></div>
        </div>
        <p className="text-xs text-gray-500 mt-1">{t('itventar.stepHostHint')}</p>
      </div>
      {msg && <Alert {...msg} />}
      {data.hostKey && <p className="text-xs text-gray-500 break-all">{t('itventar.hostKey')}: {data.hostKey}</p>}
      <ModalFooter>
        {data.host && !changed && data.hostKey && <button className="btn-secondary" disabled={busy} title={t('itventar.forgetTitle')} onClick={() => check(true)}>{t('itventar.forget')}</button>}
        <button className="btn-primary" disabled={busy || !f.host.trim()} onClick={() => check(changed || !data.hostKey)}>{busy ? <Spinner size={14} /> : t(changed ? 'itventar.saveCheck' : 'itventar.check')}</button>
      </ModalFooter>
    </div>
  );
}

function Secret({ r, npmPort, onClose }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      {r.host && <Alert type="success" message={t('itventar.created', { name: r.name })} />}
      {r.moved && <Alert type="success" message={t('itventar.moved', { items: items(t, r.moved) })} />}
      {r.linkError && <Alert type="error" message={`${t('itventar.linkFailed')} ${r.linkError}`} />}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {r.host && <><dt className="text-gray-500">{t('itventar.address')}</dt><dd className="text-gray-200">{r.host}</dd></>}
        <dt className="text-gray-500">{t('itventar.username')}</dt><dd className="text-gray-200">{r.admin || r.user}</dd>
        <dt className="text-gray-500 self-center">{t('itventar.password')}</dt><dd><CopyText text={r.password} /></dd>
      </dl>
      <p className="text-xs text-yellow-400">{t('itventar.passwordOnce')}</p>
      {r.host && (
        <div className="text-xs text-gray-400 border border-gray-800 rounded-lg p-3 space-y-1">
          <div className="text-gray-300">{t('itventar.npmTitle')}</div>
          <div>Domain: <span className="text-gray-200">{r.host}</span></div>
          <div>Forward: <span className="text-gray-200">http://{npmPort.host}:{r.port}</span> · Websockets Support</div>
          <div>SSL: Let’s Encrypt, Force SSL</div>
        </div>
      )}
      <ModalFooter><button className="btn-primary" onClick={onClose}>{t('common.close')}</button></ModalFooter>
    </div>
  );
}

// INVENTORY_TRANSFER_V1: sta ce biti preneto, odnosno sta je preneto
const items = (t, inv) => Object.entries(inv || {}).filter(([, n]) => n > 0).map(([k, n]) => t(`itventar.items.${k}`, { count: n })).join(', ');
function MoveNote({ tenant }) {
  const { t } = useTranslation();
  return tenant?.inventory ? <Alert type="info" message={t('itventar.moveNote', { items: items(t, tenant.inventory) })} /> : null;
}

function NewForm({ tenants, domain, onDone, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ name: '', slug: '', admin: 'admin', tenantId: '' });
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setName = (name) => setF(p => ({ ...p, name, slug: auto ? slugify(name) : p.slug }));
  const save = async () => {
    setBusy(true); setError('');
    try { onDone((await api.post('/admin/itventar/firms', { ...f, tenantId: f.tenantId || null }, LONG)).data); } catch (e) {
      setError(e.response?.data?.detail || t('common.error')); setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {error && <Alert type="error" message={error} />}
      <div>
        <label className="label">{t('itventar.tenant')}</label>
        <Select className="input" value={f.tenantId} onChange={e => { const x = tenants.find(y => y.id === e.target.value); setF(p => ({ ...p, tenantId: e.target.value })); if (x && !f.name) setName(x.name); }}>
          <option value="">{t('itventar.noTenant')}</option>
          {tenants.filter(x => !x.slug).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
      </div>
      <div><label className="label">{t('itventar.name')}</label><input className="input" autoFocus maxLength={200} value={f.name} onChange={e => setName(e.target.value)} /></div>
      <div>
        <label className="label">{t('itventar.subdomain')}</label>
        <div className="flex items-center gap-2"><input className="input" maxLength={30} value={f.slug} onChange={e => { setAuto(false); setF({ ...f, slug: e.target.value.toLowerCase() }); }} /><span className="text-sm text-gray-500 whitespace-nowrap">.{domain}</span></div>
        <p className="text-xs text-gray-500 mt-1">{t('itventar.subdomainHint')}</p>
      </div>
      <div><label className="label">{t('itventar.adminUser')}</label><input className="input" maxLength={50} value={f.admin} onChange={e => setF({ ...f, admin: e.target.value })} /></div>
      <MoveNote tenant={tenants.find(x => x.id === f.tenantId)} />
      {busy && <p className="text-xs text-gray-500">{t('itventar.creating')}</p>}
      <ModalFooter>
        <button className="btn-secondary" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" disabled={busy || !f.name.trim() || !f.slug} onClick={save}>{busy ? <Spinner size={14} /> : t('itventar.create')}</button>
      </ModalFooter>
    </div>
  );
}

function LinkForm({ firm, tenants, onDone, onClose }) {
  const { t } = useTranslation();
  const [tenantId, setTenantId] = useState('');
  const [choose, setChoose] = useState(null);
  const [firmId, setFirmId] = useState('');
  const tn = tenants.find(x => x.id === tenantId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/admin/itventar/firms/${firm.slug}/link`, { tenantId, firmId: firmId || null }, LONG);
      if (data.choose) { setChoose(data.choose); setBusy(false); } else onDone(data.moved);
    } catch (e) { setError(e.response?.data?.detail || t('common.error')); setBusy(false); }
  };
  return (
    <div className="space-y-3">
      {error && <Alert type="error" message={error} />}
      <p className="text-xs text-gray-500">{t('itventar.linkHint')}</p>
      <div>
        <label className="label">{t('itventar.tenant')}</label>
        <Select className="input" value={tenantId} onChange={e => setTenantId(e.target.value)}>
          <option value="">—</option>{tenants.filter(x => !x.slug).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
      </div>
      <MoveNote tenant={tn} />
      {busy && tn?.inventory && <p className="text-xs text-gray-500">{t('itventar.moving')}</p>}
      {choose && <div>
        <label className="label">{t('itventar.chooseFirm')}</label>
        <Select className="input" value={firmId} onChange={e => setFirmId(e.target.value)}><option value="">—</option>{choose.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
      </div>}
      <ModalFooter>
        <button className="btn-secondary" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" disabled={busy || !tenantId || (choose && !firmId)} onClick={save}>{busy ? <Spinner size={14} /> : t(tn?.inventory ? 'itventar.moveLink' : 'itventar.link')}</button>
      </ModalFooter>
    </div>
  );
}

// INVENTORY_FIRMS_V1: firme povezanog klijenta. Glavni tenant vidi sve; firma moze da se dodeli i tenantu kome pripada.
function Companies({ firm, tenants, onChanged, onUnlink }) {
  const { t } = useTranslation();
  const [list, setList] = useState(null);
  const [give, setGive] = useState(null);       // { id, tenantId }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => api.get(`/admin/itventar/firms/${firm.slug}/companies`, LONG).then(r => setList(r.data), e => { setList([]); setMsg({ type: 'error', message: e.response?.data?.detail || t('common.error') }); }), [firm.slug, t]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setGive(null); if (r?.data?.moved) setMsg({ type: 'success', message: t('itventar.moved', { items: items(t, r.data.moved) }) }); await load(); onChanged(); } catch (e) { setMsg({ type: 'error', message: e.response?.data?.detail || t('common.error') }); }
    setBusy(false);
  };
  const free = tenants.filter(x => !x.slug);
  const main = tenants.find(x => x.slug === firm.slug && x.main);
  return (
    <div className="space-y-3">
      {msg && <Alert {...msg} />}
      <p className="text-sm text-gray-400">{main ? t('itventar.firms.hint', { tenant: main.name }) : t('itventar.firms.noMain')}</p>
      {!list ? <Spinner size={18} className="text-brand-500" /> : (
        <div className="border border-gray-800 rounded-lg divide-y divide-gray-800/60">
          {list.map(f => (
            <div key={f.id} className="px-3 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0"><div className="text-sm text-gray-200">{f.name}</div>{f.devices != null && <div className="text-xs text-gray-500">{t('itventar.items.devices', { count: f.devices })}</div>}</div>
                <div className="flex items-center gap-2 text-sm text-gray-400">
                  {f.tenant ? <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: f.tenant.color }} />{f.tenant.name}</span> : <span className="text-yellow-400">{t('itventar.firms.nobody')}</span>}
                  {f.own ? <button className="btn-secondary py-1 text-xs" disabled={busy} onClick={() => run(() => api.delete(`/admin/itventar/links/${f.tenant.id}`))}>{t('itventar.firms.back')}</button>
                    : !f.first && <button className="btn-secondary py-1 text-xs" disabled={busy || !free.length} onClick={() => setGive(give?.id === f.id ? null : { id: f.id, tenantId: '' })}>{t('itventar.firms.give')}</button>}
                </div>
              </div>
              {give?.id === f.id && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <Select className="input flex-1" value={give.tenantId} onChange={e => setGive({ ...give, tenantId: e.target.value })}><option value="">{t('itventar.firms.pick')}</option>{free.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                    <button className="btn-primary" disabled={busy || !give.tenantId} onClick={() => run(() => api.post(`/admin/itventar/firms/${firm.slug}/link`, { tenantId: give.tenantId, firmId: f.id }, LONG))}>{busy ? <Spinner size={14} /> : t('itventar.firms.giveBtn')}</button>
                  </div>
                  <MoveNote tenant={free.find(x => x.id === give.tenantId)} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {main && <ModalFooter><button className="btn-secondary" disabled={busy} onClick={() => onUnlink(main)}><Unlink size={14} /> {t('itventar.unlink')}</button></ModalFooter>}
    </div>
  );
}

// ITVENTAR_DELETE_V1: klijent ili stavka arhive; potvrda je upisano ime
function DeleteForm({ slug, name, tenants, onDone, onClose }) {
  const { t } = useTranslation();
  const base = slug.split('_')[0];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try { onDone((await api.post(`/admin/itventar/firms/${slug}/delete`, { confirm: text }, LONG)).data); } catch (e) { setError(e.response?.data?.detail || t('common.error')); setBusy(false); }
  };
  const ready = text.trim() === base;
  return (
    <div className="space-y-4" onKeyDown={e => { if (e.key === 'Enter' && ready && !busy) go(); }}>
      {error && <Alert type="error" message={`${t('itventar.del.failed')} ${error}`} />}
      <p className="text-sm text-gray-300">{t(slug === base ? 'itventar.del.text' : 'itventar.del.textArchive', { name })}</p>
      {tenants.length > 0 && <p className="text-sm text-yellow-400">{t('itventar.del.tenants', { names: tenants.map(x => x.name).join(', ') })}</p>}
      <p className="text-sm text-gray-400">{t('itventar.del.backup')}</p>
      <div><label className="label">{t('itventar.del.type', { slug: base })}</label>
        <input className="input" autoFocus autoComplete="off" spellCheck={false} value={text} onChange={e => setText(e.target.value)} /></div>
      {busy && <p className="text-xs text-gray-500">{t('itventar.del.busy')}</p>}
      <ModalFooter>
        <button className="btn-secondary" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-danger" disabled={busy || !ready} onClick={go}>{busy ? <Spinner size={14} /> : t('itventar.del.btn')}</button>
      </ModalFooter>
    </div>
  );
}

export default function Itventar() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);       // podesavanja i tenanti
  const [list, setList] = useState(null);       // odgovor ITventar servera
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [modal, setModal] = useState(null);     // { kind: 'host'|'new'|'link'|'secret', ... }
  const [ask, setAsk] = useState(null);         // { action, firm }
  const [busy, setBusy] = useState({});         // slug -> radnja
  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/admin/itventar');
      setData(d);
      if (!d.host) { setList(null); return; }
      setList((await api.get('/admin/itventar/firms', LONG)).data); setError('');
    } catch (e) { setError(e.response?.data?.detail || t('common.error')); }
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const act = async (slug, action) => {
    setBusy(b => ({ ...b, [slug]: action })); setNote('');
    let err = '';
    try {
      const { data: r } = await api.post(`/admin/itventar/firms/${slug}/${action}`, null, LONG);
      if (action === 'password') setModal({ kind: 'secret', r }); else setNote(t(`itventar.done.${action}`, { slug }));
    } catch (e) { err = `${slug}: ${e.response?.data?.detail || t('common.error')}`; }
    setBusy(({ [slug]: _, ...b }) => b);
    await load();
    if (err) setError(err);
    return !err;
  };
  const outdated = (list?.firms || []).filter(f => older(f.version, list.installed));
  // ITVENTAR_PUSH_V1: verzija napravljena uz ovaj Server Manager, a nije na ITventar serveru
  const fresh = list && data?.available && older(list.installed, data.available) ? data.available : null;
  const manual = list && (list.hostApi || 0) < data.hostApi;      // i skripta na ITventar serveru je stara; ona se ne menja odavde
  const update = async () => {
    setBusy({ _server: 'update' }); setNote(''); setError('');
    try { await api.post('/admin/itventar/update', null, LONG); } catch (e) {
      setBusy({}); await load(); setError(e.response?.data?.detail || t('common.error')); return;
    }
    setBusy({});
    const todo = list.firms.filter(f => older(f.version, fresh));
    for (const f of todo) if (!await act(f.slug, 'upgrade')) return;
    await load(); setNote(t('itventar.done.update', { version: fresh, n: todo.length }));
  };
  const upgradeAll = async () => { for (const f of outdated) if (!await act(f.slug, 'upgrade')) break; };   // prva greska zaustavlja ostale
  const unlink = async (tn) => { try { await api.delete(`/admin/itventar/links/${tn.id}`); } catch (e) { setError(e.response?.data?.detail || t('common.error')); } load(); };

  const dropOriginal = async (tn) => {
    setNote('');
    try { await api.delete(`/admin/itventar/links/${tn.id}/original`); setNote(t('itventar.done.original', { tenant: tn.name })); } catch (e) { await load(); setError(e.response?.data?.detail || t('common.error')); return; }
    load();
  };

  if (!data) return error ? <Alert type="error" message={error} /> : <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>;
  const linked = (slug) => data.tenants.filter(x => x.slug === slug);
  const anyBusy = Object.keys(busy).length > 0;
  const columns = [
    { key: 'name', label: t('itventar.client'), render: f => <div><div className="text-gray-200">{f.name}</div><div className="text-xs text-gray-500">{f.host}</div></div> },
    { key: 'state', label: t('itventar.state'), render: f => (busy[f.slug] ? <span className="inline-flex items-center gap-2 text-sm text-gray-400"><Spinner size={13} />{t(`itventar.busy.${busy[f.slug]}`)}</span> : <Badge color={STATE[f.state] || 'gray'}>{t(`itventar.states.${f.state.replace(' ', '_')}`)}</Badge>) },
    { key: 'tenant', label: t('itventar.tenant'), sortable: false, render: f => (linked(f.slug).length ? linked(f.slug).map(x => (
      <div key={x.id} className="flex items-center gap-1.5 text-sm"><span className="w-2.5 h-2.5 rounded-full" style={{ background: x.color }} />{x.name}{!x.main && <span className="text-xs text-gray-600">{t('itventar.firms.single')}</span>}
        <button className="btn-ghost py-0.5 px-1.5" title={t('itventar.unlink')} onClick={() => setAsk({ action: x.inventory ? 'unlinkOriginal' : 'unlink', firm: f, tenant: x })}><Unlink size={12} /></button></div>
    )) : <span className="text-gray-600">—</span>) },
    { key: 'version', label: t('itventar.version'), render: f => <span className={older(f.version, data.minVersion) ? 'text-red-400' : older(f.version, list.installed) ? 'text-yellow-400' : ''}>{f.version}</span> },
    { key: 'size', label: t('itventar.size'), render: f => `${Math.max(1, Math.round(f.size / 1048576))} MB` },
    { key: 'lastBackup', label: t('itventar.lastBackup'), render: f => (data.backups[f.slug] ? <span className={data.backupProblems[f.slug] || data.backupProblems['*'] ? 'text-red-400' : ''} title={data.backupProblems[f.slug] || data.backupProblems['*']}>{when(data.backups[f.slug])}</span> : <span className="text-yellow-400">{t('itventar.never')}</span>) },
    { key: 'actions', label: '', sortable: false, render: f => {
      const b = (action, Icon, onClick, cls = '') => <button className={`btn-ghost py-1 px-2 disabled:opacity-30 ${cls}`} disabled={anyBusy} title={t(`itventar.act.${action}`)} onClick={onClick}><Icon size={14} /></button>;
      return (
        <div className="flex justify-end">
          {older(f.version, list.installed) && b('upgrade', ArrowUpCircle, () => setAsk({ action: 'upgrade', firm: f }), 'text-yellow-400')}
          {f.state === 'ugasen' ? b('start', Play, () => act(f.slug, 'start')) : b('stop', Square, () => setAsk({ action: 'stop', firm: f }))}
          {b(linked(f.slug).length ? 'firms' : 'link', linked(f.slug).length ? Building2 : Link2, () => setModal({ kind: linked(f.slug).some(x => x.main) ? 'firms' : 'link', firm: f }))}
          {(list.hostApi || 0) >= 2 && b('backup', DatabaseBackup, () => act(f.slug, 'backup'))}
          {b('password', KeyRound, () => setAsk({ action: 'password', firm: f }))}
          {!manual && b('delete', Trash2, () => setModal({ kind: 'delete', slug: f.slug, name: f.name }), 'text-red-500 hover:text-red-400')}
        </div>
      );
    } },
  ];
  const npm = { host: data.host };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between sticky top-0 z-10 py-2 page-bar">
        <div>
          <h1 className="text-lg font-semibold text-gray-100">{t('itventar.title')}</h1>
          <p className="text-sm text-gray-500">{list ? `${t('itventar.count', { count: list.firms.length })} · ${t('itventar.installed', { version: list.installed })}` : t('itventar.subtitle')}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {fresh && !manual && <button className="btn-primary" disabled={anyBusy} onClick={() => setAsk({ action: 'update' })}>{busy._server ? <Spinner size={14} /> : <CloudUpload size={15} />} {t(busy._server ? 'itventar.busy.update' : 'itventar.update', { version: fresh })}</button>}
          {outdated.length > 0 && <button className="btn-secondary" disabled={anyBusy} onClick={() => setAsk({ action: 'upgradeAll' })}><ArrowUpCircle size={15} /> {t('itventar.upgradeAll', { n: outdated.length })}</button>}
          {data.host && <button className="btn-secondary" title={t('itventar.refresh')} onClick={load}><RefreshCw size={15} /></button>}
          <button className="btn-secondary" title={t('itventar.settings')} onClick={() => setModal({ kind: 'host' })}><Settings size={15} /></button>
          {data.host && <Link className="btn-secondary" to="/admin/backup?tab=itventar"><DatabaseBackup size={15} /> {t('itvBackup.open')}</Link>}
          {list && <button className="btn-primary" disabled={anyBusy} onClick={() => setModal({ kind: 'new' })}><Plus size={15} /> {t('itventar.new')}</button>}
        </div>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {note && <Alert type="success" message={note} onClose={() => setNote('')} />}
      {manual && data.available && <Alert type="info" message={t('itventar.firstManual', { version: data.available })} />}
      {!data.host || (!data.connected && !list) ? (
        <div className="card max-w-3xl"><HostForm data={data} onDone={load} /></div>
      ) : !list ? (!error && <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>) : list.firms.length === 0 ? (
        <Empty icon={ClipboardList} title={t('itventar.none')} subtitle={t('itventar.noneSub')} action={<button className="btn-primary" onClick={() => setModal({ kind: 'new' })}><Plus size={14} /> {t('itventar.new')}</button>} />
      ) : (
        <div className="card p-0 overflow-hidden"><Table resizeKey="itventar" columns={columns} rows={list.firms.map(f => ({ ...f, id: f.slug }))} /></div>
      )}
      {list && data.tenants.filter(x => x.slug && x.inventory).map(x => (
        <div key={x.id} className="card flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <div className="text-sm text-gray-200">{t('itventar.oldCopy.title', { tenant: x.name })}</div>
            <p className="text-sm text-gray-500 mt-0.5">{t('itventar.oldCopy.text', { when: new Date(x.linkedAt).toLocaleDateString('sr-Latn-RS', { day: 'numeric', month: 'numeric', year: 'numeric' }), items: items(t, x.inventory) })}</p>
          </div>
          <button className="btn-secondary" disabled={anyBusy} onClick={() => setAsk({ action: 'original', tenant: x })}><Trash2 size={14} /> {t('itventar.oldCopy.delete')}</button>
        </div>
      ))}
      {list?.archived?.length > 0 && (
        <div className="card space-y-1.5">
          <div className="text-sm text-gray-400">{t('itventar.archived')}</div>
          {list.archived.map(a => (
            <div key={a} className="flex items-center justify-between gap-2 text-sm text-gray-300">{a}
              {!manual && <button className="btn-ghost py-1 px-2 text-red-500 hover:text-red-400" disabled={anyBusy} title={t('itventar.act.delete')} onClick={() => setModal({ kind: 'delete', slug: a, name: a })}><Trash2 size={14} /></button>}</div>
          ))}
        </div>
      )}

      <Modal open={modal?.kind === 'host'} onClose={() => setModal(null)} size="xl" title={t('itventar.settings')}>{modal?.kind === 'host' && <HostForm data={data} onDone={load} />}</Modal>
      <Modal open={modal?.kind === 'new'} onClose={() => setModal(null)} title={t('itventar.new')}>
        {modal?.kind === 'new' && <NewForm tenants={data.tenants} domain={list?.domain || 'itventar.rs'} onClose={() => setModal(null)} onDone={r => { setModal({ kind: 'secret', r }); load(); }} />}
      </Modal>
      <Modal open={modal?.kind === 'link'} onClose={() => setModal(null)} title={modal?.firm ? `${t('itventar.link')}: ${modal.firm.name}` : ''}>
        {modal?.kind === 'link' && <LinkForm firm={modal.firm} tenants={data.tenants} onClose={() => setModal(null)} onDone={(moved) => { setModal(null); if (moved) setNote(t('itventar.moved', { items: items(t, moved) })); load(); }} />}
      </Modal>
      <Modal open={modal?.kind === 'firms'} onClose={() => setModal(null)} size="lg" title={modal?.firm ? t('itventar.firms.title', { name: modal.firm.name }) : ''}>
        {modal?.kind === 'firms' && <Companies firm={modal.firm} tenants={data.tenants} onChanged={load} onUnlink={x => { setModal(null); setAsk({ action: x.inventory ? 'unlinkOriginal' : 'unlink', firm: modal.firm, tenant: x }); }} />}
      </Modal>
      <Modal open={modal?.kind === 'delete'} onClose={() => setModal(null)} title={modal?.kind === 'delete' ? t('itventar.del.title', { name: modal.name }) : ''}>
        {modal?.kind === 'delete' && <DeleteForm slug={modal.slug} name={modal.name} tenants={linked(modal.slug)} onClose={() => setModal(null)} onDone={() => { setNote(t('itventar.del.done', { name: modal.name })); setModal(null); load(); }} />}
      </Modal>
      <Modal open={modal?.kind === 'secret'} onClose={() => setModal(null)} title={t('itventar.access')}>{modal?.kind === 'secret' && <Secret r={modal.r} npmPort={npm} onClose={() => setModal(null)} />}</Modal>
      <ConfirmDialog open={!!ask} danger={['stop', 'original'].includes(ask?.action)} title={ask ? t(`itventar.ask.${ask.action}.title`) : ''}
        message={ask ? t(`itventar.ask.${ask.action}.msg`, { name: ask.firm?.name, tenant: ask.tenant?.name, items: items(t, ask.tenant?.inventory), version: ask.action === 'update' ? fresh : list?.installed, n: ask.action === 'update' ? list?.firms.length : outdated.length }) : ''}
        onCancel={() => setAsk(null)} onConfirm={() => { const a = ask; setAsk(null); if (a.action.startsWith('unlink')) unlink(a.tenant); else if (a.action === 'original') dropOriginal(a.tenant); else if (a.action === 'update') update(); else if (a.action === 'upgradeAll') upgradeAll(); else act(a.firm.slug, a.action); }} />
    </div>
  );
}
