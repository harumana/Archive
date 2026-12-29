/**
 * Item repository: assembles the visible item list from loaded channels, guests,
 * and custom videos, and owns the per-item user flags (watched/todo/star/memo).
 */

import { S } from '../core/store.js';
import { normHex } from '../core/utils/color.js';
import { customFallbackThumb, isExternalManual } from '../core/utils/format.js';
import { isItemLive } from '../core/live-now.js';
import { customVideoById, liveCustomVideos, manualAugmentItem, manualItem } from './custom-videos.js';
import { getCalendarExtLiveItems } from './ext-live.js';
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

/** 스크랩 카드 왼쪽 3px 세로 바 색 — 채널 공식 컬러, FAC2RS 는 멤버 컬러(둘이면 반반). */
export function scrapColorOf(it, facMems){
    const mems = Array.isArray(facMems) ? facMems : [];
    if (mems.length >= 2) {
      return `linear-gradient(180deg, ${mems[0].color} 0 50%, ${mems[1].color} 50% 100%)`;
    }
    if (mems.length === 1) return mems[0].color;
    return schedColorOf(it) || 'var(--line)';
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

/** `calOnly` — 캘린더 calEmoji 배지로만 보이는 항목(스크랩 목록·검색·개수에서는 숨김). */
export function isCalOnlyItem(it){
    return !!(it && it.calOnly === true);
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
    if (it && (it.isCustom || it.isSchedule || isExternalManual(it))) return customFallbackThumb(it, schedColorOf(it), prefersDark(), isItemLive(it));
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

/* 오늘(KST) — 지난 예고인지 가르는 데만 쓴다. */
function kstToday(){
    const k = new Date(Date.now() + 9 * 3600 * 1000);
    const p = n => String(n).padStart(2, '0');
    return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}`;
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
    /* 날짜가 지난 '시간 미정' 예고(예: 12/25 마나 크리스마스 방송 22~23시쯤 시작 예정 — 실제 방송은
       22:02 에 「クリパ」로 올라와 제목 키워드 クリスマス 가 안 맞았다)는 시각 비교도 키워드도
       맞지 않아 예고 카드가 실제 방송 옆에 그대로 남았다. 지난 날짜라면 그날 그 채널 방송이
       하나라도 잡혔을 때 예고가 실현된 것으로 본다. 오늘·미래 예고에는 쓰지 않는다. */
    const scDate = String(sc.date || '');
    const pastDate = /^\d{4}-\d{2}-\d{2}$/.test(scDate) && scDate < kstToday();
    const timeUnknown = !sc.noTimeMatch && scMin == null;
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
      if (pastDate && timeUnknown) return true;
      return false;
    });
  }

function activeSchedules(realList){
    const list = Array.isArray(S.schedules) ? S.schedules : [];
    return list.filter(sc => sc && sc.id && !scheduleMatchedByReal(sc, realList));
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
    const withMemo = memo.length ? out.concat(memo) : out;
    /* Live Now > Favorites 에서 잡힌 외부 채널 커버·콜라보(예정/진행 중)를 달력에 임시 표시.
       같은 영상 id 가 달력(등록 채널·guests·일정·커스텀)에 이미 있으면 넣지 않는다 — 중복 0. */
    const ext = getCalendarExtLiveItems();
    if (!ext || !ext.length) return withMemo;
    const known = new Set(withMemo.map(x => x && x.id));
    const add = ext.filter(x => x && x.id && !known.has(x.id));
    return add.length ? withMemo.concat(add) : withMemo;
  }

export function findItemById(id){
    const v = customVideoById(id);
    const local = S.items.get(id);
    if (local) return v ? manualAugmentItem(local, v) : local;
    if (v) return manualItem(v);
    const sched = (Array.isArray(S.schedules) ? S.schedules : []).find(x => x && x.id === id);
    if (sched) return sched;
    const own = getCustomItems().find(x => x.id === id);
    if (own) return own;
    const ext = getCalendarExtLiveItems().find(x => x && x.id === id);
    return ext || undefined;
  }

export function isWatched(id){ return store.getItem('watched_' + id) === '1'; }

export function isTodo(id){ return store.getItem('todo_' + id) === '1'; }

export function isStar(id){ return store.getItem('star_' + id) === '1'; }

export function getMemo(id){ return store.getItem('memo_' + id) || ''; }

export function getTs(id){ return store.getItem('ts_' + id) || ''; }

export function toggleWatched(id){
    if (isWatched(id)) {
      store.removeItem('watched_' + id);
    } else {
      store.setItem('watched_' + id, '1');
      /* 시청 완료로 바꾸면 '볼 예정'(todo_)에서 자동으로 뺀다. 즐겨찾기(star_)·내 목록은 그대로 두고,
         미시청으로 되돌릴 때는 다시 담지 않는다. */
      if (isTodo(id)) store.removeItem('todo_' + id);
    }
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
    const raw = (str || '').match(/#[0-9A-Za-z가-힣ぁ-んァ-ヶ一-龥_]+/g) || [];
    const seen = new Set();
    return raw.filter(t => {
      const k = t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

export function memoShotsOf(it){
    if (!it || !it.isCustom) return [];
    const ph = photoMap.get(it.id);
    if (ph && ph.imgs && ph.imgs.length) return ph.imgs;
    if (Array.isArray(it.imgs) && it.imgs.length) return it.imgs;
    return it.customImg ? [it.customImg] : [];
  }
