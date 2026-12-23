// ITVENTAR_GUIDE_V1 -- prva prijava: predlaze uputstvo i pokazuje gde je. Otvara se dok ga korisnik ne zatvori (users.welcome).
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import useAuthStore from '../store/authStore';
import { Modal, usePhone } from './ui';

export default function Welcome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const phone = usePhone();
  const { user } = useAuthStore();
  const close = () => { useAuthStore.setState(s => ({ user: s.user && { ...s.user, welcome: false } })); api.put('/account/welcome').catch(() => {}); };
  return (
    <Modal open onClose={close} title={t('welcome.title')} footer={<>
      <button className="btn-secondary" onClick={close}>{t('welcome.later')}</button>
      <button className="btn-primary" onClick={() => { close(); navigate('/guide'); }}><BookOpen size={15} /> {t('welcome.open')}</button></>}>
      <div className="space-y-4 text-sm text-gray-300">
        <p>{t('welcome.text')}</p>
        <p>{t(phone ? 'welcome.wherePhone' : 'welcome.where')}</p>
        {/* izgled dna menija, da se vidi gde je stavka */}
        <div aria-hidden="true" className="w-56 mx-auto rounded-lg border border-gray-800 bg-gray-950 p-3 space-y-2">
          <div className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-brand-300 ring-2 ring-brand-500 bg-brand-600/20"><BookOpen size={16} /> {t('guide.title')}</div>
          <div className="flex items-center gap-2 px-2 pt-2 border-t border-gray-800 text-xs text-gray-500"><span className="w-7 h-7 rounded-full bg-brand-600/30 flex items-center justify-center text-brand-400">{user.username[0].toUpperCase()}</span><span className="flex-1 truncate">{user.fullName || user.username}</span><ChevronDown size={14} /></div>
        </div>
      </div>
    </Modal>
  );
}
