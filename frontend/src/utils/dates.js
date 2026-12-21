// src/utils/dates.js -- H24_V1 (21.12.2026)
// JEDINI prikaz datuma i vremena u aplikaciji, isti na svim jezicima i u svakom pregledacu: 21.12.2026 i 14:05 (24 h).
// Ne koristiti toLocaleString/toLocaleTimeString ni <input type="date|time|datetime-local"> (oni prate pregledac, pa pokazuju AM/PM);
// za unos sluze DateInput, TimeInput i DateTimeInput iz components/ui.
// v = Date, ISO tekst ili broj; "2026-12-21" je dan, bez pomeranja po vremenskoj zoni.
const pad = (n) => String(n).padStart(2, '0');
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function toDate(v) {
  if (v == null || v === '') return null;
  const m = typeof v === 'string' && DAY.exec(v);
  const d = m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
export const toYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const dm = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
const hm = (d, sec) => `${pad(d.getHours())}:${pad(d.getMinutes())}${sec ? `:${pad(d.getSeconds())}` : ''}`;
const show = (f) => (v, sec) => { const d = toDate(v); return d ? f(d, sec) : '—'; };

export const fmtDate = show(d => `${dm(d)}.${d.getFullYear()}`);                                   // 21.12.2026
export const fmtDayMonth = show(d => `${dm(d)}.`);                                                 // 21.12.
export const fmtTime = show(hm);                                                                   // 14:05 (sec: 14:05:09)
export const fmtDateTime = show((d, sec) => `${dm(d)}.${d.getFullYear()} ${hm(d, sec)}`);          // 21.12.2026 14:05
export const fmtShort = show((d, sec) => `${dm(d)}. ${hm(d, sec)}`);                               // 21.12. 14:05

// Upisan tekst -> "YYYY-MM-DD" ili null. Moze i 1.2.2026, 01022026, 21.12.26, 21.12 (tekuca godina), 2026-12-21.
export function parseDay(text) {
  const s = String(text).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s), y, mo, d;
  if (m) [, y, mo, d] = m;
  else {
    m = /^(\d{1,2})[.,/\-\s]+(\d{1,2})(?:[.,/\-\s]+(\d{4}|\d{2}))?\.?$/.exec(s) || /^(\d{2})(\d{2})(\d{4}|\d{2})?$/.exec(s) || /^(\d{1,2})\.(\d{1,2})\.$/.exec(s);
    if (!m) return null;
    [, d, mo, y] = m;
    y = y == null ? new Date().getFullYear() : y.length === 2 ? 2000 + +y : y;
  }
  const x = new Date(+y, mo - 1, +d);
  return +y >= 1900 && x.getMonth() === mo - 1 && x.getDate() === +d ? toYmd(x) : null;
}
// Upisan tekst -> "HH:MM" ili null. Moze i 9, 930, 1430, 9:5, 9.30.
export function parseTime(text) {
  const s = String(text).trim();
  const m = /^(\d{1,2})[:.,\s](\d{1,2})$/.exec(s) || /^(\d{1,2})(\d{2})$/.exec(s) || /^(\d{1,2}):?$/.exec(s);
  if (!m) return null;
  const h = +m[1], min = +(m[2] || 0);
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}
