// SCAN_V1 -- gde je papir na fotografiji. Cista racunica nad pikselima (RGBA, duza strana oko 320 px), bez canvas-a, da moze da se meri van pregledaca.
// 1) brisu se slova i tanke linije, 2) traze se prave ivice, i kad je papir samo malo svetliji ili druge boje od stola,
// 3) od njih se sklapaju cetvorouglovi, a pobedjuje onaj cije sve cetiri strane najbolje leze na ivicama i koji je dovoljno velik.
const ANG = 180, SIDE = 36;

// pomerajuci maksimum/minimum po redovima pa po kolonama
function morph(a, w, h, r, max) {
  const b = new Float32Array(a.length), c = new Float32Array(a.length), f = max ? Math.max : Math.min;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = a[y * w + x]; for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) v = f(v, a[y * w + i]); b[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = b[y * w + x]; for (let i = Math.max(0, y - r); i <= Math.min(h - 1, y + r); i++) v = f(v, b[i * w + x]); c[y * w + x] = v; }
  return c;
}
function blur(a, w, h) {       // 1 4 6 4 1
  const K = [1, 4, 6, 4, 1], b = new Float32Array(a.length), c = new Float32Array(a.length), cl = (v, m) => (v < 0 ? 0 : v > m ? m : v);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += K[i + 2] * a[y * w + cl(x + i, w - 1)]; b[y * w + x] = s / 16; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += K[i + 2] * b[cl(y + i, h - 1) * w + x]; c[y * w + x] = s / 16; }
  return c;
}

function edges(d, w, h) {
  const n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n), light = new Float32Array(n);
  const r = Math.max(3, Math.round(Math.max(w, h) / 64));
  for (let ch = 0; ch < 3; ch++) {
    let a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = d[i * 4 + ch];
    a = blur(morph(morph(blur(a, w, h), w, h, r, true), w, h, r, false), w, h);
    for (let i = 0; i < n; i++) light[i] += a[i] / 3;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const X = (a[i + 1 - w] + 2 * a[i + 1] + a[i + 1 + w] - a[i - 1 - w] - 2 * a[i - 1] - a[i - 1 + w]) / 8, Y = (a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1]) / 8;
      const m = Math.hypot(X, Y); if (m > mag[i]) { mag[i] = m; gx[i] = X; gy[i] = Y; }
    }
  }
  return { gx, gy, mag, light };
}

export function findQuad(d, w, h) {
  const { gx, gy, mag, light } = edges(d, w, h), n = w * h, diag = Math.ceil(Math.hypot(w, h));
  const sorted = Float32Array.from(mag).sort(), T = Math.min(9, Math.max(1.6, sorted[Math.floor(n * 0.93)] * 0.6));     // sta je „jaka“ ivica na ovoj slici
  // Hough: glasa samo vrh ivice, i samo za prave upravne na promenu
  const R = 2 * diag + 1, acc = new Float32Array(ANG * R), cos = [], sin = [];
  for (let a = 0; a < ANG; a++) { cos[a] = Math.cos(a * Math.PI / ANG); sin[a] = Math.sin(a * Math.PI / ANG); }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = mag[i]; if (m < T * 0.5) continue;
    const ux = Math.round(gx[i] / m), uy = Math.round(gy[i] / m); if (m < mag[i + uy * w + ux] || m < mag[i - uy * w - ux]) continue;
    const a0 = Math.round(Math.atan2(gy[i], gx[i]) * ANG / Math.PI), v = Math.min(1, m / T);
    for (let k = -4; k <= 4; k++) { const a = ((a0 + k) % ANG + ANG) % ANG; acc[a * R + Math.round(x * cos[a] + y * sin[a]) + diag] += v; }
  }
  const lines = [], need = Math.min(w, h) * 0.12;
  const sm = (a, r) => acc[a * R + r] + 0.5 * ((acc[a * R + r - 1] || 0) + (acc[a * R + r + 1] || 0));
  while (lines.length < 26) {
    let best = 0, A = 0, P = 0;
    for (let a = 0; a < ANG; a++) for (let r = 1; r < R - 1; r++) { if (acc[a * R + r] <= 0) continue; const v = sm(a, r); if (v > best) { best = v; A = a; P = r; } }
    if (best < need) break;
    lines.push({ c: cos[A], s: sin[A], r: P - diag });
    for (let k = -7; k <= 7; k++) { let a = A + k, p = P - diag; if (a < 0) { a += ANG; p = -p; } else if (a >= ANG) { a -= ANG; p = -p; } for (let r = Math.max(0, p + diag - 5); r <= Math.min(R - 1, p + diag + 5); r++) acc[a * R + r] = 0; }
  }
  const real = lines.length;
  lines.push({ c: 1, s: 0, r: 0, b: 1 }, { c: 1, s: 0, r: w - 1, b: 1 }, { c: 0, s: 1, r: 0, b: 1 }, { c: 0, s: 1, r: h - 1, b: 1 });      // papir isecen ivicom slike
  const cross = (p, q) => { const D = p.c * q.s - p.s * q.c; return Math.abs(D) < 0.45 ? null : { x: (p.r * q.s - p.s * q.r) / D, y: (p.c * q.r - p.r * q.c) / D }; };
  const N = lines.length, X = Array.from({ length: N }, (_, i) => lines.map((q, j) => (i === j ? null : cross(lines[i], q)))), mx = w * 0.04, my = h * 0.04;
  const ok = (p) => p && p.x > -mx && p.y > -my && p.x < w - 1 + mx && p.y < h - 1 + my;
  // koliki deo strane lezi na ivici; svetlije unutra vredi vise. Delovi po trecinama: ni jedna ne sme da bude prazna.
  const memo = new Map();
  const support = (L, li, p, q, cx, cy) => {
    if (L.b) return 0.3;
    const key = li * 4e8 + Math.round(p.x) * 640000 + Math.round(p.y) * 800 + 0, k2 = `${key},${Math.round(q.x)},${Math.round(q.y)}`; if (memo.has(k2)) return memo.get(k2);
    const inward = (cx * L.c + cy * L.s - L.r) > 0 ? 1 : -1, part = [0, 0, 0];
    for (let k = 0; k < SIDE; k++) {
      const t = (k + 0.5) / SIDE, x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t; let v = 0;
      for (let o = -2; o <= 2; o++) {
        const xx = Math.round(x + L.c * o), yy = Math.round(y + L.s * o); if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
        const i = yy * w + xx, m = mag[i]; if (m < 0.8) continue;
        const dir = (gx[i] * L.c + gy[i] * L.s) / m * inward; if (Math.abs(dir) < 0.8) continue;
        v = Math.max(v, Math.min(1, m / T) * (dir > 0 ? 1 : 0.55));
      }
      part[Math.min(2, Math.floor(t * 3))] += v * 3 / SIDE;
    }
    const s = (part[0] + part[1] + part[2]) / 3 * 0.75 + Math.min(...part) * 0.25; memo.set(k2, s); return s;
  };
  let best = null;
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
    if (Math.abs(lines[a].c * lines[b].c + lines[a].s * lines[b].s) < 0.8 || (lines[a].b && lines[b].b)) continue;                    // a i b: naspramne strane
    for (let c = 0; c < N; c++) {
      if (c === a || c === b || !ok(X[a][c]) || !ok(X[b][c])) continue;
      for (let e = c + 1; e < N; e++) {
        if (e === a || e === b || !ok(X[a][e]) || !ok(X[b][e]) || Math.abs(lines[c].c * lines[e].c + lines[c].s * lines[e].s) < 0.8) continue;
        const L = [a, c, b, e], borders = L.filter(i => i >= real).length; if (borders > 2) continue;
        const q = [X[a][e], X[a][c], X[b][c], X[b][e]];              // strana i ide od q[i] do q[i+1]: a, c, b, e
        let area = 0, cx = 0, cy = 0; for (let i = 0; i < 4; i++) { const p = q[i], z = q[(i + 1) % 4]; area += p.x * z.y - z.x * p.y; cx += p.x / 4; cy += p.y / 4; }
        const part = Math.abs(area) / 2 / n; if (part < 0.1) continue;
        const len = q.map((p, i) => Math.hypot(q[(i + 1) % 4].x - p.x, q[(i + 1) % 4].y - p.y));
        if (Math.min(len[0], len[2]) < 0.5 * Math.max(len[0], len[2]) || Math.min(len[1], len[3]) < 0.5 * Math.max(len[1], len[3])) continue;
        const s = L.map((l, i) => support(lines[l], l, q[i], q[(i + 1) % 4], cx, cy)), low = Math.min(...s), avg = (s[0] + s[1] + s[2] + s[3]) / 4;
        const score = (avg * 0.6 + low * 0.4) * Math.pow(Math.min(part, 0.8), 0.35);
        if (!best || score > best.score) best = { score, q, L, s, avg, low, part };
      }
    }
  }
  if (!best || best.avg < 0.5 || best.low < 0.22) return null;
  // redosled: gore levo, gore desno, dole desno, dole levo
  const cx = best.q.reduce((t, p) => t + p.x, 0) / 4, cy = best.q.reduce((t, p) => t + p.y, 0) / 4;
  const o = best.q.map(p => ({ x: Math.min(w - 1, Math.max(0, p.x)), y: Math.min(h - 1, Math.max(0, p.y)) })).sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
  const first = o.reduce((m, p, i) => (p.x / w + p.y / h < o[m].x / w + o[m].y / h ? i : m), 0);
  return { quad: [0, 1, 2, 3].map(i => o[(first + i) % 4]), score: best.score, avg: best.avg, low: best.low };
}
