/**
 * Saved external clips (X posts, videos, articles) kept in the inbox.
 */

import { S } from '../core/store.js';
import { scheduleSync } from './drive.js';
import { findItemById } from './library.js';

const CLIP_KEY = 'bg_clips';

export function loadClips(){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null'); } catch (e) { o = null; }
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
    return S.clipItems;
  }

export function saveClips(silent){
    try { localStorage.setItem(CLIP_KEY, JSON.stringify({version: 1, items: S.clipItems, gone: S.clipGone})); } catch (e) {}
    if (!silent) scheduleSync();
  }

export function clipById(id){ return S.clipItems.find(c => c.id === id) || null; }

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
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('todo_') === 0 && localStorage.getItem(k) === '1') out.push(k.slice(5));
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
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('star_') === 0 && localStorage.getItem(k) === '1') out.push(k.slice(5));
      }
    } catch (e) {}
    return out;
  }

export function starItems(){ return itemsByIds(starIds()); }
