// src/pages/inventory/PurchaseStep.jsx -- INVENTORY_WIZARD_V1 (17.12.2026): drugi korak unosa uredjaja, licence i rezervnog dela
// Izbor je obavezan i nista nije unapred izabrano: postojeca nabavka, nova (sa racunom) ili izricito "bez racuna".
import React, { useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ModalFooter, Alert, Spinner } from '../../components/ui';
import { fmtDay } from '../../utils/inventoryKinds';
import { PurchaseFields, newPurchase, storePurchase } from './Purchases';

export function Steps({ at }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 text-sm">
      {['data', 'purchase'].map((k, i) => (
        <React.Fragment key={k}>
          {i > 0 && <span className="h-px w-8 bg-gray-700" />}
          <span className={`inline-flex items-center gap-2 ${at === i + 1 ? 'text-gray-100' : 'text-gray-500'}`}>
            <span className={`h-5 w-5 rounded-full text-xs inline-flex items-center justify-center ${at === i + 1 ? 'bg-brand-600 text-white' : 'bg-gray-800'}`}>{i + 1}</span>
            {t(`inventory.step.${k}`)}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

// submit(purchaseId | null) upisuje stavku i baca gresku API-ja. memo = ref forme: izbor prezivi
// povratak na prvi korak, a za sledeci komad forma u njega upise prethodnu nabavku.
// onNext (opciono) = sacuvaj i ostani u formi za sledeci komad.
export default function PurchaseStep({ base, purchases, summary, prefill, memo, reload, submit, onBack, onDone, onNext }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState(memo.current.mode || '');
  const [id, setId] = useState(memo.current.id || '');
  const [query, setQuery] = useState('');
  const [first] = useState(id);                    // ranije izabrana nabavka stoji na vrhu spiska
  const [cur, setCur] = useState(memo.current.cur || null);            // nova nabavka koja je vec sacuvana, a nesto posle nje nije
  const [f, setF] = useState(() => memo.current.f || newPurchase(prefill));
  const [file, setFile] = useState(memo.current.file || null);
  memo.current = { mode, id, cur, f, file };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = (p) => [p.vendor, p.number, fmtDay(p.purchasedOn)].filter(Boolean).join(' · ');
  const rows = purchases.filter(p => words.every(w => text(p).toLowerCase().includes(w))).sort((a, b) => (b.id === first) - (a.id === first));
  const ready = mode === 'skip' || (mode === 'existing' && purchases.some(p => p.id === id)) || (mode === 'new' && !!f.vendor.trim());

  const save = async (next) => {
    setSaving(true); setError('');
    let pid = mode === 'existing' ? id : null;
    if (mode === 'new') {
      const r = await storePurchase(base, t, cur, f, file);
      if (r.purchase) setCur(r.purchase);
      if (r.error) { setError(r.error); setSaving(false); reload(); return; }
      pid = r.purchase.id;
    }
    try { await submit(pid); } catch (e) {
      setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false);
      if (mode === 'new') { await reload(); setId(pid); setMode('existing'); }   // racun je sacuvan; ponovni pokusaj ga ne pravi opet
      return;
    }
    if (next) onNext(pid); else onDone();
  };
  const option = (k) => (
    <label className={`flex items-start gap-3 rounded-lg border px-3 py-2 cursor-pointer ${mode === k ? 'border-brand-500 bg-brand-500/10' : 'border-gray-800 hover:bg-gray-800/50'}`}>
      <input type="radio" name="buy-mode" className="mt-1" checked={mode === k} disabled={k === 'existing' && !purchases.length} onChange={() => { setMode(k); setError(''); }} />
      <span className="text-sm"><span className="text-gray-200">{t(`inventory.step.${k}`)}</span><span className="block text-xs text-gray-500">{t(`inventory.step.${k}Hint`)}</span></span>
    </label>
  );
  return (
    <div className="space-y-4">
      <Steps at={2} />
      {error && <Alert type="error" message={error} />}
      {summary && <p className="text-sm text-gray-400">{summary}</p>}
      <div className="grid gap-2 sm:grid-cols-3">{['existing', 'new', 'skip'].map(k => <React.Fragment key={k}>{option(k)}</React.Fragment>)}</div>
      {mode === 'existing' && <>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 z-[1] pointer-events-none text-gray-500" />
          <input className="input pl-8 py-1.5 text-sm" placeholder={t('common.search')} value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div className="border border-gray-800 rounded-lg h-[30vh] overflow-y-auto divide-y divide-gray-800/60">
          {rows.length === 0 && <p className="text-sm text-gray-600 p-3">{t('inventory.buy.noMatch')}</p>}
          {rows.map(p => (
            <label key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-800/50">
              <input type="radio" name="buy-id" checked={id === p.id} onChange={() => setId(p.id)} />
              <span className="text-gray-200">{text(p)}</span>
              {p.fileName && <FileText size={13} className="text-gray-500" />}
              <span className="text-xs text-gray-500">{t('inventory.step.linked', { n: p.items })}</span>
            </label>
          ))}
        </div>
      </>}
      {mode === 'new' && <div className="space-y-3 max-w-xl">
        <PurchaseFields f={f} setF={setF} file={file} setFile={setFile} cur={cur} vendors={[...new Set(purchases.map(p => p.vendor))]} onError={setError} />
        {!file && !cur?.fileName && <p className="text-xs text-yellow-400">{t('inventory.step.noFile')}</p>}
      </div>}
      <ModalFooter>
        <button className="btn-secondary" onClick={onBack} disabled={saving}>{t('inventory.step.back')}</button>
        {onNext && <button className="btn-secondary" onClick={() => save(true)} disabled={saving || !ready}>{t('inventory.step.saveNext')}</button>}
        <button className="btn-primary" onClick={() => save(false)} disabled={saving || !ready}>{saving ? <Spinner size={14} /> : t('common.save')}</button>
      </ModalFooter>
    </div>
  );
}
