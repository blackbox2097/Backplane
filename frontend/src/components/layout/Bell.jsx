// src/components/layout/Bell.jsx -- REMINDERS_V1 (21.12.2026)
// Zvonce sa podsetnicima iz kalendara. Broj = neprocitani; klik na podsetnik ga oznacava procitanim i otvara taj dan u kalendaru.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bell as BellIcon, CheckCheck } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { useDismiss } from '../ui';
import { fmtWhen, relTime } from '../../utils/scheduleText';

const POLL_MS = 60000;

export default function Bell({ className }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null), box = useRef(null);
  useDismiss(open, () => setOpen(false), btn, box);

  const load = useCallback(() => api.get('/calendar/alerts').then(r => r.data?.items && setData(r.data), () => {}), []);
  useEffect(() => {
    load();
    const tick = () => { if (!document.hidden) load(); };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('sm-alerts', load);       // kalendar javlja kad se stavka zavrsi ili obrise
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('sm-alerts', load); };
  }, [load]);
  useLayoutEffect(() => {
    if (!open) return;
    const r = btn.current.getBoundingClientRect(), w = Math.min(340, window.innerWidth - 16);
    setPos({ width: w, top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) });
  }, [open]);

  const read = async (id) => { try { await api.post('/calendar/alerts/read', { id }); } catch {} load(); };
  const go = (x) => { setOpen(false); if (x.unread) read(x.id); navigate(`/calendar?day=${x.occ}`); };
  const day = (s) => s.split('-').reverse().map(Number).join('.') + '.';

  return (
    <>
      <button ref={btn} className={clsx('relative p-1.5 rounded-lg text-gray-500 hover:text-gray-200 hover:bg-gray-800 transition-colors', className)}
        aria-label={t('bell.label', { count: data.unread })} title={t('bell.title')} aria-expanded={open} onClick={() => { setOpen(o => !o); load(); }}>
        <BellIcon size={17} />
        {data.unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] leading-4 text-center font-medium">{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      {open && pos && createPortal(
        <div ref={box} className="fixed z-50 rounded-lg border border-gray-700 bg-gray-900 shadow-2xl overflow-hidden" style={pos}>
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-gray-800">
            <span className="text-sm font-medium text-gray-200">{t('bell.title')}</span>
            {data.unread > 0 && <button className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1" onClick={() => read(null)}><CheckCheck size={13} /> {t('bell.readAll')}</button>}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {data.items.length === 0 && <p className="text-sm text-gray-500 px-3 py-5 text-center">{t('bell.empty')}</p>}
            {data.items.map(x => (
              <button key={x.id} className={clsx('w-full text-left px-3 py-2.5 border-b border-gray-800/60 last:border-b-0 hover:bg-gray-800/60 flex gap-2.5', !x.unread && 'opacity-60')} onClick={() => go(x)}>
                <span className="w-2 h-2 rounded-full mt-1.5 flex-shrink-0" style={{ background: x.color || '#94a3b8' }} />
                <span className="min-w-0 flex-1">
                  <span className={clsx('block text-sm break-words', x.unread ? 'text-gray-100 font-medium' : 'text-gray-300', x.done && 'line-through')}>{x.title}</span>
                  <span className="block text-xs text-gray-400">{x.allDay ? `${day(x.occ)} · ${t('calendar.item.allDay')}` : `${fmtWhen(x.at)} · ${relTime(x.at)}`}</span>
                  <span className="block text-xs text-gray-500">{x.tenant || t('calendar.item.onlyMe')}</span>
                </span>
                {x.unread && <span className="w-2 h-2 rounded-full bg-brand-500 mt-1.5 flex-shrink-0" />}
              </button>
            ))}
          </div>
        </div>, document.body)}
    </>
  );
}
