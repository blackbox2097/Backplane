// src/pages/services/Domains.jsx -- DOMAINS_V1 (23.12.2026)
// Domeni: istek registracije i mejl zapisi. Lista dolazi iz sajtova i servisa (services/domains.py); rucno samo domen bez servisa.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AtSign, ChevronDown, ChevronRight, Edit, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import ws from '../../services/ws';
import useAuthStore from '../../store/authStore';
import { Alert, COL_SPACER, ColumnsResetButton, ConfirmDialog, DateInput, Empty, ExpandPanel, Modal, ModalFooter, ResizeTh, Select, Spinner, StatusBadge,
  useClosing, useColumnWidths, useRowFocus } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import msgT from '../../utils/msgText';
import { fmtDate, fmtDateTime } from '../../utils/dates';

const STATUSES = ['online', 'warning', 'offline', 'unknown'];
const RECORDS = ['mx', 'spf', 'dkim', 'dmarc'];
const TONE = { ok: 'badge-green', warn: 'badge-yellow', bad: 'badge-red', none: 'badge-gray opacity-60', unknown: 'badge-gray' };
const DOT = { ok: 'bg-green-500', warn: 'bg-yellow-500', bad: 'bg-red-500', none: 'bg-gray-700', unknown: 'bg-gray-500' };
const daysCls = d => (d < 0 ? 'text-red-400' : d <= 30 ? 'text-yellow-400' : 'text-gray-300');

function mailText(t, k, m) {
  if (m.c === 'unknown') return t('domains.mail.unknown');
  return t(`domains.mail.${k}.${m.c}`, { n: m.n, sel: (m.sel || []).join(', ') });
}

function DomainForm({ domain, tenantId, onSave, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ name: '', active: domain?.active ?? true, emails: (domain?.emails || '').replaceAll(',', ', '), dkim: (domain?.dkimSelectors || '').replaceAll(',', ', '), expires: domain?.expiresManual || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const askDate = domain && !domain.fromRegistry && (domain.whoisAt || domain.whoisError || domain.expiresManual);
  const save = async () => {
    if (!domain && !f.name.trim()) { setError(t('domains.form.nameRequired')); return; }
    setSaving(true); setError('');
    const body = { name: f.name, active: f.active, emails: f.emails, dkimSelectors: f.dkim, expiresManual: f.expires || null };
    try {
      if (domain) await api.put(`/tenants/${tenantId}/domains/${domain.id}`, body); else await api.post(`/tenants/${tenantId}/domains`, body);
      onSave();
    } catch (e) { const d = e.response?.data?.detail; setError(typeof d === 'string' ? d : t('domains.form.saveError')); setSaving(false); }
  };
  const field = (label, hint, el) => <div><label className="label">{label}</label>{el}<p className="text-xs text-gray-500 mt-1">{hint}</p></div>;
  return (
    <div className="space-y-4">
      {error && <Alert type="error" message={error} />}
      {domain ? (
        <div>
          <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
            <input type="checkbox" className="accent-brand-500 w-4 h-4" checked={f.active} onChange={e => set('active', e.target.checked)} /> {t('domains.form.active')}
          </label>
          <p className="text-xs text-gray-500 mt-1 ml-6">{t('domains.form.activeHint')}</p>
        </div>
      ) : field(t('domains.form.name'), t('domains.form.nameHint'), <input className="input" autoFocus value={f.name} onChange={e => set('name', e.target.value)} placeholder="firma.rs" />)}
      {f.active && <>
        {field(t('domains.form.emails'), t('domains.form.emailsHint'), <input className="input" value={f.emails} onChange={e => set('emails', e.target.value)} placeholder="ime@firma.rs" />)}
        {askDate && field(t('domains.form.expires'), t('domains.form.expiresHint'), <DateInput value={f.expires} onChange={e => set('expires', e.target.value)} />)}
        {field(t('domains.form.dkim'), t('domains.form.dkimHint'), <input className="input" value={f.dkim} onChange={e => set('dkim', e.target.value)} />)}
      </>}
      <ModalFooter>
        <button className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={14} /> : domain ? t('common.saveChanges') : t('domains.add')}</button>
      </ModalFooter>
    </div>
  );
}

function Changes({ tenantId, id, stamp }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let off = false;
    api.get(`/tenants/${tenantId}/domains/${id}/changes`).then(r => { if (!off) setRows(r.data); }).catch(() => { if (!off) setRows(x => x || []); });
    return () => { off = true; };
  }, [tenantId, id, stamp]);
  if (!rows) return <Spinner size={14} />;
  if (!rows.length) return <p className="text-gray-600">{t('domains.d.noChanges')}</p>;
  return (
    <ul className="space-y-1 max-h-56 overflow-y-auto">
      {rows.map(r => (
        <li key={`${r.at}${r.action}`} className="flex gap-3">
          <span className="text-gray-600 whitespace-nowrap">{fmtDateTime(r.at)}</span>
          <span className="text-gray-300 min-w-0 break-words [overflow-wrap:anywhere]">
            {r.changes ? r.changes.map(c => <span key={c.what} className="block">{msgT(`${c.what}: ${c.old} -> ${c.new}`)}</span>) : msgT(r.reason) || t(`domains.ch.${r.action}`)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Details({ d, tenantId }) {
  const { t } = useTranslation();
  if (!d.active) return <p className="text-xs text-gray-500">{t('domains.d.off')}</p>;
  const rec = d.records || {}, dash = <span className="text-gray-600">—</span>;
  const val = { mx: rec.mx, spf: rec.spf, dmarc: rec.dmarc };
  const H = ({ children }) => <p className="text-gray-400 font-medium mb-1.5">{children}</p>;
  const when = v => (v ? fmtDateTime(v) : '—');
  const errs = [d.whoisError, d.dnsError].filter(Boolean);
  return (
    <div className="space-y-4 text-xs">
      {d.error && <div className="text-yellow-400">{msgT(d.error)}</div>}
      {d.pending.length > 0 && <div className="text-yellow-400">{t('domains.d.pending', { what: d.pending.map(x => x.toUpperCase()).join(', ') })}</div>}
      {errs.map(e => <div key={e} className="text-yellow-400">{msgT(e)}</div>)}
      {d.registered && !d.expiresOn && <div className="text-yellow-400">{t('domains.d.noExpiry')}</div>}
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="space-y-4 min-w-0">
          <div>
            <H>{t('domains.d.registration')}</H>
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-gray-500">
              {[['registrar', d.registrar], ['registered', d.registeredOn && fmtDate(d.registeredOn)],
                ['expires', d.expiresOn && `${fmtDate(d.expiresOn)}${d.fromRegistry ? '' : ` (${t('domains.byHand')})`}`],
                ['registryStatus', d.registryStatus.join(', ')], ['ns', rec.ns?.length ? rec.ns.map(x => <span key={x} className="block">{x}</span>) : null],
                ['mailTo', d.emails ? d.emails.replaceAll(',', ', ') : t('domains.d.tenantMail')]].map(([k, v]) => (
                <React.Fragment key={k}><dt>{t(`domains.d.${k}`)}</dt><dd className="text-gray-200 break-words">{v || dash}</dd></React.Fragment>
              ))}
            </dl>
          </div>
          <div>
            <H>{t('domains.d.services')}</H>
            {d.services.length ? <ul className="space-y-1">{d.services.map(s => (
              <li key={s.id} className="flex items-center gap-2 min-w-0">
                <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${{ online: 'bg-green-500', warning: 'bg-yellow-500', offline: 'bg-red-500' }[s.status] || 'bg-gray-600'}`} />
                <Link className="text-brand-400 hover:text-brand-300 truncate" to={`/services?focus=${s.id}`} title={s.target}>{s.name}</Link>
              </li>
            ))}</ul> : <p className="text-gray-600">{t('domains.d.noServices')}</p>}
          </div>
        </div>
        <div className="min-w-0">
          <H>{t('domains.d.mail')}</H>
          {d.mail ? <ul className="space-y-2.5">{RECORDS.map(k => (
            <li key={k} className="flex gap-3">
              <span className={`${TONE[d.mail[k].s]} w-16 justify-center flex-shrink-0 self-start`}>{k.toUpperCase()}</span>
              <div className="min-w-0 pt-px">
                <div className="text-gray-300">{mailText(t, k, d.mail[k])}</div>
                {(val[k] || []).filter(x => x.trim() !== '0').map(x => <div key={x} className="text-gray-500 font-mono text-[11px] [overflow-wrap:anywhere]">{x}</div>)}
              </div>
            </li>
          ))}</ul> : dash}
        </div>
      </div>
      <div><H>{t('domains.d.changes')}</H><Changes tenantId={tenantId} id={d.id} stamp={d.dnsAt} /></div>
      <p className="text-gray-600">{t('domains.d.checked', { whois: when(d.whoisAt), dns: when(d.dnsAt) })}</p>
    </div>
  );
}

const ORDER = ['expand', 'name', 'status', 'expires', 'registrar', 'mail', 'services', COL_SPACER, 'actions'];
const WIDTHS = { expand: 28, name: 190, status: 170, expires: 130, registrar: 150, mail: 230, services: 90, actions: 100 };

export default function Domains() {
  const { t } = useTranslation();
  const { activeTenant, hasPerm } = useAuthStore();
  const tenantId = activeTenant?.id;
  const canManage = hasPerm('perm_services_manage');
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);         // null | {} (nov) | { domain }
  const [del, setDel] = useState(null);
  const [delError, setDelError] = useState('');
  const [checking, setChecking] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [closing, closeRow] = useClosing();
  const current = useRef(tenantId);
  current.current = tenantId;

  const load = useCallback(async () => {
    if (!tenantId) return;
    try {
      const { data } = await api.get(`/tenants/${tenantId}/domains`);
      if (current.current !== tenantId) return;      // tenant je promenjen dok je odgovor stizao
      setItems(data);
    } catch {}
    setLoading(false);
  }, [tenantId]);
  useEffect(() => { load(); const i = setInterval(load, 60000); return () => clearInterval(i); }, [load]);
  useRowFocus(!loading, id => setExpanded(id));
  const later = useRef(null);
  useEffect(() => {
    const off = ws.on('domain_status', d => {
      if (d.tenantId === current.current && !later.current) later.current = setTimeout(() => { later.current = null; load(); }, 1000);
    });
    return () => { off(); clearTimeout(later.current); later.current = null; };
  }, [load]);

  const checkNow = async d => {
    setChecking(d.id);
    try { const { data } = await api.post(`/tenants/${tenantId}/domains/${d.id}/check`); setItems(prev => prev.map(x => (x.id === d.id ? data : x))); } catch {}
    finally { setChecking(null); }
  };
  const remove = async () => {
    const d = del;
    setDel(null);
    try { await api.delete(`/tenants/${tenantId}/domains/${d.id}`); setDelError(''); }
    catch (e) { setDelError(e.response?.data?.detail || t('common.deleteFailed')); }
    load();
  };
  const q = query.trim().toLowerCase(), status = params.get('status') || '';
  const setStatus = v => setParams(p => { const n = new URLSearchParams(p); if (v) n.set('status', v); else n.delete('status'); return n; });
  // prvi onaj koji pre istice; bez datuma, pa oni koji se ne prate, idu na kraj
  const filtered = useMemo(() => items.filter(d => (!status || (d.active && d.status === status)) && (!q || [d.name, d.registrar, d.emails].some(v => v && v.toLowerCase().includes(q))))
    .sort((a, b) => b.active - a.active || (a.days ?? 1e9) - (b.days ?? 1e9) || a.name.localeCompare(b.name)), [items, q, status]);
  const colw = useColumnWidths('domains', WIDTHS, { filler: COL_SPACER, fixed: ['expand', 'actions'], deps: [filtered, expanded, closing] });
  if (loading) return <Spinner />;
  const addButton = canManage && <button className="btn btn-primary flex-shrink-0 whitespace-nowrap" onClick={() => setModal({})}><Plus size={16} /> {t('domains.add')}</button>;
  const dash = <span className="text-gray-600">—</span>;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap sticky top-0 z-10 py-2 page-bar">
        <h1 className="text-xl font-semibold">{t('domains.title')}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Select className="input py-1.5 text-sm w-40 flex-shrink-0 glass" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">{t('common.allStatuses')}</option>
            {STATUSES.map(k => <option key={k} value={k}>{t(`domains.st.${k}`)}</option>)}
          </Select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
            <input className="input pl-8 py-1.5 text-sm w-44 glass" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <ColumnsResetButton colw={colw} />
          {addButton}
        </div>
      </div>
      <HelpBox topic="domains" />
      {delError && <Alert type="error" message={delError} onClose={() => setDelError('')} />}

      {!items.length ? <Empty icon={AtSign} title={t('domains.emptyTitle')} subtitle={t('domains.emptySubtitle')} action={addButton} />
        : !filtered.length ? <Empty icon={Search} title={t('common.noResults')} subtitle={q ? t('servers.noMatchSearch', { q: query }) : t('domains.noMatchFilter')} /> : (
        <div className="card p-0 overflow-hidden"><div className="overflow-x-auto" ref={colw.rootRef}>
          <table className="w-full text-sm table-fixed" style={{ minWidth: colw.tableMinWidth }}>
            <colgroup>{ORDER.map(k => <col key={k} style={{ width: colw.width(k) }} />)}</colgroup>
            <thead>
              <tr className="border-b border-gray-800">
                <ResizeTh colw={colw} k="expand" />
                {['name', 'status', 'expires', 'registrar', 'mail', 'services'].map(k => <ResizeTh key={k} colw={colw} k={k}>{t(`domains.col.${k}`)}</ResizeTh>)}
                <th /><ResizeTh colw={colw} k="actions" />
              </tr>
            </thead>
            <tbody>
              {filtered.map(d => {
                const isOpen = expanded === d.id, isClosing = closing.has(d.id);
                const toggle = () => (isOpen ? !isClosing && closeRow(d.id, () => setExpanded(e => (e === d.id ? null : e))) : setExpanded(d.id));
                return (
                  <React.Fragment key={d.id}>
                    <tr data-row-id={d.id} className={`border-b border-gray-800/50 cursor-pointer hover:bg-gray-800/50 transition-colors ${d.active ? '' : 'opacity-50'}`} onClick={toggle}>
                      <td className="py-2.5 pl-3 text-gray-500">{isOpen && !isClosing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                      <td className="py-2.5 px-3"><div className="text-gray-200 font-medium truncate" title={d.name}><span data-cw="name" className="inline-block w-max">{d.name}</span></div></td>
                      <td className="py-2.5 px-3">
                        <div data-cw="status" className="w-max"><StatusBadge status={d.status} label={d.active ? t(`domains.st.${d.status}`) : t('domains.notWatched')} /></div>
                        {d.status === 'offline' && d.error && <div className="text-xs text-gray-500 mt-0.5 truncate" title={msgT(d.error)}>{msgT(d.error)}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-xs"><div data-cw="expires" className="w-max">
                        {d.expiresOn ? <>
                          <div className={daysCls(d.days)}>{d.days < 0 ? t('services.expired') : t('services.days', { count: d.days })}</div>
                          <div className="text-gray-600">{fmtDate(d.expiresOn)}</div>
                        </> : d.active && d.registered ? <span className="text-yellow-400">{t('domains.noDate')}</span> : dash}
                      </div></td>
                      <td className="py-2.5 px-3 text-xs text-gray-400"><div className="truncate" title={d.registrar || ''}><span data-cw="registrar" className="inline-block w-max">{d.registrar || dash}</span></div></td>
                      <td className="py-2.5 px-3 text-xs"><div data-cw="mail" className="flex items-center gap-3 w-max">
                        {d.active && d.mail ? RECORDS.map(k => (
                          <span key={k} className={`flex items-center gap-1 ${d.mail[k].s === 'none' ? 'text-gray-600' : 'text-gray-400'}`} title={`${t(`domains.legend.${d.mail[k].s}`)}: ${mailText(t, k, d.mail[k])}`}>
                            <span className={`w-2 h-2 rounded-full ${DOT[d.mail[k].s]}`} />{k.toUpperCase()}
                          </span>
                        )) : dash}
                      </div></td>
                      <td className="py-2.5 px-3 text-xs text-gray-400"><div data-cw="services" className="w-max" title={d.services.map(s => s.name).join('\n')}>{d.services.length || dash}</div></td>
                      <td />
                      <td className="py-2.5 px-3" onClick={e => e.stopPropagation()}>
                        <div data-cw="actions" className="flex items-center gap-1 w-max ml-auto">
                          {d.active && <button className="btn-ghost p-1.5" title={t('domains.checkNow')} onClick={() => checkNow(d)} disabled={checking === d.id}>{checking === d.id ? <Spinner size={14} /> : <RefreshCw size={14} />}</button>}
                          {canManage && <button className="btn-ghost p-1.5" title={t('common.edit')} onClick={() => setModal({ domain: d })}><Edit size={14} /></button>}
                          {canManage && !d.services.length && <button className="btn-ghost p-1.5 text-red-400" title={t('common.delete')} onClick={() => setDel(d)}><Trash2 size={14} /></button>}
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-gray-800/50 bg-gray-900/40"><td /><td colSpan={ORDER.length - 1} className="px-3">
                        <ExpandPanel closing={isClosing} className="py-3"><Details d={d} tenantId={tenantId} /></ExpandPanel>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div></div>
      )}

      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.domain ? t('common.editTitle', { name: modal.domain.name }) : t('domains.add')}>
        {modal && <DomainForm domain={modal.domain} tenantId={tenantId} onSave={() => { setModal(null); load(); setTimeout(load, 4000); }} onClose={() => setModal(null)} />}
      </Modal>
      <ConfirmDialog open={!!del} danger title={t('domains.deleteTitle')} message={t('domains.deleteMsg', { name: del?.name })} onConfirm={remove} onCancel={() => setDel(null)} />
    </div>
  );
}
