// src/components/TenantGate.jsx -- TENANT_GATE_V1 (22.12.2026)
// Strane vezane za tenanta (sve sa izborom tenanta na vrhu) nemaju sta da prikazu dok ne postoji nijedan tenant.
// Umesto njih: superadminu se odmah otvara forma za prvi tenant, a operateru poruka da mu nijedan nije dodeljen.
import React, { useEffect, useState } from 'react';
import { Plus, Shield } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { Empty, Modal, Spinner } from './ui';
import { TenantForm } from '../pages/admin/Tenants';
import { refreshTenants } from '../utils/tenants';

export default function TenantGate({ children }) {
  const has = useAuthStore(s => s.tenants.length > 0);
  return has ? children : <NoTenant />;
}

function NoTenant() {
  const { t } = useTranslation();
  const isSuperadmin = useAuthStore(s => s.user?.role === 'superadmin');
  const [checking, setChecking] = useState(true);   // spisak u pregledacu moze da bude star (tenant napravljen na drugom mestu)
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let off = false;
    refreshTenants().finally(() => { if (!off) { setChecking(false); setOpen(true); } });
    return () => { off = true; };
  }, []);
  if (checking) return <div className="flex justify-center py-12"><Spinner size={28} className="text-brand-500" /></div>;
  if (!isSuperadmin) return <Empty icon={Shield} title={t('admin.tenants.none')} subtitle={t('tenant.notAssigned')} />;
  return (
    <>
      <Empty icon={Shield} title={t('admin.tenants.none')} subtitle={t('tenant.needed')}
        action={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={14} /> {t('admin.tenants.create')}</button>} />
      <Modal open={open} onClose={() => setOpen(false)} title={t('admin.tenants.noneSub')}>
        <p className="text-sm text-gray-400 mb-4">{t('tenant.needed')}</p>
        <TenantForm onSave={refreshTenants} onClose={() => setOpen(false)} />
      </Modal>
    </>
  );
}
