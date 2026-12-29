// src/pages/infra/topology/TopologyMap.jsx -- TOPOLOGY_V1 (24.12.2026)
// Mapa mreze: jedna mapa po lokaciji. Veze dolaze iz skeniranja, stanje iz nadzora, a polozaj, grupe i pocetnu tacku cuva korisnik.
// Mapa se menja samo u rezimu "Uredi" (da se pri pregledu nista ne pomeri slucajno). Raspored i linije: layout.js.
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReactFlow, ReactFlowProvider, Background, MiniMap, SelectionMode, useReactFlow, useStore, useStoreApi, ViewportPortal } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Activity, AlertTriangle, Check, Equal, ExternalLink, EyeOff, FileDown, Flag, GitBranch, Group, History, ListPlus, Magnet, MapPin, Network, Pencil, PencilRuler, Plus, RotateCcw, ScanSearch, Search, Trash2, Undo2, Ungroup, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../../services/api';
import ws from '../../../services/ws';
import useAuthStore from '../../../store/authStore';
import { Alert, ConfirmDialog, Empty, Modal, Select, formatNetSpeed, SlideGroup, Spinner, StatusBadge, useDismiss } from '../../../components/ui';
import HelpBox from '../../../components/HelpBox';
import msgT from '../../../utils/msgText';
import { fmtDateTime } from '../../../utils/dates';
import { H, GROUP_PAD, W, autoLayout, below, boundsOf, buildTree, labelX, linkOf, linkRings, mergeLayout, nameTags, packBox, packable, packsOf, ringBoxes, roomy, snap, visible, widths, wires } from './layout';
import { DeviceNode, FIT, GROUP_COLORS, GroupName, GroupNode, Guides, KIND, NAME_H, nameWidth, PackNode, Rings, Scrim, tagWidth, Wire, Zoom, kindOf } from './parts';
import { BundleForm, ChangesList, DeviceForm, EditsList, LinkForm, ListForm, MANUAL_KINDS, NameEdit, SameForm, ScanDialog } from './EditForms';   // TOPOLOGY_EDIT_V1
import { HistoryList, PastLinks } from './History';   // TOPOLOGY_HISTORY_V1
import { IconButton, LinkRow, Section, usePanelMenu } from './PanelParts';   // MAP_PANEL_V1
import { LinkPanel, monitored as polled, speedText, useDevice } from './Ports';   // MAP_PORTS_V1
import { CH, CW, Focus, focusLayout } from './Focus';   // MAP_FOCUS_V1
import LocationsModal from '../../../components/LocationsModal';   // LOCATIONS_V1
import { VlanBar, VlanContext, vlanTitle } from './Vlans';   // MAP_VLAN_V1
import { carry, trace, withPeers } from './vlans';
import { mapScene } from './exportScene';   // MAP_PDF_V1
import { PdfDialog } from './PdfDialog';
import { Flow } from './Flow';   // TOPOLOGY_FLOW_V1
import './topology.css';

const nodeTypes = { device: DeviceNode, pack: PackNode, bubble: GroupNode, gname: GroupName };
const edgeTypes = { wire: Wire };
const LIST = { n: '/network-devices', v: '/servers', h: '/nas', u: '/ups' };
const SNAP_KEY = 'topology-snap';
const flowOf = (l, from) => (l.ab == null ? null : l.a === from ? { down: l.ab, up: l.ba } : { down: l.ba, up: l.ab });
const keyOf = l => { const v = l.src || l; return [v.a, v.b, v.n || 0, v.pa || '', v.pb || ''].join('|'); };   // jedna veza, i kad ih je vise izmedju ista dva uredjaja
const FLOW_KEY = 'topology-flow';   // ko je u sistemu iskljucio animacije krece bez nje, ali moze da je ukljuci
const readFlow = () => { try { const v = localStorage.getItem(FLOW_KEY); return v ? v === '1' : !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return true; } };
const REACH = window.matchMedia?.('(pointer: coarse)').matches ? 16 : 10;   // koliko siroko se linija hvata; susedne su na 8, pa za misa ne sme vise
const LOC_KEY = 'topology-loc-';   // poslednja otvorena lokacija, po tenantu
const EMPTY = [];
const ISSUES_MS = 10 * 60000;        // koliko dugo posle skeniranja stoji ko nije odgovorio i ko nije na mapi
const none = p => (p.size ? new Set() : p);   // prazan izbor bez novog skupa, da se mapa ne racuna ponovo
const groupTop = g => (g.name ? 38 : GROUP_PAD);   // gore je mesto za naziv
const readSnap = () => { try { return localStorage.getItem(SNAP_KEY) !== '0'; } catch { return true; } };

// Zajednicki pocetak naziva (npr. "Uprava") se na kartici izostavlja kad pun naziv ne staje (parts.jsx, CARD_NAME_V1)
function shortNames(nodes) {
  const names = nodes.filter(n => n.name && n.kind !== 'exit').map(n => n.name.trim());
  let pre = '';
  for (let i = 0; i < 3; i++) {
    const rest = names.filter(x => x.startsWith(pre)).map(x => x.slice(pre.length)), cnt = {};
    rest.forEach(x => { const m = x.match(/^(\S+\s+)\S/); if (m) cnt[m[1]] = (cnt[m[1]] || 0) + 1; });
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    if (!top || names.length < 4 || top[1] < names.length * 0.55) break;
    pre += top[0];
  }
  return n => (pre && n.name.startsWith(pre) ? n.name.slice(pre.length) : n.name);
}

// TAB_FIRST_V1: klik odmah pomera marker, a mapa se menja tek kad stara izbledi. Crtanje nove tako ne sece animaciju, a izbor je ovde da
// klik ne crta ponovo celu stranu.
const WAIT = 220;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function MapTabs({ value, onChange, onLeave, items, label }) {
  const [tab, setTab] = useState(value), timer = useRef(null);
  useEffect(() => { clearTimeout(timer.current); setTab(value); }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = k => { setTab(k); clearTimeout(timer.current); onLeave(k !== value); if (k !== value) timer.current = setTimeout(() => onChange(k), calm() ? 0 : WAIT); };
  return <SlideGroup className="rounded-lg border border-gray-800 overflow-x-auto no-scrollbar text-sm max-w-full" value={tab} onChange={pick} label={label} items={items}
    item="px-3 py-1.5 whitespace-nowrap flex-shrink-0" on="text-gray-100" off="text-gray-500 hover:text-gray-300" marker="bg-gray-800" />;
}

function Map() {
  const { t } = useTranslation();
  const { activeTenant, hasPerm, user } = useAuthStore();
  const tid = activeTenant?.id, canEdit = hasPerm('perm_network_manage');
  const flow = useReactFlow(), rf = useStoreApi();
  const [data, setData] = useState(null), [error, setError] = useState(''), [loc, setLoc] = useState(null);
  const [edit, setEdit] = useState(false), [magnet, setMagnet] = useState(readSnap), [flowOn, setFlowOn] = useState(readFlow);
  const [closed, setClosed] = useState(() => new Set()), [sel, setSel] = useState(() => new Set());
  const [mine, setMine] = useState({}), [hist, setHist] = useState([]), [drag, setDrag] = useState(null), [guides, setGuides] = useState(null);
  const [q, setQ] = useState(''), [info, setInfo] = useState(false), [ask, setAsk] = useState(false), [scanAsk, setScanAsk] = useState(false);
  const [diff, setDiff] = useState(false), [mapsForm, setMapsForm] = useState(false), [sameFor, setSameFor] = useState(null);
  const [pastOpen, setPastOpen] = useState(false), [pdf, setPdf] = useState(false);
  const [toList, setToList] = useState(null);      // uredjaji za upis u Mrezne uredjaje
  const [bundleForm, setBundleForm] = useState(null), [linkForm, setLinkForm] = useState(null), [devForm, setDevForm] = useState(null), [listing, setListing] = useState(false), [dropDev, setDropDev] = useState(null);
  const [wire, setWire] = useState(null);         // veza izabrana u pregledu: { keys: [...] }, vise ih je kad dele jednu liniju
  const [details, setDetails] = useState(false), [noFace, setNoFace] = useState(null), [placed, setPlaced] = useState(null), home = useRef(null);   // rasiren uredjaj; home = pogled pre sirenja
  const [read, setVl] = useState(null), [vlan, setVlan] = useState(null);       // VLAN-ovi po portu, i onaj koji se prati
  const [picking, setPicking] = useState(null);   // biranje clanova grupe klikom: { group: id | null }
  const live = useRef({}), asked = useRef(0), dragRef = useRef(null), board = useRef(null), alt = useRef(false), queue = useRef(Promise.resolve());
  const count = useCallback(n => t('topology.ports', { count: n }), [t]);
  const fail = useCallback(e => { const d = e?.response?.data?.detail; setError(typeof d === 'string' ? d : t('topology.saveError')); }, [t]);

  // ── podaci ──
  live.current = { busy: sel.size > 0 || !!wire || !!picking, tid, edit, dragging: !!drag, picking: !!picking };
  const load = useCallback(async () => {
    if (!tid) return;
    try {
      const my = ++asked.current, { data: d } = await api.get(`/tenants/${tid}/topology`);
      if (live.current.tid !== tid || live.current.dragging || my !== asked.current) return;   // zakasneo odgovor
      setData({ ...d, tid });
    } catch { if (live.current.tid === tid) setError(t('topology.loadError')); }
  }, [tid, t]);
  useEffect(() => { setData(null); setLoc(() => { try { return sessionStorage.getItem(LOC_KEY + tid); } catch { return null; } }); setEdit(false); setError(''); setLinkForm(null); setBundleForm(null); setDevForm(null); setListing(false); setDropDev(null); setPicking(null); setScanAsk(false); setDiff(false); setMapsForm(false); setSameFor(null); setPdf(false); setQ(''); load(); }, [tid, load]);
  const running = data?.scan.running;
  useEffect(() => { const i = setInterval(load, running ? 1500 : 30000); return () => clearInterval(i); }, [load, running]);
  useEffect(() => {
    let timer;
    const soon = d => { if (d.tenantId === tid) { clearTimeout(timer); timer = setTimeout(load, 700); } };
    const off = ['topology', 'network_status', 'metrics', 'nas_status', 'ups_status'].map(e => ws.on(e, d => {
      if (e !== 'metrics') { soon(d); return; }
      // merenja stizu stalno: osvezava se samo kad se stanje servera promeni
      const n = live.current.nodes?.[`v:${d.serverId}`];
      if (n && d.status && n.status !== d.status) soon(d);
    }));
    return () => { clearTimeout(timer); off.forEach(f => f()); };
  }, [tid, load]);

  // VLAN-ovi se menjaju samo skeniranjem, pa se ne citaju uz svako osvezavanje mape
  const scanned = data?.tid === tid ? (data.scan.finishedAt || '') : null;
  useEffect(() => { setVl(null); setVlan(null); }, [tid]);
  useEffect(() => {
    if (scanned === null) return undefined;
    let on = true;
    api.get(`/tenants/${tid}/topology/vlans`).then(r => on && setVl(Object.keys(r.data.devices).length ? r.data : null)).catch(() => {});
    return () => { on = false; };
  }, [tid, scanned]);

  const vl = useMemo(() => withPeers(read, data?.links || []), [read, data]);

  const maps = data?.maps || [];
  const where = loc !== null && maps.some(m => m.location === loc) ? loc : maps[0]?.location ?? '';
  useEffect(() => { if (loc !== null && tid) try { sessionStorage.setItem(LOC_KEY + tid, loc); } catch {} }, [loc]);   // eslint-disable-line react-hooks/exhaustive-deps
  const locName = useCallback(l => maps.find(m => m.location === l)?.title || l || t('topology.noLocation'), [t, data]);   // eslint-disable-line react-hooks/exhaustive-deps
  const ready = data?.tid === tid && maps.length > 0;

  // ── jedna mapa ──
  const { tree, name, byId } = useMemo(() => {
    const byId = Object.fromEntries((data?.nodes || []).map(n => [n.id, n]));
    const own = (data?.nodes || []).filter(n => n.location === where), links = [], exits = [];
    (data?.links || []).forEach(l => {
      const a = byId[l.a], b = byId[l.b];
      if (!a || !b || (a.location !== where && b.location !== where)) return;
      if (a.location === b.location) { links.push(l); return; }
      // veza ka drugoj lokaciji: jedna kartica po lokaciji, sa uredjajima na koje veze idu (TOPOLOGY_SITES_V1)
      const [here, there] = a.location === where ? [a, b] : [b, a], id = `e:${there.location}`;
      let x = exits.find(e => e.id === id);
      if (!x) exits.push(x = { id, kind: 'exit', name: locName(there.location), toLocation: there.location, there: [] });
      if (!x.there.some(n => n.id === there.id)) x.there.push(there);
      links.push(here === a ? { ...l, b: id, pb: null, src: l } : { ...l, a: id, pa: null, src: l });
    });
    const nodes = [...own, ...exits];
    const me = maps.find(m => m.location === where), tree = buildTree(nodes, links, me?.root);
    tree.groupOf = Object.fromEntries((data?.groups || []).filter(g => g.location === where).flatMap(g => g.nodes.map(n => [n, g.id])));
    tree.split = new Set(me?.split || []);
    tree.groupBox = Object.fromEntries((data?.groups || []).filter(g => g.location === where).map(g => [g.id, { size: g.nodes.filter(n => tree.all[n]).length, top: groupTop(g) }]));
    return { byId, tree, name: shortNames(own) };
  }, [data, where, locName]);   // eslint-disable-line react-hooks/exhaustive-deps
  live.current.nodes = byId;

  // raspored: izmene iz ovog uredjivanja (po mapi), a dok ih nema, ono sto je sacuvano. Van uredjivanja svako osvezavanje donosi sacuvano.
  const mapKey = `${tid}|${where}`;
  live.current.mapKey = mapKey;
  const stored = useMemo(() => { const p = (data?.positions || []).filter(x => x.location === where); 
    // ranije je svaka veza imala svoju karticu (e:<uredjaj>|<uredjaj>): prva od njih daje mesto zajednickoj
    const old = id => { const d = id.startsWith('e:') && id.includes('|') && byId[id.split('|')[1]]; return d ? `e:${d.location}` : id; };
    return p.length ? Object.fromEntries([...p].sort((a, b) => b.node.includes('|') - a.node.includes('|')).map(x => [old(x.node), { x: x.x, y: x.y }])) : null; }, [data, where, byId]);
  const manual = mapKey in mine ? mine[mapKey] : stored;
  const setManual = useCallback(next => setMine(m => ({ ...m, [mapKey]: next })), [mapKey]);
  useEffect(() => { if (data && !live.current.edit) setMine({}); }, [data]);
  useEffect(() => { setPicking(null); setWire(null); setClosed(none); setSel(none); setHist(h => (h.length ? [] : h)); setDrag(null); }, [where, tid]);

  const plain = useMemo(() => widths(tree, closed, count), [tree, closed, count]);
  const base = useMemo(() => (manual ? mergeLayout(tree, closed, manual, count) : autoLayout(tree, closed, count)), [tree, closed, manual, count]);
  // raw je ono sto se cuva; pos i nw su prikaz, sa karticama prosirenim da stanu nazivi veza (NAME_ROOM_V1)
  const raw = useMemo(() => (drag ? { ...base, ...drag } : base), [base, drag]);
  const { pos, nw, room } = useMemo(() => roomy(tree, closed, raw, plain, count), [tree, closed, raw, plain, count]);
  const packs = useMemo(() => packsOf(tree, closed), [tree, closed]);
  const groups = useMemo(() => (data?.groups || []).filter(g => g.location === where && g.nodes.some(n => tree.all[n])), [data, where, tree]);
  const label = useCallback(n => (n.kind === 'shared' ? (n.names?.length ? n.names.join(' / ') : t(n.port ? 'topology.sharedPort' : 'topology.hiddenSwitch')) : name(n)), [name, t]);
  const kindText = useCallback(n => (n.kind === 'exit' ? (n.there.length > 2 ? t('topology.devices', { count: n.there.length }) : n.there.map(v => v.name || label(v)).join(', ')) : n.kind === 'shared' ? t(n.port ? 'topology.sharedPortHint' : 'topology.unmonitored') : n.kind === 'internet' ? null : n.ext ? t('topology.unmonitored')   : null), [t, label]);   // model je samo u panelu

  // ── stanje kartica (bez polozaja, da se pri prevlacenju ne crtaju ponovo) ──
  const one = sel.size === 1 ? [...sel][0] : null;
  const faced = !!one && !edit && !!tree.all[one] && polled(tree.all[one].node) && noFace !== one;      // rasiren uredjaj: put se ne istice, pa se kartice ne crtaju ponovo
  const chain = useMemo(() => { if (edit || faced || !one || !tree.all[one]) return null; const s = new Set(); for (let id = one; id; id = tree.all[id].up) s.add(id); return s; }, [one, edit, tree, faced]);
  const lit = chain ? one : null;
  // ── VLAN koji se prati (MAP_VLAN_V1) ──
  const vlanList = useMemo(() => {
    const s = new Set();
    if (vl) Object.keys(tree.all).forEach(id => Object.values(vl.devices[id]?.ports || {}).forEach(p => { p.u.forEach(v => s.add(v)); p.t.forEach(v => s.add(v)); }));
    return [...s].sort((a, b) => a - b);
  }, [vl, tree]);
  const vlanOn = vlan && !edit && vl ? vlan : null;
  const traced = useMemo(() => (vlanOn ? trace(vl, data?.links || [], vlanOn, keyOf) : null), [vl, data, vlanOn]);
  const vlanCtx = useMemo(() => (vl && !edit ? { vl, names: vl.names, current: vlanOn, pick: setVlan } : null), [vl, vlanOn, edit]);
  // kartica druge lokacije nema svoj zapis: vazi stanje veze do nje
  const vlanAt = useCallback(id => { const s = traced.nodes[id]; if (s || !id.startsWith('e:')) return s; const k = traced.links[keyOf(tree.all[id].link || {})]; return k === 'yes' ? 'in' : k === 'maybe' || k === 'unknown' ? k : undefined; }, [traced, tree]);
  const [listOpen, setListOpen] = useState(false), finder = useRef(null);         // klik na mapu zatvara spisak, a istaknuti uredjaji ostaju
  const query = q.trim().toLowerCase();
  const hits = useMemo(() => (query.length < 2 ? [] : (data?.nodes || []).filter(n => `${n.name} ${n.ip || ''}`.toLowerCase().includes(query))), [query, data]);
  useDismiss(listOpen && hits.length > 0, byKey => { setListOpen(false); if (byKey) setQ(''); }, finder);
  const fold = useCallback(id => setClosed(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; }), []);
  const packed = useMemo(() => new Set(packs.flatMap(p => p.leaf)), [packs]);
  const cards = useMemo(() => {
    const hit = new Set(hits.map(n => n.id)), out = {};
    for (const id of visible(tree, closed)) {
      const v = tree.all[id], n = v.node;
      let lost = false;
      if (n.status === 'offline') for (let u = v.up; u && !lost; u = tree.all[u].up) lost = tree.all[u].node.status === 'offline';
      if (lost && (tree.extra[id] || []).some(e => ['online', 'warning'].includes(tree.all[e.to].node.status))) lost = false;   // ima i drugi put, pa je pao on sam
      const dim = query.length > 1 ? !hit.has(id) : !!chain && !chain.has(id) && v.up !== lit && !(tree.extra[lit] || []).some(e => e.to === id);
      const at = traced && query.length < 2 ? vlanAt(id) || 'none' : null;
      out[id] = { n, name: label(n), sub: kindText(n), port: packed.has(id) ? v.port : null, note: packed.has(id) ? v.link?.name : null, state: lost ? 'lost' : n.status === 'offline' || n.status === 'warning' ? n.status : '',
        flags: `${dim || (at && at === 'none') ? 'dim' : ''} ${at ? `v-${at}` : ''} ${query.length > 1 && hit.has(id) ? 'hit' : ''}`, folded: closed.has(id), hidden: closed.has(id) ? below(tree, id).length : v.kids.length, onFold: fold, width: nw[id], height: H };
    }
    return out;
  }, [tree, closed, hits, query, chain, lit, packed, nw, label, kindText, fold, traced, vlanAt]);

  const handles = (w, h) => [{ type: 'target', position: 'top', x: w / 2, y: 0, width: 1, height: 1 }, { type: 'source', position: 'bottom', x: w / 2, y: h, width: 1, height: 1 }, { type: 'source', id: 'link', position: 'left', x: -10, y: h / 2 - 10, width: 20, height: 20 }];
  const lines = useMemo(() => wires(tree, closed, pos, nw, count, groups.map(g => ({ nodes: new Set(g.nodes), ...boundsOf(g.nodes, pos, nw, 24) })).filter(g => g.width), !!drag, room), [tree, closed, pos, nw, room, count, groups, drag]);
  const boxes = useMemo(() => Object.keys(cards).map(id => ({ ...pos[id], width: nw[id], height: H })), [cards, pos, nw]);
  const rings = useMemo(() => linkRings(lines, data?.bundles, boxes, tagWidth), [lines, data, boxes]);      // LINK_BUNDLE_V1
  const tags = useMemo(() => nameTags(lines, [...boxes, ...ringBoxes(rings)], tagWidth), [lines, boxes, rings]);     // LINK_NAME_V1
  const nodes = useMemo(() => {
    const box = (id, type, b, zIndex, extra) => ({ id, type, position: { x: b.x, y: b.y }, width: b.width, height: b.height, measured: { width: b.width, height: b.height }, handles: handles(b.width, b.height), zIndex, ...extra });
    const g = groups.map(v => {
      const b = boundsOf(v.nodes, pos, nw, GROUP_PAD, groupTop(v));
      return b && box(`g:${v.id}`, 'bubble', b, -3, { data: v, selected: sel.has(`g:${v.id}`), draggable: edit, selectable: edit, style: edit ? undefined : { pointerEvents: 'none' } });
    }).filter(Boolean);
    const names = g.filter(v => v.data.name).map(v => {
      const width = nameWidth(v.data.name, v.width - 36), x = labelX({ ...v.position, width: v.width }, width, lines.map(l => l.path));
      return box(`gn:${v.data.id}`, 'gname', { x, y: v.position.y - NAME_H / 2, width, height: NAME_H }, 2, { data: { name: v.data.name, color: v.data.color, sel: v.selected, k: Math.max(1, Math.min(1.5, (v.position.x + v.width - 8 - x) / width)) }, selectable: false, draggable: edit, style: edit ? undefined : { pointerEvents: 'none' } });
    });
    const p = packs.map(v => box(v.id, 'pack', packBox(v, pos, nw), -2, { data: { bare: v.whole, sel: one === v.id, dim: query.length > 1 || (!!chain && v.up !== one && !v.leaf.includes(one)) }, selectable: false, draggable: edit, style: edit && !v.group ? undefined : { pointerEvents: 'none' } }));
    return [...g, ...names, ...p, ...Object.keys(cards).map(id => box(id, 'device', { ...pos[id], width: nw[id], height: H }, 1, { data: cards[id], selected: sel.has(id), draggable: edit }))];
  }, [groups, packs, cards, pos, nw, sel, edit, chain, one, query, lines]);

  const edges = useMemo(() => {
    const cls = (l, hot, dim, down) => [l.wifi ? 'wifi' : l.vpn ? 'vpn' : l.proof, l.medium === 'dac' && 'dac', l.speed >= 1e10 ? 'g10' : l.speed >= 1e9 && 'g1', l.fiber && 'fiber', l.warning && 'warn', hot && 'hot', dim && 'dim', down && 'down'].filter(Boolean).join(' ');
    const nm = id => tree.all[id]?.node.name || '';
    return lines.map(v => {
      const ends = v.leaf || [v.to], hot = !v.loop && !!chain && ends.some(id => chain.has(id)) && chain.has(v.from), keys = v.leaf ? v.leaf.map(id => keyOf(tree.all[id].link)) : v.link ? [keyOf(v.link)] : [], mark = !!wire && keys.some(k => wire.keys.includes(k));
      const dim = query.length > 1 || (!!chain && !hot && v.from !== lit && !(v.loop && v.to === lit)), down = !v.loop && ends.every(id => ['offline', 'lost'].includes(cards[id]?.state));
      // VLAN: na zajednickoj liniji vazi najjace stanje medju njenim vezama
      const via = traced && query.length < 2 ? ['yes', 'maybe', 'half', 'unknown'].find(s => keys.some(k => traced.links[k] === s)) || 'none' : null;
      const l = linkOf(tree, v);
      // protok u smeru linije (ka uredjaju ispod) i nazad; zajednicka linija je zbir
      const flows = v.leaf ? v.leaf.map(id => flowOf(tree.all[id].link, v.from)) : [flowOf(l, v.from)], some = flows.filter(Boolean);
      const flow = some.length ? { down: some.reduce((a, f) => a + f.down, 0), up: some.reduce((a, f) => a + f.up, 0) } : null;
      return { id: v.id, source: v.from, target: v.to, type: 'wire', zIndex: hot || mark || via === 'yes' || via === 'half' ? 3 : 0, data: { ...v, flow, tag: tags[v.id], speed: v.leaf ? null : l.speed, keys, hit: edit ? !v.leaf && 10 : keys.length > 0 && REACH, fiber: l.fiber, warn: l.warning, cls: `${cls(l, hot || mark, (dim || via === 'none') && !mark, down)}${via ? ` v-${via}` : ''}`, fromName: nm(v.from), toName: nm(v.to) } };
    });
  }, [tree, lines, tags, chain, lit, query, cards, edit, wire, traced]);

  const hoops = useMemo(() => { const by = Object.fromEntries(edges.map(e => [e.id, e.data])); return rings.map(r => ({ ...r, cls: by[r.lines[0]].cls, keys: r.lines.flatMap(id => by[id].keys) })); }, [rings, edges]);
  // ── zoom na celu mapu pri otvaranju ──
  const scannedAt = maps.find(m => m.location === where)?.scannedAt;
  const fitKey = ready ? `${tid}|${where}|${scannedAt}` : null;
  const back = useRef(null);
  const fade = useCallback(out => {
    clearTimeout(back.current);
    board.current?.toggleAttribute('data-out', out);
    if (out) back.current = setTimeout(() => board.current?.removeAttribute('data-out'), 2000);     // mapa nikad ne sme da ostane nevidljiva
  }, []);
  const shown = useRef(null);      // prvi put data-out stoji vec u JSX-u (React ga posle ne dira), da se ne vidi ni jedna slicica pre zoom-a
  useLayoutEffect(() => { const k = fitKey && mapKey; if (k && shown.current !== k) fade(true); shown.current = k; }, [fitKey, mapKey, fade]);
  useEffect(() => {
    if (!fitKey) return undefined;
    let raf;
    // mapa koja se menja je nevidljiva: odmah dobije pravi zoom, pa se tek onda pojavi
    const i = setTimeout(() => {
      const hidden = board.current?.hasAttribute('data-out');
      flow.fitView({ ...FIT, duration: hidden ? 0 : 300 });
      if (hidden) raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => fade(false)); });
    }, 80);
    return () => { clearTimeout(i); cancelAnimationFrame(raf); };
  }, [fitKey, flow, fade]);

  // ── uredjivanje ──
  const save = useCallback(next => {
    const list = next ? Object.entries(next).map(([node, p]) => ({ node, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })) : [];
    // jedan po jedan, da starije cuvanje ne stigne posle novijeg
    queue.current = queue.current.then(() => api.put(`/tenants/${tid}/topology/positions`, { location: where, positions: list })).catch(fail);
  }, [tid, where, fail]);
  const commit = useCallback(next => { setHist(h => [...h.slice(-49), manual]); setManual(next); save(next); }, [manual, save, setManual]);
  const undo = useCallback(() => { if (!hist.length) return; const prev = hist[hist.length - 1]; setHist(h => h.slice(0, -1)); setManual(prev); save(prev); }, [hist, save, setManual]);

  useEffect(() => {
    const key = e => {
      alt.current = e.altKey;
      if (e.type === 'keydown' && edit && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); undo(); }
      if (e.type === 'keydown' && e.key === 'Escape') { if (!live.current.busy) setVlan(null); setSel(new Set()); setPicking(null); setWire(null); }      // prvo zatvara ono sto je otvoreno, pa prekida pracenje VLAN-a
    };
    window.addEventListener('keydown', key); window.addEventListener('keyup', key);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); };
  }, [edit, undo]);

  const onDragStart = (_, node, all) => {
    const ids = new Set();
    for (const n of all?.length ? all : [node]) {
      if (n.type === 'device') ids.add(n.id);
      else (n.type === 'pack' ? packs.find(p => p.id === n.id)?.leaf : groups.find(g => `g:${g.id}` === n.id || `gn:${g.id}` === n.id)?.nodes)?.forEach(x => pos[x] && ids.add(x));
    }
    const list = [...ids];
    dragRef.current = { lead: node.id, start: { ...node.position }, ids: list, origin: Object.fromEntries(list.map(id => [id, raw[id]])), box: boundsOf(list, pos, nw, 0),
      others: Object.keys(pos).filter(id => !ids.has(id)).map(id => ({ ...pos[id], width: nw[id], height: H })) };
  };
  const onNodesChange = useCallback(changes => {
    // okvir za izbor (Shift) bira uredjaje, ne i grupu preko koje predje
    const boxing = rf.getState().userSelectionActive, picks = changes.filter(c => c.type === 'select' && !(boxing && c.selected && c.id.startsWith('g:')) && (!live.current.picking || (boxing && c.selected)));
    if (picks.length) setSel(p => { const n = new Set(p); picks.forEach(c => (c.selected ? n.add(c.id) : n.delete(c.id))); return n; });
    const d = dragRef.current, c = d && changes.find(x => x.type === 'position' && x.dragging && x.position && x.id === d.lead);
    if (!c) return;
    let dx = c.position.x - d.start.x, dy = c.position.y - d.start.y, lines = null;
    if (magnet && !alt.current) {
      const s = snap({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.others, 7 / flow.getZoom());
      dx += s.dx; dy += s.dy; lines = s;
    }
    setGuides(lines);
    setDrag(Object.fromEntries(d.ids.map(id => [id, { x: d.origin[id].x + dx, y: d.origin[id].y + dy }])));
  }, [magnet, flow, rf]);
  const onDragStop = () => {
    const d = dragRef.current;
    dragRef.current = null; setGuides(null);
    if (!d || !drag) return;
    const first = d.ids[0], dx = drag[first].x - d.origin[first].x, dy = drag[first].y - d.origin[first].y;
    setDrag(null);
    if (!dx && !dy) return;
    const next = { ...(manual || {}), ...base, ...drag };
    // uredjaji u skupljenoj grani idu zajedno sa njom
    d.ids.filter(id => closed.has(id)).forEach(id => below(tree, id).forEach(k => { if (manual?.[k]) next[k] = { x: manual[k].x + dx, y: manual[k].y + dy }; }));
    commit(next);
  };

  // ── radnje ──
  const call = async fn => { setError(''); try { await fn(); await load(); return true; } catch (e) { fail(e); return false; } };
  const scan = force => { setScanAsk(false); if (force) { setMine({}); setHist([]); setSel(new Set()); } call(() => api.post(`/tenants/${tid}/topology/scan`, { location: where, force })); };
  // sta bi prinudno skeniranje obrisalo na ovoj mapi
  const own = { links: (data?.edits || []).filter(r => [r.a, r.b].some(id => byId[id]?.location === where)).length, devices: (data?.nodes || []).filter(n => n.manual && n.location === where).length, moved: (data?.overrides || []).filter(o => o.type !== 'same' && o.location === where).length };
  const setRoot = root => call(async () => { await api.put(`/tenants/${tid}/topology/root`, { location: where, root }); if (manual) commit(null); })
    .then(() => setTimeout(() => flow.fitView({ ...FIT, duration: 350 }), 150));
  const picked = [...sel].filter(id => tree.all[id] && tree.all[id].node.kind !== 'exit');
  const makeGroup = (nodes = picked) => call(async () => {
    const { data: r } = await api.post(`/tenants/${tid}/topology/groups`, { location: where, name: '', color: 'indigo', nodes });
    setSel(new Set([`g:${r.id}`]));
  });
  const patchGroup = (g, ch) => call(() => api.put(`/tenants/${tid}/topology/groups/${g.id}`, { location: where, name: g.name, color: g.color, nodes: g.nodes, ...ch }));
  const dropGroup = g => call(() => api.delete(`/tenants/${tid}/topology/groups/${g.id}`)).then(() => setSel(new Set()));
  // ── veze i uredjaji (TOPOLOGY_EDIT_V1) ──
  const nameOf = id => { const n = byId[id] || data?.unplaced.find(u => u.id === id) || data?.overrides.find(o => o.node === id) || tree.all[id]?.node; return n ? n.name || label(n) : id; };
  const setNode = (node, ch) => call(() => api.put(`/tenants/${tid}/topology/node`, { node, ...ch }));
  // rucna izmena moze da sakrije ono sto je skeniranje naslo; ovde je za jedan uredjaj sta je bilo i kako da se vrati
  const scannedOf = id => (data?.scanned || []).filter(l => (l.a === id || l.b === id) && !(data.links.some(x => x.a === l.a && x.b === l.b && x.pa === l.pa && x.pb === l.pb))).map(l => (l.a === id ? { up: l.b, port: l.pb, own: l.pa, a: l.a, b: l.b } : { up: l.a, port: l.pa, own: l.pb, a: l.a, b: l.b }));
  const restore = s => call(async () => {
    await api.post(`/tenants/${tid}/topology/links/reset`, { a: s.a, b: s.b, n: null });
    // rucna veza na koju je uredjaj premesten vise ne vazi; kad ih ima vise, ne zna se koja je to
    const now = cur?.link && (cur.link.src || cur.link);
    if (now?.proof === 'manual' && !tree.extra[one] && (now.a !== s.a || now.b !== s.b)) await api.post(`/tenants/${tid}/topology/links/reset`, { a: now.a, b: now.b });
  });
  const targets = useMemo(() => {
    const by = {};
    (data?.nodes || []).forEach(n => { (by[n.location] ||= []).push({ id: n.id, name: n.name || label(n) }); });
    return Object.keys(by).sort((a, b) => (b === where) - (a === where) || a.localeCompare(b)).map(l => [locName(l), by[l].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))]);
  }, [data, where, label, locName]);
  const edits = useMemo(() => (data?.edits || []).filter(r => [r.a, r.b].some(id => byId[id]?.location === where || !byId[id])), [data, byId, where]);
  const over = data?.overrides || [];      // sa svih mapa: prebacen uredjaj se trazi tamo gde je bio
  const news = maps.find(m => m.location === where)?.changes || [], waiting = (canEdit && maps.find(m => m.location === where)?.pending) || EMPTY;
  const monitored = useMemo(() => [...(data?.nodes || []).filter(n => (!n.ext || n.listed) && n.kind !== 'shared'), ...(data?.unplaced || [])].map((n, _i, all) => ({ id: n.id, name: n.location && all.some(o => o.id !== n.id && o.name === n.name) ? `${n.name} (${locName(n.location)})` : n.name })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), [data, locName]);
  // gornji uredjaj je onaj blizi pocetnoj tacki; on moze da se zameni drugim
  const openLink = (l, down) => {
    const v = l.src || l, d = down || (tree.all[l.b]?.up === l.a ? l.b : tree.all[l.a]?.up === l.b ? l.a : l.b), dn = d === l.a ? v.a : v.b, flip = dn === v.a;
    const row = data.edits.find(r => !r.hidden && r.n === (v.n || 0) && ((r.a === v.a && r.b === v.b) || (r.a === v.b && r.b === v.a)));
    setLinkForm({ up: flip ? v.b : v.a, port: flip ? v.pb : v.pa, down: dn, own: flip ? v.pa : v.pb, speed: row?.speed, medium: row?.medium, name: v.name || '', old: [v.a, v.b], n: v.n || 0, edited: !!row });
  };
  // LINK_BUNDLE_V1: svi kablovi izmedju ista dva uredjaja; portovi uvek redom a, b
  const cablesOf = l => (data?.links || []).filter(x => x.a === l.a && x.b === l.b);
  const openBundle = (l, id) => { const g = data.bundles?.find(x => x.id === id); setBundleForm({ a: l.a, b: l.b, id, name: g?.name || '', n: g ? g.n : cablesOf(l).filter(x => !x.bundle).map(x => x.n || 0), cables: cablesOf(l) }); };
  const pickRing = r => { const l = data.links.find(x => x.bundle === r.id); if (picking || !l) return; if (edit) openBundle(l, r.id); else { setSel(none); setWire({ keys: r.keys, bundle: r.id }); } };
  const linkedTo = id => (data?.links || []).filter(l => l.a === id || l.b === id).map(l => (l.a === id ? l.b : l.a));
  const again = f => { setPastOpen(false); setLinkForm({ ...f, linked: linkedTo(f.down) }); };
  const addLink = id => setLinkForm({ up: '', down: id, linked: linkedTo(id) });
  const dropped = (e, st) => {
    const from = st?.fromNode?.id, p = e.changedTouches?.[0] || e;
    const to = document.elementFromPoint(p.clientX, p.clientY)?.closest('.react-flow__node-device')?.dataset.id;
    if (!from || !to || from === to || tree.all[to]?.node.kind === 'exit') return;
    // dodaje se nova veza onom koji je prevucen; ako je drugi ispod njega (ili je prevucena pocetna tacka), onda drugom
    const [up, down] = !tree.all[from]?.up || below(tree, from).includes(to) ? [from, to] : [to, from], v = tree.all[down], src = v?.up !== up && v?.link && (v.link.src || v.link);
    const other = src && (src.a === down ? src.b : src.a);
    setLinkForm({ up, down, linked: linkedTo(down), move: src ? [src.a, src.b] : null, moveN: src?.n || 0, moveName: src && nameOf(other) });
  };
  const saved = async r => { setLinkForm(null); setBundleForm(null); setDevForm(null); setSameFor(null); setToList(null); await load(); if (r?.id) setSel(new Set([r.id])); };
  const removeDevice = n => { setDropDev(null); call(() => api.delete(`/tenants/${tid}/topology/devices/${n.id.slice(2)}`)).then(() => setSel(new Set())); };
  // ── grupe i okviri ──
  const clickNode = (_, n) => {
    if (!edit) return;
    const pack = n.type === 'pack' && packs.find(p => p.id === n.id);
    if (!picking && n.type === 'gname') { setSel(new Set([`g:${n.id.slice(3)}`])); return; }
    if (!picking) { if (pack) setSel(new Set([n.id])); return; }
    const ids = pack ? pack.leaf : n.type === 'device' && n.data.n.kind !== 'exit' ? [n.id] : [];
    setSel(p => { const s = new Set(p), on = ids.every(id => s.has(id)); ids.forEach(id => (on ? s.delete(id) : s.add(id))); return s; });
  };
  const startPicking = g => { setPicking({ group: g || null }); setSel(new Set(g ? g.nodes.filter(id => tree.all[id]) : picked)); };
  const finishPicking = () => {
    const g = picking.group, away = g ? g.nodes.filter(id => !tree.all[id]) : [];     // clan koga trenutno nema na mapi ostaje
    setPicking(null);
    if (!g) { makeGroup(); return; }
    patchGroup(g, { nodes: [...picked, ...away] }).then(() => setSel(new Set([`g:${g.id}`])));
  };
  const setSplit = (id, on) => call(() => api.put(`/tenants/${tid}/topology/split`, { location: where, packs: [...[...tree.split].filter(x => x !== id && x !== `+${id}`), ...(on ? [id] : id.split(':').length > 3 ? [`+${id}`] : [])] }));   // okvir grupe pamti i izbor jedne linije
  const show = n => {
    setQ('');
    const other = n.location !== undefined && n.location !== where;
    if (other) { fade(true); setTimeout(() => setLoc(n.location), calm() ? 0 : WAIT); }
    // posle promene mape stablo se tek pravi, pa se do uredjaja dolazi u sledecem koraku
    setTimeout(() => {
      setClosed(none); setSel(new Set([n.id]));
      setTimeout(() => { const v = flow.getNode(n.id); if (v && !(polled(n) && !live.current.edit)) flow.setCenter(v.position.x + (v.width || W) / 2, v.position.y + H / 2, { zoom: Math.max(1, flow.getZoom()), duration: 450 }); }, 120);
    }, other ? 420 + WAIT : 0);
  };
  // jedna veza: prikaze se uredjaj na drugoj strani; vise njih: samo se otvori ta mapa
  const openExit = v => { if (v.there.length === 1) show(v.there[0]); else { setQ(''); fade(true); setTimeout(() => setLoc(v.toLocation), calm() ? 0 : WAIT); } };
  const go = n => (n.kind === 'exit' ? openExit(n) : show(n));
  const toggleEdit = () => { setPicking(null); setWire(null); setEdit(e => !e); setSel(new Set()); setHist([]); };
  const toggleFlow = () => setFlowOn(f => { try { localStorage.setItem(FLOW_KEY, f ? '0' : '1'); } catch {} return !f; });
  const toggleMagnet = () => setMagnet(m => { try { localStorage.setItem(SNAP_KEY, m ? '0' : '1'); } catch {} return !m; });

  const pack = edit && !picking && one ? packs.find(p => p.id === one) : null;
  const group = !picking && one?.startsWith('g:') ? groups.find(g => `g:${g.id}` === one) : null;
  const cur = !picking && one && tree.all[one] ? tree.all[one] : null;
  const spread = !!cur && faced;       // MAP_FOCUS_V1
  useEffect(() => { setDetails(false); setNoFace(null); setPlaced(null); }, [one]);
  const sc = data?.scan;
  // ── izabrana veza (MAP_PORTS_V1) ──
  const infoOf = l => [l.speed && speedText(l.speed), (l.medium || l.fiber) && l.medium !== 'wifi' && t(`topology.medium.${l.medium || 'fiber'}`), t(`topology.proof.${l.wifi ? 'wifi' : l.proof}`)].filter(Boolean);
  const wired = useMemo(() => {
    if (!wire || edit || one) return null;
    const all = (data?.links || []).filter(l => wire.keys.includes(keyOf(l)) && byId[l.a] && byId[l.b]).map(l => {
      const up = tree.all[l.a]?.up === l.b ? 'b' : 'a', down = up === 'a' ? 'b' : 'a', end = x => ({ node: byId[l[x]], name: byId[l[x]].name || label(byId[l[x]]), port: l[`p${x}`] });      // gornji je onaj blizi pocetnoj tacki
      return { key: keyOf(l), link: l, ends: [end(up), end(down)] };
    });
    if (!all.length) return null;
    if (all.length > 1) return { items: all.map(v => ({ key: v.key, node: v.ends[1].node, name: v.ends[1].name, port: v.ends[0].port, facts: [v.link.name, ...infoOf(v.link)] })).sort((a, b) => (a.port || '~').localeCompare(b.port || '~', undefined, { numeric: true }) || a.name.localeCompare(b.name)) };
    const f = flowOf(all[0].link, all[0].ends[0].node.id);
    return { ends: all[0].ends, link: all[0].link, facts: infoOf(all[0].link), warning: all[0].link.warning, flow: f && <FlowText flow={f} speed={all[0].link.speed} /> };
  }, [wire, edit, one, data, byId, tree, label, t]);   // eslint-disable-line react-hooks/exhaustive-deps
  // sta panel veze nudi za grupu: pregled, izmenu ili pravljenje
  const bundleOf = l => {
    const cables = l ? cablesOf(l) : [], g = l?.bundle && data.bundles.find(x => x.id === l.bundle), whole = !!wire?.bundle && wire.keys.length > 1;
    if (cables.length < 2 || (!g && !canEdit)) return null;
    return { name: g?.name, count: g?.n.length, whole, grouped: !!g, onOpen: g && !whole ? () => setWire({ keys: cables.filter(x => x.bundle === g.id).map(keyOf), bundle: g.id }) : null, onEdit: canEdit ? () => openBundle(l, g?.id) : null };
  };
  const portsOf = id => {
    const at = {};
    (data?.links || []).forEach(l => { for (const [x, y] of [['a', 'b'], ['b', 'a']]) if (l[x] === id && l[`p${x}`] && byId[l[y]]) (at[l[`p${x}`]] ||= []).push({ node: byId[l[y]], name: byId[l[y]].name || label(byId[l[y]]) }); });
    return at;
  };
  const scannable = (data?.nodes || []).some(n => n.location === where && n.id.startsWith('n:') && !n.listed);
  const canMove = n => n.id[1] === ':' && 'nvhuxm'.includes(n.id[0]);
  const canName = n => n.id[1] === ':' && { n: canEdit, m: canEdit, x: canEdit, v: hasPerm('perm_servers_manage'), h: hasPerm('perm_nas_manage'), u: hasPerm('perm_ups_manage') }[n.id[0]];
  const joinGroup = (gid, ids) => { const g = groups.find(x => x.id === gid); if (g) patchGroup(g, { nodes: [...new Set([...g.nodes, ...ids])] }).then(ok => ok && setSel(new Set([`g:${g.id}`]))); };
  // skeniranje ih je naslo, a nisu u Mreznim uredjajima; server, NAS, UPS i internet tamo ni ne idu
  const loose = (data?.nodes || []).filter(n => n.location === where && n.id.startsWith('x:') && !['internet', 'server', 'nas', 'ups'].includes(n.kind)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  // samo neko vreme posle skeniranja; mapa se osvezava na 30 s, pa samo nestane
  const fresh = !!sc?.finishedAt && Date.now() - new Date(sc.finishedAt) < ISSUES_MS, issues = fresh ? sc.failed.length + (data?.unplaced.length || 0) : 0;

  return (
    <VlanContext.Provider value={vlanCtx}>
    <div className={`topo ${edit ? 'editing' : ''} -m-4 lg:-m-6 h-[calc(100%+2rem)] lg:h-[calc(100%+3rem)] flex flex-col min-h-[420px]`}>
      <div className="px-4 lg:px-6 pt-4 pb-3 border-b border-gray-800 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold mr-2">{t('topology.title')}</h1>
          {maps.length > 1 && (
            <MapTabs key={tid} value={where} onChange={setLoc} onLeave={fade} label={t('topology.location')}
              items={maps.map(m => [m.location, <>{locName(m.location)} <span className="text-xs opacity-60">{data.nodes.filter(n => n.location === m.location && n.kind !== 'shared').length}</span></>])} />
          )}
          {ready && canEdit && <button type="button" className="btn-secondary !px-2.5" title={t('locations.title')} aria-label={t('locations.title')} onClick={() => setMapsForm(true)}><MapPin size={16} /></button>}
          <div className="flex-1" />
          {/* bez podataka polje ostaje, da se zna da postoji i sta treba uraditi */}
          {ready && !edit && !vlanList.length && scannable && (
            <span title={t('topology.vlan.empty')}><Select disabled className="input !py-1.5 !w-auto" value="" onChange={() => {}} aria-label={t('topology.vlan.follow')}><option value="">{t('topology.vlan.pick')}</option></Select></span>
          )}
          {ready && !edit && vlanList.length > 0 && (
            <Select search className={`input !py-1.5 !w-auto max-w-[13rem] ${vlanOn ? '!border-green-500/60' : ''}`} value={vlan ?? ''} onChange={e => { setVlan(e.target.value ? +e.target.value : null); setQ(''); }} aria-label={t('topology.vlan.follow')} title={t('topology.vlan.hint')}>
              <option value="">{t('topology.vlan.pick')}</option>
              {(vlan && !vlanList.includes(vlan) ? [vlan, ...vlanList] : vlanList).map(v => <option key={v} value={v}>{`VLAN ${vlanTitle(vl.names, v)}`}</option>)}
            </Select>
          )}
          {ready && (
            <div ref={finder} className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
              <input className={`input !pl-8 !py-1.5 ${edit ? 'w-52 lg:w-40' : 'w-52 tab:w-40'}`} value={q} onClick={() => setListOpen(true)} onChange={e => { setQ(e.target.value); setListOpen(true); setSel(new Set()); }} placeholder={t('topology.search')} aria-label={t('topology.search')}
                onKeyDown={e => { if (e.key === 'Enter' && hits[0]) show(hits[0]); if (e.key === 'Escape') setQ(''); }} />
              {hits.length > 0 && listOpen && (
                <div className="topo-panel absolute right-0 top-full mt-1 z-30 w-80 max-w-[85vw] p-1">
                  {hits.slice(0, 9).map(n => { const [I, c] = KIND[kindOf(n)]; return (
                    <button key={n.id} type="button" className="flex items-center gap-2 w-full text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-800" onClick={() => show(n)}>
                      <I size={14} color={c} className="flex-shrink-0" /><span className="truncate flex-1">{n.name}</span>{n.location !== where && <span className="text-xs text-gray-500 flex-shrink-0">{locName(n.location)}</span>}
                    </button>
                  ); })}
                </div>
              )}
            </div>
          )}
          {edit && <>
            <button type="button" className="btn-secondary" title={t('topology.deviceAdd')} aria-label={t('topology.deviceAddShort')} onClick={() => setDevForm({ to: cur && cur.node.kind !== 'exit' ? one : '' })}><Plus size={16} /> {t('topology.device')}</button>
            <button type="button" className={picking ? 'btn-primary' : 'btn-secondary'} aria-pressed={!!picking} onClick={() => (picking ? setPicking(null) : startPicking(null))}><Group size={16} /> {t('topology.group')}</button>
            <button type="button" className={magnet ? 'btn-primary' : 'btn-secondary'} aria-pressed={magnet} onClick={toggleMagnet} title={`${t('topology.magnet')}: ${t('topology.magnetHint')}`} aria-label={t('topology.magnet')}><Magnet size={16} /></button>
            <button type="button" className="btn-secondary" onClick={undo} disabled={!hist.length} title={t('topology.undoHint')} aria-label={t('topology.undo')}><Undo2 size={16} /></button>
            <button type="button" className="btn-secondary" onClick={() => setAsk(true)} disabled={!manual} title={t('topology.relayout')} aria-label={t('topology.relayout')}><RotateCcw size={16} /></button>
          </>}
          {ready && !edit && <button type="button" className={flowOn ? 'btn-primary' : 'btn-secondary'} aria-pressed={flowOn} title={t('topology.flowHint')} onClick={toggleFlow}><Activity size={16} /> {t('topology.flow')}</button>}
          {canEdit && ready && <button type="button" className={edit ? 'btn-primary' : 'btn-secondary'} onClick={toggleEdit}>{edit ? <Check size={16} /> : <PencilRuler size={16} />} {t(edit ? 'topology.done' : 'topology.edit')}</button>}
          {canEdit && !edit && <button type="button" className={!ready || scannedAt ? 'btn-secondary' : 'btn-primary'} onClick={() => setScanAsk(true)} disabled={running || !ready || !scannable} title={t(scannable ? 'topology.scanHint' : 'topology.scanNone', { location: locName(where) })}>
            {running ? <Spinner size={14} /> : <ScanSearch size={16} />} {running ? t('topology.scanning', { n: sc.total ? `${sc.done}/${sc.total}` : '...' }) : t('topology.scan')}</button>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
          {ready && <span>{scannedAt ? t('topology.scanned', { date: fmtDateTime(scannedAt) }) : t('topology.neverScanned')}</span>}
          {issues > 0 && <button type="button" className="inline-flex items-center gap-1 text-yellow-400 hover:text-yellow-300" onClick={() => setInfo(true)}><AlertTriangle size={12} />
            {[sc.failed.length && t('topology.failed', { count: sc.failed.length }), data.unplaced.length && t('topology.unplaced', { count: data.unplaced.length })].filter(Boolean).join(' · ')}</button>}
          {waiting.length > 0 && <button type="button" className="inline-flex items-center gap-1 text-yellow-400 hover:text-yellow-300 font-medium" onClick={() => setDiff(true)}><ScanSearch size={12} /> {t('topology.reviewWaits', { count: waiting.length })}</button>}
          {news.length > 0 && !waiting.length && <button type="button" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300" onClick={() => setDiff(true)}><ScanSearch size={12} /> {t('topology.changes')} ({news.length})</button>}
          {canEdit && loose.length > 0 && <button type="button" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300" onClick={() => setToList(loose)}><ListPlus size={12} /> {t('topology.toList')} ({loose.length})</button>}
          {edit && edits.length + over.length > 0 && <button type="button" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300" onClick={() => setListing(true)}><History size={12} /> {t('topology.edits')} ({edits.length + over.length})</button>}
          {ready && <button type="button" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300" onClick={() => setPastOpen(true)}><History size={12} /> {t('topology.past.title')}</button>}
          {ready && !edit && Object.keys(cards).length > 0 && <button type="button" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300" title={t('topology.pdf.hint')} onClick={() => setPdf(true)}><FileDown size={12} /> {t('topology.pdf.go')}</button>}
          {edit ? <span className="text-gray-400">{t('topology.editHint')}</span> : <HelpBox topic="topology" />}
        </div>
        {(error || sc?.error) && <Alert type="error" message={error || msgT(sc.error)} onClose={error ? () => setError('') : undefined} />}
      </div>

      {!data && !error ? <div className="flex-1 grid place-items-center"><Spinner size={22} /></div> : data && !ready ? (
        <div className="p-6"><Empty icon={Network} title={t('topology.emptyTitle')} subtitle={t('topology.emptySubtitle')} action={canEdit && <button type="button" className="btn-primary" onClick={() => setMapsForm(true)}><MapPin size={16} /> {t('locations.add')}</button>} /></div>
      ) : ready && (
        <div ref={board} data-out="" className="topo-board relative flex-1 min-h-0">
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} colorMode="dark" minZoom={0.1} maxZoom={2.2} onNodesChange={onNodesChange}
            onNodeDragStart={onDragStart} onNodeDragStop={onDragStop} onSelectionDragStart={(e, all) => onDragStart(e, all[0], all)} onSelectionDragStop={onDragStop}
            onNodeDoubleClick={(_, n) => { const v = tree.all[n.id]?.node; if (v?.kind === 'exit') openExit(v); }}
            nodesDraggable={edit} nodesConnectable={edit} onConnectEnd={edit ? dropped : undefined} onNodeClick={clickNode} onPaneClick={() => { if (!picking) { setSel(new Set()); setWire(null); } }} onEdgeClick={picking ? undefined : (_, e) => { if (!edit) { if (e.data.keys.length) { setSel(none); setWire({ keys: e.data.keys }); } } else if (e.data.link) openLink(e.data.link); }} edgesFocusable={false} elementsSelectable selectionMode={SelectionMode.Partial} selectionKeyCode={edit ? 'Shift' : null} multiSelectionKeyCode={edit ? ['Control', 'Meta'] : null} deleteKeyCode={null} disableKeyboardA11y
            elevateNodesOnSelect={false} zoomOnDoubleClick={false}>
            <Background gap={26} size={edit ? 1.8 : 1.2} color={edit ? '#26355a' : '#172033'} />
            {flowOn && !edit && <Flow edges={spread ? placed?.edges || EMPTY : edges} place={spread ? placed : null} />}
            <ViewportPortal><Rings rings={hoops} onPick={pickRing} /></ViewportPortal>
            {!edit && <ViewportPortal><Scrim /></ViewportPortal>}
            {spread && <FocusHost key={one} tid={tid} node={cur.node} board={board} home={home} live={live} onPlace={setPlaced} onNoFace={setNoFace} details={details} onDetails={() => setDetails(d => !d)} card={{ x: pos[one].x + nw[one] / 2, y: pos[one].y + H / 2, w: nw[one] }} name={cur.node.name}
              links={(data.links || []).filter(l => l.a === one || l.b === one).map(l => { const s = l.a === one ? 'a' : 'b', o = s === 'a' ? 'b' : 'a', v = byId[l[o]]; return v && { link: l, port: l[`p${s}`], far: l[`p${o}`], node: v, name: v.name || label(v), place: v.location !== where ? locName(v.location) : null, up: tree.all[one].up === l[o], flow: flowOf(l, one) }; }).filter(Boolean)}
              at={portsOf(one)} onShow={show} onClose={() => setSel(new Set())} />}
            {/* na mapi sa malo uredjaja umanjeni prikaz bi ih samo pokrio */}
            {Object.keys(cards).length > 14 && <Overview area={boundsOf(Object.keys(cards), pos, nw, 0)} pannable zoomable position="bottom-right" nodeColor={n => (n.type !== 'device' ? 'transparent' : n.data.state === 'offline' ? '#ef4444' : KIND[kindOf(n.data.n)][1])} nodeStrokeWidth={0} nodeBorderRadius={16} maskColor="rgb(3 7 18 / .7)" />}
          </ReactFlow>
          <Guides lines={guides} />
          {traced && !spread && <VlanBar vlan={vlanOn} names={vl.names} onClose={() => setVlan(null)}
            count={Object.keys(tree.all).reduce((c, id) => { const s = id.startsWith('e:') ? null : traced.nodes[id]; if (s === 'in') c.in++; else if (s === 'maybe') c.maybe++; return c; }, { in: 0, maybe: 0 })} />}
          <Zoom scale={spread && placed ? placed.k : 1} onFit={spread && placed ? () => home.current && flow.setViewport(home.current.view, { duration: 250 }) : undefined} />
          {!Object.keys(cards).length && <div className="absolute inset-0 grid place-items-center pointer-events-none"><div className="pointer-events-auto"><Empty icon={MapPin} title={t('topology.mapEmpty', { name: locName(where) })} subtitle={t('topology.mapEmptyHint')}
            action={canEdit && <button type="button" className="btn-primary" onClick={() => { setEdit(true); setDevForm({}); }}><Plus size={16} /> {t('topology.deviceAddShort')}</button>} /></div></div>}
          <div className="topo-legend topo-panel hidden md:flex absolute left-[74px] bottom-3 z-10 flex-wrap max-w-[calc(100%-300px)] items-center gap-x-4 gap-y-1 px-3 py-2 text-xs text-gray-400 pointer-events-none">
            {[['g1', '2px solid #8b9bb8'], ['g10', '3px solid #38bdf8'], ['dac', '2px solid #f472b6'], ['fiber', '2px solid #facc15'], ['wifi', '2px dotted #2dd4bf'], ['vpn', null], ['mac', '2px dashed #8b9bb8']].map(([k, b]) => <span key={k} className="flex items-center gap-2 whitespace-nowrap">{b ? <i className="w-6" style={{ borderTop: b }} /> : <svg width="26" height="4" aria-hidden="true"><path d="M0 2H26" stroke="#a78bfa" strokeWidth="2.4" strokeDasharray="12 5 2 5" /></svg>}{t(`topology.legend.${k}`)}</span>)}
            <span className="flex items-center gap-2"><i className="w-4 h-3 rounded border border-dashed border-yellow-600" />{t('topology.unmonitored')}</span>
          </div>

          {picking && (
            <div className="topo-panel absolute left-1/2 -translate-x-1/2 top-3 z-20 flex flex-wrap items-center gap-3 pl-4 pr-2 py-2 text-sm max-w-[calc(100%-1.5rem)]">
              <span className="text-gray-300">{picked.length ? t('topology.picked', { count: picked.length }) : t('topology.pickHint')}</span>
              <div className="flex gap-2 ml-auto"><button type="button" className="btn-secondary" onClick={() => { setPicking(null); setSel(new Set()); }}>{t('common.cancel')}</button>
                <button type="button" className="btn-primary" disabled={picked.length < 2} onClick={finishPicking}><Check size={16} /> {t(picking.group ? 'common.save' : 'topology.groupMake')}</button></div>
            </div>
          )}
          {pack && (
            <aside className="topo-panel absolute right-3 top-3 z-20 w-80 max-w-[calc(100%-1.5rem)] p-4 text-sm space-y-3" aria-label={t('topology.packTitle')}>
              <div className="flex items-center -mt-1 -mr-1.5"><h3 className="font-semibold flex-1">{t('topology.packTitle')}</h3><IconButton icon={X} label={t('common.close')} onClick={() => setSel(new Set())} /></div>
              <p className="text-xs text-gray-400">{t('topology.packText', { devices: t('topology.devices', { count: pack.leaf.length }), name: nameOf(pack.up) })}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary !text-xs" onClick={() => setSplit(pack.id, true).then(() => setSel(new Set()))}><Ungroup size={14} /> {t('topology.packSplit')}</button>
                <button type="button" className="btn-secondary !text-xs" onClick={() => makeGroup(pack.leaf)}><Group size={14} /> {t('topology.packGroup')}</button>
              </div>
            </aside>
          )}
          {edit && !picking && picked.length > 1 && (
            <div className="topo-panel absolute left-1/2 -translate-x-1/2 top-3 z-20 flex items-center gap-3 pl-4 pr-2 py-2 text-sm">
              <span className="text-gray-300">{t('topology.picked', { count: picked.length })}</span>
              {groups.length > 0 && <GroupSelect groups={groups} skip={[]} onPick={g => joinGroup(g, picked)} />}
              <button type="button" className="btn-primary" onClick={() => makeGroup()}><Group size={16} /> {t('topology.groupMake')}</button>
            </div>
          )}

          {group && <GroupPanel key={group.id} group={group} onMembers={() => startPicking(group)} lines={[...new Set(group.nodes.map(id => tree.all[id]?.up).filter(Boolean))].flatMap(up => packable(tree, up)).filter(p => p.group === group.id)}
            onLines={(id, single) => setSplit(id, !single)} onSave={ch => patchGroup(group, ch)} onDrop={() => dropGroup(group)} onClose={() => setSel(new Set())} />}

          {wired && <LinkPanel key={wire.keys.join()} tid={tid} view={wired} bundle={bundleOf(data?.links.find(l => wire.keys.includes(keyOf(l))))} onShow={n => { setWire(null); show(n); }} onPick={k => setWire({ keys: [k] })} onEdit={canEdit && wired.link ? () => openLink(wired.link) : undefined} onClose={() => setWire(null)} />}
          {cur && (!spread || details || noFace === one) && <DevicePanel key={one} v={{ cur, one, edit, tree, groups, packs, maps, where, tid, canEdit, loose, pos }} go={go} label={label} locName={locName} nameOf={nameOf} canName={canName} canMove={canMove}
            act={{ call, again, addLink, openLink, setDevForm, setDropDev, setNode, setSel, setSplit, setRoot, setSameFor, setToList, patchGroup, restore, scannedOf }} />}
        </div>
      )}

      <Modal open={info} onClose={() => setInfo(false)} title={t('topology.issuesTitle')}>
        <div className="space-y-5 text-sm">
          {sc?.failed.length > 0 && <div><h4 className="font-medium text-gray-200 mb-1">{t('topology.failed', { count: sc.failed.length })}</h4><p className="text-xs text-gray-500 mb-2">{t('topology.failedHint')}</p>
            <ul className="space-y-1">{sc.failed.map(f => <li key={f.id || f.name} className="text-gray-300">{f.name} <span className="text-gray-500">— {msgT(f.error)}</span></li>)}</ul></div>}
          {data?.unplaced.length > 0 && <div><h4 className="font-medium text-gray-200 mb-1">{t('topology.unplaced', { count: data.unplaced.length })}</h4><p className="text-xs text-gray-500 mb-2">{t('topology.unplacedHint')}</p>
            <ul className="space-y-1">{data.unplaced.map(n => <li key={n.id} className="flex items-center gap-2 text-gray-300"><span className="min-w-0 break-words">{n.name} <span className="text-gray-500">— {t(`topology.kind.${kindOf(n)}`)}</span></span>{canEdit && ready && <button type="button" className="btn-secondary !text-xs ml-auto flex-shrink-0" onClick={() => { setInfo(false); setEdit(true); setDevForm({ pick: n.id }); }}><Plus size={14} /> {t('topology.place')}</button>}{canEdit && <button type="button" className="btn-secondary !text-xs flex-shrink-0" title={t('topology.hideHint')} onClick={() => setNode(n.id, { hidden: true })}><EyeOff size={14} /> {t('topology.hide')}</button>}</li>)}</ul></div>}
        </div>
      </Modal>
      {linkForm && <LinkForm key={`${linkForm.up}|${linkForm.down}|${linkForm.n ?? ''}`} tid={tid} form={linkForm} targets={targets} nameOf={nameOf} onDone={saved} onClose={() => setLinkForm(null)} />}
      {bundleForm && <BundleForm tid={tid} form={bundleForm} nameOf={nameOf} onDone={saved} onClose={() => setBundleForm(null)} />}
      {devForm && <DeviceForm tid={tid} location={where} form={devForm} targets={targets} free={data.unplaced} onDone={saved} onClose={() => setDevForm(null)} />}
      {diff && <ChangesList rows={waiting.length ? waiting : news} waits={waiting.length > 0} onSettle={accept => call(() => api.post(`/tenants/${tid}/topology/scan/review`, { location: where, accept }))} canShow={id => !!byId[id]} onShow={id => { setDiff(false); show(byId[id]); }} onClose={() => setDiff(false)} />}
      {mapsForm && <LocationsModal tid={tid} onDone={async (list, renamed) => {
        const known = new Set(maps.map(m => m.location)), added = list.find(l => !known.has(l.name) && !Object.values(renamed).includes(l.name));
        setMapsForm(false); setMine({}); setHist([]); await load();
        if (added) setLoc(added.name); else if (renamed[where]) setLoc(renamed[where]);
      }} onClose={() => setMapsForm(false)} />}
      {pdf && <PdfDialog tid={tid} tenant={activeTenant.name} location={locName(where)} scene={() => mapScene({ tree, saved: manual, groups, bundles: data.bundles, groupTop, count, label, kindText, portText: port => t('topology.portShort', { port }) })} onClose={() => setPdf(false)} />}
      {pastOpen && <HistoryList tid={tid} location={where} locName={locName} canEdit={canEdit} onReconnect={again} onClose={() => setPastOpen(false)} />}
      {toList && <ListForm tid={tid} nodes={toList} location={locName(where)} onDone={saved} onClose={() => setToList(null)} />}
      {sameFor && <SameForm tid={tid} node={sameFor} devices={monitored} onDone={saved} onClose={() => setSameFor(null)} />}
      {listing && <EditsList tid={tid} over={over} locName={locName} rows={edits} nameOf={nameOf} onChanged={load} onClose={() => setListing(false)} />}
      {scanAsk && <ScanDialog location={locName(where)} own={own} layout={!!manual} superadmin={user?.role === 'superadmin'} onScan={scan} onClose={() => setScanAsk(false)} />}
      <ConfirmDialog open={!!dropDev} danger title={t('topology.deviceDelete')} message={t(dropDev?.listed ? 'topology.listedDeleteMsg' : 'topology.deviceDeleteMsg', { name: dropDev?.name })} onCancel={() => setDropDev(null)} onConfirm={() => removeDevice(dropDev)} />
      <ConfirmDialog open={ask} title={t('topology.relayout')} message={t('topology.relayoutMsg')} onCancel={() => setAsk(false)}
        onConfirm={() => { setAsk(false); commit(null); setTimeout(() => flow.fitView({ ...FIT, duration: 350 }), 80); }} />
    </div>
    </VlanContext.Provider>
  );
}

// Tacke protoka su sakrivene dok uredjaj raste ili se vraca u svoju karticu
function hush(el) {
  if (!el) return;
  clearTimeout(el.hushed); el.setAttribute('data-hush', '');
  el.hushed = setTimeout(() => el.removeAttribute('data-hush'), GROW);
}

// MAP_FOCUS_V1 + GROW_V1. Mapa se pri sirenju ne pomera i ne zumira: uredjaj je u njenim koordinatama, ali uvecan (place.k) tako da na ekranu bude u punoj velicini,
// i izraste iz svoje kartice. Krecu se samo on i zavesa, pa glatkost ne zavisi od velicine mape.
// home = { at, view, key, from }: pogled u kome je otvoren; from = kartica suseda na koju je kliknuto, pa sledeci raste iz nje
const GROW = 280, EASE = 'cubic-bezier(.2, .8, .3, 1)';
function FocusHost({ tid, node, board, home, live, card, name, links, at, details, onDetails, onPlace, onNoFace, onShow, onClose }) {
  const ctx = useContext(VlanContext), follow = ctx?.current, tall = Object.keys(ctx?.vl.devices[node.id]?.ports || {}).length > 0;
  const flow = useReactFlow(), dev = useDevice(tid, node), wide = useStore(s => s.width), high = useStore(s => s.height), narrow = wide < 1100, same = JSON.stringify(links.map(l => [l.node.id, l.port, l.far, l.link.speed, l.link.medium, l.link.proof, l.link.warning, l.node.status, l.name, l.flow]));
  const layout = useMemo(() => (dev.model ? focusLayout(dev, links, narrow, tall) : null), [dev, same, narrow, tall]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [view] = useState(() => home.current?.view || flow.getViewport()), root = useRef(null), start = useRef(null), ready = !!layout;
  const place = useMemo(() => {
    if (!layout) return null;
    // sa strane mesto za zum i detalje, a mali uredjaj se ne uvecava preko 120%
    const b = layout.box, w = wide - 76 - (details ? 344 : 20), h = high - 20 - (narrow ? 110 : 64), s = Math.min(1.2, w / (b.x1 - b.x0), h / (b.y1 - b.y0));
    return { k: s / view.zoom, x: (76 + w / 2 - (s * (b.x0 + b.x1)) / 2 - view.x) / view.zoom, y: (20 + h / 2 - (s * (b.y0 + b.y1)) / 2 - view.y) / view.zoom };
  }, [layout, wide, high, narrow, details, view]);
  const css = (x, y, k) => `translate(${x}px, ${y}px) scale(${k})`, small = c => css(c.x - c.w / 2, c.y - ((c.w / layout.W) * layout.H) / 2, c.w / layout.W);

  useLayoutEffect(() => {
    const el = board.current, h = home.current ||= { view, key: live.current.mapKey };
    h.at = node.id;
    return () => setTimeout(() => {          // prelazak na suseda: sledeci je vec preuzeo
      if (home.current !== h || h.at !== node.id) return;
      home.current = null; el?.removeAttribute('data-focus'); hush(el);
      const v = flow.getViewport();
      if (live.current.mapKey === h.key && (v.x !== h.view.x || v.y !== h.view.y || v.zoom !== h.view.zoom)) flow.setViewport(h.view);     // pomeren je dok je bio rasiren
    }, 0);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dev.ready && !dev.model) { board.current?.removeAttribute('data-focus'); onNoFace(node.id); } }, [dev.ready]);   // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!ready) return undefined;
    const el = root.current, h = home.current, from = h.from || card;
    h.from = null; start.current = small(card);
    board.current?.setAttribute('data-focus', ''); hush(board.current);
    if (!calm()) el.animate([{ transform: small(from), opacity: 0 }, { opacity: 1, offset: 0.45 }, { transform: css(place.x, place.y, place.k), opacity: 1 }], { duration: GROW, easing: EASE });
    return () => {
      // React ga uklanja odmah, pa se u karticu vraca njegova kopija
      if (calm() || !el.isConnected) return;
      const ghost = el.cloneNode(true), now = el.style.transform;
      ghost.inert = true; ghost.setAttribute('aria-hidden', 'true'); ghost.classList.add('ghost'); el.parentNode.appendChild(ghost);
      const ms = h.from ? 120 : 200;
      ghost.animate([{ transform: now, opacity: 1 }, { transform: h.from ? now : start.current, opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => ghost.remove(), ms + 20);
    };
  }, [ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(true);
  useEffect(() => { if (!ready) return; if (first.current) first.current = false; else { hush(board.current); flow.setViewport(view); } }, [ready, wide, high, details]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (place) onPlace({ ...place, edges: layout.items.map(v => ({ id: `f${v.i}`, data: { path: v.path, cls: follow && ['no', 'half'].includes(carry(ctx.vl, v.link, follow)) ? `${v.cls} dim` : v.cls, speed: v.link.speed, flow: v.flow } })) }); }, [layout, place, onPlace, follow]);   // eslint-disable-line react-hooks/exhaustive-deps
  const next = (n, item) => { if (item) home.current.from = { x: place.x + place.k * (item.x + CW / 2), y: place.y + place.k * (item.y + CH / 2), w: CW * place.k }; onShow(n); };
  return ready && <ViewportPortal><Focus root={root} board={board} dev={dev} node={node} name={name} layout={layout} at={at} place={place} details={details} onDetails={onDetails} onShow={next} onClose={onClose} /></ViewportPortal>;
}

// MAP_PANEL_V1: podaci, pa veze, pa sta je iza uredjaja; redje akcije su u meniju. U rezimu Uredi isti raspored dobija polja i olovke.
function DevicePanel({ v: { cur, one, edit, tree, groups, packs, maps, where, tid, canEdit, loose, pos }, act, go, label, locName, nameOf, canName, canMove }) {
  const { t } = useTranslation();
  const n = cur.node, exit = n.kind === 'exit', own = n.manual || n.listed, [I0, tint] = KIND[kindOf(n)], close = () => act.setSel(new Set());
  const group = groups.find(g => g.nodes.includes(one)), isRoot = maps.find(m => m.location === where)?.root === one;
  const branch = edit && cur.kids.length > 0 ? below(tree, one).filter(id => pos[id]) : [];
  const setGroup = id => {
    const g = groups.find(x => x.id === id);
    if (g) act.patchGroup(g, { nodes: [...new Set([...g.nodes, one])] });
    else if (group.nodes.length > 2) act.patchGroup(group, { nodes: group.nodes.filter(x => x !== one) });
    else act.call(() => api.delete(`/tenants/${tid}/topology/groups/${group.id}`));       // grupa od jednog uredjaja ne postoji
  };
  const [menuButton, menu] = usePanelMenu(!edit ? [] : [
    !exit && (isRoot ? [Flag, t('topology.rootAuto'), () => act.setRoot(null)] : [Flag, t('topology.rootSet'), () => act.setRoot(one)]),
    branch.length > 0 && [GitBranch, t('topology.pickBranch'), () => act.setSel(new Set([one, ...branch]))],
    ...packs.filter(p => !p.group && p.leaf.includes(one)).map(p => [Ungroup, t('topology.packSplitThis'), () => act.setSplit(p.id, true)]),
    ...packable(tree, one).filter(p => !p.group && tree.split.has(p.id)).map(p => [Group, t('topology.packJoin'), () => act.setSplit(p.id, false)]),
    n.id.startsWith('x:') && [Equal, t('topology.same'), () => act.setSameFor(n)],
    canMove(n) && !n.manual && [EyeOff, t('topology.hide'), () => act.setNode(one, { hidden: true }).then(ok => ok && close())],
    own && [Trash2, t('common.delete'), () => act.setDropDev(n), true],
  ]);
  const fields = edit ? [
    n.id.startsWith('x:') && [t('topology.kindLabel'), n.kind, MANUAL_KINDS.map(k => [k, t(`topology.kind.${k}`)]), k => act.setNode(one, { kind: k })],
    canMove(n) && maps.length > 1 && [t('topology.map'), String(maps.findIndex(m => m.location === where)), maps.map((m, i) => [String(i), locName(m.location)]), i => { if (maps[+i].location !== where) act.setNode(one, { location: maps[+i].location }).then(ok => ok && close()); }],
    !exit && groups.length > 0 && [t('topology.groupTitle'), group?.id || '', [['', t('topology.noGroup')], ...groups.map((g, i) => [g.id, g.name || t('topology.groupNoName', { n: i + 1 })])], id => { if (id !== (group?.id || '')) setGroup(id); }],
  ].filter(Boolean) : [];
  const facts = [[t('topology.d.model'), [n.vendor, n.model].filter(Boolean).join(' ')], [t('topology.d.ip'), n.ip], !edit && group?.name && [t('topology.groupTitle'), group.name],
    exit && [t('topology.d.there'), n.there.map(x => x.name || label(x)).join(', ')], n.clients > 0 && [t('topology.unmonitored'), t('topology.clients', { count: n.clients })]].filter(r => r && r[1]);
  const links = [cur.link && cur.up && { to: cur.up, port: cur.port, own: cur.own, link: cur.link }, ...(tree.extra[one] || [])].filter(Boolean);
  const actions = [
    LIST[n.id[0]] && n.id[1] === ':' && !edit && <Link key="l" className="btn-secondary !text-xs" to={`${LIST[n.id[0]]}?focus=${n.id.slice(2)}`}><ExternalLink size={14} /> {t('topology.openList')}</Link>,
    exit && <button key="e" type="button" className="btn-secondary !text-xs" onClick={() => go(n)}><ExternalLink size={14} /> {t('topology.goTo', { name: n.name })}</button>,
    edit && n.kind === 'shared' && <button key="s" type="button" className="btn-secondary !text-xs" onClick={() => act.setDevForm({ replace: one, name: n.names?.length === 1 ? n.names[0] : '' })}><Pencil size={14} /> {t('topology.nameIt')}</button>,
    canEdit && loose.some(x => x.id === one) && <button key="t" type="button" className="btn-secondary !text-xs" onClick={() => act.setToList([n])}><ListPlus size={14} /> {t('topology.toList')}</button>,
  ].filter(Boolean);
  return (
    <aside className="topo-panel absolute right-3 top-3 z-20 w-80 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] md:max-h-[calc(100%-190px)] overflow-y-auto p-4 text-sm" aria-label={n.name}>
      <div className="flex items-start gap-3">
        <span className="topo-ico !w-10 !h-10" style={{ '--c': tint }}>{React.createElement(I0, { size: 21, strokeWidth: 1.8 })}</span>
        <div className="flex-1 min-w-0">{edit && !own && canName(n) ? <NameEdit name={n.name} onSave={x => act.call(() => api.put(`/tenants/${tid}/topology/name`, { node: one, name: x }))} /> : <div className="font-semibold leading-tight break-words">{n.name || label(n)}</div>}
          <div className="text-xs text-gray-500 mt-0.5">{t(`topology.kind.${kindOf(n)}`)}{n.ext && n.kind !== 'internet' ? ` · ${t('topology.unmonitored')}` : ''}</div></div>
        <div className="flex -mt-1 -mr-1.5">
          {edit && own && <IconButton icon={Pencil} label={t('topology.deviceEdit')} onClick={() => act.setDevForm({ listed: n.listed, id: one, name: n.name, kind: MANUAL_KINDS.includes(n.kind) ? n.kind : 'other', ip: n.ip })} />}
          {menuButton}<IconButton icon={X} label={t('common.close')} onClick={close} />
        </div>
      </div>
      {menu}
      {n.status && <div className="mt-3"><StatusBadge status={n.status} />{n.error && <div className="text-xs text-gray-400 mt-1.5 break-words">{msgT(n.error)}</div>}</div>}
      {n.kind === 'shared' && <p className="mt-3 text-xs text-gray-400">{t(n.port ? 'topology.sharedPortText' : 'topology.hiddenSwitchText')}</p>}
      {facts.length + fields.length > 0 && <Section>
        <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 items-center">
          {facts.map(([k, x]) => <React.Fragment key={k}><dt className="text-gray-500 self-start">{k}</dt><dd className="text-gray-200 break-words min-w-0">{x}</dd></React.Fragment>)}
          {fields.map(([k, value, options, set]) => <React.Fragment key={k}><dt className="text-gray-500">{k}</dt><dd className="min-w-0"><Select className="input !py-1 !px-2.5 !text-sm" value={value} aria-label={k} onChange={e => set(e.target.value)}>
            {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</Select></dd></React.Fragment>)}
        </dl></Section>}
      {actions.length > 0 && <div className="flex flex-wrap gap-2 mt-3">{actions}</div>}
      {(links.length > 0 || (edit && !exit)) && <Section title={t('topology.links')} action={edit && !exit && <button type="button" className="inline-flex items-center gap-1 text-xs text-brand-400 hover:text-brand-300" onClick={() => act.addLink(one)}><Plus size={13} /> {t('topology.linkAdd')}</button>}>
        <ul>{links.map((l, i) => { const x = tree.all[l.to], [I, c] = KIND[kindOf(x.node)], k = l.link, f = flowOf(k, l.to), proof = k.wifi ? 'wifi' : k.proof; return (
          <LinkRow key={i} icon={I} color={c} name={x.node.name || label(x.node)} port={l.port} onShow={() => go(x.node)} onEdit={edit ? () => act.openLink(k, one) : undefined}
            facts={[k.name, l.own && `${t('topology.d.port')} ${l.own}`, k.speed && speedText(k.speed), (k.medium || k.fiber) && k.medium !== 'wifi' && t(`topology.medium.${k.medium || 'fiber'}`), t(`topology.proof.${proof}`)]}
            flow={f && <FlowText flow={f} speed={k.speed} />} warning={k.warning && t(`topology.warn.${k.warning}`)} />); })}</ul>
        {!links.length && <p className="text-xs text-gray-500">{t(cur.kids.length ? 'topology.linksBehind' : 'topology.linksNone')}</p>}
        {edit && act.scannedOf(one).map(s => (
          <div key={`${s.a}|${s.b}`} className="mt-2 rounded-lg border border-gray-700 bg-gray-900/60 p-2.5 text-xs text-gray-400">
            <p className="break-words">{t('topology.scanSees', { name: `${nameOf(s.up)}${s.port ? ` (${s.port})` : ''}` })}</p>
            <button type="button" className="btn-secondary !text-xs mt-2" onClick={() => act.restore(s)}><RotateCcw size={14} /> {t('topology.restore')}</button>
          </div>))}
      </Section>}
      {!exit && n.kind !== 'shared' && <PastLinks tid={tid} node={one} stamp={[...links, ...cur.kids].map(l => l.to ? `${l.to}${l.port}` : l).join()} canEdit={canEdit} onReconnect={act.again} />}
      {cur.kids.length > 0 && <Section title={`${t('topology.d.behind')} (${cur.kids.length})`}>
        <ul className="-mx-1.5">{cur.kids.map(id => { const x = tree.all[id], [I, c] = KIND[kindOf(x.node)]; return (
          <li key={id} className="flex items-center"><button type="button" className="flex items-center gap-2 flex-1 min-w-0 text-left text-xs px-1.5 py-1.5 rounded-lg hover:bg-gray-800" onClick={() => go(x.node)}>
            <span className="w-12 flex-shrink-0 truncate text-gray-500" title={x.port || ''}>{x.port || '—'}</span><I size={13} color={c} className="flex-shrink-0" /><span className="flex-1 min-w-0 truncate">{x.node.name || label(x.node)}</span>
            {x.node.status && <i className={`topo-dot !static flex-shrink-0 ${x.node.status}`} />}
          </button>{edit && x.link && <IconButton icon={Pencil} label={t('topology.linkEdit')} onClick={() => act.openLink(x.link, id)} />}</li>
        ); })}</ul>
      </Section>}
    </aside>
  );
}

function GroupPanel({ group, onMembers, lines, onLines, onSave, onDrop, onClose }) {
  const { t } = useTranslation();
  const [name, setName] = useState(group.name);
  const input = useRef(null);
  useEffect(() => { if (!group.name) input.current?.focus(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [menuButton, menu] = usePanelMenu([[Trash2, t('topology.ungroup'), onDrop, true]]);
  const keep = () => { if (name.trim() !== group.name) onSave({ name: name.trim() }); };
  return (
    <aside className="topo-panel absolute right-3 top-3 z-20 w-80 max-w-[calc(100%-1.5rem)] p-4 text-sm space-y-4" aria-label={t('topology.groupTitle')}>
      <div>
        <div className="flex items-center gap-1 -mt-1 -mr-1.5"><h3 className="font-semibold flex-1">{t('topology.groupTitle')}</h3>{menuButton}<IconButton icon={X} label={t('common.close')} onClick={() => { keep(); onClose(); }} /></div>
        {menu}
      </div>
      <div><label className="label" htmlFor="topo-group-name">{t('topology.groupName')}</label>
        <div className="flex gap-2"><input id="topo-group-name" ref={input} className="input flex-1 min-w-0" maxLength={80} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') keep(); }} placeholder={t('topology.groupNamePh')} />
          <button type="button" className="btn-primary flex-shrink-0" onClick={keep} disabled={name.trim() === group.name}><Check size={16} /> {t('common.save')}</button></div></div>
      <div><span className="label">{t('topology.groupColor')}</span>
        <div className="flex gap-2">{Object.entries(GROUP_COLORS).map(([k, c]) => <button key={k} type="button" aria-label={t(`topology.color.${k}`)} title={t(`topology.color.${k}`)} aria-pressed={group.color === k} onClick={() => onSave({ color: k, name: name.trim() })}
          className="w-7 h-7 rounded-full grid place-items-center" style={{ background: c, boxShadow: group.color === k ? `0 0 0 2px #111827, 0 0 0 4px ${c}` : 'none' }}>{group.color === k && <Check size={14} color="#030712" />}</button>)}</div></div>
      {lines.map(p => <label key={p.id} className="flex items-center gap-2 text-gray-300 cursor-pointer"><input type="checkbox" checked={p.one} onChange={e => onLines(p.id, e.target.checked)} /> {t('topology.oneLine', { count: p.leaf.length })}</label>)}
      <button type="button" className="btn-secondary !text-xs whitespace-nowrap" onClick={onMembers}><Pencil size={14} /> {t('topology.members')} ({group.nodes.length})</button>
    </aside>
  );
}

// Ka uredjaju i od njega, prosek od poslednjeg merenja
function FlowText({ flow, speed }) {
  const { t } = useTranslation();
  const load = speed ? Math.round((Math.max(flow.down, flow.up) * 819200) / speed) : null;
  return <span title={t('topology.flowHint')}><span className="whitespace-nowrap" aria-label={t('topology.flowDown')}>↓ {formatNetSpeed(flow.down)}</span> <span className="whitespace-nowrap ml-1.5" aria-label={t('topology.flowUp')}>↑ {formatNetSpeed(flow.up)}</span>{load > 0 && <span className={`ml-1.5 ${load >= 70 ? 'text-orange-400' : 'text-gray-500'}`}>{load}%</span>}</span>;
}

// Umanjeni prikaz u uglu treba samo kad se ne vidi cela mapa. Procenat zoom-a to ne govori: velika mapa ni na 100% ne staje na ekran.
const EDGE = 30;                       // toliko piksela sme da bude odseceno, da se ne pojavljuje na svaki mali pomeraj
function Overview({ area, ...props }) {
  const big = useStore(({ transform: [x, y, z], width, height }) => !!area && (area.x * z + x < -EDGE || area.y * z + y < -EDGE
    || (area.x + area.width) * z + x > width + EDGE || (area.y + area.height) * z + y > height + EDGE));
  return <MiniMap {...props} className={`!hidden md:!block ${big ? '' : 'off'}`} />;
}

// Dodavanje izabranih uredjaja u postojecu grupu
function GroupSelect({ groups, skip, onPick }) {
  const { t } = useTranslation();
  return (
    <Select className="input !py-1.5 !text-xs !w-auto max-w-full" value="" onChange={e => e.target.value && onPick(e.target.value)} aria-label={t('topology.toGroup')}>
      <option value="">{t('topology.toGroup')}</option>
      {groups.filter(g => !skip.includes(g.id)).map((g, i) => <option key={g.id} value={g.id}>{g.name || t('topology.groupNoName', { n: i + 1 })}</option>)}
    </Select>
  );
}

export default function TopologyMap() {
  return <ReactFlowProvider><Map /></ReactFlowProvider>;
}
