// SESSION_LIMIT_V1 -- odjava posle neaktivnosti (zajednicko sa ITventarom). Rad = mis, tastatura ili dodir u bilo kojoj kartici;
// osvezavanje lista u pozadini nije rad. Server isto to proverava za sebe, iz zaglavlja X-Idle (services/auth.py).
const KEY = 'sm-active', WHY = 'sm-why';
const read = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };

export const touch = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch {} };
export const idleSeconds = () => { const t = read(); return t ? Math.max(0, Math.round((Date.now() - t) / 1000)) : 0; };
// minutes 0 = "Ostani prijavljen"
export const isIdle = (minutes) => minutes > 0 && idleSeconds() >= minutes * 60;

// razlog odjave za stranu za prijavu: 'idle' | 'expired'
export const setWhy = (why) => { try { sessionStorage.setItem(WHY, why); } catch {} };
export const takeWhy = () => { try { const w = sessionStorage.getItem(WHY); sessionStorage.removeItem(WHY); return w; } catch { return null; } };

const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
// alive: javlja serveru da korisnik radi i kad strana nista ne trazi (npr. duga forma)
export function watchIdle(minutes, { onIdle, alive }) {
  let done = false, pinged = Date.now();
  const check = () => { if (!done && isIdle(minutes)) { done = true; onIdle(); } return done; };
  const act = () => { if (!check() && Date.now() - read() > 5000) touch(); };     // prvo provera: pomeranje misa posle duge pauze nije rad
  if (!read()) touch();
  if (check()) return () => {};
  EVENTS.forEach(e => window.addEventListener(e, act, { passive: true, capture: true }));
  const timer = setInterval(() => {
    if (check() || Date.now() - pinged < 240000 || idleSeconds() > 240) return;
    pinged = Date.now(); alive();
  }, 15000);
  return () => { done = true; clearInterval(timer); EVENTS.forEach(e => window.removeEventListener(e, act, { capture: true })); };
}
