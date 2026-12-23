// SCAN_V1 -- od fotografije papira do PDF-a, sve u pregledacu (bez servera i bez biblioteka).
// Ugao = { x, y } u delovima slike (0-1), redom: gore levo, gore desno, dole desno, dole levo.
const WORK = 2600, OUT = 2000;         // duza strana: radna slika i strana u PDF-u (oko 170 dpi za A4)
export const FULL = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const ctx = (c) => c.getContext('2d', { willReadFrequently: true });

// orijentaciju iz EXIF-a primenjuje sam pregledac
export async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const k = Math.min(1, WORK / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvas(img.naturalWidth * k, img.naturalHeight * k), g = ctx(c);
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);       // PNG sa providnom pozadinom
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

export function rotate(src) {
  const c = canvas(src.height, src.width), g = ctx(c);
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0);
  return c;
}

const area = (q) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

// Papir = najveca svetla celina (Otsu prag). Ako ne lici na cetvorougao, vraca celu sliku, a korisnik pomera uglove.
export function findPaper(src) {
  const k = 300 / Math.max(src.width, src.height), c = canvas(src.width * k, src.height * k), w = c.width, h = c.height, g = ctx(c);
  g.filter = 'blur(1.5px)'; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, n = w * h, v = new Uint8Array(n), hist = new Float64Array(256);
  for (let i = 0; i < n; i++) { v[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8; hist[v[i]]++; }
  let sum = 0, wB = 0, sB = 0, best = -1, cut = 128;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += i * hist[i];
    const m = sB / wB - (sum - sB) / wF, x = wB * wF * m * m;
    if (x > best) { best = x; cut = i; }
  }
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  let top = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || v[s] <= cut) continue;
    let sp = 0, size = 0; const q = [null, null, null, null], e = [Infinity, -Infinity, -Infinity, Infinity];
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i / w) | 0, a = x + y, b = x - y; size++;
      if (a < e[0]) { e[0] = a; q[0] = { x, y }; } if (b > e[1]) { e[1] = b; q[1] = { x: x + 1, y }; }
      if (a > e[2]) { e[2] = a; q[2] = { x: x + 1, y: y + 1 }; } if (b < e[3]) { e[3] = b; q[3] = { x, y: y + 1 }; }
      if (x > 0 && !seen[i - 1] && v[i - 1] > cut) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && v[i + 1] > cut) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && !seen[i - w] && v[i - w] > cut) { seen[i - w] = 1; stack[sp++] = i - w; }
      if (y < h - 1 && !seen[i + w] && v[i + w] > cut) { seen[i + w] = 1; stack[sp++] = i + w; }
    }
    if (!top || size > top.size) top = { size, q };
  }
  if (!top) return FULL;
  const A = area(top.q);
  if (A < n * 0.12 || A > n * 0.97 || top.size < A * 0.6 || top.size > A * 1.15) return FULL;
  // svetao sto ili senka preko papira daju iskrivljen oblik: naspramne strane slicne, uglovi 60-120 stepeni, najvise dva ugla na ivici slike
  const side = (a, b) => [b.x - a.x, b.y - a.y], L = top.q.map((a, i) => side(a, top.q[(i + 1) % 4])), len = L.map(v => Math.hypot(...v));
  if (Math.min(len[0], len[2]) < 0.6 * Math.max(len[0], len[2]) || Math.min(len[1], len[3]) < 0.6 * Math.max(len[1], len[3])) return FULL;
  if (L.some((v, i) => { const u = L[(i + 1) % 4]; return Math.abs((v[0] * u[0] + v[1] * u[1]) / (len[i] * len[(i + 1) % 4])) > 0.5; })) return FULL;
  if (top.q.filter(p => p.x < 3 || p.y < 3 || p.x > w - 3 || p.y > h - 3).length > 2) return FULL;
  const mx = top.q.reduce((t, p) => t + p.x, 0) / 4, my = top.q.reduce((t, p) => t + p.y, 0) / 4;
  return top.q.map(p => ({ x: Math.min(1, (p.x + (mx - p.x) * 0.008) / w), y: Math.min(1, (p.y + (my - p.y) * 0.008) / h) }));     // malo unutra, bez ivice stola
}

// resenje 8x8 za preslikavanje pravougaonika w x h u cetvorougao q
function homography(q, w, h) {
  const from = [[0, 0], [w, 0], [w, h], [0, h]], M = [];
  from.forEach(([x, y], i) => { M.push([x, y, 1, 0, 0, 0, -x * q[i].x, -y * q[i].x, q[i].x], [0, 0, 0, x, y, 1, -x * q[i].y, -y * q[i].y, q[i].y]); });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 9; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[8] / r[i]);
}

// Ispravlja perspektivu, izjednacava osvetljenje (senke) i pojacava kontrast.
export function flatten(src, corners, color) {
  const W = src.width, H = src.height, q = corners.map(p => ({ x: p.x * W, y: p.y * H }));
  const len = (a, b) => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y);
  let w = Math.max(len(0, 1), len(3, 2)), h = Math.max(len(0, 3), len(1, 2));
  if (corners !== FULL) {      // slikano pod uglom deluje krace: priblizno A4 postaje A4
    const r = Math.max(w, h) / Math.min(w, h);
    if (r > 1.2 && r < 1.65) { if (h > w) h = w * Math.SQRT2; else w = h * Math.SQRT2; }
  }
  const k = Math.min(1, OUT / Math.max(w, h)); w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
  const s = ctx(src).getImageData(0, 0, W, H).data, out = canvas(w, h), g = ctx(out), im = g.createImageData(w, h), d = im.data;
  const m = homography(q, w, h), lum = new Uint8Array(w * h);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const X = x + 0.5, Y = y + 0.5, z = m[6] * X + m[7] * Y + 1;
    const u = Math.min(W - 1.001, Math.max(0, (m[0] * X + m[1] * Y + m[2]) / z - 0.5)), t = Math.min(H - 1.001, Math.max(0, (m[3] * X + m[4] * Y + m[5]) / z - 0.5));
    const x0 = u | 0, y0 = t | 0, fx = u - x0, fy = t - y0, i = (y0 * W + x0) * 4, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, e = fx * fy, r = W * 4;
    for (let j = 0; j < 3; j++) d[o + j] = s[i + j] * a + s[i + 4 + j] * b + s[i + r + j] * c + s[i + r + 4 + j] * e;
    d[o + 3] = 255; lum[o >> 2] = (d[o] * 77 + d[o + 1] * 150 + d[o + 2] * 29) >> 8;
  }
  // boja papira po poljima (90. percentil), pa zagladjena
  const step = Math.max(16, Math.round(Math.max(w, h) / 40)), gw = Math.ceil(w / step), gh = Math.ceil(h / step);
  const pct = (hist, n, p) => { let left = n * (1 - p); for (let i = 255; i >= 0; i--) { left -= hist[i]; if (left < 0) return i; } return 0; };
  let bg = new Float32Array(gw * gh); const all = new Uint32Array(256);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const hist = new Uint32Array(256); let n = 0;
    for (let y = j * step; y < Math.min(h, (j + 1) * step); y += 2) for (let x = i * step; x < Math.min(w, (i + 1) * step); x += 2) { const v = lum[y * w + x]; hist[v]++; all[v]++; n++; }
    bg[j * gw + i] = pct(hist, n, 0.9);
  }
  const floor = pct(all, all.reduce((x, y) => x + y, 0), 0.9) * 0.45;     // tamna slika ili logo nije papir u senci
  for (let pass = 0; pass < 2; pass++) {
    const nb = new Float32Array(bg.length);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      let t = 0, n = 0;
      for (let y = Math.max(0, j - 1); y <= Math.min(gh - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(gw - 1, i + 1); x++) { t += Math.max(floor, bg[y * gw + x]); n++; }
      nb[j * gw + i] = t / n;
    }
    bg = nb;
  }
  for (let y = 0, o = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / step - 0.5)), y0 = gy | 0, y1 = Math.min(gh - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < w; x++, o += 4) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / step - 0.5)), x0 = gx | 0, x1 = Math.min(gw - 1, x0 + 1), fx = gx - x0;
      const b = (bg[y0 * gw + x0] * (1 - fx) + bg[y0 * gw + x1] * fx) * (1 - fy) + (bg[y1 * gw + x0] * (1 - fx) + bg[y1 * gw + x1] * fx) * fy || 1;
      if (color) for (let j = 0; j < 3; j++) d[o + j] = Math.min(255, Math.max(0, (d[o + j] / b - 0.12) * 300));
      else { const v = Math.min(255, Math.max(0, (lum[o >> 2] / b - 0.32) * 440)); d[o] = d[o + 1] = d[o + 2] = v; }
    }
  }
  g.putImageData(im, 0, 0);
  return out;
}

const jpeg = (c, quality) => new Promise((ok, no) => c.toBlob(b => (b ? b.arrayBuffer().then(x => ok(new Uint8Array(x)), no) : no(new Error('jpeg'))), 'image/jpeg', quality));
const shrink = (c, k) => { if (k === 1) return c; const o = canvas(c.width * k, c.height * k), g = ctx(o); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); return o; };

function pdf(images) {
  const enc = new TextEncoder(), parts = [], at = []; let size = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, head, body) => { at[n] = size; put(`${n} 0 obj\n${head}`); if (body) { put('\nstream\n'); put(body); put('\nendstream'); } put('\nendobj\n'); };
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  images.forEach(({ data, w, h }, i) => {
    const n = 3 + i * 3, k = Math.min(595.28 / Math.min(w, h), 841.89 / Math.max(w, h)), W = (w * k).toFixed(2), H = (h * k).toFixed(2), s = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /I Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>`, data);
    obj(n + 2, `<< /Length ${s.length} >>`, s);
  });
  const start = size;
  put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map(x => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// Strane (canvas) u jedan PDF; ako je veci od max, smanjuje kvalitet pa velicinu slika.
export async function toPdf(pages, name, max = 5 * 1024 * 1024) {
  let blob;
  for (const [quality, k] of [[0.75, 1], [0.6, 1], [0.55, 0.8], [0.45, 0.65], [0.35, 0.5]]) {
    const images = [];
    for (const p of pages) { const c = shrink(p, k); images.push({ data: await jpeg(c, quality), w: c.width, h: c.height }); }
    blob = pdf(images);
    if (blob.size <= max) break;
  }
  return new File([blob], name, { type: 'application/pdf' });
}
