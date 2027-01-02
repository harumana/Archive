/**
 * 보관함 재생목록(Playlist) 저장소.
 *
 * - 기본 목록 `볼 예정`(later) · `즐겨찾기`(star) 는 예전 저장 키를 그대로 쓴다.
 *   방송은 `todo_<id>` / `star_<id>`, 링크는 클립 레코드의 `playlists` 배열.
 *   그래서 v2.2.82 이전 백업·기기 데이터도 그대로 살아난다.
 * - 사용자가 만든 목록은 `bg_playlists` 한 키에
 *   `{version:1, lists:[{id,name,createdAt,items:[{k,at}]}]}` 로 저장한다
 *   (`bg_` 접두사라 드라이브 백업·동기화에 자동으로 실린다).
 * - 항목 키는 `v:<영상ID>`(방송) 또는 `c:<클립ID>`(링크).
 */

import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import { scheduleSync } from './drive.js';
import { saveClips } from './clips.js';
import { findItemById } from './library.js';

export const PL_KEY = 'bg_playlists';
export const DEFAULT_LISTS = [
  {id: 'later', name: '볼 예정'},
  {id: 'star', name: '즐겨찾기'},
  /* 보관함 기본 폴더(링크 전용) — 클립 레코드의 playlists 배열에만 담긴다. */
  {id: 'mengen-backup', name: '멘겐 백업'},
  {id: 'multiview', name: '멀티뷰 모아보기'}
];

export function isDefaultList(id){ return id === 'later' || id === 'star'; }

/* 링크만 담는 기본 폴더(멘겐 백업 · 멀티뷰 모아보기) — 방송(todo_/star_) 키 없이
   클립 레코드의 playlists 에만 실린다(드라이브 백업 bg_clips 그대로 호환). */
export function isClipList(id){ return id === 'mengen-backup' || id === 'multiview'; }

export function customLists(){
    return Array.isArray(S.playlists) ? S.playlists : [];
  }

export function customList(id){
    return customLists().find(l => l.id === id) || null;
  }

export function playlistExists(id){
    return isDefaultList(id) || isClipList(id) || !!customList(id);
  }

export function playlistName(id){
    const d = DEFAULT_LISTS.find(x => x.id === id);
    if (d) return d.name;
    const l = customList(id);
    return l ? l.name : '';
  }

export function loadPlaylists(){
    let o = null;
    try { o = JSON.parse(store.getItem(PL_KEY) || 'null'); } catch (e) { o = null; }
    const lists = [];
    if (o && Array.isArray(o.lists)) {
      o.lists.forEach(l => {
        if (!l || !l.id || isDefaultList(l.id) || isClipList(l.id) || typeof l.name !== 'string' || !l.name.trim()) return;
        const items = Array.isArray(l.items)
          ? l.items.filter(x => x && typeof x.k === 'string' && /^[vc]:/.test(x.k))
              .map(x => ({k: x.k, at: typeof x.at === 'string' ? x.at : ''}))
          : [];
        lists.push({id: String(l.id), name: l.name.trim().slice(0, 40), createdAt: l.createdAt || '', items});
      });
    }
    S.playlists = lists;
    return lists;
  }

export function savePlaylists(silent){
    try { store.setItem(PL_KEY, JSON.stringify({version: 1, lists: customLists()})); } catch (e) {}
    if (!silent) scheduleSync();
  }

function cleanName(raw){
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  }

function newListId(){
    let id;
    do { id = 'pl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); } while (playlistExists(id));
    return id;
  }

export function createPlaylist(rawName){
    const name = cleanName(rawName);
    if (!name) return null;
    loadPlaylists();
    const l = {id: newListId(), name, createdAt: new Date().toISOString(), items: []};
    S.playlists.push(l);
    savePlaylists();
    return l;
  }

export function renamePlaylist(id, rawName){
    const l = customList(id);
    const name = cleanName(rawName);
    if (!l || !name) return false;
    l.name = name;
    savePlaylists();
    return true;
  }

export function deletePlaylist(id){
    if (!customList(id)) return false;
    S.playlists = customLists().filter(l => l.id !== id);
    let touched = false;
    (S.clipItems || []).forEach(c => {
      if (Array.isArray(c.playlists) && c.playlists.includes(id)) {
        c.playlists = c.playlists.filter(x => x !== id);
        touched = true;
      }
    });
    if (touched) saveClips(true);
    savePlaylists();
    return true;
  }

/* ---------- 목록 안의 항목 ---------- */

export function clipHasList(c, listId){
    return !!(c && Array.isArray(c.playlists) && c.playlists.includes(listId));
  }

export function listVideoKeys(listId){
    if (isClipList(listId)) return [];
    if (isDefaultList(listId)) {
      const prefix = listId === 'later' ? 'todo_' : 'star_';
      const out = [];
      try {
        for (const k of store.keys()) {
          if (k && k.indexOf(prefix) === 0 && store.getItem(k) === '1') out.push(k.slice(prefix.length));
        }
      } catch (e) {}
      return out;
    }
    const l = customList(listId);
    return l ? l.items.filter(x => x.k.indexOf('v:') === 0).map(x => x.k.slice(2)) : [];
  }

export function listClipIds(listId){
    return (S.clipItems || []).filter(c => clipHasList(c, listId)).map(c => c.id);
  }

export function isInList(listId, key){
    if (!key) return false;
    if (key.indexOf('c:') === 0) {
      const c = (S.clipItems || []).find(x => x.id === key.slice(2));
      return clipHasList(c, listId);
    }
    if (key.indexOf('v:') === 0) {
      const id = key.slice(2);
      if (isClipList(listId)) return false;
      if (isDefaultList(listId)) {
        const prefix = listId === 'later' ? 'todo_' : 'star_';
        return store.getItem(prefix + id) === '1';
      }
      const l = customList(listId);
      return !!l && l.items.some(x => x.k === key);
    }
    return false;
  }

/** 항목(키)을 목록에 담는다. 새로 담았으면 true. */
export function addToList(listId, key){
    if (!key || !playlistExists(listId)) return false;
    if (key.indexOf('c:') === 0) {
      const c = (S.clipItems || []).find(x => x.id === key.slice(2));
      if (!c) return false;
      if (!Array.isArray(c.playlists)) c.playlists = [];
      if (c.playlists.includes(listId)) return false;
      c.playlists.push(listId);
      c.starred = c.playlists.includes('star');
      c.updatedAt = new Date().toISOString();
      saveClips();
      return true;
    }
    if (key.indexOf('v:') !== 0) return false;
    if (isClipList(listId)) return false;
    const id = key.slice(2);
    if (isDefaultList(listId)) {
      const k = (listId === 'later' ? 'todo_' : 'star_') + id;
      if (store.getItem(k) === '1') return false;
      store.setItem(k, '1');
      scheduleSync();
      return true;
    }
    const l = customList(listId);
    if (!l || l.items.some(x => x.k === key)) return false;
    l.items.push({k: key, at: new Date().toISOString()});
    savePlaylists();
    return true;
  }

/** 항목(키)을 목록에서 뺀다. 빠졌으면 true. 링크 레코드 자체는 지우지 않는다. */
export function removeFromList(listId, key){
    if (!key) return false;
    if (key.indexOf('c:') === 0) {
      const c = (S.clipItems || []).find(x => x.id === key.slice(2));
      if (!c || !Array.isArray(c.playlists) || !c.playlists.includes(listId)) return false;
      c.playlists = c.playlists.filter(x => x !== listId);
      c.starred = c.playlists.includes('star');
      c.updatedAt = new Date().toISOString();
      saveClips();
      return true;
    }
    if (key.indexOf('v:') !== 0) return false;
    if (isClipList(listId)) return false;
    const id = key.slice(2);
    if (isDefaultList(listId)) {
      const k = (listId === 'later' ? 'todo_' : 'star_') + id;
      if (store.getItem(k) !== '1') return false;
      store.removeItem(k);
      scheduleSync();
      return true;
    }
    const l = customList(listId);
    if (!l) return false;
    const before = l.items.length;
    l.items = l.items.filter(x => x.k !== key);
    if (l.items.length === before) return false;
    savePlaylists();
    return true;
  }

function clipSortKey(c){
    const iso = String(c.addedAt || c.updatedAt || '');
    return iso.replace('T', ' ').slice(0, 16);
  }

/** 목록 안의 방송·링크를 최신순으로 섞어 돌려준다. */
export function playlistEntries(listId){
    const out = [];
    const seen = new Set();
    listVideoKeys(listId).forEach(id => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      const it = findItemById(id);
      if (!it) return;
      out.push({
        type: 'video', key: 'v:' + id, id, item: it,
        sort: `${String(it.date || '')} ${String(it.time || '00:00').slice(0, 5)}`.trim()
      });
    });
    listClipIds(listId).forEach(cid => {
      const c = (S.clipItems || []).find(x => x.id === cid);
      if (!c) return;
      out.push({type: 'link', key: 'c:' + c.id, id: c.id, clip: c, sort: clipSortKey(c)});
    });
    out.sort((a, b) => String(b.sort).localeCompare(String(a.sort)));
    return out;
  }

export function playlistCounts(listId){
    const entries = playlistEntries(listId);
    let video = 0, link = 0;
    entries.forEach(e => { if (e.type === 'video') video++; else link++; });
    return {total: entries.length, video, link};
  }

/** 목록에 담긴 방송 중 아직 방송 인덱스에 없는 수 — 있으면 전체 채널을 불러온다. */
export function missingVideoCount(){
    const ids = new Set();
    listVideoKeys('later').forEach(id => ids.add(id));
    listVideoKeys('star').forEach(id => ids.add(id));
    customLists().forEach(l => l.items.forEach(x => { if (x.k.indexOf('v:') === 0) ids.add(x.k.slice(2)); }));
    let n = 0;
    ids.forEach(id => { if (!findItemById(id)) n++; });
    return n;
  }

/** 담은 항목 전체 수 (홈 상단 요약용 — 중복 목록에 담긴 항목은 한 번만). */
export function inboxTotalCount(){
    const seen = new Set();
    listVideoKeys('later').forEach(id => seen.add('v:' + id));
    listVideoKeys('star').forEach(id => seen.add('v:' + id));
    customLists().forEach(l => l.items.forEach(x => seen.add(x.k)));
    (S.clipItems || []).forEach(c => { if (Array.isArray(c.playlists) && c.playlists.length) seen.add('c:' + c.id); });
    return seen.size;
  }
