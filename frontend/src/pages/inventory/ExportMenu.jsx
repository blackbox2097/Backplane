// src/pages/inventory/ExportMenu.jsx -- INVENTORY_EXCEL_V2: izvoz u Excel (otvoreni tab ili ceo inventar) i licence sa kljucevima
// Meni i prozor su u portalu: zamucena traka stranice (page-bar) inace postaje okvir za fixed i gasi njihovo zamucenje.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Modal, Spinner, useDismiss } from '../../components/ui';

// blank: prazan inventar daje praznu tabelu za popunjavanje (samo gde postoji uvoz)
// onExport(scope, extra): 'tab' | 'all'; extra.licenses zamenjuje licence iz taba
export default function ExportMenu({ base, tabName, tabCount, fillable, blank, total, licenses, onExport, onError, wide }) {   // wide: dugme sa natpisom (telefon, prozor sa filterima)
  const { t } = useTranslation();
  const [open, setOpen] = useState(null);   // null | { top, left }
  const [keys, setKeys] = useState(false);
  const button = useRef(null), menu = useRef(null);
  useDismiss(!!open, () => setOpen(null), button, menu);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);
  const toggle = () => setOpen(o => {
    if (o) return null;
    const r = button.current.getBoundingClientRect();
    const edge = (button.current.closest('main')?.getBoundingClientRect().left || 0) + 8;   // ne preko bocne trake
    return { top: r.bottom + 4, left: Math.max(8, Math.min(Math.max(edge, r.right - 288), window.innerWidth - 296)) };   // 288 = w-72
  });
  const run = (scope) => { setOpen(null); onExport(scope).catch(() => onError(t('inventory.exp.failed'))); };
  const item = (label, hint, onClick, Icon) => (
    <button className="w-full flex items-start gap-2 px-3 py-2 text-sm text-left text-gray-300 hover:bg-gray-700/60 transition-colors" onClick={onClick}>
      {Icon && <Icon size={14} className="mt-0.5 text-yellow-400 flex-shrink-0" />}
      <span><span className="block">{label}</span><span className="block text-xs text-gray-500">{hint}</span></span>
    </button>
  );
  return (
    <>
      <button ref={button} className="btn-secondary" title={t('inventory.exp.title')} onClick={toggle}><Download size={15} /> {wide ? t('inventory.exp.title') : 'Excel'}</button>
      {open && createPortal(
        <div ref={menu} className="dropdown-down fixed z-[60] w-72" style={open}>
          <div className="rounded-lg overflow-hidden">
            {item(t('inventory.exp.tab', { tab: tabName }), t(tabCount || !fillable ? 'inventory.exp.tabHint' : 'inventory.exp.emptyHint', { n: tabCount }), () => run('tab'))}
            {item(t('inventory.exp.all'), t(total || !blank ? 'inventory.exp.allHint' : 'inventory.exp.emptyHint'), () => run('all'))}
            {licenses && item(t('inventory.exp.keys'), t('inventory.exp.keysHint'), () => { setOpen(null); setKeys(true); }, KeyRound)}
          </div>
        </div>, document.body)}
      {keys && createPortal( <KeysModal base={base} licenses={licenses || []} onExport={onExport} onClose={() => setKeys(false)} />, document.body)}
    </>
  );
}

function KeysModal({ base, licenses, onExport, onClose }) {
  const { t } = useTranslation();
  const [ok, setOk] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = ok && !!password && !busy;
  const save = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`${base}/licenses/keys`, { password, ids: licenses.map(l => l.id) });
      const by = new Map(data.map(k => [k.id, k.key ?? t('inventory.exp.unreadable')]));
      await onExport('tab', { licenses: licenses.map(l => ({ ...l, licenseKey: by.get(l.id) || '' })) });
      onClose();
    } catch (e) { setError(e.response?.data?.detail || t('inventory.exp.failed')); setBusy(false); }
  };
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={t('inventory.exp.keysTitle')} footer={<>
      <button className="btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
      <button className="btn-danger" onClick={save} disabled={!ready}>{busy ? <Spinner size={14} /> : t('inventory.exp.keysRun', { count: licenses.length })}</button>
    </>}>
      <div className="space-y-3">
        {error && <Alert type="error" message={error} />}
        <Alert type="warning" message={t('inventory.exp.keysWarn')} />
        <label className="flex items-start gap-2 text-sm text-gray-300">
          <input type="checkbox" className="mt-1 accent-brand-500" checked={ok} onChange={e => setOk(e.target.checked)} /> {t('inventory.exp.keysOk')}
        </label>
        <div>
          <label className="label">{t('inventory.exp.password')}</label>
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && ready && save()} />
        </div>
      </div>
    </Modal>
  );
}
