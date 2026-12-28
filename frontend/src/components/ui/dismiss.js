// src/components/ui/dismiss.js -- zaseban fajl, jer ga koriste i index.jsx i DateTime.jsx
import { useEffect, useRef } from 'react';

// ── useDismiss: zatvaranje menija klikom van njega ili tasterom Esc ───────────  MENU_DISMISS_V1, KEYS_V1
// refs: elementi koji se računaju kao „unutra“ (dugme + meni, ili zajednički omotač); bez njih zatvara samo Esc.
// Svaki meni ide kroz ovo. Slusa se na window-u pre svih ostalih (capture), jer mapa i slicne komponente klik zadrze za sebe.
// Otvoreni meniji su na steku: Esc zatvara samo poslednji, a dijalog ispod njega ostaje.
const menus = [];
const dialogs = () => document.querySelectorAll('[data-modal]').length;
const covered = m => dialogs() > m.under;           // iznad menija je u medjuvremenu otvoren dijalog: tasteri i klikovi su njegovi
function menuDown(e) {
  for (const m of [...menus].reverse()) {
    if (covered(m) || !m.refs.length || m.refs.some(r => r.current?.contains(e.target))) return;      // klik u meniju ne zatvara ni onaj iz kog je otvoren
    m.close();
  }
}
function menuKey(e) {
  const top = menus[menus.length - 1];
  if (e.key !== 'Escape' || !top || covered(top)) return;
  e.preventDefault(); e.stopPropagation();
  top.close(true);
}
export function useDismiss(open, onClose, ...refs) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const me = { refs, under: dialogs(), close: byKey => cb.current(byKey) };
    if (!menus.length) { window.addEventListener('pointerdown', menuDown, true); window.addEventListener('keydown', menuKey, true); }
    menus.push(me);
    return () => {
      menus.splice(menus.indexOf(me), 1);
      if (!menus.length) { window.removeEventListener('pointerdown', menuDown, true); window.removeEventListener('keydown', menuKey, true); }
    };
  }, [!!open]);  // eslint-disable-line react-hooks/exhaustive-deps
}
