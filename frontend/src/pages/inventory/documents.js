// src/pages/inventory/documents.js -- INVENTORY_DOCS_V1: otvaranje PDF-a u novom tabu
import api from '../../services/api';

// Tab se otvara odmah na klik (posle await-a bi ga pregledac blokirao), pa dobija PDF kad stigne.
export const openPdf = (base, id) => openUrl(`${base}/documents/${id}/pdf`);
export async function openUrl(path) {
  const win = window.open('', '_blank');
  try {
    const { data } = await api.get(path, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    if (win) win.location = url; else window.location = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { win?.close(); throw e; }
}
