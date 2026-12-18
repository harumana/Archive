/**
 * Episode summaries: local storage, parsing of the shared summary format, and the
 * per-item record used by the detail sheet.
 */

import { S } from '../core/store.js';
import { scheduleSync } from './drive.js';

export const SUM_PREFIX = 'summary_';

export let sumMap = {};

const SUM_KNOWN_KEYS = {text: 1, summary: 1, body: 1, updatedAt: 1, updated_at: 1, savedAt: 1, source: 1, title: 1, koTitle: 1};

export function sumExtras(v){
    const out = {};
    if (!v || typeof v !== 'object') return out;
    Object.keys(v).forEach(k => {
      if (SUM_KNOWN_KEYS[k]) return;
      if (v[k] === undefined) return;
      out[k] = v[k];
    });
    return out;
  }

export function normSummaryRec(v){
    if (v == null) return null;
    if (typeof v === 'string') {
      const t = v.trim();
      return t ? {text: t, updatedAt: '', source: '', title: '', koTitle: ''} : null;
    }
    if (typeof v !== 'object') return null;
    const raw = v.text != null ? v.text : (v.summary != null ? v.summary : (v.body != null ? v.body : ''));
    const text = String(raw || '').trim();

    const koTitle = String(v.koTitle != null ? v.koTitle : '').trim();
    if (!text && !koTitle) return null;

    return Object.assign(sumExtras(v), {
      text,
      updatedAt: String(v.updatedAt || v.updated_at || v.savedAt || ''),
      source: String(v.source || ''),
      title: String(v.title || ''),
      koTitle
    });
  }

function parseSummaryRaw(raw){
    if (!raw) return null;
    try { return normSummaryRec(JSON.parse(raw)); } catch (e) { return normSummaryRec(raw); }
  }

export function loadSummaries(){
    sumMap = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(SUM_PREFIX) !== 0) continue;
        const rec = parseSummaryRaw(localStorage.getItem(k));
        if (rec) sumMap[k.slice(SUM_PREFIX.length)] = rec;
      }
    } catch (e) { sumMap = {}; }
    return sumMap;
  }

export function summaryRec(id){ return sumMap[id] || null; }

export function summaryText(it){
    if (!it) return '';
    const rec = sumMap[it.id];
    if (rec && rec.text) return rec.text;
    // 일정(예고·직접 추가)의 it.summary 는 일정 메모라서 방송 요약으로 쓰지 않는다.
    return (it.isSchedule || it.isCustom) ? '' : (it.summary || '');
  }

export function itemTitle(it){
    if (!it) return '';
    const rec = sumMap[it.id];
    return (rec && rec.koTitle) || it.koTitle || it.title || '';
  }

export function setSummary(id, text, source){
    const prev = sumMap[id] || null;

    const rec = normSummaryRec(Object.assign(sumExtras(prev), {
      text: text,
      updatedAt: new Date().toISOString(),
      source: source || 'paste',
      title: (prev && prev.title) || '',
      koTitle: (prev && prev.koTitle) || ''
    }));
    if (!rec) return false;
    try { localStorage.setItem(SUM_PREFIX + id, JSON.stringify(rec)); } catch (e) { return false; }
    sumMap[id] = rec;
    scheduleSync();
    return true;
  }

export function clearSummary(id){
    try { localStorage.removeItem(SUM_PREFIX + id); } catch (e) {}
    delete sumMap[id];
    scheduleSync();
  }

export function localSummaries(){
    const out = {};
    Object.keys(sumMap).forEach(id => {
      const rec = sumMap[id];
      if (!rec || (!rec.text && !rec.koTitle)) return;
      const it = S.items.get(id);
      const row = Object.assign(sumExtras(rec), {
        text: rec.text || '',
        updatedAt: rec.updatedAt || '',
        source: rec.source || '',
        title: (it && (it.koTitle || it.title)) || rec.title || '',
        ch: (it && it.ch) || rec.ch || '',
        date: (it && it.date) || rec.date || ''
      });
      if (rec.koTitle) row.koTitle = rec.koTitle;
      out[id] = row;
    });
    return out;
  }
