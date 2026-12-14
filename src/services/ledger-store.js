/**
 * Ledger persistence: entries, metadata, view preferences, and remote merge.
 */

import { LC } from '../core/ledger-core.js';
import { S } from '../core/store.js';
import { renderLedgerPage } from '../features/ledger.js';
import { scheduleSync } from './drive.js';

export const LEDGER_KEY = 'bg_ledger';

export const LEDGER_META_KEY = 'bg_ledger_meta';

const LEDGER_VIEW_KEY = 'lg_view';

export function loadLedger(){
    if (!LC) return S.ledgerEntries;
    let raw = null, broken = '';
    try {
      const txt = localStorage.getItem(LEDGER_KEY);
      if (txt) raw = JSON.parse(txt);
    } catch (e) { broken = localStorage.getItem(LEDGER_KEY) || ''; raw = null; }

    if (broken) { try { localStorage.setItem(LEDGER_KEY + '_rescue', broken); } catch (e) {} }
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
    S.ledgerEntries = LC.sortEntries(LC.normEntries(list));
    return S.ledgerEntries;
  }

export function loadLedgerMeta(){
    if (!LC) return S.ledgerMeta;
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(LEDGER_META_KEY) || 'null'); } catch (e) { raw = null; }
    S.ledgerMeta = LC.normMeta(raw);

    const cats = S.ledgerMeta.categories || [];
    const kept = cats.filter(x => String(x).replace(/\s+/g, '') !== '기간합계');
    if (kept.length !== cats.length) {
      S.ledgerMeta.categories = kept;
      try { localStorage.setItem(LEDGER_META_KEY, JSON.stringify(S.ledgerMeta)); } catch (e) {}
    }
    return S.ledgerMeta;
  }

export function saveLedger(silent){
    try { localStorage.setItem(LEDGER_KEY, JSON.stringify(S.ledgerEntries)); } catch (e) {}
    saveLedgerMeta(true);
    if (!silent) scheduleSync();
  }

export function saveLedgerMeta(silent){
    S.ledgerMeta = LC.normMeta(S.ledgerMeta);
    try { localStorage.setItem(LEDGER_META_KEY, JSON.stringify(S.ledgerMeta)); } catch (e) {}
    if (!silent) scheduleSync();
  }

export function ledgerBackupFields(){
    if (!LC) return {ledger: [], ledgerMeta: {version: 1, categories: [], places: [], livers: {}, deletedLedgerIds: []}};
    return LC.backupFields(S.ledgerEntries, S.ledgerMeta);
  }

export function mergeLedgerRemote(remote){
    if (!remote || !LC) return false;
    const back = LC.readBackup(remote);
    const meta = back.meta;
    const hasMeta = !!(meta.categories.length || meta.places.length || Object.keys(meta.livers).length || Object.keys(meta.gone).length || (meta.deletedLedgerLivers || []).length);
    if (!back.entries.length && !hasMeta) return false;
    const before = JSON.stringify(S.ledgerEntries);
    const beforeMeta = JSON.stringify(S.ledgerMeta);

    const mergedMeta = LC.mergeMeta(S.ledgerMeta, meta);
    S.ledgerEntries = LC.mergeEntries(S.ledgerEntries, back.entries, mergedMeta.gone);
    S.ledgerMeta = mergedMeta;

    const oldCats = S.ledgerMeta.categories || [];
    const keepCats = oldCats.filter(x => String(x).replace(/\s+/g, '') !== '기간합계');
    if (keepCats.length !== oldCats.length) S.ledgerMeta.categories = keepCats;
    const changed = JSON.stringify(S.ledgerEntries) !== before || JSON.stringify(S.ledgerMeta) !== beforeMeta;
    if (changed) {
      try {
        localStorage.setItem(LEDGER_KEY, JSON.stringify(S.ledgerEntries));
        localStorage.setItem(LEDGER_META_KEY, JSON.stringify(S.ledgerMeta));
      } catch (e) {}
    }
    return changed;
  }

export function loadLedgerView(){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(LEDGER_VIEW_KEY) || 'null'); } catch (e) { o = null; }
    if (o && typeof o === 'object') {
      ['view', 'period', 'cur'].forEach(k => { if (typeof o[k] === 'string') S.ledger[k] = o[k]; });
      ['net', 'byUnit', 'filterOpen', 'noShip'].forEach(k => { if (typeof o[k] === 'boolean') S.ledger[k] = o[k]; });
      if (o.lgZoom === 'month' || o.lgZoom === 'year') S.ledger.lgZoom = o.lgZoom;
      if (Array.isArray(o.cats)) S.ledger.cats = o.cats.filter(x => typeof x === 'string');
      if (Array.isArray(o.places)) S.ledger.places = o.places.filter(x => typeof x === 'string');
      if (typeof o.calMonth === 'string' && /^\d{4}-\d{2}$/.test(o.calMonth)) S.ledger.calMonth = o.calMonth;
      if (typeof o.day === 'string') S.ledger.day = o.day;
    }
    if (!['chart', 'calendar'].includes(S.ledger.view)) S.ledger.view = 'chart';
    if (!['month', 'year', 'all'].includes(S.ledger.period)) S.ledger.period = 'all';
    if (!['JPY', 'KRW', 'USD'].includes(S.ledger.cur)) S.ledger.cur = 'JPY';
  }

export function saveLedgerView(){
    const L = S.ledger;
    try {
      localStorage.setItem(LEDGER_VIEW_KEY, JSON.stringify({
        view: L.view, period: L.period, cur: L.cur, net: L.net, byUnit: L.byUnit,
        filterOpen: L.filterOpen, cats: L.cats, places: L.places, noShip: L.noShip, calMonth: L.calMonth, day: L.day,
        lgZoom: L.lgZoom
      }));
    } catch (e) {}
  }

export function rerenderLedger(){ saveLedgerView(); renderLedgerPage(); }
