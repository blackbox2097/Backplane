// src/pages/infra/topology/PdfDialog.jsx -- MAP_PDF_V1 (29.12.2026): izbor papira i sta se vidi, pa preuzimanje mape kao PDF-a
import React, { useMemo, useState } from 'react';
import { FileDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../../services/api';
import { Alert, Modal, ModalFooter, SlideGroup, Spinner } from '../../../components/ui';
import { fmtDate, toYmd } from '../../../utils/dates';
import { bestPaper, legendOf, nameSize } from './exportScene';

export function PdfDialog({ tid, tenant, location, scene: make, onClose }) {
  const { t } = useTranslation();
  const [scene] = useState(make), best = useMemo(() => bestPaper(scene), [scene]);
  const [paper, setPaper] = useState(best), [models, setModels] = useState(true), [ips, setIps] = useState(false), [names, setNames] = useState(true), named = scene.tags.length > 0 || scene.nodes.some(n => n.note);       // IP adrese idu napolje samo kad se to izabere
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const small = paper !== 'fit' && nameSize(scene, paper) < 5.5;
  const pick = k => { setPaper(k); document.activeElement?.closest('[data-modal]')?.focus({ preventScroll: true }); };      // da Enter posle izbora papira preuzme PDF
  const run = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const now = new Date();
      const { data } = await api.post(`/tenants/${tid}/topology/pdf`, { ...scene, paper, title: t('topology.pdf.docTitle', { location }), subtitle: tenant, date: fmtDate(now), clientsHint: t('topology.pdf.clients'), legend: legendOf(scene, t),
        tags: names ? scene.tags : [], nodes: scene.nodes.map(n => ({ ...n, note: names ? n.note : null, model: models ? n.model : null, ip: ips ? n.ip : null })) }, { responseType: 'blob', timeout: 60000 });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data);
      a.download = `${[t('topology.pdf.file'), tenant, location].map(x => x.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '')).join('_')}_${toYmd(now)}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      onClose();
    } catch { setError(t('topology.pdf.error')); setBusy(false); }
  };
  const check = (on, set, text, hint) => <label className="flex items-start gap-2 text-gray-300 cursor-pointer"><input type="checkbox" className="mt-0.5" checked={on} onChange={e => set(e.target.checked)} /><span>{text}{hint && <span className="block text-xs text-gray-500 mt-0.5">{hint}</span>}</span></label>;
  return (
    <Modal open onClose={onClose} title={t('topology.pdf.title', { location })}>
      <div className="space-y-5 text-sm">
        {error && <Alert type="error" message={error} />}
        <p className="text-gray-400">{t('topology.pdf.text')}</p>
        <div>
          <span className="label">{t('topology.pdf.paper')}</span>
          <SlideGroup className="rounded-lg border border-gray-800 w-fit" value={paper} onChange={pick} label={t('topology.pdf.paper')} items={['a4', 'a3', 'fit'].map(k => [k, t(`topology.pdf.${k}`)])}
            item="px-3 py-1.5 whitespace-nowrap" on="text-gray-100" off="text-gray-500 hover:text-gray-300" marker="bg-gray-800" />
          <p className={`text-xs mt-2 ${small ? 'text-yellow-400' : 'text-gray-500'}`}>{t(small ? 'topology.pdf.small' : paper === 'fit' ? 'topology.pdf.fitHint' : 'topology.pdf.good')}</p>
        </div>
        <div className="space-y-3">
          <span className="label">{t('topology.pdf.show')}</span>
          {check(models, setModels, t('topology.pdf.models'))}
          {check(ips, setIps, t('topology.pdf.ips'))}
          {named && check(names, setNames, t('topology.pdf.linkNames'))}
        </div>
        <ModalFooter>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={run}>{busy ? <Spinner size={14} /> : <FileDown size={16} />} {t('topology.pdf.go')}</button>
        </ModalFooter>
      </div>
    </Modal>
  );
}
