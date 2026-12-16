// src/pages/inventory/CompanyModal.jsx -- INVENTORY_DOCS_V1: naziv, adresa, logo i jezik za dokumente
import React, { useState } from 'react';
import { Image, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { LANGUAGES } from '../../i18n';
import { Alert, Modal, Select, Spinner } from '../../components/ui';

export default function CompanyModal({ base, company, onSaved, onClose }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ name: company?.name || '', address: company?.address || '', language: company?.language || 'sr' });
  const [logo, setLogo] = useState(company?.logo ? `data:image/png;base64,${company.logo}` : null);
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const r = new FileReader();
    r.onload = () => { setLogo(r.result); setChanged(true); };
    r.readAsDataURL(file);
  };
  const save = async () => {
    setSaving(true); setError('');
    try {
      const { data } = await api.put(`${base}/company`, { ...f, logo: changed ? logo : null, keepLogo: !changed });
      onSaved(data); onClose();
    } catch (e) { setError(e.response?.data?.detail || t('inventory.saveError')); setSaving(false); }
  };
  return (
    <Modal open onClose={onClose} title={t('inventory.company.title')} footer={<>
      <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button className="btn-primary" onClick={save} disabled={saving || !f.name.trim()}>{saving ? <Spinner size={14} /> : t('common.save')}</button>
    </>}>
      <div className="space-y-3">
        {error && <Alert type="error" message={error} />}
        <div><label className="label">{t('inventory.company.name')}</label><input className="input" maxLength={200} value={f.name} onChange={e => set('name', e.target.value)} /></div>
        <div><label className="label">{t('inventory.company.address')}</label><textarea className="input h-20 resize-none" maxLength={300} value={f.address} onChange={e => set('address', e.target.value)} /></div>
        <div>
          <label className="label">{t('inventory.company.logo')}</label>
          <div className="flex items-center gap-3">
            {logo && <img src={logo} alt="" className="h-16 w-16 object-contain bg-white rounded p-1" />}
            <label className="btn-secondary cursor-pointer"><Image size={15} /> {t('inventory.company.pick')}
              <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} /></label>
            {logo && <button className="btn-ghost" title={t('inventory.company.removeLogo')} onClick={() => { setLogo(null); setChanged(true); }}><X size={15} /></button>}
          </div>
        </div>
        <div>
          <label className="label">{t('inventory.company.language')}</label>
          <Select className="input" value={f.language} onChange={e => set('language', e.target.value)}>{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</Select>
        </div>
        <p className="text-xs text-gray-500">{t('inventory.company.hint')}</p>
      </div>
    </Modal>
  );
}
