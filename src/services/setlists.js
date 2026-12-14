/**
 * Shared setlists: the Google Sheet mirror, user-created segments, and the
 * per-channel subscription sync used by both presets.
 */

import { builtinEnabled, isOguUser } from '../core/presets.js';
import { S } from '../core/store.js';
import { chObj } from './channel-model.js';
import { customChannels } from './channels.js';
import { scheduleSync } from './drive.js';
import { requestRender } from '../core/bus.js';

export const SEG_PREFIX = 'seg_';

const SHARED_SETLIST_URL = 'https://script.google.com/macros/s/AKfycbz7O2IU-3v-fSvmzrHx7Tq9nNaBNDNmHxIDOLUmsR7tc6l6wfR7b9GgGfkYdeTw-p8/exec';

export let mechaMembers = [];

function mergeSharedRows(rows){
    if (!Array.isArray(rows) || !S.setlistMap) return;
    rows.forEach(r => {
      if (!r || !r.videoId || !r.title) return;
      const vid = String(r.videoId).trim();
      const arr = S.setlistMap[vid] || (S.setlistMap[vid] = []);
      const rid = String(r.id || '');
      const st = Number(r.start) || 0;
      const en = (r.end === '' || r.end == null) ? null : Number(r.end);
      if (rid && arr.some(x => x.id === rid)) return;
      if (arr.some(x => x.title === String(r.title).trim() && Number(x.start || 0) === st)) return;
      arr.push({
        id: rid, title: String(r.title).trim(), orig: String(r.orig || '').trim(),
        start: st, end: en, singers: String(r.singers || '').trim(), shared: true
      });
    });
  }

function pushSharedSetlist(payload){
    if (!SHARED_SETLIST_URL) return;
    try {
      fetch(SHARED_SETLIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch (e) {}
  }

let subsTimer = null;

function subsWho(){ return isOguUser() ? 'ogu' : 'jjoo'; }

function subsCustomList(){
    return customChannels().map(c => ({
      id: c.id, channelId: c.channelId, name: c.name || '', handle: c.handle || '',
      color: c.color || '', isUnit: !!c.isUnit
    }));
  }

function pushSubsNow(){
    if (!SHARED_SETLIST_URL || !builtinEnabled()) return;
    pushSharedSetlist({
      action: 'sync_subs', who: subsWho(),
      channels: Array.isArray(S.fav) ? S.fav.slice(0) : [],
      customChannels: subsCustomList(),
      updatedAt: new Date().toISOString()
    });
  }

export function scheduleSubsSync(){
    if (!S.subsBooted || !builtinEnabled()) return;
    clearTimeout(subsTimer);
    subsTimer = setTimeout(pushSubsNow, 1500);
  }

export function ensureSetlists(){
    if (S.setlistMap) return Promise.resolve(S.setlistMap);
    if (S.setlistPromise) return S.setlistPromise;
    S.setlistPromise = Promise.all([
      fetch('data/setlists.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(SHARED_SETLIST_URL, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)
    ])
      .then(([d, sh]) => {
        S.setlistMap = (d && d.videos) || {};
        S.setlistMeta = (d && d.meta) || {};
        if (d && Array.isArray(d.members) && d.members.length) mechaMembers = d.members;
        if (sh && sh.ok && Array.isArray(sh.rows)) mergeSharedRows(sh.rows);

        requestRender();
        return S.setlistMap;
      })
      .catch(() => { S.setlistMap = {}; return S.setlistMap; });
    return S.setlistPromise;
  }

export function setlistsOf(vid){ return (S.setlistMap && vid && S.setlistMap[vid]) || []; }

export function setlistHay(id){
    const arr = setlistsOf(id);
    if (!arr.length) return '';
    return arr.map(s => (s.title || '') + ' ' + (s.orig || '')).join(' ');
  }

let segCounts = null;

function rebuildSegCounts(){
    segCounts = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(SEG_PREFIX) !== 0) continue;
        let o = null;
        try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { o = null; }
        const n = (o && Array.isArray(o.items)) ? o.items.filter(s => s && s.id && !s.deletedAt).length : 0;
        if (n) segCounts.set(k.slice(SEG_PREFIX.length), n);
      }
    } catch (e) { segCounts = new Map(); }
    return segCounts;
  }

function segCount(vid){
    if (!segCounts) rebuildSegCounts();
    return segCounts.get(vid) || 0;
  }

export function hasSetlist(it){
    if (!it || !it.id) return false;
    return setlistsOf(it.id).length > 0 || segCount(it.id) > 0;
  }

const SETLIST_TAG = '<span class="tag setlist" title="Setlist 있음">Setlist</span>';

export function segRecOf(vid){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(SEG_PREFIX + vid) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || !Array.isArray(o.items)) return {items: []};
    return o;
  }

export function userSegsOf(vid){ return segRecOf(vid).items.filter(s => s && s.id && !s.deletedAt); }

function writeSegRec(vid, items, sync){
    if (!vid) return false;
    const clean = items.filter(s => s && s.id).slice(0, 200);
    try { localStorage.setItem(SEG_PREFIX + vid, JSON.stringify({v: 1, updatedAt: new Date().toISOString(), items: clean})); }
    catch (e) { return false; }
    if (segCounts) {
      const n = clean.filter(s => !s.deletedAt).length;
      if (n) segCounts.set(vid, n); else segCounts.delete(vid);
    }
    if (sync !== false) scheduleSync();
    return true;
  }

export function saveUserSeg(vid, seg){
    const items = segRecOf(vid).items.slice();
    const now = new Date().toISOString();
    const i = items.findIndex(s => s && s.id === seg.id);
    if (i >= 0) items[i] = Object.assign({}, items[i], seg, {updatedAt: now, deletedAt: ''});
    else items.push(Object.assign({}, seg, {updatedAt: now}));
    const ok = writeSegRec(vid, items);
    if (ok) {
      const it = S.items.get(vid) || null;
      const singer = it ? (chObj(it).name || '') : '';
      pushSharedSetlist({
        action: 'upsert', id: seg.id, videoId: vid, title: seg.title || '',
        orig: seg.orig || '', start: seg.start || 0, end: seg.end == null ? '' : seg.end,
        singers: singer, addedBy: isOguUser() ? 'ogu' : 'jjoo', updatedAt: now
      });
    }
    return ok;
  }

export function deleteUserSeg(vid, id){
    const now = new Date().toISOString();
    const items = segRecOf(vid).items.map(s => (s && s.id === id) ? Object.assign({}, s, {deletedAt: now, updatedAt: now}) : s);
    const ok = writeSegRec(vid, items);
    if (ok) pushSharedSetlist({ action: 'delete', id: id });
    return ok;
  }

export function mergeUserSegs(vid, remoteItems){
    if (!vid || !Array.isArray(remoteItems) || !remoteItems.length) return false;
    const rec = segRecOf(vid);
    const byId = new Map(rec.items.filter(s => s && s.id).map(s => [s.id, s]));
    let changed = false;
    remoteItems.forEach(r => {
      if (!r || !r.id) return;
      const mine = byId.get(r.id);
      if (!mine || String(r.updatedAt || '') > String(mine.updatedAt || '')) { byId.set(r.id, r); changed = true; }
    });
    if (changed) writeSegRec(vid, Array.from(byId.values()), false);
    return changed;
  }
