// Isti oblik kao u Backplane-u (koriste ga services/api.js i stranice inventara): activeTenant = izabrana firma.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api, { persisted } from '../services/api';
import { setWhy, touch } from '../services/session';
import i18n from '../i18n';

const EMPTY = { user: null, accessToken: null, refreshToken: null, tenants: [], activeTenant: null, idleMinutes: 0 };      // idleMinutes 0 = "Ostani prijavljen"

const useAuthStore = create(persist((set, get) => ({
  ...EMPTY,
  multiFirm: true,      // deljena strana Inventar: firme su tenants, a ne spisak sa /inventory/firms (Backplane)

  // odgovor prijave: pristup, ili { mfa, challenge } kad treba i drugi korak (pages/Login.jsx)
  signIn: (data) => {
    touch();
    set({ idleMinutes: data.idleMinutes || 0, user: data.user, accessToken: data.accessToken, refreshToken: data.refreshToken, tenants: data.tenants, activeTenant: data.tenants[0] || null });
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

  // why: 'idle' | 'expired' -- poruka na strani za prijavu
  logout: async (why) => {
    const refreshToken = persisted()?.refreshToken || get().refreshToken;
    if (typeof why === 'string') setWhy(why);
    set(EMPTY);
    try { if (refreshToken) await api.post('/auth/logout', { refreshToken }); } catch {}
  },

  setActiveTenant: (f) => set({ activeTenant: f }),

  refreshAccessToken: async () => {
    const refreshToken = persisted()?.refreshToken;
    if (!refreshToken) throw new Error('nema refresh tokena');
    const { data } = await api.post('/auth/refresh', { refreshToken });
    set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    return data.accessToken;
  },

  hasPerm: (perm) => get().user?.role === 'admin' || !!get().activeTenant?.[perm],
}), {
  name: 'sm-auth',   // isti kljuc cita services/api.js
  partialize: ({ user, accessToken, refreshToken, tenants, activeTenant, idleMinutes }) => ({ user, accessToken, refreshToken, tenants, activeTenant, idleMinutes }),
}));

export default useAuthStore;
