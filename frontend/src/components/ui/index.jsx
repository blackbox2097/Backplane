// src/components/ui/index.jsx
// Zajednički UI komponente

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useContext, startTransition } from 'react';
import { useDismiss } from './dismiss';
import { createPortal } from 'react-dom';
import { Loader2, AlertCircle, CheckCircle, Info, XCircle, AlertTriangle, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Columns3, GripVertical } from 'lucide-react';
import clsx from 'clsx';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';   // I18N_V1
import i18n from '../../i18n';
import { netActivity } from '../../services/api';   // CARD_STAGGER_V1
export { DateInput, TimeInput, DateTimeInput } from './DateTime';   // H24_V1

// ── usePhone: uzak ekran (ispod Tailwind-ovog `sm`) ─────────────────────────── PHONE_V1
function useMedia(query) {
  const [yes, setYes] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query), on = () => setYes(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return yes;
}
export const usePhone = () => useMedia('(max-width: 639px)');
// TABLET_V1: sirok ekran koji se dodiruje prstom (racunar sa misem nije tablet ni kad je prozor uzak); u klasama je to tab:
export const useTablet = () => useMedia('(min-width: 640px) and (pointer: coarse)');

export { useDismiss };      // dismiss.js

// ── useRowFocus: skok na red iz adrese (?focus=<id>) ────────────────────────── ROW_FOCUS_V1
// Lista posle ucitavanja (ready) doskroluje do <tr data-row-id="id"> i red kratko zasvetli.
// onFound(id) -- npr. razmotavanje reda; tada red ide pri vrhu ('start'), da se vidi i sadrzaj ispod.
// Parametar se posle toga sklanja iz adrese, da osvezavanje stranice ne skace ponovo.
export function useRowFocus(ready, onFound) {
  const [params, setParams] = useSearchParams();
  const id = params.get('focus');
  const cb = useRef(onFound);
  cb.current = onFound;
  useEffect(() => {
    if (!id || !ready) return undefined;
    const find = () => document.querySelector(`tr[data-row-id="${CSS.escape(id)}"]`);
    if (find()) cb.current?.(id);
    const timer = setTimeout(() => {   // posle prvog crtanja: sirine kolona i razmotan red
      const row = find();
      if (row) {
        const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        row.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: cb.current ? 'start' : 'center' });
        row.classList.add('row-focus');
        setTimeout(() => row.classList.remove('row-focus'), 4000);
      }
      setParams(prev => { const n = new URLSearchParams(prev); n.delete('focus'); return n; }, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [id, ready]);  // eslint-disable-line react-hooks/exhaustive-deps
}

// ── copyName: naziv kopije koji ne postoji u listi ─────────────────────────── RULE_COPY_V1
// "Naziv (kopija)", pa "Naziv (kopija 2)", "Naziv (kopija 3)"...
export function copyName(name, existing = []) {
  const names = new Set(existing);
  const sfx = i18n.t('common.copySuffix');
  let n = `${name} (${sfx})`, i = 2;
  while (names.has(n)) n = `${name} (${sfx} ${i++})`;
  return n;
}

// ── useCardStagger: kartice izranjaju redom ──────────────────────────────────── CARD_STAGGER_V1
// Posmatra koren (main u Layout-u): svaka nova kartica najvišeg nivoa (ne unutar druge kartice)
// dobija kašnjenje po redosledu na stranici -- i kad su kartice u različitim omotačima (sekcije sa
// naslovom). Kartice koje stignu u roku od BATCH_GAP_MS nastavljaju isti niz.
// replayKey (tenant): pri promeni kartice se sakriju, sačeka se da se API zahtevi završe i DOM
// smiri, pa sve ponovo izranjaju redom -- kao pri otvaranju stranice.
const STAGGER_MS = 60, STAGGER_MAX = 8, BATCH_GAP_MS = 350, QUIET_MS = 120, REPLAY_TIMEOUT_MS = 5000;
function topCards(nodes) {
  const out = new Set();
  const isTop = el => !el.parentElement?.closest('.card');
  nodes.forEach(n => {
    if (n.nodeType !== 1) return;
    if (n.matches('.card') && isTop(n)) out.add(n);
    n.querySelectorAll('.card').forEach(c => { if (isTop(c)) out.add(c); });
  });
  return [...out].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
}
export function useCardStagger(rootRef, replayKey) {
  const st = useRef({ idx: 0, last: 0, lastMut: 0, timer: null, key: undefined });
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const s = st.current;
    const stagger = (cards) => {
      const now = performance.now();
      if (now - s.last > BATCH_GAP_MS) s.idx = 0;
      s.last = now;
      cards.forEach(el => { el.style.animationDelay = `${Math.min(s.idx++, STAGGER_MAX) * STAGGER_MS}ms`; });
    };
    stagger(topCards([...root.children]));
    const obs = new MutationObserver(muts => {
      s.lastMut = performance.now();
      const added = [];
      muts.forEach(m => m.addedNodes.forEach(n => added.push(n)));
      const cards = topCards(added);
      if (cards.length) stagger(cards);
    });
    obs.observe(root, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const s = st.current, root = rootRef.current;
    if (s.key === undefined) { s.key = replayKey; return; }
    if (s.key === replayKey || !root) return;
    s.key = replayKey;
    const start = performance.now();
    root.setAttribute('data-restage', '');
    clearTimeout(s.timer);
    const tick = () => {
      const now = performance.now();
      const busy = netActivity.inflight > 0 || now - s.lastMut < QUIET_MS || now - start < QUIET_MS;
      if (busy && now - start < REPLAY_TIMEOUT_MS) { s.timer = setTimeout(tick, 40); return; }
      const cards = topCards([...root.children]);
      cards.forEach(el => { el.style.animation = 'none'; });
      root.removeAttribute('data-restage');
      void root.offsetHeight;   // restart CSS animacije
      cards.forEach((el, i) => { el.style.animation = ''; el.style.animationDelay = `${Math.min(i, STAGGER_MAX) * STAGGER_MS}ms`; });
      s.idx = cards.length; s.last = performance.now();
    };
    s.timer = setTimeout(tick, 40);
    return () => { clearTimeout(s.timer); root.removeAttribute('data-restage'); };
  }, [replayKey]);  // eslint-disable-line react-hooks/exhaustive-deps
}

// ── OrderedPicker: izbor više stavki sa redosledom (prevlačenje mišem) ─────────  ORDER_PICK_V1
// items: [{ id, name, sub }] (sve ponuđene stavke), value: niz izabranih id-jeva U REDOSLEDU,
// onChange(niz). Izabrane stavke su na vrhu, numerisane, i prevlače se mišem (ručica levo);
// ispod su neizabrane, kako su date. ordered={false} = obična lista sa štikliranjem (bez redosleda).
export function OrderedPicker({ items, value, onChange, ordered = true, emptyText, maxH = 'max-h-64' }) {
  const [drag, setDrag] = useState(null);
  const byId = new Map(items.map(it => [it.id, it]));
  const sel = (value || []).filter(id => byId.has(id));
  const rest = items.filter(it => !sel.includes(it.id));
  const toggle = (id) => onChange(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]);
  const over = (e, id) => {
    if (!drag || drag === id) return;
    e.preventDefault();
    const n = sel.filter(x => x !== drag);
    n.splice(n.indexOf(id) + (sel.indexOf(drag) < sel.indexOf(id) ? 1 : 0), 0, drag);
    onChange(n);
  };
  const row = (it, i) => {
    const on = i != null;
    return (
      <div key={it.id}
        draggable={ordered && on}
        onDragStart={ordered && on ? e => { setDrag(it.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.id); } : undefined}
        onDragOver={ordered && on ? e => { e.preventDefault(); over(e, it.id); } : undefined}
        onDragEnd={() => setDrag(null)}
        onDrop={e => { e.preventDefault(); setDrag(null); }}
        className={clsx('flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors',
          on ? 'bg-brand-900/40 border border-brand-700' : 'bg-gray-800/50 border border-transparent hover:bg-gray-800',
          drag === it.id && 'opacity-50')}>
        {ordered && on && <GripVertical size={14} className="text-gray-500 cursor-grab active:cursor-grabbing flex-shrink-0" />}
        {ordered && on && <span className="w-4 text-xs text-brand-300 text-right flex-shrink-0">{i + 1}.</span>}
        <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
          <input type="checkbox" className="accent-brand-500" checked={on} onChange={() => toggle(it.id)} />
          <span className="text-sm text-gray-300 truncate">{it.name}</span>
          {it.sub && <span className="text-xs text-gray-600">{it.sub}</span>}
        </label>
      </div>
    );
  };
  return (
    <div className={clsx(maxH, 'overflow-y-auto space-y-1 border border-gray-800 rounded-lg p-2')}>
      {items.length === 0 && <p className="text-xs text-gray-600 p-2">{emptyText}</p>}
      {ordered
        ? <>{sel.map((id, i) => row(byId.get(id), i))}{rest.map(it => row(it, null))}</>
        : items.map(it => row(it, sel.includes(it.id) ? 0 : null))}
    </div>
  );
}

// ── Switch: vizuelni prekidač uključeno/isključeno ────────────────────────────  SWITCH_V1
// Za stanje koje se menja jednim klikom (pravilo aktivno, raspored pauziran, grupa uključena).
// label: tekst desno od prekidača (npr. „Aktivno“ / „Pauzirano“); bez labela samo prekidač.
export function Switch({ checked, onChange, disabled, title, label, size = 'sm' }) {
  const w = size === 'sm' ? 'w-8 h-[18px]' : 'w-10 h-[22px]';
  const k = size === 'sm' ? 'w-3.5 h-3.5' : 'w-[18px] h-[18px]';
  const shift = size === 'sm' ? 'translate-x-[14px]' : 'translate-x-[18px]';
  return (
    <button type="button" role="switch" aria-checked={!!checked} title={title} disabled={disabled}
      onClick={e => { e.stopPropagation(); onChange?.(!checked); }}
      className={clsx('inline-flex items-center gap-2 group', disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer')}>
      <span className={clsx('relative inline-flex flex-shrink-0 rounded-full border transition-colors duration-200', w,
        checked ? 'bg-brand-600 border-brand-500' : 'bg-gray-800 border-gray-600 group-hover:border-gray-500')}>
        <span className={clsx('absolute top-[1px] left-[1px] rounded-full shadow transition-transform duration-200', k,
          checked ? `${shift} bg-white` : 'translate-x-0 bg-gray-400')} />
      </span>
      {label && <span className={clsx('text-xs', checked ? 'text-gray-200' : 'text-gray-500')}>{label}</span>}
    </button>
  );
}

// ── Spinner ───────────────────────────────────────────────────────────────────
export function Spinner({ size = 16, className }) {
  return <Loader2 size={size} className={clsx('animate-spin', className)} />;
}

// ── Status badge za server ────────────────────────────────────────────────────
// IFACE_UPDOWN_V1: label (opciono) menja samo tekst, izgled ostaje isti (npr. Up/Down za interfejse)
// POOL_BADGE_V1: severe -- ozbiljno upozorenje (npr. pool bez rezerve): tekst "Upozorenje", crvena boja; title = opis
export function StatusBadge({ status, label: labelOverride, severe = false, title }) {
  const { t } = useTranslation();   // I18N_V1
  const map = {
    online:  { cls: 'badge-green',  label: t('status.online')  },
    offline: { cls: 'badge-red',    label: t('status.offline') },
    warning: { cls: 'badge-yellow', label: t('status.warning') },
    unknown: { cls: 'badge-gray',   label: t('status.unknown') },
  };
  const { cls, label } = map[status] || map.unknown;
  return (
    <span className={severe && status === 'warning' ? 'badge-red' : cls} title={title}>
      <span className={clsx('w-1.5 h-1.5 rounded-full bg-current inline-block mr-1 badge-dot', status === 'offline' && 'badge-dot-blink')} />
      {labelOverride ?? label}
    </span>
  );
}

// ── Generički badge (pill) — isti .badge-* sistem kao StatusBadge ────────────
const BADGE_CLASS = {
  green: 'badge-green', red: 'badge-red', yellow: 'badge-yellow',
  gray: 'badge-gray', blue: 'badge-blue', purple: 'badge-purple', orange: 'badge-orange',
};
export function Badge({ color = 'gray', children }) {
  return <span className={BADGE_CLASS[color] || 'badge-gray'}>{children}</span>;
}

// ── Meter bar (CPU/RAM/Disk) ──────────────────────────────────────────────────
// CHARTS_V1: gradijent u boji stanja + blagi sjaj; granice iste kao ranije
// GREEN_V1: zelena i zuta iste kao u ostatku aplikacije (green-600/400, yellow-600/400)
const METER_COLORS = {
  ok:   ['#16a34a', '#4ade80'],
  warn: ['#ca8a04', '#facc15'],
  bad:  ['#dc2626', '#f87171'],
};
// status (opciono): 'ok' | 'warn' | 'bad' -- za vrednosti sa drugacijim pragovima (baterija)
export function MeterBar({ value, className, status }) {
  const [c1, c2] = METER_COLORS[status || (value >= 90 ? 'bad' : value >= 75 ? 'warn' : 'ok')];
  return (
    <div className={clsx('meter-bar', className)}>
      <div className="meter-fill" style={{
        width: `${Math.min(100, value || 0)}%`,
        background: `linear-gradient(90deg, ${c1}, ${c2})`,
        boxShadow: `0 0 6px ${c2}55`,
      }} />
    </div>
  );
}

// ── Metric cell ───────────────────────────────────────────────────────────────
export function MetricCell({ value, label }) {
  if (value == null) return <span className="text-gray-600 text-xs">—</span>;
  return (
    <div className="min-w-[72px]">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-gray-500">{label}</span>
        <span className="text-xs font-medium">{Math.round(value)}%</span>
      </div>
      <MeterBar value={value} />
    </div>
  );
}

// ── Disk meter — prikazuje root/sistemski disk kao glavni broj (ne najpunjeniji),
// sa upozorenjem ako je NEKI DRUGI drajv kritičan. Detalji po drajvu preko hover
// popup-a koji se renderuje u portalu (van tabele), da ga tabela ne bi sekla.
export function DiskCell({ value, disks }) {
  const { t } = useTranslation();   // I18N_V1
  const [hover, setHover] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);

  if (value == null) return <span className="text-gray-600 text-xs">—</span>;

  const list = Array.isArray(disks) ? disks : [];
  const hasBreakdown = list.length > 1;

  // Primarni broj = root ("/") ili sistemski (C:) disk ako postoji u listi,
  // inace najpunjeniji (worst-case) — isto kao ranije
  const primary = list.find(d => d.name === '/' || d.name === 'C:');
  const displayValue = primary ? primary.percent : value;
  const displayName  = primary ? primary.name : null;

  // Da li NEKI DRUGI drajv (osim onog koji se prikazuje) ima kriticno stanje?
  const hiddenCritical = list.some(d => d !== primary && d.percent >= 90);

  const handleEnter = () => {
    if (!hasBreakdown) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setPos({ top: rect.bottom + 4, left: rect.left });
    setHover(true);
  };

  return (
    <div ref={triggerRef} className="min-w-[72px]" onMouseEnter={handleEnter} onMouseLeave={() => setHover(false)}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-gray-500 flex items-center gap-1">
          Disk{displayName && <span className="text-gray-600 font-mono">({displayName})</span>}
          {hiddenCritical && <AlertTriangle size={11} className="text-red-500" title={t('ui.diskCritical')} />}
        </span>
        <span className="text-xs font-medium">{Math.round(displayValue)}%</span>
      </div>
      <MeterBar value={displayValue} />

      {hasBreakdown && hover && createPortal(
        <div
          className="fixed z-[100] bg-gray-800 border border-gray-700 rounded-lg p-2 shadow-xl min-w-[160px]"
          style={{ top: pos.top, left: pos.left }}>
          {list
            .slice()
            .sort((a, b) => b.percent - a.percent)
            .map(d => (
              <div key={d.name} className="flex items-center justify-between gap-3 py-0.5">
                <span className="text-xs text-gray-400 font-mono">{d.name}</span>
                <span className={`text-xs font-medium ${d.percent >= 90 ? 'text-red-400' : d.percent >= 75 ? 'text-yellow-400' : 'text-gray-300'}`}>
                  {Math.round(d.percent)}%
                </span>
              </div>
            ))}
        </div>,
        document.body
      )}
    </div>
  );
}

// ── Alert box ─────────────────────────────────────────────────────────────────
export function Alert({ type = 'info', message, onClose }) {
  const map = {
    info:    { Icon: Info,         cls: 'bg-blue-900/30 border-blue-800 text-blue-300'   },
    success: { Icon: CheckCircle,  cls: 'bg-green-900/30 border-green-800 text-green-300' },
    warning: { Icon: AlertCircle,  cls: 'bg-yellow-900/30 border-yellow-800 text-yellow-300' },
    error:   { Icon: XCircle,      cls: 'bg-red-900/30 border-red-800 text-red-300'      },
  };
  const { Icon, cls } = map[type];
  // MODAL_FOOTER_V1: greska je na vrhu forme, a dugmad su uvek vidljiva -- dovodi se u vidno polje
  const box = useRef(null);
  const inModal = !!useContext(ModalFooterSlot);
  useEffect(() => {
    if (inModal && type === 'error') box.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [inModal, type, message]);
  return (
    <div ref={box} data-alert={type} className={clsx('flex items-start gap-3 border rounded-lg p-3 text-sm', cls)}>
      <Icon size={16} className="flex-shrink-0 mt-0.5" />
      <span className="flex-1">{message}</span>
      {onClose && <button type="button" onClick={onClose} className="flex-shrink-0 opacity-60 hover:opacity-100">✕</button>}
    </div>
  );
}

// ── Modal ─────────────────────────────────────────────────────────────────────
// WIDE_FORMS_V1: size='xl' -> siroki modal (forme sa dve kolone)
// MODAL_FOOTER_V1: podnozje je van dela koji skroluje. Forma koja sama drzi dugmad (stanje je u njoj)
// salje ih tamo kroz <ModalFooter>, pa su stalno vidljiva i kod dugackih formi.
const ModalFooterSlot = React.createContext(undefined);   // undefined = forma nije u prozoru
export function ModalFooter({ children }) {
  const slot = useContext(ModalFooterSlot);
  if (slot === undefined) return <div className="flex justify-end gap-2">{children}</div>;
  return slot && createPortal(children, slot);
}

const MODAL_WIDTH = { lg: 'max-w-lg', wide: 'max-w-4xl', xl: 'max-w-5xl' };

export function Modal({ open, ...props }) {
  return open ? <ModalPanel {...props} /> : null;
}

// MODAL_RESIZE_V1: gornja ivica stoji, a visina glatko prati sadrzaj (ista kriva kao ExpandPanel).
// Visina se upisuje pravo u DOM iz ResizeObserver-a: isti frejm, bez ponovnog crtanja forme.
// center: kratki dijalozi ciji se sadrzaj ne menja (potvrde).
// KEYS_V1: u svakom dijalogu Esc = otkazi, Enter = dugme za prihvatanje (poslednje .btn-primary ili .btn-danger u podnozju).
// Ko Enter koristi za sebe, zove preventDefault. U polju sa vise redova Enter je nov red, a prihvata Ctrl+Enter. Dugme u fokusu radi svoje.
const OWN_ENTER = 'button, a[href], select, summary, [role="option"], input[type="file"]';
function useDialogKeys(panel, slot, onClose) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    const el = panel.current, before = document.activeElement;
    if (!el.contains(before)) el.focus({ preventScroll: true });        // inace bi Enter ponovo pritisnuo dugme koje je otvorilo dijalog
    return () => { if (before?.isConnected && (!document.activeElement || document.activeElement === document.body)) before.focus({ preventScroll: true }); };
  }, [panel]);
  useEffect(() => {
    const key = e => {
      if (e.defaultPrevented || e.isComposing || (e.key !== 'Escape' && e.key !== 'Enter')) return;
      const all = document.querySelectorAll('[data-modal]');
      if (all[all.length - 1] !== panel.current) return;                // samo dijalog na vrhu
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) cb.current?.(); return; }
      const at = e.target, inside = panel.current.contains(at), multi = at.tagName === 'TEXTAREA' || at.isContentEditable;
      if (e.repeat || (inside && (at.closest(OWN_ENTER) || (multi && !e.ctrlKey && !e.metaKey)))) return;
      const accept = [...(slot?.querySelectorAll('.btn-primary, .btn-danger') || [])].pop();
      if (!accept) return;
      e.preventDefault(); e.stopPropagation();
      setTimeout(() => { if (accept.isConnected && !accept.disabled) accept.click(); });      // tek kad polje upise svoju vrednost
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [panel, slot]);
}

function ModalPanel({ onClose, title, children, footer, size = 'lg', center = false }) {
  const [slot, setSlot] = useState(null);
  const panel = useRef(null), head = useRef(null), body = useRef(null), inner = useRef(null);
  useDialogKeys(panel, slot, onClose);
  useLayoutEffect(() => {
    if (!slot) return;
    const parts = [head.current, inner.current, slot];
    const fit = () => {
      const want = parts.reduce((sum, el) => sum + Math.ceil(el.getBoundingClientRect().height), 2);   // 2 = ivice prozora
      const max = Math.round(window.innerHeight * 0.9);
      panel.current.style.height = `${Math.min(want, max)}px`;
      body.current.style.overflowY = want > max ? 'auto' : 'hidden';      // bez trake za skrol dok raste
    };
    fit();
    const ro = new ResizeObserver(fit);
    parts.forEach(el => ro.observe(el));
    window.addEventListener('resize', fit);
    // ista greska drugi put ne menja Alert, pa je klik u podnozju ponovo dovodi u vidno polje
    // (DOM dogadjaj: React-ov bi iz portala isao kroz formu, ne kroz podnozje)
    const showError = () => setTimeout(() => body.current?.querySelector('[data-alert="error"]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    slot.addEventListener('click', showError);
    // prvo otvaranje odmah u punoj velicini, tek posle toga se promene animiraju
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => panel.current?.classList.add('modal-resize')); });
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); cancelAnimationFrame(raf); };
  }, [slot]);
  return (
    <div className={clsx('fixed inset-0 z-50 !m-0 flex justify-center px-4', center ? 'items-center' : 'items-start pt-[5vh]')}>
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div ref={panel} data-modal="" role="dialog" aria-modal="true" tabIndex={-1} className={clsx('relative z-10 outline-none bg-gray-900 border border-gray-700 rounded-xl w-full flex flex-col overflow-hidden', MODAL_WIDTH[size])}>
        <div ref={head} className="flex flex-shrink-0 items-center justify-between p-4 border-b border-gray-800">
          <h3 className="font-semibold text-gray-100">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 tab:w-11 tab:h-11 tab:-my-2.5 tab:-mr-2">✕</button>
        </div>
        <div ref={body} className="flex-1 min-h-0">
          <div ref={inner} className="p-4">
            <ModalFooterSlot.Provider value={slot}>{children}</ModalFooterSlot.Provider>
          </div>
        </div>
        <div ref={setSlot} className="p-4 border-t border-gray-800 flex flex-shrink-0 flex-wrap items-center justify-end gap-2 empty:hidden">{footer}</div>
      </div>
    </div>
  );
}

// ── Confirm dialog ────────────────────────────────────────────────────────────
export function ConfirmDialog({ open, title, message, onConfirm, onCancel, danger }) {
  const { t } = useTranslation();   // I18N_V1
  return (
    <Modal open={open} onClose={onCancel} title={title} center
      footer={<>
        <button className="btn-secondary" onClick={onCancel}>{t('common.cancel')}</button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm}>{t('common.confirm')}</button>
      </>}>
      <p className="text-sm text-gray-300">{message}</p>
    </Modal>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────
// ── SlideMarker / Tabs: marker klizi sa stavke na stavku ─────────────────────── SLIDE_MARKER_V1
// SlideMarker ide kao prvo dete okvira sa `relative isolate`; aktivna stavka je ona sa aria-current (NavLink ga ima sam).
// Cilj se cita u svakom kadru, pa marker prati stavku i dok se grupa u meniju otvara. Kad se aktivna stavka ne menja
// (prelom reda, sirina prozora, skupljanje grupe), marker samo stoji na njoj, bez klizanja.
// id: pamti polozaj i kad se okvir ponovo montira (npr. ceo Layout pri promeni strane).
const markerMemo = {};
const MARKER_MS = 320, MARKER_FOLLOW_MS = 480;     // follow: duze od otvaranja grupe (.nav-collapse, 300 ms)
export function SlideMarker({ id, className = '', over = false }) {
  const ref = useRef(null);
  const st = useRef(null);
  if (!st.current) st.current = (id && markerMemo[id]) || { key: null, rect: null, from: null, start: 0 };
  useLayoutEffect(() => {
    const el = ref.current, box = el.parentElement, s = st.current;
    if (id) markerMemo[id] = s;
    const target = () => {
      const on = box.querySelector('[aria-current]');
      if (!on) return null;
      const a = on.getBoundingClientRect(), b = box.getBoundingClientRect();
      return { key: on.dataset.tab || on.getAttribute('href'), rect: [a.left - b.left - box.clientLeft + box.scrollLeft, a.top - b.top - box.clientTop + box.scrollTop, a.width, a.height] };
    };
    const place = (now) => {
      const tg = target();
      if (!tg) { el.style.opacity = 0; s.key = s.rect = s.from = null; return; }
      if (tg.key !== s.key) {
        s.from = s.rect && !matchMedia('(prefers-reduced-motion: reduce)').matches ? s.rect : null;
        s.start = now; s.key = tg.key;
      }
      const p = s.from ? Math.min(1, Math.max(0, now - s.start) / MARKER_MS) : 1;
      const e = 1 - (1 - p) ** 3;
      s.rect = p < 1 ? tg.rect.map((v, i) => s.from[i] + (v - s.from[i]) * e) : tg.rect;
      if (p === 1) s.from = null;
      const [x, y, w, h] = s.rect;
      el.style.transform = `translate(${x}px, ${y}px)`; el.style.width = `${w}px`; el.style.height = `${h}px`; el.style.opacity = 1;
    };
    const t0 = performance.now();
    let raf = 0;
    const loop = (now) => { place(now); if (now - t0 < MARKER_FOLLOW_MS) raf = requestAnimationFrame(loop); };
    place(t0);
    raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => place(performance.now()));
    ro.observe(box);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  });
  return <span ref={ref} aria-hidden="true" style={{ opacity: 0 }} className={`absolute left-0 top-0 ${over ? 'z-0' : '-z-10'} pointer-events-none ${className}`} />;
}

// SLIDE_GROUP_V1: svaki izbor "jedan od vise" (filteri, tabovi, rasponi) -- izgled zadaje mesto, a marker klizi sa stavke na stavku.
// items: [[kljuc, natpis], ...]. item = zajednicke klase dugmeta, on/off = razlika (on bez pozadine i okvira: to nosi marker).
// Za izbor vise stavki odjednom (npr. tenanti u kalendaru, dani u nedelji) ostaju obicna dugmad.
export function SlideGroup({ items, value, onChange, className = '', item = '', on = '', off = '', marker, label, titles }) {
  return (
    <div role="group" aria-label={label} className={`relative isolate flex ${className}`}>
      <SlideMarker over className={marker} />
      {items.map(([k, text]) => (
        <button key={k} type="button" data-tab={`t:${k}`} title={titles?.[k]} aria-current={k === value ? 'true' : undefined} onClick={() => onChange(k)}
          className={`transition-colors duration-200 ${item} ${k === value ? on : off}`}><span className="relative z-[1]">{text}</span></button>
      ))}
    </div>
  );
}

// items: [{ key, label, count? }]; stavka sa count === 0 je bleda. quiet = drugi red (podela unutar izabrane grupe)
// Na telefonu je to jedan red koji se prevlaci prstom, a izabrana stavka sama dolazi u vidno polje.
// Kad ne staju, stavke blede ka kraju i tu je strelica -- samo na strani na kojoj ima jos (TABS_EDGE_V1).
export function Tabs({ items, value, onChange, quiet = false, label }) {
  const box = useRef(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  useEffect(() => {
    const b = box.current;
    const look = () => {
      const l = b.scrollLeft > 4, r = b.scrollLeft + b.clientWidth < b.scrollWidth - 4;
      setEdge(e => (e.l === l && e.r === r ? e : { l, r }));
    };
    look();
    b.addEventListener('scroll', look, { passive: true });
    const ro = new ResizeObserver(look);
    [b, ...b.querySelectorAll('button')].forEach(x => ro.observe(x));
    return () => { b.removeEventListener('scroll', look); ro.disconnect(); };
  }, [items.map(i => i.key).join()]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const b = box.current, on = b.querySelector('[aria-current]');
    if (on && b.scrollWidth > b.clientWidth) b.scrollTo({ left: on.offsetLeft - (b.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [value]);
  // samo pomoc za prst i mis: tastatura i citac ekrana idu kroz same stavke
  const arrow = (on, side, Icon, dir) => (
    <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => box.current.scrollBy({ left: dir * box.current.clientWidth * 0.6, behavior: 'smooth' })}
      className={`absolute inset-y-0 z-10 w-8 flex items-center text-gray-300 transition-opacity duration-200 ${side} ${on ? '' : 'opacity-0 pointer-events-none'}`}><Icon size={16} /></button>
  );
  return (
    <div className={`relative inline-flex max-w-full rounded-xl ${quiet ? '' : 'border border-gray-800 bg-gray-900/60'}`}>
      <div ref={box} role="group" aria-label={label} style={{ '--fl': edge.l ? '56px' : '0px', '--fr': edge.r ? '56px' : '0px' }}
        className={`tabs-fade relative isolate flex flex-wrap max-sm:flex-nowrap tab:flex-nowrap min-w-0 max-sm:overflow-x-auto tab:overflow-x-auto no-scrollbar gap-0.5 ${quiet ? '' : 'p-1'}`}>
        <SlideMarker className={`rounded-lg ${quiet ? 'bg-brand-600/20 border border-brand-500/40' : 'bg-brand-600'}`} />
        {items.map(({ key, label: text, count }) => {
          const on = key === value;
          return (
            <button key={key} type="button" data-tab={key} aria-current={on ? 'true' : undefined} onClick={() => onChange(key)}
              className={`flex-shrink-0 whitespace-nowrap px-3 py-1.5 max-sm:py-2 tab:py-2.5 rounded-lg text-sm font-medium transition-colors duration-200 ${on ? (quiet ? 'text-brand-300' : 'text-white') : count === 0 ? 'text-gray-600 hover:text-gray-300' : 'text-gray-400 hover:text-gray-100'}`}>
              {text}{count > 0 && <span className={`ml-1.5 text-xs font-normal ${on ? 'opacity-80' : 'text-gray-500'}`}>{count}</span>}
            </button>
          );
        })}
      </div>
      {arrow(edge.l, 'left-0 justify-start pl-1', ChevronLeft, -1)}
      {arrow(edge.r, 'right-0 justify-end pr-1', ChevronRight, 1)}
    </div>
  );
}

export function Empty({ icon: Icon, title, subtitle, action }) {
  return (
    <div className="rise flex flex-col items-center justify-center py-16 text-center">
      {Icon && <Icon size={40} className="text-gray-700 mb-3" />}
      <p className="text-sm font-medium text-gray-400">{title}</p>
      {subtitle && <p className="text-xs text-gray-600 mt-1">{subtitle}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ── Table ─────────────────────────────────────────────────────────────────────
// COLRESIZE_V2/V3: resizeKey (opciono) ukljucuje rucno podesavanje kolona.
// V3: ostatak prostora uzima prazna kolona (COL_SPACER) ispred zavrsnih kolona bez
// naziva (akcije) -- svaka ivica pomera tacno svoju kolonu. Kolone bez naziva su
// fiksne po sadrzaju; col.stretch = sadrzaj se siri sa kolonom (V4); resizeWrap = kolone ciji se sadrzaj prelama (dugacak opis):
// granicu odredjuje samo naslov, podrazumevano 280px.
// SYSINFO_V1: renderExpanded(row) (opciono) -- klik na red ga razmotava (strelica levo, ExpandPanel);
// klik na dugme, link ili polje u redu i oznacavanje teksta ne otvaraju red.
// PHONE_V1: card(row) => { title, sub, badge, meta, shown } (opciono) -- na telefonu je red kartica umesto reda tabele. shown = kljucevi
// kolona koje kartica vec pokazuje; ostale kolone, renderExpanded i kolona 'actions' (dugmad sa ispisanim title-om) su u otvorenoj kartici.
// TABLE_FILL_V1: fill = lista ide do dna prozora; zaglavlje stoji, a redovi se skroluju ispod njega (najmanje FILL_MIN)
// Velika lista (samo fill): prvo FIRST_ROWS redova, a ostali kad se kartica pojavi, ili odmah na skrol. Redovi se pamte, da promena sirine kolona
// posle merenja ne crta sve ponovo. widthMemo: sirine iz prethodnog otvaranja, da kolone ne skoce kad stignu ostali redovi. (TAB_FIRST_V1)
// TABLET_FOLD_V1: na tabletu tabela sa `card` pokazuje onoliko kolona koliko staje bez pomeranja u stranu. Prvo se sklanjaju kolone sa fold: true, pa
// ostale od kraja; prva uvek ostaje. Sklonjene kolone su u otvorenom redu, a ako se red i inace otvara, tamo su i dugmad (sa ispisanim title-om).
const FILL_MIN = 240, FIRST_ROWS = 50, REST_AFTER_MS = 650;
const widthMemo = {};
function useFillHeight(on) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current, main = el?.closest('main');
    if (!on || !main) return undefined;
    const fit = () => {
      const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      const room = Math.floor(main.clientHeight - top - parseFloat(getComputedStyle(main).paddingBottom) - 3);
      el.style.maxHeight = `${Math.max(room, FILL_MIN)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);      // prelom trake, pomoc, poruke iznad liste
    ro.observe(main);
    if (main.firstElementChild) ro.observe(main.firstElementChild);
    return () => ro.disconnect();
  }, [on]);
  return ref;
}

export function Table({ columns: baseCols, rows, onRowClick, defaultSort, resizeKey, resizeWrap = [], renderExpanded, canExpand, card, fill }) {
  const [whole, setWhole] = useState(false);
  const cutRows = !!fill && !whole && rows.length > FIRST_ROWS;
  useEffect(() => {
    if (!cutRows) return undefined;
    const timer = setTimeout(() => startTransition(() => setWhole(true)), REST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [cutRows]);
  const phone = usePhone(), tablet = useTablet();
  const folds = tablet && !!card && !onRowClick && !!resizeKey;
  const [hidden, setHidden] = useState([]);
  const tableCols = folds ? baseCols.filter(c => !hidden.includes(c.key) && !(renderExpanded && c.key === 'actions')) : baseCols;
  const opens = !!renderExpanded || (folds && hidden.length > 0);
  const inner = r => (!canExpand || canExpand(r) ? renderExpanded?.(r) : null);                  // canExpand: samo neki redovi imaju sta da pokazu (OUTAGE_GROUPS_V1)
  const can = r => !canExpand || canExpand(r) || (folds && (hidden.length > 0 || baseCols.some(c => c.key === 'actions')));
  const fillRef = useFillHeight(!!fill && !(phone && card));
  const [open, setOpen] = useState(() => new Set());
  const [closing, closeRow] = useClosing();
  const cols = opens ? [{
    key: 'expand', label: '', sortable: false, width: folds ? 38 : 34,
    render: r => (!can(r) ? null : open.has(r.id) && !closing.has(r.id)
      ? <ChevronDown size={14} className="text-gray-500" /> : <ChevronRight size={14} className="text-gray-500" />),
  }, ...tableCols] : tableCols;
  const toggleRow = (id) => {
    if (closing.has(id)) return;
    const drop = () => setOpen(s => { const n = new Set(s); n.delete(id); return n; });
    if (open.has(id)) closeRow(id, drop); else setOpen(s => new Set(s).add(id));
  };
  const rowClick = (row, e) => {
    if (!opens) { onRowClick?.(row); return; }
    if (e.target.closest('button, a, input, select, label') || window.getSelection?.().toString() || !can(row)) return;
    toggleRow(row.id);
  };
  const rz = !!resizeKey;
  const columns = rz ? withSpacer(cols) : cols;
  const fixedKeys = cols.filter(c => !c.label || c.resizable === false).map(c => c.key);
  const defaults = Object.fromEntries(cols.map(c => [c.key,
    typeof c.width === 'number' ? c.width
      : resizeWrap.includes(c.key) ? 280
      : c.stretch ? 200   // COLRESIZE_V4b: trake CPU/RAM/Disk (bilo 140)
      : c.key === 'name' ? 260 : undefined]).filter(([, w]) => w));
  const colw = useColumnWidths(folds ? `${resizeKey}~tab` : resizeKey || '_', defaults, { filler: COL_SPACER, fixed: fixedKeys, deps: [rows, cols.map(c => c.key).join(), cutRows], keep: !fill ? null : cutRows ? 'part' : 'all' });
  const [sortKey, setSortKey] = useState(defaultSort?.key ?? null);
  const [sortDir, setSortDir] = useState(defaultSort?.dir ?? 'asc');
  const seen = useRef({}), [room, setRoom] = useState(0);      // sirine svih kolona, i sklonjenih; mesto za tabelu
  useLayoutEffect(() => {
    const el = colw.rootRef.current;
    if (!folds || !el) return undefined;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    setRoom(el.clientWidth);
    return () => ro.disconnect();
  }, [folds]);   // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!folds || !room) return;
    cols.forEach(c => { const w = colw.width(c.key); if (w) seen.current[c.key] = w; });
    const all = baseCols.filter(c => !(renderExpanded && c.key === 'actions'));
    if (all.some(c => !seen.current[c.key])) return;           // jos nije izmereno
    const order = all.slice(1).filter(c => c.label).reverse(), out = [];
    order.sort((a, b) => !!b.fold - !!a.fold);
    const width = () => all.reduce((sum, c) => sum + (out.includes(c.key) ? 0 : seen.current[c.key]), renderExpanded || out.length ? 38 : 0);
    while (order.length && width() > room) out.push(order.shift().key);
    setHidden(h => (h.join() === out.join() ? h : out));
  });

  const handleSort = (col) => {
    if (col.sortable === false) return;
    const key = col.sortKey || col.key;
    if (sortKey === key) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const getValue = (col, row) => col.sortValue ? col.sortValue(row) : row[col.sortKey || col.key];

  const sortAll = () => {
    if (!sortKey) return rows;
    const col = baseCols.find(c => (c.sortKey || c.key) === sortKey);
    if (!col) return rows;
    const sorted = [...rows].sort((a, b) => {
      const av = getValue(col, a);
      const bv = getValue(col, b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return av - bv;
      return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
    });
    return sortDir === 'asc' ? sorted : sorted.reverse();
  };
  const sortedAll = sortAll(), sortedRows = cutRows ? sortedAll.slice(0, FIRST_ROWS) : sortedAll;

  const actionsCol = baseCols.find(c => c.key === 'actions');
  const folded = (row) => hidden.length > 0 && <dl className="flex flex-wrap gap-x-10 gap-y-2.5 text-sm">
    {baseCols.filter(x => hidden.includes(x.key)).map(x => <div key={x.key} className="min-w-0 break-words"><dt className="text-xs text-gray-500">{x.label}</dt><dd className="text-gray-200">{x.render ? x.render(row) : row[x.key]}</dd></div>)}
  </dl>;
  const drawRows = () => sortedRows.map((row, i) => (
            <React.Fragment key={row.id || i}>
            <tr data-row-id={row.id}
                className={clsx('border-b border-gray-800/50 transition-colors',
                  (onRowClick || (opens && can(row))) && 'cursor-pointer hover:bg-gray-800/50')}
                onClick={e => rowClick(row, e)}>
              {columns.map(col => (
                col.key === COL_SPACER ? <td key={col.key} /> :
                <td key={col.key} className="py-2.5 px-3 text-gray-300">
                  {rz && col.stretch
                    ? <div data-cw-fill={col.key}>{col.render ? col.render(row) : row[col.key]}</div>
                    : rz && !resizeWrap.includes(col.key)
                    ? <div data-cw={col.key} className={!col.label ? 'w-max ml-auto' : 'w-max'}>{col.render ? col.render(row) : row[col.key]}</div>
                    : (col.render ? col.render(row) : row[col.key])}
                </td>
              ))}
            </tr>
            {opens && open.has(row.id) && (
              <tr className="border-b border-gray-800/50 bg-gray-900/40">
                <td />
                <td colSpan={columns.length - 1} className="px-3">
                  <ExpandPanel closing={closing.has(row.id)} className={folds ? 'card-open py-3 space-y-4' : 'py-3'}>{folds && folded(row)}{inner(row)}
                    {folds && renderExpanded && actionsCol && <div className="card-actions">{actionsCol.render(row)}</div>}</ExpandPanel>
                </td>
              </tr>
            )}
            </React.Fragment>
          ));
  const kept = useRef(null), same = [baseCols, rows, cutRows, sortKey, sortDir, open, closing, hidden, folds];
  if (!(phone && card) && (!fill || !kept.current || same.some((x, i) => x !== kept.current.same[i]))) kept.current = { same, rows: drawRows() };
  const body = kept.current?.rows;

  if (phone && card) {
    return (
      <ul className="divide-y divide-gray-800/60">
        {sortedRows.map((row, i) => {
          const c = card(row);
          const rest = baseCols.filter(x => x.label && !c.shown.includes(x.key));
          const isOpen = open.has(row.id) && !closing.has(row.id);
          return (
            <li key={row.id || i} data-row-id={row.id}>
              <button type="button" aria-expanded={onRowClick ? undefined : isOpen} onClick={() => (onRowClick ? onRowClick(row) : toggleRow(row.id))}
                className="w-full flex items-start gap-3 px-4 py-3 text-left active:bg-gray-800/50">
                <span className="flex-1 min-w-0 space-y-0.5">
                  <span className="block font-medium text-gray-100 break-words">{c.title}</span>
                  {c.sub && <span className="block text-xs text-gray-500 break-words">{c.sub}</span>}
                  {c.meta && <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-1 text-sm text-gray-300">{c.meta}</span>}
                </span>
                <span className="flex flex-shrink-0 items-center gap-2 text-sm text-gray-300">{c.badge}
                  <ChevronDown size={16} className={clsx('text-gray-500 transition-transform duration-300', onRowClick ? '-rotate-90' : isOpen && 'rotate-180')} /></span>
              </button>
              {open.has(row.id) && (
                <ExpandPanel closing={closing.has(row.id)} className="card-open px-4 pb-4 space-y-4">
                  {rest.length > 0 && <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                    {rest.map(x => <div key={x.key} className="min-w-0 break-words"><dt className="text-xs text-gray-500">{x.label}</dt><dd className="text-gray-200">{x.render ? x.render(row) : row[x.key]}</dd></div>)}
                  </dl>}
                  {inner(row)}
                  {actionsCol && <div className="card-actions">{actionsCol.render(row)}</div>}
                </ExpandPanel>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div onScroll={cutRows ? () => setWhole(true) : undefined} className={fill ? 'overflow-auto [scrollbar-gutter:stable] m-px rounded-[11px]' : 'overflow-x-auto'} ref={el => { fillRef.current = el; if (rz) colw.rootRef.current = el; }}>
      <table className={clsx('w-full text-sm', (rz || columns.some(c => c.width)) && 'table-fixed')}
             style={rz ? { minWidth: colw.tableMinWidth } : undefined}>
        <thead className={fill ? 'sticky top-0 z-[1] bg-gray-900 shadow-[inset_0_-1px_0_#1f2937]' : undefined}>
          <tr className={fill ? undefined : 'border-b border-gray-800'}>
            {columns.map((col, ci) => {
              const key = col.sortKey || col.key;
              const isActive = sortKey === key;
              const w = rz ? colw.width(col.key) : col.width;
              return (
                col.key === COL_SPACER ? (
                  <th key={col.key} className="relative">
                    {ci === columns.length - 1 && <ColumnsResetIcon colw={colw} />}
                  </th>
                ) :
                <th key={col.key}
                    style={w ? { width: w } : undefined}
                    onClick={() => handleSort(col)}
                    className={clsx('text-left py-2.5 px-3 text-xs font-medium text-gray-500 uppercase tracking-wider',
                      rz && 'relative',
                      col.sortable !== false && 'cursor-pointer select-none hover:text-gray-300 transition-colors')}>
                  {rz && !folds && colw.resizable(col.key) && (
                    <ColumnResizer onStart={e => colw.startResize(col.key, e)} onAutoFit={() => colw.autoFit(col.key)} />
                  )}
                  {rz && ci === columns.length - 1 && <ColumnsResetIcon colw={colw} />}
                  <span data-cw={rz ? col.key : undefined} className="inline-flex items-center gap-1 w-max">
                    {col.label}
                    {col.sortable !== false && (
                      isActive
                        ? (sortDir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)
                        : <ChevronsUpDown size={12} className="opacity-30" />
                    )}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {body}
        </tbody>
      </table>
    </div>
  );
}

// ── Uptime formater ───────────────────────────────────────────────────────────
export function formatUptime(seconds) {
  if (!seconds) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// Puni format "dd hh:mm:ss" -- za mrezne uredjaje (SNMP sysUpTime, konvertovano
// iz TimeTicks/100 pre poziva ove funkcije).
export function formatUptimeFull(seconds) {
  if (seconds == null) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = n => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function formatNetSpeed(kbps) {
  if (kbps == null) return '—';
  if (kbps === 0) return '0 KB/s';
  if (kbps < 1) return `${kbps.toFixed(2)} KB/s`;   // NET_AXIS_V1: ranije "0 KB/s" za sve ispod 1
  if (kbps < 1024) return `${kbps.toFixed(1)} KB/s`;
  return `${(kbps / 1024).toFixed(1)} MB/s`;
}

// ── XLSX export (ExcelJS, lenjo ucitan da ne uvecava pocetni bundle) ─────────
// columns: [{ label: 'Naziv', get: row => row.name }, ...]
export async function exportToXlsx(filename, columns, rows, sheetName = i18n.t('ui.sheet')) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);

  ws.columns = columns.map(c => ({ header: c.label, key: c.label }));

  rows.forEach(row => {
    const rowData = {};
    columns.forEach(c => { rowData[c.label] = c.get(row) ?? ''; });
    ws.addRow(rowData);
  });

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  headerRow.alignment = { vertical: 'middle' };
  headerRow.height = 20;

  // Auto-sirina kolone na osnovu najduzeg sadrzaja (header ili vrednost)
  ws.columns.forEach(col => {
    let maxLen = col.header ? col.header.length : 10;
    col.eachCell({ includeEmpty: true }, cell => {
      const len = cell.value != null ? String(cell.value).length : 0;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(50, maxLen + 3);
  });

  // Tanke linije + zebra-prugasti redovi za citljivost
  ws.eachRow((row, rowNumber) => {
    row.eachCell({ includeEmpty: true }, cell => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      };
    });
    if (rowNumber > 1 && rowNumber % 2 === 0) {
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
      });
    }
  });

  ws.views = [{ state: 'frozen', ySplit: 1 }]; // zamrznut header red pri skrolovanju

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── Select ────────────────────────────────────────────────────────────────────
// SELECT_V1 (8.12.2026): zamena za <select> -- otvorenu listu nativnog selecta
// crta OS i ne moze se stilizovati, pa lista ovde koristi .dropdown-down/-up.
// Isti API kao <select>: className, value, onChange(e => e.target.value), disabled,
// deca <option value disabled> i <optgroup label>. Vrednosti su stringovi (kao kod
// nativnog). Lista je u portalu (fixed) da je ne secu modali sa skrolom; kad
// dole nema mesta, otvara se nagore. Tastatura: strelice, Enter/razmak, Esc, Tab.
function collectOptions(children, group = null, out = []) {
  React.Children.forEach(children, ch => {
    if (!React.isValidElement(ch)) return;
    if (ch.type === React.Fragment) return collectOptions(ch.props.children, group, out);
    if (ch.type === 'optgroup') {
      out.push({ header: true, label: ch.props.label });
      return collectOptions(ch.props.children, ch.props.label, out);
    }
    if (ch.type === 'option') {
      const v = ch.props.value !== undefined ? String(ch.props.value)
        : React.Children.toArray(ch.props.children).join('');
      out.push({ value: v, label: ch.props.children, disabled: !!ch.props.disabled, group });
    }
  });
  return out;
}

// SELECT_SEARCH_V1: bez kvacica i velikih slova; svaka rec mora da se nadje u nazivu ili u naslovu grupe
const plain = s => String(s ?? '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const textOf = o => React.Children.toArray(o.label).join('');
const SEARCH_FROM = 8;

// search: polje za filter na vrhu liste, kad stavki ima vise od SEARCH_FROM
export function Select({ value, onChange, disabled, className, children, title, search = false, ...rest }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [hi, setHi] = useState(-1);
  const btnRef = useRef(null), listRef = useRef(null);
  const [q, setQ] = useState('');
  const all = collectOptions(children);
  const cur = String(value ?? '');
  const selected = all.find(o => !o.header && o.value === cur);
  const filter = search && all.length > SEARCH_FROM, words = filter ? plain(q).split(/\s+/).filter(Boolean) : [];
  const hits = words.length ? all.filter(o => !o.header && o.value !== '' && words.every(w => plain(`${textOf(o)} ${o.group || ''}`).includes(w))) : null;
  const items = hits ? all.filter(o => (o.header ? hits.some(h => h.group === o.label) : hits.includes(o))) : all;
  const opts = items.filter(o => !o.header);

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const top = filter ? 320 : 260, want = Math.min(top, all.length * 36 + 8);
    const below = window.innerHeight - r.bottom - 8, above = r.top - 8;
    const up = below < want && above > below;
    setPos({ left: r.left, width: r.width, up,
      top: up ? undefined : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : undefined,
      maxH: Math.max(120, Math.min(top, up ? above : below)) });
  }, [all.length, filter]);

  const openList = () => {
    if (disabled) return;
    place(); setOpen(true); setQ('');
    setHi(Math.max(0, all.filter(o => !o.header).findIndex(o => o.value === cur)));
  };
  const close = () => { setOpen(false); setHi(-1); };
  const choose = (o) => {
    if (!o || o.disabled) return;
    close(); btnRef.current?.focus();
    if (o.value !== cur) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } });
  };

  useDismiss(open, byKey => { close(); if (byKey) btnRef.current?.focus(); }, btnRef, listRef);
  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const onMove = () => place();
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);
  useEffect(() => {
    if (open && hi >= 0) listRef.current?.querySelector(`[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, hi]);

  const step = (d) => {
    if (!opts.length) return;
    let i = hi;
    for (let n = 0; n < opts.length; n++) {
      i = (i + d + opts.length) % opts.length;
      if (!opts[i].disabled) break;
    }
    setHi(i);
  };
  const onKey = (e) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter' || (e.key === ' ' && !filter)) { e.preventDefault(); choose(opts[hi]); }
    else if (e.key === 'Tab') close();
  };

  let oi = -1;
  return (
    <>
      <button type="button" ref={btnRef} title={title} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open}
        className={clsx(className, 'flex items-center gap-2 text-left', disabled && 'opacity-60 cursor-not-allowed')}
        onClick={() => (open ? close() : openList())} onKeyDown={onKey} {...rest}>
        <span className={clsx('flex-1 truncate', !selected && 'text-gray-500')}>{selected ? selected.label : '—'}</span>
        <ChevronDown size={14} className={clsx('flex-shrink-0 text-gray-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && pos && createPortal(
        <div ref={listRef} role="listbox"
          className={clsx(pos.up ? 'dropdown-up' : 'dropdown-down', 'fixed z-[60]')}
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, minWidth: pos.width, maxWidth: Math.max(pos.width, 420), ...(filter && { width: Math.max(pos.width, 260) }) }}>
          {filter && <div className="p-1.5 border-b border-gray-700"><input autoFocus className="input !py-1 !px-2.5 text-sm" value={q} placeholder={t('common.search')} aria-label={t('common.search')} autoComplete="off"
            onChange={e => { setQ(e.target.value); setHi(0); }} onKeyDown={onKey} /></div>}
          <div className="overflow-y-auto rounded-lg py-1" style={{ maxHeight: pos.maxH - (filter ? 48 : 0) }}>
            {hits && !hits.length && <div className="px-3 py-1.5 text-sm text-gray-500">{t('common.noResults')}</div>}
            {items.map((o, k) => {
              if (o.header) return (
                <div key={'h' + k} className="px-3 pt-2 pb-1 text-[11px] font-medium text-gray-500 uppercase tracking-wider">{o.label}</div>
              );
              oi++;
              const i = oi, isSel = o.value === cur;
              return (
                <div key={o.value + k} data-i={i} role="option" aria-selected={isSel} aria-disabled={o.disabled}
                  onMouseEnter={() => !o.disabled && setHi(i)}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => choose(o)}
                  className={clsx('flex items-center gap-2 px-3 py-1.5 tab:py-2.5 text-sm',
                    o.group && 'pl-5',
                    o.disabled ? 'text-gray-600 cursor-not-allowed'
                      : isSel ? 'text-brand-200 bg-brand-900/50 cursor-pointer'
                      : i === hi ? 'text-gray-100 bg-gray-700/60 cursor-pointer' : 'text-gray-300 cursor-pointer')}>
                  <span className="flex-1 truncate">{o.label}</span>
                  {isSel && <span className="text-xs text-brand-500">✓</span>}
                </div>
              );
            })}
          </div>
        </div>,
        document.body)}
    </>
  );
}

// ── useClosing ────────────────────────────────────────────────────────────────
// EXPAND_V2: animirano zatvaranje otvorenog reda. close(id, done): id ide u
// `closing` (ExpandPanel dobija closing i smotava se), posle animacije se poziva done()
// koji ga stvarno zatvara. Uz "smanji pokrete" se zatvara odmah.
export const COLLAPSE_MS = 280;
export function useClosing() {
  const [closing, setClosing] = useState(() => new Set());
  const close = useCallback((id, done) => {
    const ms = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : COLLAPSE_MS;
    setClosing(s => new Set(s).add(id));
    setTimeout(() => {
      setClosing(s => { const n = new Set(s); n.delete(id); return n; });
      done();
    }, ms);
  }, []);
  return [closing, close];
}

// ── useColumnWidths / ColumnResizer ───────────────────────────────────────────
// COLRESIZE_V1 (8.12.2026): rucno podesavanje sirine kolona.
// - donja granica kolone = najsiri sadrzaj u njoj (meri se iz celija: sadrzaj
//   celije je u <div data-cw="kljuc" className="w-max">, zaglavlje isto) + padding
// - filler: kolona bez sirine koja uzima ostatak (nema rucku)
// - fixed: kolone fiksne sirine bez rucke (npr. strelica)
// - sirine se pamte u pregledacu (localStorage 'sm-colw:<kljuc>')
// - dupli klik na rucku: kolona na najmanju sirinu u koju sadrzaj staje
const CELL_PAD = 24;   // px-3 levo + desno
// COLRESIZE_V3: prazna kolona koja uzima ostatak sirine (filler: COL_SPACER);
// stoji ispred zavrsnih kolona bez naziva (akcije), da one ostanu uz desnu ivicu
export const COL_SPACER = '_rest';
export function withSpacer(cols) {
  let i = cols.length;
  while (i > 0 && !cols[i - 1].label) i--;
  return [...cols.slice(0, i), { key: COL_SPACER, label: '', sortable: false }, ...cols.slice(i)];
}
export function useColumnWidths(storageKey, defaults = {}, { filler, fixed = [], deps = [], keep = null } = {}) {
  const lsKey = 'sm-colw:' + storageKey;
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem(lsKey) || '{}'); } catch { return {}; }
  });
  const [mins, setMins] = useState(() => (keep && widthMemo[storageKey]) || {});
  const minsRef = useRef({});
  const rootRef = useRef(null);

  // meri posle svakog crtanja kad se promene podaci (deps) -- najsiri sadrzaj po koloni
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const m = {};
    // COLRESIZE_V4: data-cw-fill = sadrzaj koji se siri sa kolonom (trake CPU/RAM/Disk) --
    // za merenje se privremeno postavi na max-content (pre iscrtavanja, bez treptaja)
    const fills = root.querySelectorAll('[data-cw-fill]');
    fills.forEach(el => { el.style.width = 'max-content'; });
    const add = (k, el) => {
      const w = Math.ceil(el.getBoundingClientRect().width) + CELL_PAD + 2;
      if (!m[k] || w > m[k]) m[k] = w;
    };
    root.querySelectorAll('[data-cw]').forEach(el => add(el.getAttribute('data-cw'), el));
    fills.forEach(el => add(el.getAttribute('data-cw-fill'), el));
    fills.forEach(el => { el.style.width = ''; });
    if (keep === 'part') Object.entries(widthMemo[storageKey] || {}).forEach(([k, w]) => { if (m[k] && w > m[k]) m[k] = w; });      // izmeren je samo deo redova
    if (keep === 'all') widthMemo[storageKey] = { ...m };
    minsRef.current = m;
    setMins(prev => (JSON.stringify(prev) === JSON.stringify(m) ? prev : m));
  }, deps);   // eslint-disable-line react-hooks/exhaustive-deps

  const save = (u) => { try { localStorage.setItem(lsKey, JSON.stringify(u)); } catch {} };
  const width = (k) => {
    if (k === filler) return undefined;
    if (k === 'actions' && defaults[k]) return Math.max(defaults[k], mins[k] ?? 0);   // na tabletu su dugmad veca
    if (fixed.includes(k)) return defaults[k] ?? mins[k];   // COLRESIZE_V2: fiksna bez default-a = po sadrzaju
    const w = Math.max(user[k] ?? defaults[k] ?? 0, mins[k] ?? 0);
    return w || undefined;
  };
  const tableMinWidth = Object.keys({ ...defaults, ...mins }).reduce(
    (sum, k) => sum + (k === filler ? (mins[k] ?? 120) : (width(k) ?? 0)), 0) || undefined;

  const startResize = (k, e) => {
    e.preventDefault(); e.stopPropagation();
    const th = e.currentTarget.closest('th');
    const startX = e.clientX, startW = th ? th.getBoundingClientRect().width : (width(k) ?? 100);
    const move = ev => {
      const w = Math.max(minsRef.current[k] ?? 40, Math.round(startW + ev.clientX - startX));
      setUser(u => (u[k] === w ? u : { ...u, [k]: w }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = ''; document.body.style.userSelect = '';
      setUser(u => { save(u); return u; });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
  };
  const autoFit = (k) => setUser(u => { const n = { ...u, [k]: minsRef.current[k] ?? u[k] }; save(n); return n; });
  const reset = () => { try { localStorage.removeItem(lsKey); } catch {} setUser({}); };
  const resizable = (k) => k !== filler && !fixed.includes(k);
  return { rootRef, width, tableMinWidth, startResize, autoFit, reset, resizable, customized: Object.keys(user).length > 0 };
}

// rucka na desnoj ivici zaglavlja (th mora biti `relative`)
export function ColumnResizer({ onStart, onAutoFit }) {
  const { t } = useTranslation();   // I18N_V1
  return (
    <span role="separator" aria-orientation="vertical" title={t('ui.resizeColumn')}
      onPointerDown={onStart} onDoubleClick={e => { e.stopPropagation(); onAutoFit(); }} onClick={e => e.stopPropagation()}
      className="absolute right-0 top-0 h-full w-2.5 cursor-col-resize group select-none touch-none">
      <span className="absolute right-1 top-1/4 h-1/2 w-px bg-gray-700 group-hover:bg-brand-400 group-active:bg-brand-400 transition-colors" />
    </span>
  );
}

// ── ExpandPanel ───────────────────────────────────────────────────────────────
// EXPAND_V3 (8.12.2026): sadrzaj otvorenog reda (mrezni uredjaji, UPS, NAS) --
// zamena za .expand-in/.expand-out (one su animirale grid-rows dok se sadrzaj
// usred animacije ucitavao/crtao -> gubljenje frejmova).
// - visina se meri (ResizeObserver) i glatko prelazi na izmerenu: kad stignu
//   podaci (interfejsi, grafikoni), sadrzaj se prvo iscrta, pa tek onda raste visina
// - pri zatvaranju (closing) sadrzaj se zamrzne (isti React element -> bez
//   ponovnog crtanja) dok se ne smota
// - contain: promene unutra ne preracunavaju raspored ostatka stranice
export function ExpandPanel({ closing = false, className, children }) {
  const innerRef = useRef(null);
  const frozen = useRef(children);
  if (!closing) frozen.current = children;
  const [h, setH] = useState(0);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    setH(el.offsetHeight);
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    // prvi frejm sa visinom 0, pa prelaz na izmerenu
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const open = shown && !closing;
  return (
    <div style={{
      height: open ? h : 0,
      opacity: open ? 1 : 0,
      overflow: 'hidden',
      contain: 'layout paint',
      transition: reduce ? 'none'
        : `height ${closing ? COLLAPSE_MS : 350}ms cubic-bezier(0.2, 0.7, 0.2, 1), opacity ${closing ? COLLAPSE_MS : 300}ms ease`,
    }}>
      <div ref={innerRef} className={className}>{closing ? frozen.current : children}</div>
    </div>
  );
}

// COLRESIZE_V2: zaglavlje kolone sa ruckom -- za tabele koje ne koriste <Table>
// (UPS, NAS); colw = useColumnWidths(...), k = kljuc kolone
export function ResizeTh({ colw, k, className, children }) {
  return (
    <th className={clsx('relative text-left py-2.5 px-3 text-xs font-medium text-gray-500 uppercase tracking-wider', className)}>
      {children ? <span data-cw={k} className="inline-block w-max">{children}</span> : null}
      {colw.resizable(k) && <ColumnResizer onStart={e => colw.startResize(k, e)} onAutoFit={() => colw.autoFit(k)} />}
    </th>
  );
}

// dugme "vrati sirine" za traku iznad liste (prikazuje se samo kad je nesto pomereno)
export function ColumnsResetButton({ colw }) {
  const { t } = useTranslation();   // I18N_V1
  if (!colw.customized) return null;
  return (
    <button className="btn btn-secondary flex-shrink-0 glass" onClick={colw.reset} title={t('ui.resetColumns')}>
      <Columns3 size={16} />
    </button>
  );
}

// mala ikonica "vrati sirine" u zaglavlju poslednje kolone (generička <Table>)
function ColumnsResetIcon({ colw }) {
  const { t } = useTranslation();   // I18N_V1
  if (!colw.customized) return null;
  return (
    <button type="button" title={t('ui.resetColumns')}
      onClick={e => { e.stopPropagation(); colw.reset(); }}
      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded text-gray-500 hover:text-gray-200 hover:bg-gray-800 normal-case">
      <Columns3 size={13} />
    </button>
  );
}
