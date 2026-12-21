// src/utils/inventoryKinds.js -- INVENTORY_KINDS_V1 (17.12.2026): vrste opreme, tabovi i polja svake vrste
// Nova vrsta: ovde, SPECS u backend/app/services/inventory.py, CHECK u schema.sql i prevodi (inventory.kind / cat / f).
const PC = ['cpu', 'ram', 'disk', 'os'];
const PRINT = ['printTech', 'color', 'paper', 'toner'];
export const SPECS = {
  LT: PC, DT: PC, SR: PC, MN: ['screenSize', 'resolution'], PR: PRINT, SC: ['scanType', 'paper'],
  MF: PRINT, UP: ['power', 'batteryType', 'batteryOn'], NS: ['bays', 'disk'],
  SW: [], RT: [], FW: [], AP: [], NT: [],   // INVENTORY_NET_V1: mrezni uredjaji imaju samo zajednicka polja
};
export const KINDS = Object.keys(SPECS);
// jedan tab (i jedan list u Excelu) po kategoriji
export const CATS = [['PC', ['LT', 'DT']], ...['SR', 'MN', 'PR', 'SC', 'MF', 'UP', 'NS'].map(k => [k, [k]]), ['NET', ['SW', 'RT', 'FW', 'AP', 'NT']]];
// INVENTORY_GROUPS_V1: gornji red tabova; svaka kategorija iz CATS mora da bude u tacno jednoj grupi
export const GROUPS = [['work', ['PC', 'MN']], ['print', ['PR', 'SC', 'MF']], ['infra', ['SR', 'NET', 'NS', 'UP']]];
export const groupOf = (tab) => GROUPS.find(([, cats]) => cats.includes(tab))?.[0] || tab;      // delovi, licence... su sami svoja grupa
export const manyKinds = (cat) => CATS.find(([c]) => c === cat)?.[1].length > 1;   // tab sa filterom i kolonom Vrsta
export const catOf = (kind) => CATS.find(([, kinds]) => kinds.includes(kind))[0];
export const DATES = ['enteredOn', 'batteryOn'];
export const SUGGEST = ['resolution', 'printTech', 'color', 'paper', 'scanType'];   // inventory.sug.<polje>, razdvojeno sa |
export const STATUSES = ['assigned', 'free', 'service', 'retired'];
export const SPEC_FIELDS = [...new Set(Object.values(SPECS).flat())];

// datum bez vremena: 2026-12-16 -> 16. 12. 2026. (isti oblik na oba jezika, bez pomeranja zbog vremenske zone)
export const fmtDay = (d) => (d ? String(d).slice(0, 10).split('-').reverse().map(Number).join('. ') + '.' : null);

const UNIT = { screenSize: () => '"', power: () => ' VA', bays: t => ` ${t('inventory.baysUnit')}` };   // samo uz go broj
export const specList = (d, t) => SPECS[d.kind].filter(k => d[k] && !DATES.includes(k))
  .map(k => (UNIT[k] && /^[\d.,]+$/.test(d[k]) ? d[k] + UNIT[k](t) : k === 'toner' ? `toner ${d[k]}` : d[k]));
