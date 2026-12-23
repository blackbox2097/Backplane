// SCAN_V1 -- slikanje dokumenta u PDF (zajednicko sa ITventarom): ScanPages = slikanje i strane, ScanModal = isto u prozoru,
// PhoneModal = QR kod na racunaru, ScanPhone = strana /scan koju telefon otvori bez prijave.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, CheckCircle2, ImagePlus, Pencil, RotateCw, Smartphone, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import qrcode from '../vendor/qrcode.mjs';
import api from '../services/api';
import { FULL, findPaper, flatten, loadPhoto, rotate, toPdf } from '../utils/scan';
import { Alert, Modal, ModalFooter, Spinner } from './ui';

const MAX_PAGES = 15;
const tick = () => new Promise(r => setTimeout(r, 30));      // da se spinner iscrta pre obrade
const shot = (c) => c.toDataURL('image/jpeg', 0.7);
export const scanName = (t) => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${t('inventory.scan.fileName')}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.pdf`; };

function Corners({ src, corners, setCorners }) {
  const { t } = useTranslation();
  const box = useRef(null);
  const url = useMemo(() => shot(src), [src]);
  const move = (i) => (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = box.current.getBoundingClientRect(), c = (v) => Math.min(1, Math.max(0, v));
    setCorners(corners.map((p, k) => (k === i ? { x: c((e.clientX - r.left) / r.width), y: c((e.clientY - r.top) / r.height) } : p)));
  };
  const pts = corners.map(p => `${p.x * 100},${p.y * 100}`).join(' ');
  return (
    <div className="flex justify-center select-none px-3">
      <div ref={box} className="relative max-w-full">
        <img src={url} alt="" draggable={false} className="block max-w-full max-h-[55vh] rounded" />
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={`M0 0H100V100H0Z M${pts.split(' ').join(' L')}Z`} fillRule="evenodd" fill="rgba(0,0,0,.55)" />
          <polygon points={pts} fill="none" stroke="#818cf8" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {corners.map((p, i) => (
          <button key={i} type="button" aria-label={t('inventory.scan.corner', { n: i + 1 })} className="absolute w-11 h-11 -ml-[22px] -mt-[22px] flex items-center justify-center touch-none cursor-move"
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move(i)}>
            <span className="w-5 h-5 rounded-full bg-brand-500/60 border-2 border-white" />
          </button>
        ))}
      </div>
    </div>
  );
}

// initial: vec izabrane slike; onDone(File) sme da vrati Promise
export function ScanPages({ initial = [], onDone, doneLabel, max }) {
  const { t } = useTranslation();
  const [pages, setPages] = useState([]);        // { id, src, corners, color, out, url }
  const [edit, setEdit] = useState(null);        // strana u obradi: { id?, src, corners, color }
  const [queue, setQueue] = useState(initial);   // slike koje cekaju obradu, jedna po jedna
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cam = useRef(null), gal = useRef(null);
  const next = useRef(1);

  useEffect(() => {
    if (edit || busy || !queue.length) return;
    (async () => {
      setBusy(true); await tick();
      try { const src = await loadPhoto(queue[0]); setEdit({ src, corners: findPaper(src), color: false }); } catch { setError(t('inventory.scan.badImage', { name: queue[0].name })); }
      setQueue(q => q.slice(1)); setBusy(false);
    })();
  }, [edit, busy, queue]);   // eslint-disable-line react-hooks/exhaustive-deps

  const add = (e) => {
    const list = [...(e.target.files || [])]; e.target.value = '';
    setError(pages.length + list.length > MAX_PAGES ? t('inventory.scan.tooMany', { n: MAX_PAGES }) : '');
    setQueue(q => [...q, ...list.slice(0, Math.max(0, MAX_PAGES - pages.length - q.length))]);
  };
  const apply = async () => {
    setBusy(true); await tick();
    const out = flatten(edit.src, edit.corners, edit.color), page = { ...edit, id: edit.id || next.current++, out, url: shot(out) };
    setPages(ps => (edit.id ? ps.map(p => (p.id === edit.id ? page : p)) : [...ps, page]));
    setEdit(null); setBusy(false);
  };
  const turn = () => setEdit(p => ({ ...p, src: rotate(p.src), corners: [3, 0, 1, 2].map(i => ({ x: 1 - p.corners[i].y, y: p.corners[i].x })) }));
  const finish = async () => {
    setBusy(true); setError(''); await tick();
    try {
      const f = await toPdf(pages.map(p => p.out), scanName(t), max);
      if (max && f.size > max) setError(t('inventory.scan.tooBig')); else await onDone(f);
    } catch (e) { setError(e.response?.data?.detail || t('inventory.scan.failed')); }
    setBusy(false);
  };
  const inputs = <>
    <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={add} />
    <input ref={gal} type="file" accept="image/*" multiple className="hidden" onChange={add} />
  </>;

  if (edit) return (
    <div className="space-y-4">
      <p className="text-sm text-gray-400">{t('inventory.scan.cornersHint')}</p>
      <Corners src={edit.src} corners={edit.corners} setCorners={corners => setEdit(p => ({ ...p, corners }))} />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn-secondary" onClick={turn} disabled={busy}><RotateCw size={15} /> {t('inventory.scan.rotate')}</button>
        <button type="button" className="btn-secondary" onClick={() => setEdit(p => ({ ...p, corners: FULL }))} disabled={busy}>{t('inventory.scan.whole')}</button>
        <label className="flex items-center gap-2 text-sm text-gray-300 px-2 cursor-pointer"><input type="checkbox" checked={edit.color} onChange={e => { const color = e.target.checked; setEdit(p => ({ ...p, color })); }} /> {t('inventory.scan.color')}</label>
      </div>
      <ModalFooter>
        <button type="button" className="btn-secondary" onClick={() => setEdit(null)} disabled={busy}>{t('inventory.scan.discard')}</button>
        <button type="button" className="btn-primary" onClick={apply} disabled={busy}>{busy ? <Spinner size={14} /> : t('inventory.scan.next')}</button>
      </ModalFooter>
    </div>
  );
  return (
    <div className="space-y-4">
      {inputs}
      {error && <Alert type="error" message={error} />}
      {!pages.length ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-400">{t('inventory.scan.hint')}</p>
          <button type="button" className="btn-primary w-full justify-center py-4 text-base" onClick={() => cam.current.click()} disabled={busy}>{busy ? <Spinner size={18} /> : <><Camera size={20} /> {t('inventory.scan.take')}</>}</button>
          <button type="button" className="btn-secondary w-full justify-center py-3" onClick={() => gal.current.click()} disabled={busy}><ImagePlus size={16} /> {t('inventory.scan.gallery')}</button>
        </div>
      ) : <>
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">{pages.map((p, i) => (
          <li key={p.id} className="border border-gray-800 rounded-lg overflow-hidden">
            <img src={p.url} alt={t('inventory.scan.page', { n: i + 1 })} className="w-full h-44 object-contain bg-gray-800" />
            <div className="flex items-center gap-1 px-2 py-1 text-xs text-gray-400"><span className="flex-1">{t('inventory.scan.page', { n: i + 1 })}</span>
              <button type="button" className="btn-ghost p-2" title={t('common.edit')} onClick={() => setEdit(p)} disabled={busy}><Pencil size={15} /></button>
              <button type="button" className="btn-ghost p-2" title={t('common.delete')} onClick={() => setPages(ps => ps.filter(x => x.id !== p.id))} disabled={busy}><Trash2 size={15} /></button></div>
          </li>))}</ul>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => cam.current.click()} disabled={busy}><Camera size={15} /> {t('inventory.scan.addPage')}</button>
          <button type="button" className="btn-secondary" onClick={() => gal.current.click()} disabled={busy}><ImagePlus size={15} /> {t('inventory.scan.gallery')}</button>
        </div>
        <ModalFooter><button type="button" className="btn-primary" onClick={finish} disabled={busy}>{busy ? <Spinner size={14} /> : doneLabel}</button></ModalFooter>
      </>}
    </div>
  );
}

const over = (x) => createPortal(<div onClick={e => e.stopPropagation()}>{x}</div>, document.body);    // iznad prozora sa formom

export function ScanModal({ files, max, onFile, onClose }) {
  const { t } = useTranslation();
  return over(<Modal open onClose={onClose} title={t('inventory.scan.title')}>
    <ScanPages initial={files} max={max} doneLabel={t('inventory.scan.use')} onDone={f => { onFile(f); onClose(); }} />
  </Modal>);
}

export function PhoneModal({ onFile, onClose }) {
  const { t, i18n } = useTranslation();
  const [scan, setScan] = useState(null);        // { id, token }
  const [state, setState] = useState('waiting');  // waiting | opened | expired
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    let off = false, id = null, timer = null;
    const poll = async () => {
      try {
        const { data } = await api.get(`/scan/${id}`);
        if (off) return;
        if (data.state === 'done') {
          const r = await api.get(`/scan/${id}/file`, { responseType: 'blob', timeout: 120000 });
          if (off) return;
          onFile(new File([r.data], scanName(t), { type: 'application/pdf' })); onClose();       // ciscenje ispod brise fajl sa servera
          return;
        }
        setState(data.state);
      } catch (e) { if (off) return; if (e.response?.status === 404) { setState('expired'); return; } }    // prekid veze: proba dalje
      timer = setTimeout(poll, 1500);
    };
    setScan(null); setError(''); setState('waiting');
    api.post('/scan').then(r => {
      id = r.data.id;
      if (off) { api.delete(`/scan/${id}`).catch(() => {}); return; }
      setScan(r.data); timer = setTimeout(poll, 1500);
    }, e => !off && setError(e.response?.data?.detail || t('inventory.scan.failed')));
    return () => { off = true; clearTimeout(timer); if (id) api.delete(`/scan/${id}`).catch(() => {}); };
  }, [round]);   // eslint-disable-line react-hooks/exhaustive-deps
  const path = useMemo(() => {
    if (!scan) return null;
    const q = qrcode(0, 'M'); q.addData(`${window.location.origin}/scan#${scan.token}.${i18n.language}`); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { d, size: n + 8 };
  }, [scan]);   // eslint-disable-line react-hooks/exhaustive-deps
  return over(<Modal open onClose={onClose} title={t('inventory.scan.phone')}>
    <div className="space-y-4 text-center">
      {error ? <Alert type="error" message={error} /> : state === 'expired' ? (
        <div className="py-8 space-y-3"><p className="text-sm text-gray-300">{t('inventory.scan.expired')}</p>
          <button type="button" className="btn-primary" onClick={() => setRound(r => r + 1)}>{t('inventory.scan.newCode')}</button></div>
      ) : state === 'opened' ? (
        <div className="py-8 space-y-3 text-gray-200"><Smartphone size={40} className="mx-auto text-brand-400" /><p className="text-sm">{t('inventory.scan.connected')}</p><Spinner size={18} className="mx-auto text-brand-500" /></div>
      ) : <>
        <p className="text-sm text-gray-300">{t('inventory.scan.qrHint')}</p>
        <div className="mx-auto w-56 h-56 bg-white rounded-lg flex items-center justify-center">
          {path ? <svg data-qr viewBox={`0 0 ${path.size} ${path.size}`} className="w-full h-full" shapeRendering="crispEdges"><path d={path.d} fill="#000" /></svg> : <Spinner size={22} className="text-gray-500" />}
        </div>
        <p className="text-xs text-gray-500">{t('inventory.scan.qrNote', { host: window.location.host })}</p>
      </>}
    </div>
  </Modal>);
}

// Strana /scan#<token>.<jezik>: telefon, bez prijave
export default function ScanPhone() {
  const { t, i18n } = useTranslation();
  const [token, lang] = useMemo(() => window.location.hash.slice(1).split('.'), []);
  const [step, setStep] = useState('check');     // check | ready | sent | gone
  const [msg, setMsg] = useState('');
  const headers = { 'X-Scan-Token': token || '' };
  const gone = (e) => { setMsg(e.response?.status === 410 ? e.response.data?.detail : t('inventory.scan.noConnection')); setStep('gone'); };
  useEffect(() => {
    (async () => {
      if (lang && lang !== i18n.language) await i18n.changeLanguage(lang);
      await api.get('/scan/phone', { headers }).then(() => setStep('ready'), gone);
    })();
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Kad je poslato, strana se sama zatvara. Pregledac to dozvoljava samo kartici otvorenoj bas za ovaj link (bez istorije), zato ovde nema
  // nikakve navigacije. Ako odbije, ostaje poruka da moze da se zatvori rucno.
  const [stays, setStays] = useState(false);
  useEffect(() => {
    if (step !== 'sent') return undefined;
    let later = null;
    const timer = setTimeout(() => { window.close(); later = setTimeout(() => setStays(true), 700); }, 1800);
    return () => { clearTimeout(timer); clearTimeout(later); };
  }, [step]);
  const send = (f) => api.post('/scan/phone', f, { headers: { ...headers, 'Content-Type': 'application/pdf' }, timeout: 180000 })
    .then(() => setStep('sent'), e => { if (e.response?.status === 410) gone(e); else throw e; });
  return (
    <div className="min-h-screen bg-gray-950 p-4">
      <div className="max-w-lg mx-auto space-y-4">
        <h1 className="text-lg font-semibold text-gray-100 pt-2">{t('inventory.scan.title')}</h1>
        {step === 'check' ? <Spinner size={24} className="text-brand-500" />
          : step === 'gone' ? <Alert type="error" message={msg} />
          : step === 'sent' ? <div className="card text-center space-y-3 py-10"><CheckCircle2 size={48} className="mx-auto text-green-400" /><p className="text-gray-100">{t('inventory.scan.sent')}</p><p className="text-sm text-gray-400">{t('inventory.scan.sentHint')}</p>{stays && <p className="text-sm text-gray-400">{t('inventory.scan.closeSelf')}</p>}</div>
          : <div className="card"><ScanPages max={5 * 1024 * 1024} doneLabel={t('inventory.scan.send')} onDone={send} /></div>}
      </div>
    </div>
  );
}
