// src/utils/fmtBytes.js -- binarne jedinice (1024) kao u TrueNAS/Synology/QNAP GUI-ju (NAS_IEC_V1);
// koriste NAS i hardver servera (SYSINFO_V1)
export default function fmtBytes(b) {
  const n = Number(b);
  if (!n) return '—';
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const i = Math.max(0, Math.min(u.length - 1, Math.floor(Math.log2(n) / 10)));
  return `${(n / 1024 ** i).toFixed(i >= 3 ? (i >= 4 ? 2 : 1) : 0)} ${u[i]}`;
}
