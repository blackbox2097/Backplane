// src/utils/inventoryKinds.js -- INVENTORY_KINDS_V1 (17.12.2026): vrste opreme, tabovi i polja svake vrste
// Nova vrsta: ovde, SPECS u backend/app/services/inventory.py, CHECK u schema.sql i prevodi (inventory.kind / cat / f).
import { fmtDate } from './dates';
const PC = ['cpu', 'ram', 'disk', 'os'];
const PRINT = ['printTech', 'color', 'paper', 'toner'];
export const SPECS = {
  LT: PC, DT: PC, SR: PC, MN: ['screenSize', 'resolution'], PR: PRINT, SC: ['scanType', 'paper'],
  MF: PRINT, UP: ['power', 'batteryType', 'batteryOn'], NS: ['bays', 'disk'],
  IP: ['extension'], MO: ['imei'], BR: ['plan', 'contractOn'],   // INVENTORY_PHONES_V1; za BR vidi fieldKey()
  SW: [], RT: [], FW: [], AP: [], NT: [],   // INVENTORY_NET_V1: mrezni uredjaji imaju samo zajednicka polja
};
export const KINDS = Object.keys(SPECS);
// jedan tab (i jedan list u Excelu) po kategoriji
export const CATS = [['PC', ['LT', 'DT']], ...['SR', 'MN', 'PR', 'SC', 'MF', 'UP', 'NS'].map(k => [k, [k]]), ['NET', ['SW', 'RT', 'FW', 'AP', 'NT']], ...['IP', 'MO', 'BR'].map(k => [k, [k]])];
// INVENTORY_GROUPS_V1: gornji red tabova; svaka kategorija iz CATS mora da bude u tacno jednoj grupi
export const GROUPS = [['work', ['PC', 'MN']], ['print', ['PR', 'SC', 'MF']], ['infra', ['SR', 'NET', 'NS', 'UP']], ['phones', ['IP', 'MO', 'BR']], ['off', ['WO', 'RE']]];   // off = otpis (OFF_TABS), van CATS
export const groupOf = (tab) => GROUPS.find(([, cats]) => cats.includes(tab))?.[0] || tab;      // delovi, licence... su sami svoja grupa
export const manyKinds = (cat) => CATS.find(([c]) => c === cat)?.[1].length > 1;   // tab sa filterom i kolonom Vrsta
export const catOf = (kind) => CATS.find(([, kinds]) => kinds.includes(kind))[0];
// Broj telefona (BR) koristi zajednicka polja pod drugim natpisom: model = broj, manufacturer = operater, serialNumber = SIM kartica
const NUMBER = ['manufacturer', 'model', 'serialNumber'];
export const fieldKey = (kind, k) => `inventory.${kind === 'BR' && NUMBER.includes(k) ? 'num' : 'f'}.${k}`;
// polja koja su kod svakog komada druga (kopija i "dodaj sledeci" ih prazne)
export const unique = (kind) => ({ assetId: '', serialNumber: '', extension: '', imei: '', ...(kind === 'BR' ? { model: '' } : {}) });
export const DATES = ['enteredOn', 'batteryOn', 'contractOn'];
export const SUGGEST = ['resolution', 'printTech', 'color', 'paper', 'scanType'];   // inventory.sug.<polje>, razdvojeno sa |
export const STATUSES = ['assigned', 'free', 'service'];      // statusi koje bira korisnik
// INVENTORY_WRITEOFF_V1: otpisana oprema ima svoj tab, sa podtabom za svaki korak: [tab, status]
export const OFF_TABS = [['WO', 'writeoff'], ['RE', 'retired']];
export const OFF = OFF_TABS.map(([, s]) => s);
export const isOff = (d) => OFF.includes(d.status);
export const SPEC_FIELDS = [...new Set(Object.values(SPECS).flat())];

// datum bez vremena: 2026-12-16 -> 16. 12. 2026. (isti oblik na oba jezika, bez pomeranja zbog vremenske zone)
export const fmtDay = (d) => (d ? fmtDate(String(d).slice(0, 10)) : null);

const UNIT = { screenSize: () => '"', power: () => ' VA', bays: t => ` ${t('inventory.baysUnit')}` };   // samo uz go broj
const PRE = { toner: () => 'toner ', imei: () => 'IMEI ', extension: t => `${t('inventory.extShort')} ` };
export const specList = (d, t) => SPECS[d.kind].filter(k => d[k] && !DATES.includes(k))
  .map(k => (UNIT[k] && /^[\d.,]+$/.test(d[k]) ? d[k] + UNIT[k](t) : PRE[k] ? PRE[k](t) + d[k] : d[k]));
