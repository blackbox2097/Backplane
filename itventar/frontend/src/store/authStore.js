// Isti oblik kao u Server Manageru (koriste ga services/api.js i stranice inventara): activeTenant = izabrana firma.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '../services/api';
import i18n from '../i18n';

const EMPTY = { user: null, accessToken: null, refreshToken: null, tenants: [], activeTenant: null };

const useAuthStore = create(persist((set, get) => ({
  ...EMPTY,
  multiFirm: true,      // deljena strana Inventar: firme su tenants, a ne spisak sa /inventory/firms (Server Manager)

  // odgovor prijave: pristup, ili { mfa, challenge } kad treba i drugi korak (pages/Login.jsx)
  signIn: (data) => {
    set({ user: data.user, accessToken: data.accessToken, refreshToken: data.refreshToken, tenants: data.tenants, activeTenant: data.tenants[0] || null });
    i18n.changeLanguage(data.user.language);
  },

  // firme, dozvole, uloga i jezik iz baze (administrator je mogao da ih promeni)
  reload: async () => {
    const { data } = await api.get('/auth/me');
    const cur = get().activeTenant?.id;
    set({ user: data.user, tenants: data.tenants, activeTenant: data.tenants.find(f => f.id === cur) || data.tenants[0] || null });
    if (data.user.language !== i18n.language) i18n.changeLanguage(data.user.language);
  },

  setLanguage: async (language) => {
    i18n.changeLanguage(language);
    set({ user: { ...get().user, language } });
    try { await api.put('/auth/language', { language }); } catch {}
  },

  logout: async () => {
    const { refreshToken } = get();
    set(EMPTY);
    try { await api.post('/auth/logout', { refreshToken }); } catch {}
  },

  setActiveTenant: (f) => set({ activeTenant: f }),

  refreshAccessToken: async () => {
    const { refreshToken } = get();
    if (!refreshToken) throw new Error('nema refresh tokena');
    const { data } = await api.post('/auth/refresh', { refreshToken });
    set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    return data.accessToken;
  },

  hasPerm: (perm) => get().user?.role === 'admin' || !!get().activeTenant?.[perm],
}), {
  name: 'sm-auth',   // isti kljuc cita services/api.js
  partialize: ({ user, accessToken, refreshToken, tenants, activeTenant }) => ({ user, accessToken, refreshToken, tenants, activeTenant }),
}));

export default useAuthStore;
