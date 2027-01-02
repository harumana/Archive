/**
 * 멘겐 백업 목록 — 요약 맨 위에 `[멘겐 재생]`·`[다시 보기]` 링크가 붙어 실제로 영상
 * 백업까지 끝난 멘겐 방송만 담은 `data/mengen-backup.json`(scripts/rebuild_mengen_backup.py
 * 가 요약에서 만든다)을 읽는다. 요약만 있는 멘겐 방송은 여기 들어오지 않는다.
 */

import { APP_VERSION } from '../core/constants.js';
import { safeUrl } from '../core/utils/url.js';
import { fetchJSON } from './api.js';

export const MENGEN_BACKUP_URL = 'data/mengen-backup.json';

let doc = null;
let pending = null;

function cleanText(v){
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
}

function normalizeRow(raw){
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanText(raw.id);
  if (!id) return null;
  const url = safeUrl(raw.url);
  if (!/^https:\/\//i.test(url)) return null;
  return {
    id,
    ch: cleanText(raw.ch),
    date: cleanText(raw.date),
    time: cleanText(raw.time),
    duration: cleanText(raw.duration),
    title: cleanText(raw.title),
    url,
    updatedAt: cleanText(raw.updatedAt)
  };
}

export function normalizeMengenBackup(raw){
  const rows = Array.isArray(raw) ? raw : ((raw && Array.isArray(raw.items)) ? raw.items : []);
  const seen = new Set();
  const items = [];
  rows.forEach(r => {
    const row = normalizeRow(r);
    if (!row || seen.has(row.id)) return;
    seen.add(row.id);
    items.push(row);
  });
  items.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if (a.time !== b.time) return (b.time || '').localeCompare(a.time || '');
    return b.id.localeCompare(a.id);
  });
  return {items};
}

export function loadMengenBackup(force){
  if (doc && !force) return Promise.resolve(doc);
  if (pending && !force) return pending;
  pending = fetchJSON(`${MENGEN_BACKUP_URL}?v=${APP_VERSION}`)
    .then(raw => {
      doc = normalizeMengenBackup(raw);
      return doc;
    })
    .catch(() => {
      if (!doc) doc = {items: []};
      return doc;
    })
    .finally(() => { pending = null; });
  return pending;
}

export function mengenBackupReady(){ return !!doc; }

export function mengenBackupItems(){
  return doc && Array.isArray(doc.items) ? doc.items : [];
}

/** 멤버(채널)별 백업 건수 — [{id, count}], 많은 순. */
export function backupMemberCounts(items){
  const counts = new Map();
  (items || []).forEach(it => {
    const ch = it && it.ch;
    if (!ch) return;
    counts.set(ch, (counts.get(ch) || 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([id, count]) => ({id, count}))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}
