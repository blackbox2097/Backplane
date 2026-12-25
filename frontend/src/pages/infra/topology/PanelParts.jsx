// src/pages/infra/topology/PanelParts.jsx -- MAP_PANEL_V1 (25.12.2026): delovi panela uredjaja na mapi (polje, veza, meni sa redjim akcijama)
import React, { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDismiss } from '../../../components/ui';

export const Section = ({ title, action, children }) => (
  <section className="border-t border-gray-800 mt-3 pt-3">
    {(title || action) && <div className="flex items-center justify-between gap-2 mb-1.5"><h3 className="text-xs text-gray-500">{title}</h3>{action}</div>}
    {children}
  </section>
);

export const IconButton = ({ icon: I, label, className = '', ...rest }) => (
  <button type="button" className={`w-7 h-7 grid place-items-center rounded-lg flex-shrink-0 text-gray-500 hover:text-gray-200 hover:bg-gray-800 ${className}`} aria-label={label} title={label} {...rest}><I size={15} /></button>
);

// items: [ikonica, tekst, akcija, opasno?]; prazne stavke se preskacu. Meni se otvara u samom panelu, jer panel sam skroluje
export function usePanelMenu(items) {
  const { t } = useTranslation();
  const id = useId(), [open, setOpen] = useState(false), button = useRef(null), list = useRef(null);
  useDismiss(open, () => setOpen(false), button, list);
  useEffect(() => {                          // Esc zatvara samo meni, a tek sledeci i panel
    if (!open) return undefined;
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [open]);
  const rows = items.filter(Boolean);
  if (!rows.length) return [null, null];
  return [
    <span key="b" ref={button}><IconButton icon={MoreHorizontal} label={t('topology.more')} aria-expanded={open} aria-controls={id} className={open ? '!bg-gray-800 !text-gray-200' : ''} onClick={() => setOpen(o => !o)} /></span>,
    open && <ul key="l" id={id} ref={list} className="mt-3 rounded-lg border border-gray-700 bg-gray-900 p-1">
      {rows.map(([I, text, run, danger]) => (
        <li key={text} className={danger && rows.length > 1 ? 'border-t border-gray-800 mt-1 pt-1' : ''}>
          <button type="button" className={`flex items-center gap-2.5 w-full text-left px-2.5 py-1.5 rounded-md ${danger ? 'text-red-400 hover:bg-red-500/10' : 'text-gray-200 hover:bg-gray-800'}`} onClick={() => { setOpen(false); run(); }}>
            <I size={15} className={`flex-shrink-0 ${danger ? '' : 'text-gray-500'}`} />{text}</button>
        </li>))}
    </ul>];
}

// Jedna veza: na koga i na koji port, ispod kakva je, a olovka otvara izmenu
export function LinkRow({ icon: I, color, name, port, facts, flow, warning, onShow, onEdit }) {
  const { t } = useTranslation();
  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <I size={15} color={color} className="flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <button type="button" className="text-left text-brand-400 hover:text-brand-300 break-words" onClick={onShow}>{name}{port ? ` (${port})` : ''}</button>
        <div className="text-xs text-gray-500 break-words">{facts.filter(Boolean).join(' · ')}</div>
        {flow && <div className="text-xs text-gray-300 mt-0.5">{flow}</div>}
        {warning && <div className="text-xs text-orange-400 mt-0.5">{warning}</div>}
      </div>
      {onEdit && <IconButton icon={Pencil} label={t('topology.linkEdit')} onClick={onEdit} />}
    </li>
  );
}
