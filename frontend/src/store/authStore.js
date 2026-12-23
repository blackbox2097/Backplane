import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api, { persisted } from '../services/api';
import { setWhy, touch } from '../services/session';
import i18n from '../i18n';   // I18N_V1

const useAuthStore = create(
  persist(
    (set, get) => ({
      user:         null,
      accessToken:  null,
      refreshToken: null,
      tenants:      [],
      activeTenant: null,
      idleMinutes:  0,      // SESSION_LIMIT_V1: odjava posle toliko minuta neaktivnosti; 0 = "Ostani prijavljen"

      login: async (username, password, remember = false) => {
        const { data } = await api.post('/auth/login', { username, password, remember });
        touch();
        set({
          idleMinutes:  data.idleMinutes || 0,
          user:         data.user,
          accessToken:  data.accessToken,
          refreshToken: data.refreshToken,
          tenants:      data.tenants || [],
          activeTenant: data.tenants?.[0] || null,
        });
        // I18N_V1: jezik korisnika iz baze
        if (data.user?.language) i18n.changeLanguage(data.user.language);
        return data;
      },

      // I18N_V1: promena jezika -- odmah u interfejsu, pa u bazi (vazi i na drugim racunarima)
      setLanguage: async (language) => {
        i18n.changeLanguage(language);
        const { user } = get();
        if (!user) return;
        set({ user: { ...user, language } });
        try { await api.put('/auth/language', { language }); } catch {}
      },

      // why: 'idle' | 'expired' -- poruka na strani za prijavu
      logout: async (why) => {
        const refreshToken = persisted()?.refreshToken || get().refreshToken;
        if (typeof why === 'string') setWhy(why);
        set({ user: null, accessToken: null, refreshToken: null, tenants: [], activeTenant: null });
        try { if (refreshToken) await api.post('/auth/logout', { refreshToken }); } catch {}
      },

      setActiveTenant: (tenant) => set({ activeTenant: tenant }),

      refreshAccessToken: async () => {
        const refreshToken = persisted()?.refreshToken;
        if (!refreshToken) throw new Error('Nema refresh tokena');
        const { data } = await api.post('/auth/refresh', { refreshToken });
        set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
        return data.accessToken;
      },

      // Proveri da li korisnik ima određenu dozvolu za aktivni tenant
      hasPerm: (perm) => {
        const { user, activeTenant } = get();
        if (!user) return false;
        if (user.role === 'superadmin') return true;
        if (!activeTenant) return false;
        return !!activeTenant[perm];
      },
    }),
    {
      name:    'sm-auth',
      partialize: (s) => ({
        user: s.user, accessToken: s.accessToken,
        refreshToken: s.refreshToken, tenants: s.tenants, activeTenant: s.activeTenant, idleMinutes: s.idleMinutes,
      }),
    }
  )
);

export default useAuthStore;
