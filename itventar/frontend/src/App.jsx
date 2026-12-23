import React, { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import useAuthStore from './store/authStore';
import ws from './services/ws';
import api, { persisted } from './services/api';
import { isIdle, watchIdle } from './services/session';
import Layout from './components/Layout';
import Login from './pages/Login';
import ScanPhone from './components/Scan';   // SCAN_V1
import Inventory from './pages/inventory/Inventory';   // zajednicko sa Backplane-om
import Firms from './pages/Firms';
import Users from './pages/Users';
import Log from './pages/Log';
import Guide from './pages/Guide';

function Page({ component: C, admin }) {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <Layout><C /></Layout>;
}

export default function App() {
  // predugo zatvorena aplikacija: odjava pre prvog crtanja, da strana ne krene da trazi podatke
  useState(() => { const s = useAuthStore.getState(); if (s.user && isIdle(s.idleMinutes)) s.logout('idle'); });
  const { user, accessToken, idleMinutes, logout } = useAuthStore();
  useEffect(() => {
    if (accessToken && user) ws.connect(accessToken);
    return () => ws.disconnect();
  }, [accessToken]);   // eslint-disable-line react-hooks/exhaustive-deps

  // SESSION_LIMIT_V1: odjava posle neaktivnosti; druga kartica se odjavi zajedno sa ovom
  useEffect(() => {
    if (!user) return undefined;
    const stop = watchIdle(idleMinutes, { onIdle: () => logout('idle'), alive: () => api.get('/auth/alive').catch(() => {}) });
    const other = (e) => { if (e.key === 'sm-auth' && !persisted()?.refreshToken) window.location.href = '/login'; };
    window.addEventListener('storage', other);
    return () => { stop(); window.removeEventListener('storage', other); };
  }, [!!user, idleMinutes]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Routes>
      <Route path="/scan" element={<ScanPhone />} />
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/" element={<Page component={Inventory} />} />
      <Route path="/guide" element={<Page component={Guide} />} />
      <Route path="/admin/firms" element={<Page component={Firms} admin />} />
      <Route path="/admin/users" element={<Page component={Users} admin />} />
      <Route path="/admin/log" element={<Page component={Log} admin />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
