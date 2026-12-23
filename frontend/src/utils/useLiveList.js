// src/utils/useLiveList.js -- LIVE_LIST_V1 (23.12.2026): lista koja se sama odrzava svezom.
// fetcher(): Promise<podaci>; apply(podaci) ih upisuje u stanje. Ucitava odmah i pri promeni kljuca (tenant), na 60 s,
// kad se veza uzivo ponovo uspostavi i kad se korisnik vrati na tab pregledaca. Odgovor koji stigne posle novijeg
// zahteva ili posle promene kljuca se odbacuje. Vraca reload().
import { useCallback, useEffect, useRef } from 'react';
import ws from '../services/ws';

export default function useLiveList(key, fetcher, apply, everyMs = 60000) {
  const fns = useRef({});
  fns.current = { fetcher, apply };
  const started = useRef(0), applied = useRef(0), last = useRef(0);

  const reload = useCallback(async () => {
    if (!key) return;
    const n = ++started.current;
    last.current = Date.now();
    let data;
    try { data = await fns.current.fetcher(); } catch { data = undefined; }
    if (n <= applied.current) return;
    applied.current = n;
    fns.current.apply(data);        // undefined = greska pri citanju: stanje ostaje, samo se skida "ucitavanje"
  }, [key]);

  useEffect(() => {
    applied.current = started.current;   // sve sto je krenulo za prethodni kljuc vise ne vazi
    reload();
    const again = () => { if (!document.hidden && Date.now() - last.current > 2000) reload(); };
    const timer = setInterval(again, everyMs);
    const off = ws.on('connected', again);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(timer); off(); document.removeEventListener('visibilitychange', again); applied.current = started.current; };
  }, [reload, everyMs]);
  return reload;
}
