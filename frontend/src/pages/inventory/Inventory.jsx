// src/pages/inventory/Inventory.jsx -- INVENTORY_V1 (16.12.2026): inventar opreme po tenantu; INVENTORY_KINDS_V1: tab po vrsti
import React, { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { ArrowRightLeft, Plus, Search, Boxes, Layers, Pencil, Trash2, Copy, Upload, ListTree, User, MapPin, FileText, Building2, SlidersHorizontal, Undo2, Archive, CheckSquare } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import ws from '../../services/ws';
import useAuthStore from '../../store/authStore';
import { Alert, Badge, ConfirmDialog, Empty, Modal, Select, Spinner, Table, Tabs, usePhone, useTablet } from '../../components/ui';
import HelpBox from '../../components/HelpBox';
import DeviceForm from './DeviceForm';
import RefsModal from './RefsModal';
import ImportModal from './ImportModal';
import ExportMenu from './ExportMenu';   // INVENTORY_EXCEL_V2
import DocumentForm from './DocumentForm';   // INVENTORY_DOCS_V1
import Documents from './Documents';
import CompanyModal from './CompanyModal';
import Parts, { Moves, isLow } from './Parts';   // INVENTORY_PARTS_V1
import Licenses, { DeviceLicenses } from './Licenses';   // INVENTORY_LICENSES_V1
import Purchases, { fmtSize } from './Purchases';   // INVENTORY_PURCHASES_V1
import MoveModal, { canMove } from './MoveModal';   // INVENTORY_FIRMS_V1
import WriteoffModal, { offReady, offSteps } from './Writeoff';   // INVENTORY_WRITEOFF_V1
import AllFirms from './AllFirms';
import { openPdf, openUrl } from './documents';
import { buildWorkbook } from '../../utils/inventoryXlsx';
import { CATS, DATES, GROUPS, KINDS, OFF, OFF_TABS, SPECS, STATUSES, catOf, isOff, fieldKey, fmtDay, groupOf, manyKinds, specList } from '../../utils/inventoryKinds';

export const STATUS_COLOR = { assigned: 'green', free: 'blue', service: 'yellow', writeoff: 'orange', retired: 'gray', moved: 'gray' };
const GONE = [...OFF, 'moved'];      // nisu u upotrebi: bez zaduzivanja i van brojeva
const OFF_OF = Object.fromEntries(OFF_TABS);      // podtab -> status
const DASH = <span className="text-gray-600">—</span>;

// Kartica na telefonu: ID je glavni (isti je na nalepnici), ispod je sta je to. Bez ID-a glavni je model.
export function cardHead(d, t, ...more) {
  const name = (d.kind === 'BR' ? [d.model, d.manufacturer].filter(Boolean).join(' · ') : [d.manufacturer, d.model].filter(Boolean).join(' ')) || t(`inventory.kind.${d.kind}`);
  const rest = more.filter(x => x && x !== name).join(' · ');
  return { title: d.assetId || name, sub: <>{d.assetId && <span className="block text-sm text-gray-300">{name}</span>}{rest}</> };
}

export function Holder({ name, kind }) {
  if (!name) return DASH;
  const Icon = kind === 'place' ? MapPin : User;
  return <span className="inline-flex items-center gap-1.5"><Icon size={13} className="text-gray-500 flex-shrink-0" />{name}</span>;
}

function Details({ base, device, partsStamp, licStamp, buy, canManage, onDoc, onMove, onOff, onError }) {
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
        <div>{t(fieldKey(device.kind, 'serialNumber'))}: {device.serialNumber ? <span className="text-gray-200">{device.serialNumber}</span> : DASH}</div>
        <div>{t('inventory.f.enteredOn')}: {device.enteredOn ? <span className="text-gray-200">{fmtDay(device.enteredOn)}</span> : DASH}</div>
        <div>{t('inventory.buy.one')}: {!device.purchaseId ? DASH : canManage && buy?.fileName
          ? <button className="text-brand-400 hover:text-brand-300" title={t('inventory.buy.openFile')} onClick={() => openUrl(`${base}/purchases/${buy.id}/file`).catch(() => onError(t('inventory.doc.pdfError')))}>{device.purchase}</button>
          : <span className="text-gray-200">{device.purchase}</span>}</div>
        <div>{t('inventory.f.notes')}: {device.notes ? <span className="text-gray-200 whitespace-pre-line">{device.notes}</span> : DASH}</div>
        {isOff(device) && <>
          <div>{t('inventory.off.markedOn')}: {device.writeoffOn ? <span className="text-gray-200">{fmtDay(device.writeoffOn)}</span> : DASH}</div>
          {device.status === 'retired' && <div>{t('inventory.off.date')}: {device.retiredOn ? <span className="text-gray-200">{fmtDay(device.retiredOn)}</span> : DASH}</div>}
          <div>{t('inventory.off.note')}: {device.writeoffNote ? <span className="text-gray-200">{device.writeoffNote}</span> : DASH}</div>
        </>}
        {device.movedFirm && <div className="text-gray-300">{t(device.status === 'moved' ? 'inventory.firm.wentTo' : 'inventory.firm.cameFrom', { firm: device.movedFirm, day: fmtDay(device.movedOn) })}</div>}
        {canManage && device.status !== 'moved' && (
          <div className="flex flex-wrap gap-2 pt-1.5">
            {!isOff(device) && <><button className="btn-secondary py-1 px-2.5 text-xs" onClick={() => onDoc('issue', device)}><FileText size={13} /> {t('inventory.doc.issueThis')}</button>
            {device.holder && <button className="btn-secondary py-1 px-2.5 text-xs" onClick={() => onDoc('return', device)}><Undo2 size={13} /> {t('inventory.doc.returnThis')}</button>}
            {onMove && <button className="btn-secondary py-1 px-2.5 text-xs" disabled={!canMove(device)} title={canMove(device) ? undefined : t('inventory.firm.returnFirst')} onClick={() => onMove(device)}><ArrowRightLeft size={13} /> {t('inventory.firm.move')}</button>}</>}
            {offSteps(device).map(([to, Icon, k]) => (
              <button key={to} className="btn-secondary py-1 px-2.5 text-xs" disabled={!offReady(device)} title={offReady(device) ? undefined : t('inventory.off.returnFirst')} onClick={() => onOff(to, [device])}><Icon size={13} /> {t(`inventory.off.${k}`)}</button>
            ))}
          </div>
        )}
      </div>
      <div>
        <div className="text-gray-400 mb-1">{t('inventory.history')}</div>
        {!hist ? <Spinner size={14} /> : hist.length === 0 ? <div className="text-gray-600">{t('inventory.noHistory')}</div> : (
          <ul className="space-y-1">
            {hist.map(h => (
              <li key={h.id} className="flex flex-wrap gap-x-3 text-gray-300">
                <Holder name={h.holder} kind={h.holderKind} />
                <span className="text-gray-500">{period(h)}</span>
                {[[h.issueDocId, h.issueDoc, 'issue'], [h.returnDocId, h.returnDoc, 'return']].filter(x => x[0]).map(([id, n, k]) => (
                  <button key={id} className="text-brand-400 hover:text-brand-300" title={t('inventory.doc.open')}
                    onClick={() => openPdf(base, id).catch(() => onError(t('inventory.doc.pdfError')))}>{t(`inventory.doc.${k}`)} {n}</button>
                ))}
                {(h.location || h.department) && <span className="text-gray-600">{[h.location, h.department].filter(Boolean).join(' · ')}</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 empty:hidden"><Moves byDevice url={`${base}/devices/${device.id}/parts`} stamp={partsStamp} /></div>
        <div className="mt-3 empty:hidden"><DeviceLicenses url={`${base}/devices/${device.id}/licenses`} stamp={licStamp} /></div>
      </div>
    </div>
  );
}

// TAB_FIRST_V1: klik odmah pomera marker, a lista se menja tek kad on skoro stigne (u WAIT predje oko 98% puta). Crtanje velike liste zauzme
// pregledac, pa bi marker inace stao na pola. Zato je izbor ovde, u maloj komponenti: klik ne crta ponovo celu stranu.
// INVENTORY_GROUPS_V1: grupa pamti poslednju otvorenu vrstu; drugi red ostaje iscrtan dok se skuplja
const WAIT = 240;
function TabBar({ value, onChange, onLeave, tabCount }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState(value);
  const timer = useRef(null);
  useEffect(() => { clearTimeout(timer.current); setTab(value); }, [value]);      // promena spolja (pretraga, veza ka tabu)
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = (k) => {
    setTab(k); clearTimeout(timer.current); onLeave(k !== value);
    timer.current = setTimeout(() => onChange(k), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : WAIT);
  };
  const group = groupOf(tab), lastTab = useRef({}), lastGroup = useRef(group);
  const inGroup = GROUPS.find(([g]) => g === group)?.[1];
  if (inGroup) { lastTab.current[group] = tab; lastGroup.current = group; }
  const subTabs = GROUPS.find(([g]) => g === lastGroup.current)?.[1] || [];
  const openGroup = (g) => {
    const cats = GROUPS.find(([x]) => x === g)?.[1];
    if (g !== group) pick(cats ? lastTab.current[g] || cats.find(c => tabCount(c)) || cats[0] : g);
  };
  const groupItem = ([g, cats]) => ({ key: g, label: t(`inventory.group.${g}`), count: cats.reduce((n, c) => n + tabCount(c), 0) });
  return (
    <div>
      <Tabs label={t('inventory.title')} value={group} onChange={openGroup} items={[
        ...GROUPS.filter(([g]) => g !== 'off').map(groupItem),
        ...['parts', 'licenses', 'purchases', 'docs'].map(k => ({ key: k, label: t(`inventory.tab.${k}`), count: tabCount(k) })),
        groupItem(GROUPS.find(([g]) => g === 'off'))]} />
      <div className="nav-collapse" data-open={inGroup ? '' : undefined} inert={inGroup ? undefined : ''}>
        <div className="overflow-hidden">
          <div className="pt-2"><Tabs key={lastGroup.current} quiet label={t(`inventory.group.${lastGroup.current}`)} value={inGroup ? tab : lastTab.current[lastGroup.current]} onChange={pick}
            items={subTabs.map(k => ({ key: k, label: t(`inventory.tab.${k}`), count: tabCount(k) }))} /></div>
        </div>
      </div>
    </div>
  );
}

export default function Inventory() {
  const { t, i18n } = useTranslation();
  const { activeTenant, tenants, hasPerm, user, multiFirm, setActiveTenant } = useAuthStore();
  const tenantId = activeTenant?.id;
  const canManage = hasPerm('perm_inventory_manage');
  // INVENTORY_FIRMS_V1: u ITventaru (multiFirm) firma = activeTenant, bira se u zaglavlju aplikacije. U Backplane-u povezan tenant
  // vidi sve firme klijenta: spisak daje /firms, a izabrana je deo adrese.
  const [pick, setPick] = useState({});           // { tenant, id }
  const [remoteFirms, setRemoteFirms] = useState({});   // { tenant, list }
  const firmId = pick.tenant === tenantId ? pick.id : '';
  const baseOf = (id) => (multiFirm ? `/tenants/${id}/inventory` : `/tenants/${tenantId}${id ? `/firms/${id}` : ''}/inventory`);
  const base = baseOf(multiFirm ? tenantId : firmId);
  const firms = multiFirm ? tenants.map(f => ({ id: f.id, name: f.name, mine: true, edit: user?.role === 'admin' || !!f.perm_inventory_manage })) : remoteFirms.tenant === tenantId ? remoteFirms.list : [];
  const firmNow = multiFirm ? tenantId : firmId || firms.find(f => f.first)?.id || '';
  const myFirms = firms.filter(f => f.mine);
  const targets = firms.filter(f => f.edit && f.id !== firmNow);
  const openFirm = (id) => (multiFirm ? setActiveTenant(tenants.find(f => f.id === id)) : setPick({ tenant: tenantId, id }));
  const [allFirms, setAllFirms] = useState(false);
  const [moving, setMoving] = useState(null);     // null | { device? } | { part } | { lic }
  const baseRef = useRef(base);
  baseRef.current = base;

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
  const phone = usePhone(), tablet = useTablet();
  const [sheet, setSheet] = useState(false);   // telefon i tablet: prozor sa filterima i redjim radnjama
  const [tab, setTab] = useState('PC');    // kategorija iz CATS, 'parts', 'licenses', 'purchases' ili 'docs'
  const [docs, setDocs] = useState([]);
  const [parts, setParts] = useState([]);
  const [lowOnly, setLowOnly] = useState(false);
  const [category, setCategory] = useState('');   // filter delova
  const [offKind, setOffKind] = useState('');    // filter vrste u otpisu
  const [marked, setMarked] = useState([]);      // oznaceni uredjaji u otpisu
  const [offModal, setOffModal] = useState(null); // null | { to, devices }
  const [noBuy, setNoBuy] = useState(false);      // INVENTORY_NOBUY_V1: samo stavke koje nisu vezane za nabavku
  const [licenses, setLicenses] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [buyForm, setBuyForm] = useState(null);   // null | { purchase? }
  const [licForm, setLicForm] = useState(null);   // null | { lic? }
  const [partForm, setPartForm] = useState(null); // null | { part? }
  const [company, setCompany] = useState(null);
  // ITVENTAR_HOST_V1: adresa ITventara koji vodi ovaj inventar (samo u Backplane-u); vazi samo za tenanta za kog je stigla,
  // da posle promene tenanta ne bi trazili firme i za onog koji nije povezan (INVENTORY_SWITCH_FIX)
  const [remoteOf, setRemoteOf] = useState({});   // { tenant, host }
  const remote = remoteOf.tenant === tenantId ? remoteOf.host : '';
  const oldRemote = remote && remoteOf.old ? remoteOf : null;   // ITVENTAR_OLD_V1: klijent ima stariju verziju od potrebne
  const [docForm, setDocForm] = useState(null); // null | { kind, device? }

  // silent = osvezavanje uzivo: ne brise poruku koju korisnik upravo cita
  const load = useCallback(async (silent) => {
    if (!tenantId) return;
    try {
      const [d, r, dc, co, pa, li, pu] = await Promise.all(['devices', 'refs', 'documents', 'company', 'parts', 'licenses', 'purchases'].map(x => api.get(`${base}/${x}`)));
      if (baseRef.current !== base) return;   // tenant ili firma promenjeni u medjuvremenu
      setDevices(d.data); setRefs(r.data); setDocs(dc.data); setCompany(co.data); setRemoteOf({ tenant: tenantId, host: co.headers['x-itventar'] || '', old: co.headers['x-itventar-old'], need: co.headers['x-itventar-new'] }); setParts(pa.data); setLicenses(li.data); setPurchases(pu.data); if (silent !== true) setError('');
    } catch (e) { if (silent !== true) setError(e.response?.data?.detail || t('inventory.loadError')); }
    setLoading(false);
  }, [tenantId, base, t]);
  useEffect(() => { setLoading(true); setDevices([]); setRefs([]); setDocs([]); setParts([]); setLicenses([]); setPurchases([]); setLowOnly(false); setCategory(''); setNoBuy(false); setLocation(''); setOffKind(''); setMarked([]); load(); }, [load]);
  useEffect(() => { setMarked([]); }, [tab]);

  // TAB_FIRST_V1: stara lista izbledi dok marker klizi (samo atribut, bez ponovnog crtanja), a nova izranja kao kartica
  const listBox = useRef(null);
  const fadeList = (out) => listBox.current?.toggleAttribute('data-out', out);
  useLayoutEffect(() => { fadeList(false); }, [tab]);

  // INVENTORY_LIVE_V1: izmena drugog korisnika (ili drugog taba) osvezava listu; i posle prekida veze
  useEffect(() => {
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => load(true), 300); };
    const off = [ws.on('inventory', d => { if (d.tenantId === tenantId) soon(); }), ws.on('connected', soon)];
    return () => { clearTimeout(timer); off.forEach(f => f()); };
  }, [load, tenantId]);

  useEffect(() => {
    if (!remote || multiFirm) return undefined;
    let off = false;
    api.get(`/tenants/${tenantId}/inventory/firms`).then(r => !off && setRemoteFirms({ tenant: tenantId, list: Array.isArray(r.data) ? r.data : [] }), () => {});
    return () => { off = true; };
  }, [remote, tenantId, multiFirm]);

  // izmene samog klijenta ne stizu kroz nas WebSocket, pa se povezan inventar osvezava povremeno
  useEffect(() => {
    if (!remote) return undefined;
    const timer = setInterval(() => { if (!document.hidden) load(true); }, 30000);
    return () => clearInterval(timer);
  }, [remote, load]);

  // ITVENTAR_NEWS_V1: veza ka tabu, npr. navigate('/', { state: { tab: 'WO' } })
  const link = useLocation();
  useEffect(() => { if (link.state?.tab) { setAllFirms(false); setTab(link.state.tab); } }, [link.key]);   // eslint-disable-line react-hooks/exhaustive-deps

  const cat = CATS.find(([c]) => c === tab);            // undefined = delovi, licence, nabavke ili dokumenti
  // filteri vaze za sve tabove; filter vrste samo za tab kome ta vrsta pripada (racunari, mrezni uredjaji)
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return devices.filter(d => {
      if (isOff(d) ? offKind && d.kind !== offKind : status === 'active' ? d.status === 'moved' : d.status !== status) return false;
      if (!isOff(d) && kind && catOf(d.kind) === catOf(kind) && d.kind !== kind) return false;
      if (location && d.location !== location) return false;
      if (noBuy && (d.purchaseId || d.movedFirm)) return false;      // racun prenetog je u drugoj firmi
      const text = [d.assetId, d.holder, d.location, d.department, d.manufacturer, d.model, d.serialNumber, ...specList(d, t), d.purchase, d.notes, d.writeoffNote]
        .filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [devices, status, kind, offKind, location, noBuy, query, t]);
  const off = OFF_TABS.find(([k]) => k === tab)?.[1];      // status otvorenog podtaba otpisa
  const inThisTab = useCallback(d => (off ? d.status === off : !isOff(d) && catOf(d.kind) === tab), [off, tab]);
  const inTab = useMemo(() => devices.filter(inThisTab), [devices, inThisTab]);
  const rows = useMemo(() => shown.filter(inThisTab), [shown, inThisTab]);
  const foundOff = query.trim() && cat ? OFF_TABS.map(([k, s]) => [k, shown.filter(d => d.status === s).length]).filter(([, n]) => n) : [];
  const picked = rows.filter(d => marked.includes(d.id));     // samo ono sto se vidi
  const tabCount = (k) => (k === 'docs' ? docs.length : k === 'parts' ? parts.length : k === 'licenses' ? licenses.filter(l => !l.movedOut).length : k === 'purchases' ? purchases.length : k in OFF_OF ? devices.filter(d => d.status === OFF_OF[k]).length : devices.filter(d => catOf(d.kind) === k && !GONE.includes(d.status)).length);
  const nLow = parts.filter(isLow).length;
  const partRows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return parts.filter(p => {
      if ((lowOnly && !isLow(p)) || (category && p.category !== category) || (location && p.location !== location)) return false;
      const text = [p.name, p.category, p.manufacturer, p.partNumber, p.serialNumber, p.location, p.notes].filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [parts, query, location, lowOnly, category]);
  const categories = useMemo(() => [...new Set(parts.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'sr')), [parts]);
  const licRows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return licenses.filter(l => {
      if (noBuy && (l.purchaseId || l.movedFirm)) return false;
      const text = [l.name, l.manufacturer, l.vendor, l.notes].filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [licenses, noBuy, query]);
  const buyRows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return purchases.filter(p => {
      const text = [p.vendor, p.number, fmtDay(p.purchasedOn), p.notes, p.fileName].filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [purchases, query]);
  const buySize = purchases.reduce((n, p) => n + (p.fileSize || 0), 0);
  const docRows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return docs.filter(d => {
      const text = [d.number, d.holder, d.createdBy, ...d.items.flatMap(i => [i.assetId, i.manufacturer, i.model])].filter(Boolean).join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [docs, query]);
  const counts = useMemo(() => Object.fromEntries(STATUSES.map(s => [s, inTab.filter(d => d.status === s).length])), [inTab]);
  const filtered = !!(query.trim() || (off ? offKind : (kind && catOf(kind) === tab) || status !== 'active') || location || noBuy);

  // scope 'tab' = otvoreni tab prema filterima, 'all' = sve, bez filtera
  const exportXlsx = async (scope, extra) => {
    const ExcelJS = (await import('exceljs')).default;
    const data = scope === 'all' ? { devices, parts, licenses, purchases, docs } : { devices: rows, parts: partRows, licenses: licRows, purchases: buyRows, docs: docRows, ...extra };
    data.devices = data.devices.filter(d => d.status !== 'moved');      // preneti su sada u drugoj firmi
    data.licenses = data.licenses.filter(l => !l.movedOut);
    const buf = await buildWorkbook(ExcelJS, { ...data, refs }, i18n.language === 'sr' ? 'sr' : 'en', scope === 'all' ? null : tab).xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(x => String(x).padStart(2, '0')).join('-');
    a.href = url;
    a.download = `${[t('inventory.fileName'), myFirms.find(f => f.id === firmNow)?.name || activeTenant.name, ...(scope === 'all' ? [] : [t(`inventory.tab.${tab}`)]), ...(extra ? [t('inventory.exp.keysFile')] : [])].map(x => x.replace(/[^\p{L}\p{N}]+/gu, '_')).join('_')}_${day}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async () => {
    const d = delConfirm;
    setDelConfirm(null);
    let err = '';
    try { await api.delete(`${base}/devices/${d.id}`, { params: { baseRev: d.rev } }); } catch (e) {
      err = e.response?.status === 409 ? t('inventory.conflict.deleteChanged') : e.response?.data?.detail || t('inventory.saveError');
    }
    await load();   // load() brise staru poruku
    if (err) setError(err);
  };
  const done = () => { setForm(null); load(); };

  if (!tenantId) return <div className="text-gray-500 text-sm p-4">{t('common.selectTenant')}</div>;
  if (loading) return <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>;

  const two = (a, b) => (a || b ? <div><div>{a || DASH}</div>{b && <div className="text-xs text-gray-500">{b}</div>}</div> : DASH);
  const isNumber = tab === 'BR';
  const offColumns = [   // sve vrste zajedno
    ...(canManage ? [{ key: 'pick', label: '', sortable: false, width: 34, render: d => <label className="block tab:p-3 tab:-m-3"><input type="checkbox" className="accent-brand-500 w-4 h-4 align-middle" aria-label={d.assetId || d.model || ''} checked={marked.includes(d.id)}
      onChange={() => setMarked(p => (p.includes(d.id) ? p.filter(x => x !== d.id) : [...p, d.id]))} /></label> }] : []),
    { key: 'assetId', label: t('inventory.f.assetId'), render: d => d.assetId || DASH },
    { key: 'kind', label: t('inventory.f.kind'), sortValue: d => t(`inventory.kind.${d.kind}`), render: d => t(`inventory.kind.${d.kind}`) },
    { key: 'model', label: t('inventory.f.model'), sortValue: d => [d.manufacturer, d.model].filter(Boolean).join(' ') || null, render: d => two([d.manufacturer, d.model].filter(Boolean).join(' '), d.serialNumber) },
    { key: 'location', label: t('inventory.f.location'), sortValue: d => [d.location, d.department].filter(Boolean).join(' ') || null, render: d => two(d.location, d.department) },
    { key: off === 'retired' ? 'retiredOn' : 'writeoffOn', label: t(off === 'retired' ? 'inventory.off.date' : 'inventory.off.markedOn'), render: d => fmtDay(off === 'retired' ? d.retiredOn : d.writeoffOn) || DASH },
    { key: 'writeoffNote', width: 200, label: t('inventory.off.note'), render: d => d.writeoffNote || DASH },
    ...(canManage ? [{ key: 'actions', label: '', sortable: false, render: d => (
      <div className="flex justify-end items-center gap-1">
        <button className="btn-ghost py-1 px-1.5" title={t('common.edit')} onClick={() => setForm({ device: d })}><Pencil size={14} /></button>
        <button className="btn-ghost py-1 px-1.5 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDelConfirm(d)}><Trash2 size={14} /></button>
      </div>
    ) }] : []),
  ];
  const columns = off ? offColumns : [
    { key: 'assetId', label: t('inventory.f.assetId'), render: d => d.assetId || DASH },
    ...(isNumber ? [{ key: 'model', label: t('inventory.num.model'), render: d => two(d.model, d.manufacturer) }] : []),
    { key: 'holder', width: 170, label: t('inventory.f.holder'), render: d => <Holder name={d.holder} kind={d.holderKind} /> },
    { key: 'status', label: t('inventory.f.status'), sortValue: d => STATUSES.indexOf(d.status), render: d => <Badge color={STATUS_COLOR[d.status]}>{t(`inventory.status.${d.status}`)}</Badge> },
    { key: 'location', label: t('inventory.f.location'), sortValue: d => [d.location, d.department].filter(Boolean).join(' ') || null, render: d => two(d.location, d.department) },
    ...(isNumber ? [] : [{ key: 'model', label: t('inventory.f.model'), sortValue: d => [d.manufacturer, d.model].filter(Boolean).join(' ') || null,
      render: d => two([d.manufacturer, d.model].filter(Boolean).join(' '), manyKinds(tab) ? t(`inventory.kind.${d.kind}`) : null) }]),
    ...(tab === 'PC' || tab === 'SR' ? [{ key: 'cpu', label: t('inventory.config'), render: d => (d.cpu || d.ram || d.disk
      ? <div><div>{d.cpu || DASH}</div>{[d.ram, d.disk].filter(Boolean).map((x, i) => <div key={i}>{x}</div>)}</div> : DASH) },
    { key: 'os', label: t('inventory.f.os'), render: d => d.os || DASH }]
      : (cat ? SPECS[cat[1][0]] : []).map(k => ({ key: k, label: t(`inventory.f.${k}`), render: d => (DATES.includes(k) ? fmtDay(d[k]) : d[k]) || DASH }))),
    ...(canManage ? [{ key: 'actions', label: '', sortable: false, render: d => (
      <div className="flex justify-end items-center gap-0.5">
        {d.status !== 'moved' && <><button className="btn-ghost py-1 px-1.5" title={t('common.edit')} onClick={() => setForm({ device: d })}><Pencil size={14} /></button>
        <button className="btn-ghost py-1 px-1.5" title={t('inventory.copy')} onClick={() => setForm({ device: d, copy: true })}><Copy size={14} /></button></>}
        <button className="btn-ghost py-1 px-1.5 text-red-500 hover:text-red-400" title={t('common.delete')} onClick={() => setDelConfirm(d)}><Trash2 size={14} /></button>
      </div>
    ) }] : []),
  ];
  const addButton = <button className="btn-primary flex-shrink-0" onClick={() => setForm({})}><Plus size={15} /> {t('inventory.add')}</button>;
  const addPart = <button className="btn-primary flex-shrink-0" onClick={() => setPartForm({})}><Plus size={15} /> {t('inventory.part.add')}</button>;
  const addLic = <button className="btn-primary flex-shrink-0" onClick={() => setLicForm({})}><Plus size={15} /> {t('inventory.lic.add')}</button>;
  const addBuy = <button className="btn-primary flex-shrink-0" onClick={() => setBuyForm({})}><Plus size={15} /> {t('inventory.buy.add')}</button>;
  const refsButton = <button className="btn-secondary" title={t('inventory.refs.title')} onClick={() => setModal('refs')}><ListTree size={15} /></button>;
  const canImport = canManage && !multiFirm;      // klijent u ITventaru ne uvozi: to se radi iz Backplane-a (server: central_only)
  const importButton = canImport && <button className="btn-secondary flex-shrink-0" onClick={() => setModal('import')}><Upload size={15} /> {t('inventory.import')}</button>;

  const moveButton = canManage && targets.length > 0 && <button className="btn-secondary flex-shrink-0" title={t('inventory.firm.move')} onClick={() => setMoving({})}><ArrowRightLeft size={15} /> {t('inventory.firm.moveBtn')}</button>;

  // INVENTORY_WRITEOFF_V1: radnje nad oznacenim redovima
  const offBar = off && canManage && <>
    <button className="btn-secondary flex-shrink-0" disabled={!rows.length} onClick={() => setMarked(picked.length === rows.length ? [] : rows.map(d => d.id))}><CheckSquare size={15} /> {t(picked.length && picked.length === rows.length ? 'inventory.off.none' : 'inventory.off.all')}</button>
    {rows[0] && offSteps(rows[0]).slice().reverse().map(([to, Icon, k]) => (
      <button key={to} className={`${to === 'retired' ? 'btn-primary' : 'btn-secondary'} flex-shrink-0`} disabled={!picked.length} onClick={() => setOffModal({ to, devices: picked })}><Icon size={15} /> {t(`inventory.off.${k}`)}{picked.length > 0 && ` (${picked.length})`}</button>
    ))}
  </>;
  const docButtons = <>
    <button className="btn-secondary" onClick={() => setDocForm({ kind: 'return' })}><Undo2 size={15} /> {t('inventory.doc.newReturn')}</button>
    <button className="btn-primary" onClick={() => setDocForm({ kind: 'issue' })}><Plus size={15} /> {t('inventory.doc.newIssue')}</button>
  </>;
  const tabRows = { parts: partRows, licenses: licRows, purchases: buyRows, docs: docRows }[tab] || rows;
  const isAdmin = ['superadmin', 'admin'].includes(user?.role);   // superadmin u Backplane-u, administrator u ITventaru
  const exportMenu = (wide) => <ExportMenu wide={wide} base={base} tabName={t(`inventory.tab.${tab}`)} tabCount={tabRows.length} fillable={canImport && (cat ? !inTab.length : tab === 'parts' && !parts.length)} blank={canImport} onExport={exportXlsx} onError={setError}
    total={devices.length + parts.length + licenses.length + purchases.length + docs.length} licenses={tab === 'licenses' && isAdmin && licRows.some(l => l.hasKey) ? licRows : null} />;

  const firmControls = <>
    {myFirms.length > 1 && <>
      {!multiFirm && <Select className="input py-1.5 text-sm w-48 glass" title={t('inventory.firm.one')} value={firmNow} onChange={e => openFirm(e.target.value)}>
        {myFirms.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </Select>}
      <button className="btn-secondary" onClick={() => { setSheet(false); setAllFirms(true); }}><Layers size={15} /> {t('inventory.firm.all')}</button>
    </>}
  </>;
  const filters = <>
    {cat && <>
    <Select className="input py-1.5 text-sm w-40 glass" value={status} onChange={e => setStatus(e.target.value)}>
      <option value="active">{t('inventory.filter.allStatuses')}</option>
      {[...STATUSES, ...(devices.some(d => d.status === 'moved') ? ['moved'] : [])].map(s => <option key={s} value={s}>{t(`inventory.status.${s}`)}</option>)}
    </Select>
    {manyKinds(tab) && <Select className="input py-1.5 text-sm w-36 glass" value={cat[1].includes(kind) ? kind : ''} onChange={e => setKind(e.target.value)}>
      <option value="">{t('inventory.filter.allKinds')}</option>
      {cat[1].map(k => <option key={k} value={k}>{t(`inventory.kind.${k}`)}</option>)}
    </Select>}
    </>}
    {off && <Select className="input py-1.5 text-sm w-40 glass" value={offKind} onChange={e => setOffKind(e.target.value)}>
      <option value="">{t('inventory.filter.allKinds')}</option>
      {KINDS.filter(k => k === offKind || inTab.some(d => d.kind === k)).map(k => <option key={k} value={k}>{t(`inventory.kind.${k}`)}</option>)}
    </Select>}
    {tab === 'parts' && <Select className="input py-1.5 text-sm w-40 glass" value={category} onChange={e => setCategory(e.target.value)}>
      <option value="">{t('inventory.filter.allCategories')}</option>
      {categories.map(c => <option key={c} value={c}>{c}</option>)}
    </Select>}
    {tab === 'parts' && <button className={lowOnly ? 'btn-primary' : 'btn-secondary'} disabled={!nLow && !lowOnly} title={t('inventory.part.minHint')} onClick={() => setLowOnly(v => !v)}>{t('inventory.part.lowOnly')}</button>}
    {(cat || tab === 'licenses') && <button className={noBuy ? 'btn-primary' : 'btn-secondary'} title={t('inventory.filter.noBuyTitle')} onClick={() => setNoBuy(v => !v)}>{t('inventory.filter.noBuy')}</button>}
    {(cat || off || tab === 'parts') && <Select className="input py-1.5 text-sm w-40 glass" value={location} onChange={e => setLocation(e.target.value)}>
      <option value="">{t('inventory.filter.allLocations')}</option>
      {refs.filter(r => r.kind === 'location').map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
    </Select>}
  </>;
  const searchBox = (
    <div className="relative flex-1 sm:flex-none">
      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
      <input className="input pl-8 py-1.5 text-sm sm:w-48 max-sm:h-11 glass" placeholder={t('common.search')} title={t('inventory.searchTitle')}
        value={query} onChange={e => setQuery(e.target.value)} />
    </div>
  );
  // PHONE_V1: na telefonu su filteri i redje radnje u prozoru, a dodavanje je okruglo dugme
  const hasFilters = !!cat || !!off || ['parts', 'licenses'].includes(tab);
  const nFilters = (cat ? (status !== 'active') + !!(kind && catOf(kind) === tab) : 0) + (off ? !!offKind : 0) + (tab === 'parts' ? !!category + lowOnly : 0) + (cat || off || tab === 'parts' ? !!location : 0) + (cat || tab === 'licenses' ? noBuy : 0);
  const clearFilters = () => { setStatus('active'); setKind(''); setOffKind(''); setCategory(''); setLowOnly(false); setLocation(''); setNoBuy(false); };
  const addNew = !canManage ? null : cat ? () => setForm({}) : { parts: () => setPartForm({}), licenses: () => setLicForm({}), purchases: () => setBuyForm({}) }[tab];
  const go = (fn) => () => { setSheet(false); fn(); };
  const sheetItem = (Icon, label, fn) => <button className="btn-secondary" onClick={go(fn)}><Icon size={15} /> {label}</button>;
  const count = (
    <p className="text-sm text-gray-500">
      {tab === 'parts' ? t('inventory.part.count', { count: parts.length }) + (nLow ? ` · ${t('inventory.part.low', { n: nLow })}` : '') : tab === 'licenses' ? t('inventory.lic.count', { count: licenses.length }) : tab === 'purchases' ? t('inventory.buy.count', { count: purchases.length }) + (buySize ? ` · ${t('inventory.buy.size', { size: fmtSize(buySize) })}` : '') : !cat && !off ? t('inventory.doc.count', { count: docs.length }) : filtered ? t('inventory.countFiltered', { shown: rows.length, total: inTab.length }) : t('inventory.count', { count: rows.length })}
      {cat && inTab.length > 0 && ` · ${t('inventory.countFree', { count: counts.free })}`}
    </p>
  );
  const heading = <h1 className="text-lg font-semibold text-gray-100">{t('inventory.title')}{remote && <span className="ml-2 badge-blue align-middle" title={t('inventory.remoteTitle', { host: remote })}>{t('inventory.remoteBadge')}</span>}</h1>;

  if (allFirms && myFirms.length > 1) return (
    <AllFirms firms={myFirms} baseOf={baseOf} statusColor={STATUS_COLOR} Holder={Holder} cardHead={cardHead} onClose={() => setAllFirms(false)}
      onOpen={(id, d) => { setAllFirms(false); openFirm(id); setTab(OFF_TABS.find(([, s]) => s === d.status)?.[0] || catOf(d.kind)); setKind(''); setStatus(d.status === 'moved' ? 'moved' : 'active'); setQuery(d.assetId || d.serialNumber || [d.manufacturer, d.model].filter(Boolean).join(' ')); }} />
  );
  return (
    <div className={`touch space-y-4 tab:space-y-3 ${phone && addNew ? 'pb-20' : ''}`}>
      {phone ? (
        <div className="sticky top-0 z-10 pb-3 -mx-4 px-4 space-y-2.5 page-bar">
          <div>{heading}{count}</div>
          <div className="flex gap-2">
            {searchBox}
            <button className={`${nFilters ? 'btn-primary' : 'btn-secondary glass'} flex-shrink-0`} onClick={() => setSheet(true)}>
              <SlidersHorizontal size={16} /> {t(hasFilters ? 'inventory.phone.filters' : 'inventory.phone.more')}{nFilters > 0 && ` (${nFilters})`}
            </button>
          </div>
          {tab === 'docs' && canManage && <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary justify-center" onClick={() => setDocForm({ kind: 'return' })}><Undo2 size={15} /> {t('inventory.doc.return')}</button>
            <button className="btn-primary justify-center" onClick={() => setDocForm({ kind: 'issue' })}><Plus size={15} /> {t('inventory.doc.issue')}</button>
          </div>}
        </div>
      ) : tablet ? (
        <div className="flex flex-wrap items-center gap-2 sticky top-0 z-10 py-2 page-bar">
          <div className="mr-auto">{heading}{count}</div>
          {searchBox}
          <button className={nFilters ? 'btn-primary' : 'btn-secondary glass'} onClick={() => setSheet(true)}>
            <SlidersHorizontal size={16} /> {t(hasFilters ? 'inventory.phone.filters' : 'inventory.phone.more')}{nFilters > 0 && ` (${nFilters})`}
          </button>
          {offBar || (canManage && (cat ? addButton : { parts: addPart, licenses: addLic, purchases: addBuy }[tab] || docButtons))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 sticky top-0 z-10 py-2 page-bar">
          <div>
            {heading}
            {count}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {firmControls}
            {filters}
            {searchBox}
            {cat ? <>
            {moveButton}
            {refsButton}
            {exportMenu()}
            {canManage && <>{importButton}{addButton}</>}
            </> : off ? <>{exportMenu()}{offBar}</> : tab === 'parts' ? <>{refsButton}{exportMenu()}{canManage && <>{importButton}{addPart}</>}</> : tab === 'licenses' ? <>{refsButton}{exportMenu()}{canManage && addLic}</> : tab === 'purchases' ? <>{exportMenu()}{canManage && addBuy}</> : <>{exportMenu()}{canManage && <>
              <button className="btn-secondary" title={t('inventory.company.title')} onClick={() => setModal('company')}><Building2 size={15} /></button>
              {docButtons}
            </>}</>}
          </div>
        </div>
      )}

      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {oldRemote && <Alert type="warning" message={<>{t('inventory.remoteOld', { old: oldRemote.old, need: oldRemote.need })}{' '}
        {user?.role === 'superadmin' ? <Link className="underline hover:text-yellow-200" to="/admin/itventar">{t('inventory.remoteOldGo')}</Link> : t('inventory.remoteOldAsk')}</>} />}
      <TabBar value={tab} onChange={setTab} onLeave={fadeList} tabCount={tabCount} />
      <HelpBox topic="inventory" skip={multiFirm ? 'import' : undefined} />
      {foundOff.length > 0 && <p className="text-sm text-gray-400">{t('inventory.off.found')}{foundOff.map(([k, n]) => (
        <button key={k} className="ml-2 text-brand-400 hover:text-brand-300" onClick={() => { setOffKind(''); setTab(k); }}>{t(`inventory.tab.${k}`)} ({n})</button>
      ))}</p>}

      <div ref={listBox} className="list-swap">
      {tab === 'parts' ? (
        <Parts onMove={targets.length > 0 ? part => setMoving({ part }) : null} base={base} purchases={purchases} rows={partRows} parts={parts} refs={refs} devices={devices} canManage={canManage} reload={load} form={partForm} setForm={setPartForm} onError={setError} addButton={canManage && addPart} />
      ) : tab === 'licenses' ? (
        <Licenses onMove={targets.length > 0 ? lic => setMoving({ lic }) : null} base={base} purchases={purchases} rows={licRows} all={licenses} refs={refs} devices={devices} Holder={Holder} canManage={canManage} reload={load} form={licForm} setForm={setLicForm} onError={setError} addButton={canManage && addLic} />
      ) : tab === 'purchases' ? (
        <Purchases base={base} rows={buyRows} all={purchases} licenses={licenses} canManage={canManage} reload={load} form={buyForm} setForm={setBuyForm} onError={setError} addButton={canManage && addBuy} />
      ) : tab === 'docs' ? (
        <Documents base={base} rows={docRows} all={docs.length} canManage={canManage} reload={load} fmtDay={fmtDay} Holder={Holder} />
      ) : inTab.length === 0 ? (
        <Empty key={tab} icon={off ? Archive : Boxes} title={t(off ? `inventory.off.empty_${off}` : devices.length ? 'inventory.emptyTab' : 'inventory.emptyTitle')} subtitle={off ? t(`inventory.off.empty_${off}Sub`) : devices.length ? null : t(canImport ? 'inventory.emptySubtitle' : 'inventory.emptyClient')}
          action={!off && canManage && <div className="flex gap-2">{importButton}{addButton}</div>} />
      ) : rows.length === 0 ? (
        <Empty icon={Search} title={t('inventory.noMatch')} />
      ) : (
        <div key={tab} className="card p-0 overflow-hidden">{/* key: nova lista = nova kartica, pa izranja */}
          <Table fill resizeKey={tab === 'PC' ? 'inventory' : `inventory-${tab}`} resizeWrap={['holder', 'writeoffNote']} columns={columns} rows={rows}
            card={d => ({ ...cardHead(d, t, (off || manyKinds(tab)) && t(`inventory.kind.${d.kind}`)),
              meta: off ? <span className="text-gray-500">{[fmtDay(off === 'retired' ? d.retiredOn : d.writeoffOn), d.location, d.writeoffNote].filter(Boolean).join(' · ')}</span> : (d.holder || d.location) && <>{d.holder && <Holder name={d.holder} kind={d.holderKind} />}{(d.location || d.department) && <span className="text-gray-500">{[d.location, d.department].filter(Boolean).join(' · ')}</span>}</>,
              badge: <Badge color={STATUS_COLOR[d.status]}>{t(`inventory.status.${d.status}`)}</Badge>, shown: ['assetId', 'holder', 'status', 'location', 'model', 'pick', 'kind', 'writeoffOn', 'retiredOn', 'writeoffNote'] })}
            renderExpanded={d => <Details base={base} device={d} partsStamp={parts.map(p => p.rev).join()} buy={purchases.find(p => p.id === d.purchaseId)} licStamp={licenses.map(l => `${l.rev}:${l.used}`).join()} canManage={canManage} onError={setError} onDoc={(k, device) => setDocForm({ kind: k, device })} onMove={targets.length > 0 ? device => setMoving({ device }) : null} onOff={(to, ds) => setOffModal({ to, devices: ds })} />} />
        </div>
      )}
      </div>

      {phone && addNew && (
        <button className="btn-primary fixed bottom-5 right-5 z-10 !m-0 h-14 w-14 justify-center !rounded-full shadow-lg shadow-black/50" aria-label={t({ parts: 'inventory.part.add', licenses: 'inventory.lic.add', purchases: 'inventory.buy.add' }[tab] || 'inventory.add')} onClick={addNew}><Plus size={24} /></button>
      )}
      <Modal open={(phone || tablet) && sheet} onClose={() => setSheet(false)} title={t(hasFilters ? 'inventory.phone.filters' : 'inventory.phone.more')} footer={hasFilters && <>
        {nFilters > 0 && <button className="btn-secondary" onClick={clearFilters}>{t('inventory.phone.clear')}</button>}
        <button className="btn-primary" onClick={() => setSheet(false)}>{t('inventory.phone.show', { n: tabRows.length })}</button>
      </>}>
        <div className="space-y-5">
          {hasFilters && <div className="grid tab:grid-cols-2 gap-2.5 [&_.input]:!w-full [&_.input]:min-h-[44px] [&>button]:justify-center">{filters}</div>}
          <div className="space-y-2.5">
            {hasFilters && <p className="label">{t('inventory.phone.more')}</p>}
            <div className="grid tab:grid-cols-2 gap-2.5 [&_.input]:!w-full [&_.input]:min-h-[44px] [&_button]:text-left [&_svg]:flex-shrink-0">
              {firmControls}
              {canManage && targets.length > 0 && cat && sheetItem(ArrowRightLeft, t('inventory.firm.move'), () => setMoving({}))}
              {(cat || ['parts', 'licenses'].includes(tab)) && sheetItem(ListTree, t('inventory.refs.title'), () => setModal('refs'))}
              {canImport && (cat || tab === 'parts') && sheetItem(Upload, t('inventory.import'), () => setModal('import'))}
              {canManage && tab === 'docs' && sheetItem(Building2, t('inventory.company.title'), () => setModal('company'))}
              {exportMenu(true)}
            </div>
          </div>
        </div>
      </Modal>
      <Modal open={!!form} onClose={() => setForm(null)} size="xl"
        title={t(form?.device && !form.copy ? 'inventory.editTitle' : form?.copy ? 'inventory.copyTitle' : 'inventory.addTitle')}>
        {form && <DeviceForm base={base} purchases={purchases} reload={load} kind={cat?.[1][0]} device={form.device} copy={form.copy} live={devices.find(d => d.id === form.device?.id)} refs={refs} onSave={done} onClose={() => setForm(null)} />}
      </Modal>
      <Modal open={!!docForm} onClose={() => setDocForm(null)} size="xl" title={docForm ? t(docForm.kind === 'issue' ? 'inventory.doc.newIssue' : 'inventory.doc.newReturn') : ''}>
        {docForm && <DocumentForm base={base} kind={docForm.kind} device={docForm.device} devices={devices} refs={refs} company={company} onDone={load} onClose={() => setDocForm(null)} />}
      </Modal>
      {modal === 'company' && <CompanyModal base={base} company={company} onSaved={setCompany} onClose={() => setModal(null)} />}
      {modal === 'refs' && <RefsModal base={base} refs={refs} codes={company?.codes} canManage={canManage} reload={load} onClose={() => setModal(null)} />}
      {modal === 'import' && <ImportModal base={base} codes={company?.codes} onDone={load} onClose={() => setModal(null)} />}
      {offModal && <WriteoffModal base={base} what={offModal} onDone={() => { setMarked([]); load(); }} onClose={() => setOffModal(null)} />}
      {moving && <MoveModal base={base} what={moving} targets={targets} devices={devices} onDone={load} onClose={() => setMoving(null)} />}
      <ConfirmDialog open={!!delConfirm} danger title={t('inventory.deleteTitle')}
        message={t('inventory.deleteMsg', { name: delConfirm?.assetId || delConfirm?.model || '—' })}
        onConfirm={remove} onCancel={() => setDelConfirm(null)} />
    </div>
  );
}
