/**
 * Item repository: assembles the visible item list from loaded channels, guests,
 * and custom videos, and owns the per-item user flags (watched/todo/star/memo).
 */

import { S } from '../core/store.js';
import { normHex } from '../core/utils/color.js';
import { customFallbackThumb, isExternalManual } from '../core/utils/format.js';
import { customVideoById, liveCustomVideos, manualAugmentItem, manualItem } from './custom-videos.js';
import { matchItem } from './channel-model.js';
import { scheduleSync } from './drive.js';
import { photoMap } from './photos.js';
import { store } from '../core/storage.js';

const DARK_MQ = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function prefersDark(){ return !!(DARK_MQ && DARK_MQ.matches); }

/** 예고·직접 넣은 일정 카드의 왼쪽 세로 바 색 — 그 채널(라이버)의 공식 컬러. */
export function schedColorOf(it){
    let ch = it && it.ch ? S.chMap[it.ch] : null;
    if (!ch && it && Array.isArray(it.targets)) {
      const tid = it.targets.find(id => S.chMap[id]);
      if (tid) ch = S.chMap[tid];
    }
    return normHex(ch && ch.color) || '';
  }

/** 사진이 없어 흰 카드로 대신 그리는 항목인가 (예고 · 사진 없는 일정). */
export function isSchedFallbackThumb(it){
    if (!it) return false;
    if (it.isCustom) return !memoShotsOf(it).length && !it.customImg && !it.thumb && !it.videoId;
    if (it.isSchedule) return !it.thumb && !it.videoId;
    if (isExternalManual(it)) return !it.manualThumb && !it.thumb;
    return false;
  }

/** 그날을 대표할 실제 사진이 있는가 — 없으면 달력은 예고 카드로 그린다. */
export function hasRealThumb(it){
    if (!it) return false;
    if (it.isCustom || it.isSchedule || isExternalManual(it)) return !isSchedFallbackThumb(it);
    return true;
  }

/** 비공개(멤버십 전용 등) 표시를 붙인 방송인가 — 카드 썸네일을 뿌옇게 하고 '비공개' 뱃지를 단다. */
export function isPrivateItem(it){
    return !!(it && it.private === true);
  }

const PRIV_LOCK_SVG = '<svg class="priv-lock" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.3" y="5.3" width="7.4" height="5.1" rx="1.1"/><path d="M4 5.3V3.7a2 2 0 0 1 4 0v1.6"/></svg>';

/** 우상단 미니 뱃지 — 작은 단색 선 자물쇠 + '비공개' (시안 C). */
export function privateBadgeHtml(){
    return `<span class="priv-badge">${PRIV_LOCK_SVG}비공개</span>`;
  }

export function thumbSrc(it){

    if (it && it.isCustom) {
      const shots = memoShotsOf(it);
      if (shots.length) return shots[0];
    }
    if (it && it.customImg) return it.customImg;
    if (it && it.manual && it.manualThumb) return it.manualThumb;
    if (it && it.thumb) return it.thumb;
    if (it && it.videoId) return `https://i.ytimg.com/vi/${encodeURIComponent(it.videoId)}/mqdefault.jpg`;
    if (it && (it.isCustom || it.isSchedule || isExternalManual(it))) return customFallbackThumb(it, schedColorOf(it), prefersDark());
    return `https://i.ytimg.com/vi/${encodeURIComponent(it.id)}/mqdefault.jpg`;
  }

function hydrateCustom(obj){
    if (!obj || !obj.id) return obj;
    const ph = photoMap.get(obj.id);
    if (!ph || !ph.imgs || !ph.imgs.length) return obj;
    return Object.assign({}, obj, {imgs: ph.imgs, customImg: ''});
  }

export function getCustomItems(){
    const arr = [];
    for (const k of store.keys()) {
      if (k && k.startsWith('custom_ev_')) {
        try {
          const obj = JSON.parse(store.getItem(k) || 'null');
          if (obj && obj.id) arr.push(hydrateCustom(obj));
        } catch (e) {}
      }
    }
    return arr;
  }

function hhmmToMin(t){
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    return m ? (Number(m[1]) * 60 + Number(m[2])) : null;
  }

function scheduleMatchedByReal(sc, realList){
    if (!sc) return false;
    /* 지금 화면에 보이는 실제 방송만 일정 카드를 대신한다. 다른 채널에만 걸리는 실제 항목으로
       일정을 지우면 이 화면에서는 둘 다 사라진다 — 예: 2026-12-20 미유코미VR은 게스트
       색인이 `reo`·`isumi`(기본 채널 id)로 적혀, 커스텀 레오 채널만 켜 둔 프리셋에서 그대로
       빠졌다. */
    if (sc.videoId && realList.some(v => v && v.id === sc.videoId && !v.isCustom && !v.isSchedule && matchItem(v))) return true;
    const scChs = new Set([sc.ch].concat(Array.isArray(sc.targets) ? sc.targets : []).filter(Boolean));
    // 외부 대회·스크림처럼 방송이 아닌 예고는 같은 날 다른 방송으로 지우지 않고, 제목 키워드가 맞을 때만 지운다.
    const scMin = sc.noTimeMatch ? null : hhmmToMin(sc.time);
    const kws = Array.isArray(sc.matchKeywords) ? sc.matchKeywords.map(k => String(k).toLowerCase()) : [];
    return realList.some(v => {
      if (!v || v.isCustom || v.isSchedule) return false;
      if (v.date !== sc.date) return false;
      if (!matchItem(v)) return false;
      const vChHit = scChs.has(v.ch) || (Array.isArray(v.guests) && v.guests.some(g => scChs.has(g)));
      if (!vChHit) return false;
      const vMin = hhmmToMin(v.time);
      if (scMin != null && vMin != null && Math.abs(vMin - scMin) <= 90) return true;
      if (kws.length) {
        const ttl = String(v.title || '').toLowerCase();
        if (kws.some(k => ttl.includes(k))) return true;
      }
      return false;
    });
  }

/* 내 화면에서만 숨긴 공용 예정 일정 id — 공용 data/schedules.json 은 건드리지 않고
   이 브라우저의 store 에만 둔다(드라이브 백업 키 규칙 밖이라 다른 기기에는 번지지 않는다). */
const HIDDEN_SCHED_KEY = 'hidden_sched_ids';

export function hiddenSchedIds(){
    try {
      const a = JSON.parse(store.getItem(HIDDEN_SCHED_KEY) || '[]');
      return Array.isArray(a) ? a.filter(x => typeof x === 'string' && x) : [];
    } catch (e) { return []; }
  }

export function isSchedHidden(id){
    return !!id && hiddenSchedIds().includes(id);
  }

export function hideSched(id){
    if (!id) return false;
    const a = hiddenSchedIds();
    if (!a.includes(id)) a.push(id);
    store.setItem(HIDDEN_SCHED_KEY, JSON.stringify(a.slice(-200)));
    return true;
  }

export function restoreSched(id){
    const a = hiddenSchedIds().filter(x => x !== id);
    if (a.length) store.setItem(HIDDEN_SCHED_KEY, JSON.stringify(a));
    else store.removeItem(HIDDEN_SCHED_KEY);
    return true;
  }

export function restoreAllScheds(){
    store.removeItem(HIDDEN_SCHED_KEY);
  }

/** 지금 공용 일정 목록에 남아 있는 숨긴 일정들(복원용). */
export function hiddenSchedules(){
    const set = new Set(hiddenSchedIds());
    if (!set.size) return [];
    return (Array.isArray(S.schedules) ? S.schedules : []).filter(sc => sc && sc.id && set.has(sc.id));
  }

function activeSchedules(realList){
    const hidden = new Set(hiddenSchedIds());
    const list = Array.isArray(S.schedules) ? S.schedules : [];
    return list.filter(sc => sc && sc.id && !hidden.has(sc.id) && !scheduleMatchedByReal(sc, realList));
  }

export function allItems(){
    const memo = getCustomItems();
    const live = liveCustomVideos();
    let base;
    if (!live.length) {
      base = Array.from(S.items.values());
    } else {

      const rest = new Map(live.map(v => [v.id, v]));
      base = [];
      S.items.forEach((it, id) => {
        const v = rest.get(id);
        if (!v) { base.push(it); return; }
        rest.delete(id);
        base.push(manualAugmentItem(it, v));
      });
      rest.forEach(v => base.push(manualItem(v)));
    }
    const scheds = activeSchedules(base);
    const out = scheds.length ? base.concat(scheds) : base;
    return memo.length ? out.concat(memo) : out;
  }

export function findItemById(id){
    const v = customVideoById(id);
    const local = S.items.get(id);
    if (local) return v ? manualAugmentItem(local, v) : local;
    if (v) return manualItem(v);
    const sched = (Array.isArray(S.schedules) ? S.schedules : []).find(x => x && x.id === id);
    if (sched) return sched;
    return getCustomItems().find(x => x.id === id);
  }

export function isWatched(id){ return store.getItem('watched_' + id) === '1'; }

export function isTodo(id){ return store.getItem('todo_' + id) === '1'; }

export function isStar(id){ return store.getItem('star_' + id) === '1'; }

export function getMemo(id){ return store.getItem('memo_' + id) || ''; }

export function getTs(id){ return store.getItem('ts_' + id) || ''; }

export function toggleWatched(id){
    if (isWatched(id)) store.removeItem('watched_' + id);
    else { store.setItem('watched_' + id, '1'); store.removeItem('todo_' + id); }
    scheduleSync();
  }

export function toggleTodo(id){
    if (isTodo(id)) store.removeItem('todo_' + id);
    else store.setItem('todo_' + id, '1');
    scheduleSync();
  }

export function toggleStar(id){
    if (isStar(id)) store.removeItem('star_' + id);
    else store.setItem('star_' + id, '1');
    scheduleSync();
  }

const FAV_SERIES_KEY = 'bg_fav_series';

export function pinIcon(on){
    return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M6.1 1.9h3.8"/>' +
      '<path d="M7 1.9v4.3L4.7 9.1h6.6L9 6.2V1.9"' + (on ? ' fill="currentColor" fill-opacity=".2"' : '') + '/>' +
      '<path d="M8 9.1v5"/>' +
      '</svg>';
  }

export function favSeries(){
    try {
      const a = JSON.parse(store.getItem(FAV_SERIES_KEY) || '[]');
      return Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
    } catch (e) { return []; }
  }

export function toggleFavSeries(key){
    const a = favSeries();
    const i = a.indexOf(key);
    if (i >= 0) a.splice(i, 1); else a.push(key);
    try { store.setItem(FAV_SERIES_KEY, JSON.stringify(a.slice(-400))); } catch (e) {}
    scheduleSync();
    return i < 0;
  }

export function extractHashtags(str){
    return (str || '').match(/#[0-9A-Za-z가-힣ぁ-んァ-ヶ一-龥_]+/g) || [];
  }

export function memoShotsOf(it){
    if (!it || !it.isCustom) return [];
    const ph = photoMap.get(it.id);
    if (ph && ph.imgs && ph.imgs.length) return ph.imgs;
    if (Array.isArray(it.imgs) && it.imgs.length) return it.imgs;
    return it.customImg ? [it.customImg] : [];
  }
