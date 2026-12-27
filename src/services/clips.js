/**
 * Saved external clips (X posts, videos, articles) kept in the inbox.
 */

import { S } from '../core/store.js';
import { scheduleSync } from './drive.js';
import { findItemById } from './library.js';
import { store } from '../core/storage.js';

const CLIP_KEY = 'bg_clips';

/**
 * 재생목록 이전 버전 호환.
 *
 * v2.2.82 이전 링크에는 `playlists` 배열이 없다. 그때는 안 본 링크가 `볼 예정`,
 * 별표한 링크가 `즐겨찾기`에 자동으로 붙어 있었다. 같은 규칙으로 한 번만 채워 넣어
 * 기존에 담아 둔 링크가 어느 목록에서도 사라지지 않게 한다.
 */
export function ensureClipLists(c){
    if (!c || typeof c !== 'object') return false;
    if (Array.isArray(c.playlists)) return false;
    const lists = [];
    if (!c.watched) lists.push('later');
    if (c.starred) lists.push('star');
    c.playlists = lists;
    return true;
  }

export function loadClips(){
    let o = null;
    try { o = JSON.parse(store.getItem(CLIP_KEY) || 'null'); } catch (e) { o = null; }
    if (o && Array.isArray(o.items)) {
      S.clipItems = o.items.filter(x => x && x.id);
      S.clipGone = Array.isArray(o.gone) ? o.gone.filter(x => typeof x === 'string') : [];
    } else if (Array.isArray(o)) {
      S.clipItems = o.filter(x => x && x.id);
      S.clipGone = [];
    } else {
      S.clipItems = [];
      S.clipGone = [];
    }
    let migrated = false;
    S.clipItems.forEach(c => { if (ensureClipLists(c)) migrated = true; });
    if (migrated) saveClips(true);
    return S.clipItems;
  }

export function saveClips(silent){
    try { store.setItem(CLIP_KEY, JSON.stringify({version: 1, items: S.clipItems, gone: S.clipGone})); } catch (e) {}
    if (!silent) scheduleSync();
  }

export function clipById(id){ return S.clipItems.find(c => c.id === id) || null; }

/** 링크의 시청 완료 상태를 바꾼다. 시청 완료로 바뀌면 `볼 예정`(later)에서 자동으로 빼고,
 *  미시청으로 되돌릴 때는 다시 담지 않는다. 즐겨찾기·내 목록은 건드리지 않는다. */
export function toggleClipWatched(id){
    const c = clipById(id);
    if (!c) return false;
    ensureClipLists(c);
    c.watched = !c.watched;
    if (c.watched && Array.isArray(c.playlists)) {
      c.playlists = c.playlists.filter(x => x !== 'later');
    }
    c.updatedAt = new Date().toISOString();
    saveClips();
    return true;
  }

export function mergeClipsPayload(src){
    if (!src) return false;
    const rItems = Array.isArray(src) ? src : (Array.isArray(src.items) ? src.items : []);
    const rGone = Array.isArray(src.gone) ? src.gone.filter(x => typeof x === 'string') : [];
    if (!rItems.length && !rGone.length) return false;
    let touched = false;
    const goneSet = new Set(S.clipGone.concat(rGone));
    if (goneSet.size !== S.clipGone.length) { S.clipGone = Array.from(goneSet); touched = true; }
    const byId = new Map(S.clipItems.map(c => [c.id, c]));
    rItems.forEach(c => {
      if (!c || !c.id || goneSet.has(c.id)) return;
      ensureClipLists(c);
      const mine = byId.get(c.id);
      if (!mine) { byId.set(c.id, c); touched = true; return; }
      if (String(c.updatedAt || '') > String(mine.updatedAt || '')) { byId.set(c.id, c); touched = true; }
    });
    Array.from(byId.keys()).forEach(id => { if (goneSet.has(id)) { byId.delete(id); touched = true; } });
    if (touched) { S.clipItems = Array.from(byId.values()); saveClips(true); }
    return touched;
  }

export function todoIds(){
    const out = [];
    try {
      for (const k of store.keys()) {
        if (k && k.indexOf('todo_') === 0 && store.getItem(k) === '1') out.push(k.slice(5));
      }
    } catch (e) {}
    return out;
  }

function itemsByIds(ids){
    const out = [];
    ids.forEach(id => { const it = findItemById(id); if (it) out.push(it); });
    out.sort((a, b) => (String(b.date || '') + (b.time || '')).localeCompare(String(a.date || '') + (a.time || '')));
    return out;
  }

export function todoItems(){ return itemsByIds(todoIds()); }

export function starIds(){
    const out = [];
    try {
      for (const k of store.keys()) {
        if (k && k.indexOf('star_') === 0 && store.getItem(k) === '1') out.push(k.slice(5));
      }
    } catch (e) {}
    return out;
  }

export function starItems(){ return itemsByIds(starIds()); }
