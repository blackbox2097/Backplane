// ITVENTAR_NEWS_V1 -- "Sta je novo": sam se otvara jednom posle nove verzije, a iz menija naloga uvek. Tekst je u src/news.js.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import api from '../services/api';
import useAuthStore from '../store/authStore';
import { newsFor } from '../news';
import { ExpandPanel, Modal } from './ui';

function Version({ entry, open, onToggle, canEdit, onOpenTab }) {
  const { t, i18n } = useTranslation();
  const [closing, setClosing] = useState(false);
  const toggle = () => { if (open) { setClosing(true); setTimeout(() => setClosing(false), 300); } onToggle(); };
  return (
    <section className="border border-gray-800 rounded-lg">
      <button type="button" aria-expanded={open} onClick={toggle} className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <span className="text-sm font-medium text-gray-100">{t('news.version', { v: entry.version })}</span>
        <ChevronDown size={16} className={clsx('ml-auto text-gray-500 transition-transform', open && 'rotate-180')} />
      </button>
      {(open || closing) && <ExpandPanel closing={!open} className="px-4 pb-4 space-y-4">
        {entry.items.map((it, i) => {
          const x = it[i18n.language] || it.sr;
          return (
            <div key={i}>
              <h3 className="text-sm font-medium text-gray-200">{x.title}</h3>
              <p className="text-sm text-gray-400 mt-1">{x.what}</p>
              {x.how && (it.forAll || canEdit) && <p className="text-sm text-gray-400 mt-1"><span className="text-gray-300">{t('news.how')}</span> {x.how}</p>}
              {(it.tab || it.to) && <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm text-brand-400 hover:text-brand-300" onClick={() => onOpenTab(it)}>{t('news.open')} <ArrowRight size={14} /></button>}
            </div>
          );
        })}
      </ExpandPanel>}
    </section>
  );
}

// all = otvoreno iz menija; inace samo verzije koje korisnik nije video
export default function News({ all, onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, tenants } = useAuthStore();
  const [list] = useState(() => newsFor({ seen: user.newsSeen, all }));
  const [open, setOpen] = useState(0);
  const canEdit = user.role === 'admin' || tenants.some(f => f.perm_inventory_manage);
  const close = () => {
    useAuthStore.setState(s => ({ user: s.user && { ...s.user, newsSeen: __APP_VERSION__ } }));
    api.put('/account/news').catch(() => {});      // ako ne uspe, prozor se samo pojavi i sledeci put
    onClose();
  };
  const openTab = (it) => { close(); if (it.to) navigate(it.to); else navigate('/', { state: { tab: it.tab } }); };
  return (
    <Modal open onClose={close} title={t('news.title')} footer={<button className="btn-primary" onClick={close}>{t('news.ok')}</button>}>
      <div className="space-y-3">
        {list.map((n, i) => <Version key={n.version} entry={n} open={open === i} onToggle={() => setOpen(open === i ? -1 : i)} canEdit={canEdit} onOpenTab={openTab} />)}
        <p className="text-xs text-gray-500">{t('news.again')}</p>
      </div>
    </Modal>
  );
}
