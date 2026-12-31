// src/pages/reports/files.js -- naziv i preuzimanje PDF izvestaja; koriste ga izrada i arhiva
export const WEEKS = '2w';                                  // REPORT_2W_V1: poslednje dve nedelje, umesto meseca
export const isYear = p => /^\d{4}$/.test(p || '');          // REPORT_YEAR_V1
const clean = s => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');

// period: 2w, 2026 ili 2026-12; to = poslednji dan perioda
export function reportFile(period, lang, tenant, to) {
  const [two, year, month] = lang === 'en' ? ['Two-week_report', 'Annual_report', 'Monthly_report'] : ['Dvonedeljni_izvestaj', 'Godisnji_izvestaj', 'Mesecni_izvestaj'];
  return `${period === WEEKS ? two : isYear(period) ? year : month}_${clean(tenant)}_${period === WEEKS ? to : period}.pdf`;
}

export function savePdf(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
