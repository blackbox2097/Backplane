// src/pages/inventory/DeviceInput.jsx -- izbor uredjaja pretragom (rezervni delovi i licence)
import React from 'react';
import { useTranslation } from 'react-i18next';

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const label = (d) => [d.assetId, [d.manufacturer, d.model].filter(Boolean).join(' '), d.holder].filter(Boolean).join(' · ') || d.id;
const usable = (devices) => devices.filter(d => !['writeoff', 'retired', 'moved'].includes(d.status));
// upisan tekst -> uredjaj: cela stavka iz liste ili tacan ID
export const findDevice = (devices, text) => usable(devices).find(d => label(d) === text.trim() || (d.assetId && d.assetId.toLowerCase() === text.trim().toLowerCase()));

export default function DeviceInput({ title, devices, value, onChange }) {
  const { t } = useTranslation();
  return (
    <div>
      <label className="label">{title}</label>
      <input className="input" list="inv-dev" autoComplete="off" value={value} placeholder={t('inventory.part.devicePh')} onChange={e => onChange(e.target.value)} />
      <datalist id="inv-dev">{usable(devices).map(d => <option key={d.id} value={label(d)} />)}</datalist>
      {value.trim() && !findDevice(devices, value) && <p className="text-xs text-yellow-400 mt-1">{t('inventory.part.deviceUnknown')}</p>}
    </div>
  );
}
