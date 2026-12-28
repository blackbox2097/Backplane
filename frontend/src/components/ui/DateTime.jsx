// src/components/ui/DateTime.jsx -- H24_V1 (21.12.2026)
// Unos datuma (dd.mm.yyyy) i vremena (24 h), nezavisno od jezika pregledaca. Zamenjuju <input type="date|time|datetime-local">:
// iste vrednosti (YYYY-MM-DD, HH:MM, YYYY-MM-DDTHH:MM) i isti onChange (e.target.value).
// Kuca se ili bira iz prozorcica; strelice gore/dole menjaju dan, odnosno sat ili minut. Na telefonu samo prozorcic, bez tastature.
// Nepotpun ili neispravan unos se pri izlasku iz polja vraca na prethodnu vrednost.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import i18n, { nameLocale } from '../../i18n';
import { useDismiss } from './dismiss';
import { fmtDate, parseDay, parseTime, toDate, toYmd } from '../../utils/dates';

const pad = (n) => String(n).padStart(2, '0');
const touch = () => window.matchMedia?.('(pointer: coarse)').matches;

function Field({ value, onChange, disabled, className, icon: Icon, show, parse, mask, step, optional, invalid, placeholder, maxLength, panel, ...rest }) {
  const { t } = useTranslation();
  const [text, setText] = useState(null);          // null = ne kuca se, prikazuje se vrednost
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const wrap = useRef(null), input = useRef(null), box = useRef(null);
  const emit = (v) => { if (v !== (value || '')) onChange?.({ target: { value: v }, currentTarget: { value: v } }); };
  const commit = () => {
    if (text == null) return;
    const v = text.trim() ? parse(text) : optional ? '' : null;
    if (v != null) emit(v);
    setText(null);
  };
  const pick = (v, close) => { setText(null); emit(v); if (close) setOpen(false); };

  const place = useCallback(() => {
    const r = wrap.current?.getBoundingClientRect(), b = box.current;
    if (!r || !b) return;
    const w = b.offsetWidth, h = b.offsetHeight, below = r.bottom + 4;
    const top = below + h <= window.innerHeight - 8 ? below : r.top - 4 - h >= 8 ? r.top - 4 - h : Math.max(8, window.innerHeight - h - 8);
    setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) });
  }, []);
  useDismiss(open, byKey => { if (byKey) setText(null); setOpen(false); }, wrap, box);
  useLayoutEffect(() => { if (open) place(); else setPos(null); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, place]);

  const onKey = (e) => {
    if (e.key === 'Enter') { if (open) e.preventDefault(); commit(); setOpen(false); }      // otvoren kalendar: Enter bira dan, a ne prihvata dijalog
    else if (e.key === 'Escape' && text != null) { e.preventDefault(); e.stopPropagation(); setText(null); setOpen(false); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const at = input.current.selectionStart;
      pick(step((text != null && parse(text)) || value, e.key === 'ArrowUp' ? 1 : -1, at));
      requestAnimationFrame(() => input.current?.setSelectionRange(at, at));
    }
  };
  return (
    <div ref={wrap} className={clsx('relative', className)}>
      <input {...rest} ref={input} type="text" autoComplete="off" inputMode={touch() ? 'none' : 'numeric'} disabled={disabled} placeholder={placeholder}
        className={clsx('input !pr-8 tabular-nums', invalid && '!border-red-500')} maxLength={maxLength} aria-invalid={invalid || undefined}
        value={text ?? show(value)}
        onChange={e => {
          const v = mask(e.target.value, text ?? show(value));
          setText(v);
          const done = v.length === maxLength && parse(v);      // potpun unos vazi odmah, bez cekanja na izlazak iz polja
          if (done) emit(done);
        }}
        onClick={() => !disabled && setOpen(true)} onKeyDown={onKey} onBlur={() => { commit(); setOpen(false); }} />
      <button type="button" tabIndex={-1} disabled={disabled} aria-label={t('ui.pick')} className="absolute right-0 inset-y-0 px-2.5 text-gray-500 hover:text-gray-300 disabled:opacity-50"
        onMouseDown={e => { e.preventDefault(); input.current?.focus(); setOpen(o => !o); }}><Icon size={14} /></button>
      {open && createPortal(
        <div ref={box} data-picker className="fixed z-[60] rounded-lg border border-gray-700 bg-gray-900 shadow-2xl p-2 select-none" style={pos || { top: 0, left: 0, visibility: 'hidden' }}
          onMouseDown={e => e.preventDefault()}>
          {panel({ value: (text != null && parse(text)) || value, pick, place })}
        </div>, document.body)}
    </div>
  );
}

// ── Datum ─────────────────────────────────────────────────────────────────────
function DayGrid({ value, pick, place, min, max, optional }) {
  const { t } = useTranslation();
  const sel = toDate(value);
  const [m, setM] = useState(() => { const d = sel || new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  useEffect(() => { if (sel) setM(new Date(sel.getFullYear(), sel.getMonth(), 1)); }, [value]);   // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(place, [m, place]);
  const first = new Date(m.getFullYear(), m.getMonth(), 1 - ((m.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  const now = toYmd(new Date());
  const off = (k) => (min && k < min) || (max && k > max);
  const nav = (n, Icon, label) => <button type="button" className="p-1.5 tab:p-2.5 rounded text-gray-500 hover:text-gray-200 hover:bg-gray-800" aria-label={label} title={label}
    onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + n, 1))}><Icon size={15} /></button>;
  return (
    <div className="w-[252px]">
      <div className="flex items-center mb-1">
        {nav(-12, ChevronsLeft, t('ui.prevYear'))}{nav(-1, ChevronLeft, t('ui.prevMonth'))}
        <span className="flex-1 text-center text-sm font-medium text-gray-200 capitalize">{m.toLocaleDateString(nameLocale(), { month: 'long' })} {m.getFullYear()}</span>
        {nav(1, ChevronRight, t('ui.nextMonth'))}{nav(12, ChevronsRight, t('ui.nextYear'))}
      </div>
      <div className="grid grid-cols-7 text-center">
        {days.slice(0, 7).map(d => <span key={d.getDay()} className="text-[11px] text-gray-500 py-1 capitalize">{d.toLocaleDateString(nameLocale(), { weekday: 'short' })}</span>)}
        {days.map(d => {
          const k = toYmd(d);
          return <button key={k} type="button" disabled={off(k)} aria-label={fmtDate(k)} aria-pressed={k === value} onClick={() => pick(k, true)}
            className={clsx('h-8 tab:h-10 rounded text-sm tabular-nums disabled:opacity-30 disabled:pointer-events-none',
              k === value ? 'bg-brand-600 text-white' : clsx('hover:bg-gray-800', d.getMonth() !== m.getMonth() ? 'text-gray-600' : 'text-gray-200', k === now && 'ring-1 ring-inset ring-brand-500'))}>{d.getDate()}</button>;
        })}
      </div>
      <div className="flex justify-between mt-1 pt-1.5 border-t border-gray-800">
        <button type="button" className="text-xs px-2 py-1 text-brand-400 hover:text-brand-300 disabled:opacity-30" disabled={off(now)} onClick={() => pick(now, true)}>{t('ui.today')}</button>
        {optional && value && <button type="button" className="text-xs px-2 py-1 text-gray-500 hover:text-gray-300" onClick={() => pick('', true)}>{t('ui.clear')}</button>}
      </div>
    </div>
  );
}

// tacke se dodaju same dok se kucaju cifre
const maskDay = (v, old) => {
  const s = v.replace(/[^\d.,/-]/g, '').replace(/[,/]/g, '.').replace(/\.{2,}/g, '.');
  return s.length > old.length && (/^\d{2}$/.test(s) || /^\d{1,2}\.\d{2}$/.test(s)) ? `${s}.` : s;
};
const stepDay = (v, n) => { const d = toDate(v) || new Date(); if (v) d.setDate(d.getDate() + n); return toYmd(d); };

export function DateInput({ min, max, required, value, ...p }) {
  return <Field {...p} value={value} icon={CalendarDays} optional={!required} maxLength={10} placeholder={i18n.language === 'sr' ? 'dd.mm.gggg' : 'dd.mm.yyyy'}
    show={v => (v ? fmtDate(String(v).slice(0, 10)) : '')} parse={parseDay} mask={maskDay} step={stepDay}
    invalid={!!value && ((min && value < min) || (max && value > max))}
    panel={x => <DayGrid {...x} min={min} max={max} optional={!required} />} />;
}

// ── Vreme ─────────────────────────────────────────────────────────────────────
function TimeColumns({ value, pick }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [h, m] = (value || '00:00').split(':').map(Number);
  useLayoutEffect(() => { ref.current.querySelectorAll('[aria-pressed="true"]').forEach(el => { el.parentElement.scrollTop = el.offsetTop - 80; }); }, [h, m]);
  const col = (n, cur, label, to, close) => (
    <div>
      <div className="text-[11px] text-gray-500 text-center pb-1">{label}</div>
      <div className="relative h-48 w-16 overflow-y-auto overscroll-contain">
        {Array.from({ length: n }, (_, i) => (
          <button key={i} type="button" aria-pressed={i === cur} onClick={() => pick(to(i), close)}
            className={clsx('block w-full h-8 tab:h-10 rounded text-sm tabular-nums', i === cur ? 'bg-brand-600 text-white' : 'text-gray-300 hover:bg-gray-800')}>{pad(i)}</button>
        ))}
      </div>
    </div>
  );
  return <div ref={ref} className="flex gap-1">{col(24, h, t('ui.hour'), i => `${pad(i)}:${pad(m)}`, false)}{col(60, m, t('ui.minute'), i => `${pad(h)}:${pad(i)}`, true)}</div>;
}

const maskTime = (v, old) => {
  const s = v.replace(/[^\d:.,]/g, '').replace(/[.,]/g, ':').replace(/:{2,}/g, ':');
  if (s.length > old.length && /^\d{2}$/.test(s)) return +s < 24 ? `${s}:` : `${s[0]}:${s[1]}`;      // 14 -> 14:   93 -> 9:3
  return s.replace(/^(\d{2})(\d{1,2})$/, '$1:$2');
};
const stepTime = (v, n, at) => {
  const [h, m] = (v || '00:00').split(':').map(Number);
  const x = (h * 60 + m + (at <= 2 ? 60 * n : n) + 1440) % 1440;
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
};

export function TimeInput({ value, ...p }) {
  return <Field {...p} value={value} icon={Clock} maxLength={5} placeholder="00:00" show={v => v || ''} parse={parseTime} mask={maskTime} step={stepTime}
    panel={x => <TimeColumns {...x} />} />;
}

// ── Datum i vreme ─────────────────────────────────────────────────────────────
export function DateTimeInput({ value, onChange, disabled, min }) {
  const [day = '', time = ''] = (value || '').split('T');
  const set = (d, h) => { const v = d ? `${d}T${(h || '00:00').slice(0, 5)}` : ''; onChange?.({ target: { value: v }, currentTarget: { value: v } }); };
  return (
    <div className="flex gap-2">
      <DateInput className="w-36" value={day} min={min} disabled={disabled} onChange={e => set(e.target.value, time)} />
      <TimeInput className="w-24" value={day ? time.slice(0, 5) : ''} disabled={disabled || !day} onChange={e => set(day, e.target.value)} />
    </div>
  );
}
