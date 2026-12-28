/**
 * Episode summaries: local storage, parsing of the shared summary format, and the
 * per-item record used by the detail sheet.
 */

import { S } from '../core/store.js';
import { safeUrl } from '../core/utils/url.js';
import { scheduleSync } from './drive.js';
import { store } from '../core/storage.js';

export const SUM_PREFIX = 'summary_';

export const PUB_INDEX_URL = 'data/summaries/index.json';
export const PUB_ITEM_BASE = 'data/summaries/';

export let sumMap = {};

/* Shared summaries live in the repo as `data/summaries/{videoId}.json`.
   The lightweight id index (`data/summaries/index.json`) is loaded at boot
   for green dots and the `요약만` filter and reloaded on every refresh
   (`loadPublicSummaryIndex(true)`); bodies are fetched lazily on demand and
   cached in memory for the session. A local record always wins over the shared one. */
let pubIds = new Set();
const pubRecs = Object.create(null);
const pubInflight = Object.create(null);
let pubIndexPromise = null;

function normalizePubIndex(doc){
    const out = new Set();
    if (Array.isArray(doc)) {
      doc.forEach(id => { if (typeof id === 'string' && id) out.add(id); });
    } else if (doc && typeof doc === 'object') {
      Object.keys(doc).forEach(id => { if (doc[id]) out.add(id); });
    }
    return out;
  }

export function loadPublicSummaryIndex(force){
    if (!force && pubIndexPromise) return pubIndexPromise;
    pubIndexPromise = fetch(PUB_INDEX_URL, {cache: 'no-cache'})
      .then(res => (res && res.ok ? res.json() : null))
      .then(doc => { if (doc) pubIds = normalizePubIndex(doc); return pubIds; })
      .catch(() => pubIds);
    return pubIndexPromise;
  }

export function hasPublicSummary(id){ return !!id && pubIds.has(id); }

export function publicSummaryRec(id){ return (id && pubRecs[id]) || null; }

export function ensurePublicSummary(id){
    if (!id || !pubIds.has(id)) return Promise.resolve(null);
    if (pubRecs[id]) return Promise.resolve(pubRecs[id]);
    if (pubInflight[id]) return pubInflight[id];
    const url = PUB_ITEM_BASE + encodeURIComponent(id) + '.json';
    pubInflight[id] = fetch(url, {cache: 'no-cache'})
      .then(res => (res && res.ok ? res.json() : null))
      .then(raw => {
        const rec = normSummaryRec(raw);
        if (rec) pubRecs[id] = rec;
        return rec;
      })
      .catch(() => null)
      .finally(() => { delete pubInflight[id]; });
    return pubInflight[id];
  }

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
      for (const k of store.keys()) {
        if (!k || k.indexOf(SUM_PREFIX) !== 0) continue;
        const rec = parseSummaryRaw(store.getItem(k));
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
    if (!it.isSchedule && !it.isCustom) {
      const pub = pubRecs[it.id];
      if (pub && pub.text) return pub.text;
    }
    // 일정(예고·직접 추가)의 it.summary 는 일정 메모라서 방송 요약으로 쓰지 않는다.
    return (it.isSchedule || it.isCustom) ? '' : (it.summary || '');
  }

/* 멘겐 요약 맨 위의 `[멘겐 재생] <url>` / `[다시 보기] <url>` 재생 줄.
   https 로 안전한 URL 일 때만 헤더 알약 버튼으로 빼고, 본문·목록 미리보기에서는
   그 줄을 지운 텍스트를 쓴다. 저장된 원문(text)은 그대로 둔다. */
const REPLAY_LINE_RE = /^\s*\[\s*(?:멘겐\s*재생|다시\s*보기)\s*\]\s*(\S+)\s*$/;

export function extractReplayUrl(raw){
    const src = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
    if (!src.trim()) return {url: '', text: src};
    const lines = src.split('\n');
    let head = 0;
    while (head < lines.length && !lines[head].trim()) head++;
    const m = head < lines.length ? lines[head].match(REPLAY_LINE_RE) : null;
    if (m) {
      const href = safeUrl(m[1]);
      if (href && /^https:\/\//i.test(href)) {
        lines.splice(head, 1);
        while (head < lines.length && !lines[head].trim()) lines.splice(head, 1);
        return {url: href, text: lines.join('\n')};
      }
    }
    return {url: '', text: src};
}

/* 목록 카드 미리보기용 — 재생 줄을 뺀 요약 텍스트. */
export function summaryPreviewText(it){
    return extractReplayUrl(summaryText(it)).text;
}

/* 요약이 있는지 — 초록 점·`요약` 배지·`요약만` 필터는 본문을 받기 전에도
   공용 인덱스의 id 로 알 수 있어야 한다. */
export function hasSummary(it){
    if (!it) return false;
    if (summaryText(it)) return true;
    if (it.isSchedule || it.isCustom) return false;
    return pubIds.has(it.id);
  }

export function itemTitle(it){
    if (!it) return '';
    const rec = sumMap[it.id];
    if (rec && rec.koTitle) return rec.koTitle;
    if (!it.isSchedule && !it.isCustom) {
      const pub = pubRecs[it.id];
      if (pub && pub.koTitle) return pub.koTitle;
    }
    return it.koTitle || it.title || '';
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
    if (!store.setItem(SUM_PREFIX + id, JSON.stringify(rec))) return false;
    sumMap[id] = rec;
    scheduleSync();
    return true;
  }

export function clearSummary(id){
    try { store.removeItem(SUM_PREFIX + id); } catch (e) {}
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
