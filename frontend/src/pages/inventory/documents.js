// src/pages/inventory/documents.js -- INVENTORY_DOCS_V1: otvaranje PDF-a u novom tabu
import api from '../../services/api';

// Tab se otvara odmah na klik (posle await-a bi ga pregledac blokirao), pa dobija PDF kad stigne.
export async function openPdf(base, id) {
  const win = window.open('', '_blank');
  try {
    const { data } = await api.get(`${base}/documents/${id}/pdf`, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    if (win) win.location = url; else window.location = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { win?.close(); throw e; }
}
