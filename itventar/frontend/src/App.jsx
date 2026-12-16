import React, { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import useAuthStore from './store/authStore';
import ws from './services/ws';
import Layout from './components/Layout';
import Login from './pages/Login';
import Inventory from './pages/inventory/Inventory';   // zajednicko sa Server Managerom
import Firms from './pages/Firms';
import Users from './pages/Users';
import Log from './pages/Log';
import Backup from './pages/Backup';

function Page({ component: C, admin }) {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <Layout><C /></Layout>;
}

export default function App() {
  const { user, accessToken } = useAuthStore();
  useEffect(() => {
    if (accessToken && user) ws.connect(accessToken);
    return () => ws.disconnect();
  }, [accessToken]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/" element={<Page component={Inventory} />} />
      <Route path="/admin/firms" element={<Page component={Firms} admin />} />
      <Route path="/admin/users" element={<Page component={Users} admin />} />
      <Route path="/admin/log" element={<Page component={Log} admin />} />
      <Route path="/admin/backup" element={<Page component={Backup} admin />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
