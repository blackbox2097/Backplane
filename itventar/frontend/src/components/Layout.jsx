import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BookOpen, Building2, ChevronDown, ClipboardList, FileText, KeyRound, Languages, LogOut, Menu, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import useAuthStore from '../store/authStore';
import { LANGUAGES } from '../i18n';
import { Select, SlideMarker, useCardStagger, useDismiss, SlideGroup } from './ui';
import PasswordModal from './PasswordModal';
import MfaModal from './Mfa';
import News from './News';
import Welcome from './Welcome';
import { newsFor } from '../news';

const ADMIN = [
  ['/admin/firms', Building2, 'nav.firms'],
  ['/admin/users', Users, 'nav.users'],
  ['/admin/log', FileText, 'nav.log'],
];

export default function Layout({ children }) {
  const { user, tenants, activeTenant, setActiveTenant, setLanguage, logout, reload } = useAuthStore();
  const { t, i18n } = useTranslation();
  const [side, setSide] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pw, setPw] = useState(false);
  const [mfa, setMfa] = useState(false);
  const [news, setNews] = useState(false);
  // newsSeen ne postoji u prijavi zapamcenoj pre 0.17.0: ceka se odgovor sa /auth/me
  const fresh = user && user.newsSeen !== undefined && newsFor({ seen: user.newsSeen }).length > 0;
  const menuRef = useRef(null);
  const mainRef = useRef(null);
  useDismiss(menu, () => setMenu(false), menuRef);
  useCardStagger(mainRef, activeTenant?.id || null);
  useEffect(() => { reload().catch(() => {}); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const admin = user?.role === 'admin';
  const onInventory = useLocation().pathname === '/';

  const item = ([to, Icon, label]) => (
    <NavLink key={to} to={to} end onClick={() => setSide(false)}
      className={({ isActive }) => clsx('flex items-center gap-3 px-3 py-2 tab:py-3 rounded-lg text-sm transition-colors',
        isActive ? 'text-brand-300' : 'text-gray-400 hover:text-gray-100 hover:bg-gray-800/60')}>
      <Icon size={16} /> {t(label)}
    </NavLink>
  );

  // izbor firme postoji samo kad ih ima vise; na uspravnom tabletu je u redu sa menijem (TABLET_V1)
  const firmPick = onInventory && tenants.length > 1 && <>
    <span className="text-xs text-gray-600">{t('firms.label')}</span>
    <Select className="input py-1.5 text-sm w-64" value={activeTenant?.id || ''} onChange={e => setActiveTenant(tenants.find(f => f.id === e.target.value))}>
      {tenants.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
    </Select>
  </>;

  return (
    <div className="flex h-screen supports-[height:100dvh]:h-dvh overflow-hidden">
      {side && <div className="fixed inset-0 z-20 bg-black/60 lg:hidden" onClick={() => setSide(false)} />}
      <aside className={clsx('fixed lg:static inset-y-0 left-0 z-30 w-56 flex-shrink-0 flex flex-col bg-gray-950 border-r border-gray-800 transition-transform duration-200',
        side ? 'translate-x-0' : '-translate-x-full lg:translate-x-0')}>
        <div className="flex items-center gap-3 px-4 py-4 border-b border-gray-800">
          <img src="/favicon.svg" alt="" className="w-7 h-7" />
          <div className="leading-tight">
            <span className="block font-semibold text-gray-100 text-sm">ITventar</span>
            <button type="button" title={t('news.title')} className="block text-[10px] text-gray-600 hover:text-gray-300" onClick={() => { setNews(true); setSide(false); }}>v{__APP_VERSION__}</button>
          </div>
          <button className="ml-auto lg:hidden text-gray-500" onClick={() => setSide(false)}><X size={18} /></button>
        </div>
        <nav className="relative isolate flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          <SlideMarker id="nav" className="bg-brand-600/20 rounded-lg !mt-0" />
          {item(['/', ClipboardList, 'nav.inventory'])}
          {admin && <>
            <p className="pt-4 pb-1 px-1 text-xs font-medium text-gray-600 uppercase tracking-wider">{t('nav.admin')}</p>
            {ADMIN.map(item)}
          </>}
        </nav>
        <div className="px-3 pb-3">
          <NavLink to="/guide" onClick={() => setSide(false)} className={({ isActive }) => clsx('flex items-center gap-3 px-3 py-2 tab:py-3 rounded-lg text-sm transition-colors',
            isActive ? 'text-brand-300 bg-brand-600/20' : 'text-gray-400 hover:text-gray-100 hover:bg-gray-800/60')}><BookOpen size={16} /> {t('guide.title')}</NavLink>
        </div>
        <div className="p-3 border-t border-gray-800 relative" ref={menuRef}>
          <button onClick={() => setMenu(o => !o)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-800 transition-colors">
            <span className="w-7 h-7 rounded-full bg-brand-600/30 flex items-center justify-center text-xs font-medium text-brand-400">{user?.username?.[0]?.toUpperCase()}</span>
            <span className="flex-1 min-w-0 text-left">
              <span className="block text-xs font-medium text-gray-200 truncate">{user?.fullName || user?.username}</span>
              <span className="block text-xs text-gray-600">{t(`role.${user?.role}`)}</span>
            </span>
            <ChevronDown size={14} className="text-gray-600" />
          </button>
          {menu && (
            <div className="dropdown-up absolute bottom-full left-3 right-3 mb-1 z-10"><div className="rounded-lg overflow-hidden">
              <button className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-300 hover:bg-gray-700/60" onClick={() => { setPw(true); setMenu(false); }}>
                <KeyRound size={14} className="text-gray-500" /> {t('password.title')}
              </button>
              <button className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-300 hover:bg-gray-700/60" onClick={() => { setMfa(true); setMenu(false); }}>
                <ShieldCheck size={14} className="text-gray-500" /> {t('mfa.title')}
              </button>
              <button className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-300 hover:bg-gray-700/60" onClick={() => { setNews(true); setMenu(false); setSide(false); }}>
                <Sparkles size={14} className="text-gray-500" /> {t('news.title')}
              </button>
              <div className="flex items-center gap-2 px-3 py-2 border-t border-gray-700">
                <Languages size={14} className="text-gray-500" /><span className="text-xs text-gray-500 flex-1">{t('nav.language')}</span>
                <SlideGroup className="gap-2" value={i18n.language} onChange={setLanguage}
                  items={LANGUAGES.map(l => [l.code, l.code])} titles={Object.fromEntries(LANGUAGES.map(l => [l.code, l.label]))}
                  item="px-2 py-0.5 rounded text-xs font-medium uppercase" on="text-white" off="text-gray-400 hover:bg-gray-700" marker="rounded bg-brand-600" />
              </div>
              <button className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-red-400 hover:bg-gray-700 border-t border-gray-700" onClick={logout}>
                <LogOut size={14} /> {t('nav.logout')}
              </button>
            </div></div>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-800 lg:hidden">
          <button onClick={() => setSide(true)} className="text-gray-400 tab:p-3 tab:-m-2"><Menu size={20} /></button>
          <span className="font-medium text-sm">ITventar</span>
          {firmPick && <div className="hidden tab:flex items-center gap-2 ml-auto">{firmPick}</div>}
        </div>
        {firmPick && <div className="flex items-center gap-2 px-4 lg:px-6 py-2.5 border-b border-gray-800 tab:max-lg:hidden">{firmPick}</div>}
        <main ref={mainRef} className="flex-1 overflow-y-auto overflow-x-hidden p-4 lg:p-6 min-w-0">
          {onInventory && !tenants.length ? <p className="text-sm text-gray-500">{t(admin ? 'firms.noneAdmin' : 'firms.noneUser')}</p> : children}
        </main>
      </div>
      {pw && <PasswordModal onClose={() => setPw(false)} />}
      {mfa && <MfaModal onClose={() => setMfa(false)} />}
      {user?.welcome ? <Welcome /> : (news || fresh) && <News all={news} onClose={() => setNews(false)} />}
    </div>
  );
}
