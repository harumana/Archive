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
import { ensureSongSearchIndex, songTitlesMatching } from './search.js';
import { store } from '../core/storage.js';

export const SEG_PREFIX = 'seg_';

/* 재생 불가 영상 — 서버 목록(data/unplayable-videos.json)과 플레이어가 YouTube iframe
   오류(100·101·150 등)를 만나 이 기기에 기억해 둔 목록을 함께 본다. */
const UNPLAYABLE_KEY = 'unplayable_vids_v1';
let localUnplayableSet = null;

function localUnplayable(){
    if (localUnplayableSet) return localUnplayableSet;
    try {
      const arr = JSON.parse(store.getItem(UNPLAYABLE_KEY) || '[]');
      localUnplayableSet = new Set(Array.isArray(arr) ? arr.filter(x => typeof x === 'string' && x) : []);
    } catch (e) { localUnplayableSet = new Set(); }
    return localUnplayableSet;
  }

export function isVideoUnplayable(vid){
    if (!vid) return false;
    if (localUnplayable().has(vid)) return true;
    if (S.unplayableVids && Object.prototype.hasOwnProperty.call(S.unplayableVids, vid)) return true;
    const meta = S.setlistMeta && S.setlistMeta[vid];
    return !!(meta && meta.unplayable === true);
  }

/** 플레이어가 실제로 만난 재생 불가 오류를 이 기기에 기록한다. 새로 기록했으면 true. */
export function markVideoUnplayable(vid){
    if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(String(vid))) return false;
    if (isVideoUnplayable(vid)) return false;
    const set = localUnplayable();
    set.add(vid);
    try { store.setItem(UNPLAYABLE_KEY, JSON.stringify(Array.from(set))); } catch (e) {}
    return true;
  }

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
    loadSongReadings();
    if (S.setlistMap) return Promise.resolve(S.setlistMap);
    if (S.setlistPromise) return S.setlistPromise;
    S.setlistPromise = Promise.all([
      fetch('data/setlists.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(SHARED_SETLIST_URL, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch('data/unplayable-videos.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)
    ])
      .then(([d, sh, un]) => {
        S.setlistMap = (d && d.videos) || {};
        S.setlistMeta = (d && d.meta) || {};
        S.unplayableVids = (un && un.videos && typeof un.videos === 'object') ? un.videos : {};
        if (d && Array.isArray(d.members) && d.members.length) mechaMembers = d.members;
        if (sh && sh.ok && Array.isArray(sh.rows)) mergeSharedRows(sh.rows);

        requestRender();
        return S.setlistMap;
      })
      .catch(() => { S.setlistMap = {}; S.unplayableVids = {}; return S.setlistMap; });
    return S.setlistPromise;
  }

export function setlistsOf(vid){ return (S.setlistMap && vid && S.setlistMap[vid]) || []; }

/* Setlist 화면에 들어올 때 곡 읽기 인덱스를 한 번만 지연 로드한다.
 * 도착하면 검색어가 이미 입력돼 있어도 다시 그려서 한자 곡명이 바로 걸리게 한다. */
let songReadingsAsked = false;

function loadSongReadings(){
    if (songReadingsAsked) return;
    songReadingsAsked = true;
    ensureSongSearchIndex().then(m => { if (m) requestRender(); }).catch(() => {});
  }

export function setlistHay(id){
    const arr = setlistsOf(id);
    if (!arr.length) return '';
    return arr.map(s => (s.title || '') + ' ' + (s.orig || '')).join(' ');
  }

/** 이 방송 세트리스트의 곡명·원곡명이 검색어에 걸리는지 — 한자 곡명은 한글 읽기로도 비교한다.
 *  곡 카드 본문 hay 에 읽기를 붙이면 hay 가 길어져 검색이 느려져, 읽기 비교는 짧은 문자열로 따로 한다. */
export function setlistSongMatch(id, terms){
    if (!terms || !terms.length) return true;
    // 읽기 비교는 한글·가나 검색어에만 필요하다(한자·영문 검색어는 제목 그대로 걸린다).
    const q0 = String(terms[0] || '');
    if (!/[가-힣]/.test(q0) && !/[\u3040-\u30ff]/.test(q0)) return false;
    const arr = setlistsOf(id);
    if (!arr.length) return false;
    const songHits = songTitlesMatching(q0);
    if (!songHits.size) return false;
    return arr.some(s => songHits.has(String((s && s.title) || '').trim()) || songHits.has(String((s && s.orig) || '').trim()));
  }

let segCounts = null;

function rebuildSegCounts(){
    segCounts = new Map();
    try {
      for (const k of store.keys()) {
        if (!k || k.indexOf(SEG_PREFIX) !== 0) continue;
        let o = null;
        try { o = JSON.parse(store.getItem(k) || 'null'); } catch (e) { o = null; }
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
    try { o = JSON.parse(store.getItem(SEG_PREFIX + vid) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || !Array.isArray(o.items)) return {items: []};
    return o;
  }

export function userSegsOf(vid){ return segRecOf(vid).items.filter(s => s && s.id && !s.deletedAt); }

function writeSegRec(vid, items, sync){
    if (!vid) return false;
    const clean = items.filter(s => s && s.id).slice(0, 200);
    if (!store.setItem(SEG_PREFIX + vid, JSON.stringify({v: 1, updatedAt: new Date().toISOString(), items: clean}))) return false;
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
