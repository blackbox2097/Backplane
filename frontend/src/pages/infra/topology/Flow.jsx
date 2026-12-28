// src/pages/infra/topology/Flow.jsx -- TOPOLOGY_FLOW_V1 (24.12.2026): protok kroz veze
// Tacke idu u pravom smeru saobracaja; sto je protok veci, brze su, gusce i krupnije. Crta se na jednom platnu preko linija (jeftinije od
// animiranja svake SVG linije), pa mapa moze da stoji otvorena.
import React, { useEffect, useRef } from 'react';
import { useStoreApi } from '@xyflow/react';

const STEP = 5, HEAD = 11;              // razmak uzoraka na liniji; tacke pocinju iza oznake porta
const MIN_KBS = 0.05;                   // i najmanji saobracaj se vidi, kao spora tacka
const HOT = 0.7;                        // opterecenje od kog tacke postaju narandzaste
const COLORS = { fiber: '#fff3a3', g10: '#c9ecff', wifi: '#a7fbe8', vpn: '#e4dcff', dac: '#fbd0e6', def: '#eef2ff', hot: '#fb923c' };

const tracks = new Map();               // path -> { n, xy } ; ista linija se ne meri ponovo
function track(d) {
  let t = tracks.get(d);
  if (t) return t;
  // tacke iz samog zapisa puta: getPointAtLength je na velikoj mapi zaustavljao stranicu kad se promeni tab
  const v = d.match(/[MVHQC]|-?[\d.]+(?:e-?\d+)?/g), pts = [], sum = [0];
  let c = '', x = 0, y = 0;
  const to = (a, b) => { if (pts.length) sum.push(sum[sum.length - 1] + Math.hypot(a - x, b - y)); pts.push([a, b]); x = a; y = b; };
  for (let i = 0; i < v.length;) {
    if (/[A-Z]/.test(v[i])) c = v[i++];
    if (c === 'V') to(x, +v[i++]);
    else if (c === 'H') to(+v[i++], y);
    else if (c === 'M') { to(+v[i], +v[i + 1]); i += 2; }
    else {
      const q = c === 'Q' ? 4 : 6, p = [x, y, ...v.slice(i, i + q).map(Number)], parts = c === 'Q' ? 4 : 24; i += q;
      for (let k = 1; k <= parts; k++) {
        const m = k / parts, l = 1 - m, w = c === 'Q' ? [l * l, 2 * l * m, m * m] : [l ** 3, 3 * l * l * m, 3 * l * m * m, m ** 3];
        to(w.reduce((a, f, h) => a + f * p[h * 2], 0), w.reduce((a, f, h) => a + f * p[h * 2 + 1], 0));
      }
    }
  }
  const len = sum[sum.length - 1], n = Math.max(2, Math.ceil(len / STEP) + 1), xy = new Float32Array(n * 2);
  for (let i = 0, k = 1; i < n; i++) {
    const s = (len * i) / (n - 1);
    while (k < pts.length - 1 && sum[k] < s) k++;
    const f = Math.min(1, (s - sum[k - 1]) / (sum[k] - sum[k - 1] || 1)), [a, b] = [pts[k - 1], pts[k]];
    xy[i * 2] = a[0] + (b[0] - a[0]) * f; xy[i * 2 + 1] = a[1] + (b[1] - a[1]) * f;
  }
  if (tracks.size > 1500) tracks.clear();
  t = { len, n, xy };
  tracks.set(d, t);
  return t;
}

// 0 = jedva nesto, 1 = 1 Gb/s i vise (logaritamski, da se i mali protok vidi)
const strength = kbs => Math.max(0, Math.min(1, (Math.log10(Math.max(0.1, kbs)) + 1) / 6.1));

// edges: linije mape; u data: path, flow = { down, up } u KB/s (down = u smeru linije), speed u b/s
// place = { x, y, k }: gde u mapi stoje i koliko su uvecane linije koje nisu u njenim koordinatama (rasiren uredjaj)
export function Flow({ edges, place }) {
  const store = useStoreApi(), ref = useRef(null), list = useRef([]), put = useRef(null);
  put.current = place;
  list.current = edges.flatMap(e => {
    const f = e.data.flow, c = e.data.cls;
    if (!f || / down| dim| v-half/.test(` ${c}`)) return [];
    return [['down', 1], ['up', -1]].filter(([k]) => f[k] >= MIN_KBS).map(([k, dir]) => {
      const s = strength(f[k]), load = e.data.speed ? (f[k] * 8192) / e.data.speed : 0;
      return { d: e.data.path, dir, s, id: e.id + k, color: load >= HOT ? COLORS.hot : COLORS[['fiber', 'wifi', 'vpn', 'dac', 'g10'].find(x => ` ${c} `.includes(` ${x} `)) || 'def'] };
    });
  });
  useEffect(() => {
    const cv = ref.current, g = cv.getContext('2d'), at = new Map();         // id -> dokle je niz tacaka stigao, da promena protoka ne pravi skok
    let raf, last = performance.now();
    const draw = now => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (now - last) / 1000), w = cv.clientWidth, h = cv.clientHeight, k = window.devicePixelRatio || 1, [mx, my, mz] = store.getState().transform, o = put.current || { x: 0, y: 0, k: 1 }, z = mz * o.k, tx = mx + o.x * mz, ty = my + o.y * mz;
      last = now;
      if (cv.width !== Math.round(w * k) || cv.height !== Math.round(h * k)) { cv.width = Math.round(w * k); cv.height = Math.round(h * k); }
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, h);
      for (const f of list.current) {
        const t = track(f.d), run = t.len - HEAD * 2;
        if (run < 8) continue;
        // izdaleka su tacke redje, da se ne sliju u liniju; ali na liniji je uvek bar jedna, i kad je kratka a protok mali
        const gap = Math.min((120 - 88 * f.s) / Math.max(0.5, Math.min(1, z * 1.4)), run), speed = 24 + 150 * f.s, r = Math.max(1.1, (1.7 + 1.9 * f.s) * Math.min(1.25, Math.max(z, 0.55)));
        const off = ((at.get(f.id) || 0) + speed * dt) % gap;
        at.set(f.id, off);
        g.fillStyle = f.color;
        for (let p = off; p < run; p += gap) {
          // rep iza tacke
          for (let q = 3; q >= 0; q--) {
            const s = p - q * (2.5 + 3 * f.s);
            if (s < 0) continue;
            const u = ((f.dir > 0 ? HEAD + s : t.len - HEAD - s) / t.len) * (t.n - 1), i = Math.min(t.n - 2, Math.floor(u)), m = u - i;
            const x = (t.xy[i * 2] * (1 - m) + t.xy[i * 2 + 2] * m) * z + tx, y = (t.xy[i * 2 + 1] * (1 - m) + t.xy[i * 2 + 3] * m) * z + ty;
            if (x < -9 || y < -9 || x > w + 9 || y > h + 9) continue;
            if (!q) { g.globalAlpha = 0.22; g.beginPath(); g.arc(x, y, r * 2.3, 0, 7); g.fill(); }
            g.globalAlpha = [1, 0.5, 0.28, 0.14][q];
            g.beginPath(); g.arc(x, y, r * (1 - q * 0.16), 0, 7); g.fill();
          }
        }
      }
      g.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [store]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 4 }} aria-hidden="true" />;
}
