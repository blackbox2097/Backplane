// src/pages/inventory/DeviceForm.jsx -- INVENTORY_V1: dodavanje, izmena i kopiranje uredjaja
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { ModalFooter, Alert, Select, Spinner, DateInput } from '../../components/ui';
import PurchaseStep, { Steps } from './PurchaseStep';
import { DATES, KINDS, SPECS, SPEC_FIELDS, OFF, STATUSES, SUGGEST, fieldKey, unique } from '../../utils/inventoryKinds';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const EMPTY = { assetId: '', kind: 'LT', status: 'free', holder: '', holderKind: 'person', location: '', department: '', manufacturer: '',
  model: '', serialNumber: '', enteredOn: '', notes: '', writeoffNote: '', ...Object.fromEntries(SPEC_FIELDS.map(k => [k, ''])) };

const fromDevice = (d) => {
  const f = Object.fromEntries(Object.keys(EMPTY).map(k => [k, d[k] ?? EMPTY[k]]));
  return { ...f, ...Object.fromEntries(DATES.map(k => [k, String(f[k]).slice(0, 10)])) };
};

export default function DeviceForm({ base, kind, device, copy, live, refs, purchases, reload, onSave, onClose }) {
  const { t } = useTranslation();
  const isEdit = !!device && !copy;
  const [f, setF] = useState(() => {
    const d = device ? fromDevice(device) : { ...EMPTY, kind };
    // kopija: ista konfiguracija, nov ID, bez serijskog broja i korisnika
    return isEdit ? d : { ...d, ...unique(d.kind), holder: '', holderKind: 'person', status: 'free', writeoffNote: '', enteredOn: today() };
  });
  const [autoId, setAutoId] = useState(!isEdit);   // predlozen ID prati vrstu i datum dok ga korisnik ne promeni
  const [step, setStep] = useState(1);              // INVENTORY_WIZARD_V1: 1 = podaci, 2 = nabavka (samo nov uredjaj)
  const buy = useRef({});
  const [added, setAdded] = useState('');
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [orig, setOrig] = useState(device);          // INVENTORY_REV_V1: stanje od kog je izmena krenula
  const [conflict, setConflict] = useState(null);    // [{ field, old, now, both }]
  const latest = useRef(null);
  latest.current = { f, orig };
  const top = useRef(null);   // na nizem ekranu je poruka iznad vidljivog dela forme
  useEffect(() => { if (error || conflict) top.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [error, conflict]);
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!autoId || !f.enteredOn) return undefined;
    let off = false;
    api.get(`${base}/next-id`, { params: { kind: f.kind, day: f.enteredOn } })
      .then(r => { if (!off) set('assetId', r.data.assetId); }).catch(() => {});
    return () => { off = true; };
  }, [autoId, f.kind, f.enteredOn, base, round]);

  const setHolder = (v) => setF(p => {
    const hit = refs.find(r => ['person', 'place'].includes(r.kind) && r.name.toLowerCase() === v.trim().toLowerCase());
    return { ...p, holder: v, holderKind: hit?.kind || p.holderKind, status: v.trim() && p.status === 'free' ? 'assigned' : p.status };
  });
  const isOff = OFF.includes(f.status);      // INVENTORY_WRITEOFF_V1: otpis se menja u tabu Otpis, ne ovde
  const noHolder = f.status === 'free' || isOff;
  const setStatus = (v) => setF(p => ({ ...p, status: v, ...(v === 'free' ? { holder: '' } : {}) }));
  const known = (k) => refs.some(r => (k === 'holder' ? r.kind === f.holderKind : r.kind === k) && r.name.toLowerCase() === f[k].trim().toLowerCase());

  // Neko drugi je snimio isti uredjaj: ucitaj novo stanje, a zadrzi polja koja je menjao ovaj korisnik.
  const merge = async () => {
    let now;
    try { now = (await api.get(`${base}/devices/${device.id}`)).data; } catch { setError(t('inventory.conflict.gone')); return; }
    const { f, orig } = latest.current;   // posle await-a: korisnik je mozda kucao u medjuvremenu
    if (now.rev === orig.rev) return;      // vec ucitano
    const a = fromDevice(orig), b = fromDevice(now);
    const keys = Object.keys(EMPTY).filter(k => a[k] !== b[k]);
    const mine = Object.keys(EMPTY).filter(k => f[k] !== a[k]);
    // korisnik, vrsta korisnika i status idu zajedno
    const group = ['holder', 'holderKind', 'status'];
    const keep = mine.some(k => group.includes(k)) ? [...new Set([...mine, ...group])] : mine;
    setF({ ...b, ...Object.fromEntries(keep.map(k => [k, f[k]])) });
    setConflict(keys.map(k => ({ field: k, old: a[k], now: b[k], both: keep.includes(k) && f[k] !== b[k] })));
    setOrig(now);
  };
  // INVENTORY_LIVE_V1: upozorenje stize i bez snimanja, cim drugi korisnik sacuva isti uredjaj
  useEffect(() => { if (isEdit && live && live.rev > orig.rev && !saving) merge(); }, [live?.rev, saving]);   // eslint-disable-line react-hooks/exhaustive-deps
  const show = (k, v) => (v === '' ? '—' : ['status', 'kind', 'holderKind'].includes(k) ? t(`inventory.${k}.${v}`) : v);

  const save = async () => {
    setSaving(true); setError(''); setConflict(null);
    try {
      if (!isEdit) {   // sve provere pre drugog koraka, bez upisa
        await api.post(`${base}/devices`, f, { params: { check: true } });
        setAdded(''); setStep(2); setSaving(false);
        return;
      }
      await api.put(`${base}/devices/${device.id}`, { ...f, baseRev: orig.rev });
      onSave();
    } catch (e) {
      // 409 je i zauzet ID; istovremena izmena je samo ako se rev zaista promenio
      const now = isEdit && e.response?.status === 409 ? await api.get(`${base}/devices/${device.id}`).then(r => r.data, () => ({})) : null;
      if (now && now.rev !== orig.rev) await merge(); else setError(e.response?.data?.detail || t('inventory.saveError'));
      setSaving(false);
    }
  };

  // sledeci komad istog uredjaja: ostaje sve osim ID-a, serijskog broja i korisnika
  const next = (purchaseId) => {
    setAdded(f.assetId || f.model); buy.current = purchaseId ? { mode: 'existing', id: purchaseId } : {};
    setF(p => ({ ...p, ...unique(p.kind), holder: '', holderKind: 'person', status: 'free' }));
    setAutoId(true); setRound(n => n + 1); setStep(1); reload();
  };

  const input = (k, props = {}) => (
    <div>
      <label className="label">{t(fieldKey(f.kind, k))}</label>
      {DATES.includes(k) ? <DateInput value={f[k]} onChange={e => set(k, e.target.value)} />
        : <input className="input" value={f[k]} maxLength={200} onChange={e => set(k, e.target.value)} {...props} />}
    </div>
  );
  const pick = (k, kinds, props = {}) => (
    <div>
      {input(k, { list: `inv-${k}`, autoComplete: 'off', ...props })}
      <datalist id={`inv-${k}`}>{refs.filter(r => kinds.includes(r.kind)).map(r => <option key={r.id} value={r.name} />)}</datalist>
      {f[k].trim() && !known(k) && <p className="text-xs text-gray-500 mt-1">{t('inventory.willAdd')}</p>}
    </div>
  );

  const spec = (k) => (   // INVENTORY_KINDS_V1: polja koja ima izabrana vrsta
    <div key={k}>
      {input(k, SUGGEST.includes(k) ? { list: `inv-${k}`, autoComplete: 'off' } : {})}
      {SUGGEST.includes(k) && <datalist id={`inv-${k}`}>{t(`inventory.sug.${k}`).split('|').map(x => <option key={x} value={x} />)}</datalist>}
    </div>
  );

  if (step === 2) return (
    <PurchaseStep base={base} purchases={purchases} memo={buy} reload={reload} onBack={() => setStep(1)} onDone={onSave} onNext={next}
      summary={[t(`inventory.kind.${f.kind}`), f.assetId, [f.manufacturer, f.model].filter(Boolean).join(' '), f.serialNumber].filter(Boolean).join(' · ')}
      submit={purchaseId => api.post(`${base}/devices`, { ...f, purchaseId })} />
  );
  return (
    <div className="space-y-4">
      {!isEdit && <Steps at={1} />}
      {added && <Alert type="success" message={t('inventory.step.added', { name: added })} />}
      <div ref={top} className="space-y-4 empty:hidden">
      {error && <Alert type="error" message={error} />}
      {conflict && <Alert type="warning" message={<>
        {conflict.length > 0 && <><div>{t('inventory.conflict.changed')}</div>
          <ul className="list-disc ml-5 my-1">{conflict.map(c => (
            <li key={c.field}>{t(fieldKey(f.kind, c.field))}: {show(c.field, c.old)} → <b>{show(c.field, c.now)}</b>{c.both && ` (${t('inventory.conflict.both')})`}</li>
          ))}</ul></>}
        <div>{t('inventory.conflict.kept')}</div>
      </>} />}
      </div>
      <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('inventory.f.kind')}</label>
              <Select className="input" value={f.kind} onChange={e => set('kind', e.target.value)}>
                {KINDS.map(k => <option key={k} value={k}>{t(`inventory.kind.${k}`)}</option>)}
              </Select>
            </div>
            {input('enteredOn')}
          </div>
          {input('assetId', { onChange: e => { setAutoId(false); set('assetId', e.target.value); } })}
          {f.kind === 'BR' ? <div className="grid grid-cols-2 gap-3">
            {input('model', { type: 'tel', placeholder: '064 123 4567' })}
            <div>{input('manufacturer', { list: 'inv-operator', autoComplete: 'off' })}<datalist id="inv-operator">{t('inventory.sug.operator').split('|').map(x => <option key={x} value={x} />)}</datalist></div>
          </div> : <div className="grid grid-cols-2 gap-3">{input('manufacturer')}{input('model')}</div>}
          {input('serialNumber')}
          <div className="grid grid-cols-2 gap-3">{SPECS[f.kind].map(spec)}</div>
        </div>
        <div className="space-y-3">
          <div>
            <label className="label">{t('inventory.f.status')}</label>
            <Select className="input" value={f.status} disabled={isOff} onChange={e => setStatus(e.target.value)}>
              {(isOff ? [f.status] : STATUSES).map(s => <option key={s} value={s}>{t(`inventory.status.${s}`)}</option>)}
            </Select>
            {noHolder && <p className="text-xs text-gray-500 mt-1">{t(isOff ? 'inventory.off.formHint' : 'inventory.noHolderHint')}</p>}
          </div>
          {isOff && input('writeoffNote', { maxLength: 1000, placeholder: t('inventory.off.notePh') })}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">{pick('holder', ['person', 'place'], { onChange: e => setHolder(e.target.value), disabled: isOff })}</div>
            <div>
              <label className="label">{t('inventory.f.holderKind')}</label>
              <Select className="input" value={f.holderKind} disabled={noHolder} onChange={e => set('holderKind', e.target.value)}>
                <option value="person">{t('inventory.holderKind.person')}</option>
                <option value="place">{t('inventory.holderKind.place')}</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">{pick('location', ['location'])}{pick('department', ['department'])}</div>
          <div>
            <label className="label">{t('inventory.f.notes')}</label>
            <textarea className="input h-24 resize-none" value={f.notes} maxLength={4000} onChange={e => set('notes', e.target.value)} />
          </div>
        </div>
      </div>
      <ModalFooter>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={14} /> : t(isEdit ? 'common.save' : 'inventory.step.next')}</button>
      </ModalFooter>
    </div>
  );
}
