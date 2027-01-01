/**
 * Live now: the live strip, live sheet, and upcoming list refresh.
 */

import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { $, sheetBack, sheetBody } from '../core/dom.js';
import { CHEV_R_SVG, EXT_SVG, GEAR_SVG, GLOBE_SVG, PLACEHOLDER, STAR_SVG, X_SVG, YT_SVG } from '../core/icons.js';
import { normalizeBlocked, toggleLiveBlock, visibleLiveStreams } from '../core/live-block.js';
import { setLiveNowIds } from '../core/live-now.js';
import { supplementCandidates, supplementLiveItems } from '../core/live-supplement.js';
import { isMineStation, stationYtIds } from '../core/live-station.js';
import { requestRender } from '../core/bus.js';
import { capGuestLive, liveGuestLabel, liveNameList } from '../core/live-title.js';
import { scheduleInDateWindow, scheduleIsMine, scheduleLiveInfo, scheduleVideoId } from '../core/schedule-live.js';
import { S } from '../core/store.js';
import { TODAY, esc, isExternalManual, isYtUrl, pad2 } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { closeSheet } from './sheet.js';
import { proxyBase } from '../services/custom-videos.js';
import { catalogAliasesOf, channelTextName, isChannelOn, myChannelLabel } from '../services/channel-model.js';
import { ensureAll } from '../services/channels.js';
import { isUnitChannel, liveMineChannels, liveSourceTag, matchLiveChannel, matchLiveChannels } from '../services/live-match.js';
import { LIVER_DICT, dictSearch } from '../services/liver-dict.js';
import { store } from '../core/storage.js';
import { setCalendarExtLiveItems } from '../services/ext-live.js';

const LIVE_TTL = 90 * 1000;
const LIVE_TICK_MS = 30 * 1000;

const LIVE = {data: null, at: 0, loading: false, err: '', filter: 'all', blockPanel: false, blockQ: '', sched: null};
let liveTimer = 0;

function liveMyMap(){
    const m = new Map();
    liveMineChannels().forEach(c => {
      const yid = c.ytChannelId || c.channelId;
      if (yid) m.set(yid, c);
    });
    return m;
  }

function liveChName(item, map){
    if (item && item.schedName) return String(item.schedName).trim();
    if (item && item.liveLabel) return String(item.liveLabel).trim();
    const c = map && map.get(item.chId);
    if (c) return myChannelLabel(c);
    const gs = matchLiveChannels(item);
    if (gs.length) {
      const nm = liveNameList(gs.map(myChannelLabel), 2);
      const src = liveSourceTag(item);
      return src ? liveGuestLabel(src, nm) : nm;
    }
    return channelTextName(String(item.chName || '').split('/')[0].trim());
  }

/* The channel of mine a broadcast belongs to: the one that started it, or the
   one named in the title of a guest slot / collab partner's viewpoint. */
function liveMineCh(item, map){
    const c = map && map.get(item.chId);
    if (c) return c;
    return matchLiveChannel(item);
  }

/* A guest viewpoint — another channel's stream whose title names a channel of
   mine — is welcome a few at a time: a two- to five-person collab puts each
   viewpoint on the strip. Past that (a large collab whose titles all list the
   same participants) only the most watched ones stay, so one event cannot fill
   the strip; the rest stay in `All Streams`. */
const LIVE_GUEST_MAX = 5;

function liveGuestCh(item, map){
    if (!item || (map && map.has(item.chId))) return null;
    return matchLiveChannel(item);
  }

/* The unit channels that hold one of my livers (`ChroNoiR` for 카나에,
   `VOLTACTION` for 카나토): their `… Station` streams stay under `Favorites` even
   when the unit channel itself is switched off. */
function liveStationIds(){
    const personal = liveMineChannels().filter(c => !isUnitChannel(c)).map(c => c.id);
    return stationYtIds(personal, S.channels || []);
  }

/* Item ids that belong on my strip: everything started on a channel of mine,
   a station on a unit channel of mine, plus up to LIVE_GUEST_MAX guest
   viewpoints per channel of mine. */
function liveMineIdsOf(list, map, stationIds){
    const own = [], guests = [];
    (list || []).forEach(x => {
      if (!x) return;
      if (map && map.has(x.chId)) own.push(x);
      else if (isMineStation(x, stationIds, isAlwaysOnLive)) own.push(x);
      else if (liveGuestCh(x, map)) guests.push(x);
    });
    const guestChId = x => {
      const c = liveGuestCh(x, map);
      return c ? c.id : '';
    };
    return new Set(own.concat(capGuestLive(guests, guestChId, LIVE_GUEST_MAX)).map(x => x.id));
  }

function liveMineIds(d, map){
    const stationIds = liveStationIds();
    const ids = liveMineIdsOf(d.live, map, stationIds);
    liveMineIdsOf(d.upcoming, map, stationIds).forEach(id => ids.add(id));
    return ids;
  }

/* ── 일정에 걸린 외부 영상(게스트 출연·녹화 공개) ───────────────── */

function scheduleCandidates(nowMs){
    const n = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = Array.isArray(S.schedules) ? S.schedules : [];
    return list.filter(sc => sc && scheduleVideoId(sc) && scheduleInDateWindow(sc, n) && scheduleIsMine(sc, isChannelOn));
  }

function scheduleRemoteOf(videoId){
    const byId = (LIVE.sched && LIVE.sched.byId) || {};
    return byId[videoId] || null;
  }

/* A schedule entry's switched-on channel records.
   targets carries both a built-in channel (`reo`) and a custom one (`yt_UC…`);
   whichever is on for this device takes part. */
function scheduleMyChannels(sc){
    const ids = [sc.ch].concat(Array.isArray(sc.targets) ? sc.targets : []).filter(Boolean);
    const seen = new Set(), out = [];
    ids.forEach(id => {
      if (seen.has(id) || !isChannelOn(id)) return;
      seen.add(id);
      const c = S.chMap[id];
      if (c) out.push(c);
    });
    return out;
  }

/* Short label for a schedule LIVE pill: the user's alias first, then the Korean
   tab name (`레오`), also for a custom channel that mirrors a catalog liver. */
function scheduleChLabel(sc){
    const list = scheduleMyChannels(sc);
    for (let i = 0; i < list.length; i++) {
      const nm = myChannelLabel(list[i]);
      if (nm) return nm.trim();
    }
    const ids = [sc.ch].concat(Array.isArray(sc.targets) ? sc.targets : []).filter(Boolean);
    for (let i = 0; i < ids.length; i++) {
      const nm = TAB_NAMES[ids[i]] || SHORT_NAMES[ids[i]];
      if (nm) return String(nm).trim();
    }
    return String(sc.title || '').trim() || '일정';
  }

function scheduleLiveItem(sc, info){
    const chans = scheduleMyChannels(sc);
    const c = chans[0] || null;
    const label = scheduleChLabel(sc);
    const remote = scheduleRemoteOf(info.videoId) || {};
    return {
      id: info.videoId,
      title: info.title || sc.title || '',
      chId: (c && (c.ytChannelId || c.channelId)) || sc.ch || '',
      chName: label,
      schedName: label,
      views: Number(remote.liveViewers) || 0,
      start: info.start || '',
      actual: info.actual || '',
      status: 'live',
      type: 'stream',
      branch: 'JP',
      photo: '',
      org: 'Nijisanji',
      schedId: sc.id,
      sched: sc
    };
  }

/* Schedule entries that belong on the LIVE strip right now. A video already in
   the Holodex live list (same id, or the same switched-on channel already live)
   stays only once, as the Holodex item. */
function scheduleLiveItems(d, map, nowMs, ids){
    const cands = scheduleCandidates(nowMs);
    if (!cands.length) return [];
    const liveList = (d && d.live) || [];
    /* Only a Holodex item that is itself on my strip can duplicate the schedule
       pill — an unrelated stream with the same id is not shown anyway. */
    const mineLive = ids ? liveList.filter(x => x && ids.has(x.id)) : liveList;
    const out = [];
    cands.forEach(sc => {
      const vid = scheduleVideoId(sc);
      const info = scheduleLiveInfo(sc, scheduleRemoteOf(vid), nowMs, isChannelOn);
      if (!info || !info.active) return;
      if (mineLive.some(x => x.id === info.videoId)) return;
      const mineIds = new Set(scheduleMyChannels(sc).map(c => c.id));
      const dup = mineIds.size && mineLive.some(x => {
        const c = liveMineCh(x, map);
        return !!(c && mineIds.has(c.id));
      });
      if (dup) return;
      out.push(scheduleLiveItem(sc, info));
    });
    return out;
  }

/* Switched-on channels of every active schedule entry — the rail dot follows
   the schedule even when the pill itself was deduplicated against Holodex. */
function scheduleActiveRailIds(nowMs){
    const out = [];
    scheduleCandidates(nowMs).forEach(sc => {
      const vid = scheduleVideoId(sc);
      const info = scheduleLiveInfo(sc, scheduleRemoteOf(vid), nowMs, isChannelOn);
      if (!info || !info.active) return;
      scheduleMyChannels(sc).forEach(c => { if (c.id && out.indexOf(c.id) < 0) out.push(c.id); });
    });
    return out;
  }

/* ── 외부 생방 항목(트위캐스 등) ──────────────────────────────────
   data/channels/<id>.json 에는 유튜브 밖에서 지금 생방 중인 항목이 `isLive: true`
   로 들어온다(트위캐스 등). 카탈로그 id(isumi)와 이 기기의 커스텀 미러 채널(yt_…)을
   모두 이어, Holodex 유튜브 생방과 같은 상단 LIVE 바·왼쪽 레일 빨간 점에 올린다.
   `isLive` 가 false 로 바뀌면(방송 종료 뒤 수집기 반영) 다음 렌더에서 바로 빠진다. */

function liveChLabelOf(c){
    if (!c) return '';
    return myChannelLabel(c).trim();
  }

/* 이 항목이 내 어느 채널 것인가 — 항목의 ch 와 targets 를 채널의 별칭
   (커스텀 미러면 카탈로그 id 포함)과 맞춰 본다. */
function externalLiveChannel(item, chans){
    const keys = [item.ch].concat(Array.isArray(item.targets) ? item.targets : []).filter(Boolean);
    if (!keys.length) return null;
    for (let i = 0; i < chans.length; i++) {
      const c = chans[i];
      const aliases = catalogAliasesOf(c.id);
      for (let j = 0; j < keys.length; j++) {
        if (aliases.includes(keys[j])) return c;
      }
    }
    return null;
  }

/* 지금 생방 중인 외부 항목들. `skipIds` 와 d.live·d.upcoming 에 같은 id 가 있으면
   유튜브 생방으로 이미 올라온 것으로 보고 건너뛴다(중복 방지). */
export function externalLiveItems(d, skipIds){
    const skip = new Set(skipIds || []);
    ((d && d.live) || []).forEach(x => { if (x && x.id) skip.add(x.id); });
    ((d && d.upcoming) || []).forEach(x => { if (x && x.id) skip.add(x.id); });
    const chans = liveMineChannels();
    const out = [];
    if (!chans.length || !S.items || typeof S.items.forEach !== 'function') return out;
    S.items.forEach(it => {
      if (!it || it.isLive !== true || !it.id || skip.has(it.id)) return;
      const c = externalLiveChannel(it, chans);
      if (!c) return;
      out.push(Object.assign({}, it, {
        chId: c.id,
        liveLabel: liveChLabelOf(c),
        extChannelId: c.id,
        status: 'live',
        views: Number(it.views) || 0
      }));
    });
    const rank = id => { const i = (S.fav || []).indexOf(id); return i < 0 ? 999 : i; };
    return out.sort((a, b) => rank(a.extChannelId) - rank(b.extChannelId) || String(a.id).localeCompare(String(b.id)));
  }

/* Live Now > Favorites 에 이미 잡힌 외부 채널 커버·콜라보(예정/진행 중) 중
   아직 달력(등록 채널·guests·일정)에 없는 영상을 달력용 항목으로 만든다.
   - 이 프리셋의 즐겨찾기(S.fav) 채널 이름이 제목에 걸린 외부 영상만 (preset 별 기준)
   - 같은 영상 id 가 이미 달력에 있으면 건너뜀 (수집기 반영 지연 보완 · 중복 0)
   - 같은 즐겨찾기 채널의 본인 방송이 같은 날 같은 시각에 이미 있으면 건너뜀 */
function calendarExtLiveFrom(d){
    const favs = new Set(Array.isArray(S.fav) ? S.fav : []);
    if (!favs.size || !d) return [];
    const ownYt = new Set((liveMineChannels() || []).map(c => c.ytChannelId || c.channelId).filter(Boolean));
    const knownIds = new Set();
    const ownSlot = new Set();
    if (S.items && typeof S.items.forEach === 'function') {
      S.items.forEach((it, id) => {
        if (id) knownIds.add(id);
        if (it && it.id) knownIds.add(it.id);
        if (it && it.date && it.time) ownSlot.add(it.ch + '|' + it.date + '|' + it.time);
      });
    }
    (Array.isArray(S.schedules) ? S.schedules : []).forEach(sc => {
      if (!sc) return;
      const vid = sc.videoId || sc.id;
      if (vid) knownIds.add(vid);
      if (sc.date && sc.time) {
        const chs = [sc.ch].concat(Array.isArray(sc.targets) ? sc.targets : []).filter(Boolean);
        chs.forEach(ch => ownSlot.add(ch + '|' + sc.date + '|' + sc.time));
      }
    });
    const out = [];
    const seen = new Set();
    [...((d && d.live) || []), ...((d && d.upcoming) || [])].forEach(x => {
      if (!x || !x.id || !/^[A-Za-z0-9_-]{11}$/.test(String(x.id))) return;
      if (knownIds.has(x.id) || seen.has(x.id)) return;
      if (x.chId && ownYt.has(x.chId)) return; /* 즐겨찾기 본인 채널의 방송 — 외부가 아님 */
      if (isAlwaysOnLive(x)) return;
      const matched = matchLiveChannels(x).filter(c => c && c.id !== 'collab' && favs.has(c.id));
      if (!matched.length) return;
      const iso = x.actual || x.start || '';
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return;
      const k = new Date(dt.getTime() + 9 * 3600 * 1000);
      const date = `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())}`;
      const time = `${pad2(k.getUTCHours())}:${pad2(k.getUTCMinutes())}`;
      const ch = matched[0].id;
      if (ownSlot.has(ch + '|' + date + '|' + time)) return; /* 본인 방송과 동시 시점 중복 제외 */
      seen.add(x.id);
      const extras = matched.slice(1).map(c => c.id);
      out.push({
        id: x.id,
        ch,
        date,
        time,
        title: String(x.title || ''),
        duration: '',
        status: 'raw',
        src: 'holodex_live',
        ytType: 'live',
        ...(extras.length ? { guests: extras } : {}),
        extFavLive: true,
        extChannelName: String(x.chName || '').trim(),
      });
    });
    return out;
  }

/* When the next schedule window opens or closes (epoch ms), for the timer. */
function nextScheduleBoundary(nowMs){
    let next = Infinity;
    scheduleCandidates(nowMs).forEach(sc => {
      const vid = scheduleVideoId(sc);
      const info = scheduleLiveInfo(sc, scheduleRemoteOf(vid), nowMs, isChannelOn);
      if (!info) return;
      if (info.active && info.endMs != null && info.endMs > nowMs) next = Math.min(next, info.endMs);
      else if (!info.active && info.startMs != null && info.startMs > nowMs) next = Math.min(next, info.startMs);
    });
    return next;
  }

function clearLiveTimer(){
    if (liveTimer) { clearTimeout(liveTimer); liveTimer = 0; }
  }

/* Re-evaluate the strip at the next window boundary and at least every 30s, so a
   schedule LIVE entry leaves the bar at `start + durationSec` (and a new one
   appears at its start) while the app stays open without a refresh. */
function armLiveTimer(nowMs){
    clearLiveTimer();
    if (S.tab !== 'cal' || !(S.channels && S.channels.length)) return;
    let delay = LIVE_TICK_MS;
    const nb = nextScheduleBoundary(nowMs);
    if (Number.isFinite(nb)) delay = Math.min(delay, Math.max(500, nb - nowMs + 400));
    liveTimer = setTimeout(() => {
      liveTimer = 0;
      if (S.tab !== 'cal') return;
      renderLiveStrip();
    }, delay);
  }

/* 방송 탭 레일의 라이브 빨간 점 — 지금 생방 중인 내 채널 id 들을 DOM 이벤트로 알려 준다.
   상시(Station·24h) 스트림은 점을 계속 켜 두지 않는다. 일정에 걸린 외부 영상과
   `isLive: true` 외부 생방(트위캐스 등)도 포함. */
function publishRailLive(d, map, ids, schedRailIds, extLive){
    const out = [];
    const add = id => { if (id && out.indexOf(id) < 0) out.push(id); };
    (d.live || []).forEach(x => {
      if (!x || !ids.has(x.id) || isAlwaysOnLive(x)) return;
      const c = liveMineCh(x, map);
      if (c && c.id) add(c.id);
    });
    (schedRailIds || []).forEach(add);
    (extLive || []).forEach(x => add(x.extChannelId));
    try { document.dispatchEvent(new CustomEvent('archive:live', {detail: out})); } catch (e) {}
  }

/* Livers hidden from `All Streams`, kept in `bg_blocked_livers` so the Drive
   backup carries the list. Read from storage at use time: a Drive restore can
   write the key after the store was initialised. A stream that belongs to my
   strip (`Favorites`) is never hidden — the title named a favourite. */
function liveBlockedList(){
    try { return normalizeBlocked(JSON.parse(store.getItem('bg_blocked_livers') || '[]')); }
    catch (e) { return normalizeBlocked(S.blockedLive); }
  }

function saveLiveBlocked(list){
    S.blockedLive = normalizeBlocked(list);
    try { store.setItem('bg_blocked_livers', JSON.stringify(S.blockedLive)); } catch (e) {}
  }

function liveBlockName(chId){
    const lv = LIVER_DICT.liverByYt && LIVER_DICT.liverByYt.get(chId);
    if (!lv) return String(chId || '');
    return String(lv.ko || lv.en || lv.ja || chId || '').trim();
  }

function liveHM(iso){
    const d = new Date(iso || '');
    if (isNaN(d.getTime())) return '';
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    return `${pad2(k.getUTCHours())}:${pad2(k.getUTCMinutes())}`;
  }

function liveWhen(item){
    if (item.status === 'live') return item.actual ? `${liveHM(item.actual)} 시작` : '생방 중';
    const t = liveHM(item.start);
    if (!t) return '예정';
    const d = new Date(item.start);
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    const day = `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())}`;
    return `${day === TODAY ? '' : '내일 '}${t}`;
  }

function liveViews(n){ return Number(n) > 0 ? Number(n).toLocaleString('ko-KR') : ''; }

function liveThumb(id){ return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`; }

function liveWatchUrl(id){ return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`; }

/* 유튜브 영상이 아닌 외부 생방(트위캐스 등) — manualUrl 로 나간다. */
function liveIsExternal(item){
    if (!item) return false;
    if (isExternalManual(item)) return true;
    if (item.manualUrl && !isYtUrl(item.manualUrl)) return true;
    return !/^[A-Za-z0-9_-]{11}$/.test(String(item.id || ''));
  }

function liveHref(item){
    if (liveIsExternal(item)) return item.manualUrl || item.url || '';
    return liveWatchUrl(item.id);
  }

function liveImg(item){
    if (item && item.thumb) return item.thumb;
    if (liveIsExternal(item)) return '';
    return liveThumb(item && item.id);
  }

/* Holodex 목록에 빠진 내 채널(data/channels/*.json)의 대기실·생방 후보를 찾는 기준 —
   내 줄(Favorites)에 오르는 채널과 그 별칭(커스텀 미러면 카탈로그 id 포함)·유튜브 채널 ID. */
function liveSupplementChannels(){
    return liveMineChannels().map(c => ({
      id: c.id,
      ytId: c.ytChannelId || c.channelId || '',
      aliases: catalogAliasesOf(c.id),
      branch: c.branch || 'JP',
      photo: c.avatar || ''
    }));
  }

async function loadLive(force){
    if (LIVE.loading) return;
    if (!force && LIVE.at && Date.now() - LIVE.at < LIVE_TTL) return;
    LIVE.loading = true;
    if (!LIVE.data && !LIVE.sched) renderLiveStrip();
    const now = Date.now();
    const base = proxyBase();
    const liveReq = fetch(`${base}/holodex/live?org=Nijisanji&hours=24&limit=250`, {cache: 'no-store'})
      .then(res => { if (!res.ok) throw new Error('live ' + res.status); return res.json(); })
      .then(d => { if (!d || !d.ok) throw new Error('live payload'); return {live: d.live || [], upcoming: d.upcoming || []}; });
    /* 내 채널 문서(data/channels/*.json)를 모두 읽어 둔 뒤, Holodex 에 빠진 대기실·생방을 보강한다. */
    const docsReq = ensureAll().catch(err => { console.warn('channel docs load fail', err); });
    const [hx] = await Promise.allSettled([liveReq, docsReq]);
    const hxData = hx.status === 'fulfilled' ? hx.value : null;
    if (hxData) {
      LIVE.err = '';
    } else {
      LIVE.err = '생방 목록을 불러오지 못했어요';
      console.warn('live load fail', hx.reason);
    }

    const schedIds = Array.from(new Set(scheduleCandidates(now).map(scheduleVideoId).filter(Boolean)));
    const skip = new Set(schedIds);
    if (hxData) {
      hxData.live.forEach(x => { if (x && x.id) skip.add(x.id); });
      hxData.upcoming.forEach(x => { if (x && x.id) skip.add(x.id); });
    }
    const suppCands = hxData ? supplementCandidates(S.items, {
      channels: liveSupplementChannels(),
      nowMs: now,
      skipIds: skip
    }) : [];
    const videoIds = Array.from(new Set(schedIds.concat(suppCands.map(c => c.item.id))));
    let videoById = null;
    try {
      if (videoIds.length) {
        const res = await fetch(`${base}/video?ids=${encodeURIComponent(videoIds.join(','))}`, {cache: 'no-store'});
        if (!res.ok) throw new Error('video ' + res.status);
        const d = await res.json();
        if (!d || !d.ok) throw new Error('video payload');
        videoById = {};
        (d.videos || []).forEach(v => { if (v && v.id) videoById[v.id] = v; });
      }
      LIVE.sched = {at: Date.now(), byId: videoById || {}, err: ''};
    } catch (err) {
      LIVE.sched = {at: Date.now(), byId: (LIVE.sched && LIVE.sched.byId) || {}, err: 'video'};
      console.warn('schedule video load fail', err);
    }
    if (hxData) {
      const sup = supplementLiveItems(suppCands, videoById || {}, now);
      LIVE.data = {live: hxData.live.concat(sup.live), upcoming: hxData.upcoming.concat(sup.upcoming)};
    }
    LIVE.at = Date.now();
    LIVE.loading = false;
    renderLiveStrip();
    if (sheetBack.classList.contains('open') && $('liveSheetRoot')) renderLiveSheet();
  }

function isAlwaysOnLive(item){
    const t = String(item.title || '');
    if (/\bstation\b|ステーション|24時間|24h|作業用bgm|ループ配信/i.test(t)) return true;
    if (item.status === 'live' && item.start) {
      const ms = Date.now() - Date.parse(item.start);
      if (Number.isFinite(ms) && ms > 48 * 3600 * 1000) return true;
    }
    return false;
  }

export function liveFavRank(item, map){
    const c = liveMineCh(item, map);
    if (!c) return 9;
    const isFav = Array.isArray(S.fav) && S.fav.includes(c.id);
    if (isFav && !c.isUnit) return 0;
    if (isFav) return 1;
    if (!c.isUnit) return 2;
    return 3;
  }

/* 저장해 둔 즐겨찾기 순서(bg_fav_ch = S.fav 배열 순서). 즐겨찾기가 아니면 -1. */
function liveFavOrder(item, map){
    const c = liveMineCh(item, map);
    if (!c || !Array.isArray(S.fav)) return -1;
    return S.fav.indexOf(c.id);
  }

export function sortMineLive(list, map){
    return list.slice().sort((a, b) => {
      const sa = isAlwaysOnLive(a) ? 1 : 0, sb = isAlwaysOnLive(b) ? 1 : 0;
      if (sa !== sb) return sa - sb;
      const ra = liveFavRank(a, map), rb = liveFavRank(b, map);
      if (ra !== rb) return ra - rb;
      /* 즐겨찾기 그룹은 사용자가 저장한 순서를 먼저 보는다. 순서가 없거나 같을 때만 시청자 수 순. */
      if (ra === 0 || ra === 1) {
        const oa = liveFavOrder(a, map), ob = liveFavOrder(b, map);
        if (oa !== ob) return (oa < 0 ? 1e9 : oa) - (ob < 0 ? 1e9 : ob);
      }
      return (b.views || 0) - (a.views || 0);
    });
  }

function sortMineUp(list, map){
    return list.slice().sort((a, b) => {
      const ta = Date.parse(a.start || '') || 0, tb = Date.parse(b.start || '') || 0;

      if (Math.abs(ta - tb) <= 5 * 60 * 1000) {
        const ra = liveFavRank(a, map), rb = liveFavRank(b, map);
        if (ra !== rb) return ra - rb;
      }
      if (ta !== tb) return ta - tb;
      return liveFavRank(a, map) - liveFavRank(b, map);
    });
  }

export function renderLiveStrip(){
    const el = $('liveStrip');
    if (!el) return;
    const show = S.tab === 'cal' && !!(S.channels && S.channels.length);
    el.hidden = !show;
    if (!show) { clearLiveTimer(); return; }
    if (!LIVE.loading && (!LIVE.at || Date.now() - LIVE.at >= LIVE_TTL)) loadLive();

    const nowMs = Date.now();
    const d0 = LIVE.data;
    const schedReady = !!(LIVE.sched && LIVE.sched.at);
    if (!d0 && !schedReady && !externalLiveItems(null, []).length) {
      clearLiveTimer();
      const sig0 = LIVE.err ? 'fail' : 'loading';
      if (el.dataset.sig === sig0 && el.childElementCount) return;
      el.dataset.sig = sig0;
      el.innerHTML = `<span class="ls-lead"><i class="ls-dot"></i>LIVE</span>` +
        `<button type="button" class="ls-pill ls-all" id="liveAllBtn">${LIVE.err ? '다시 시도' : '불러오는 중…'}<i class="ls-ar" aria-hidden="true">${CHEV_R_SVG}</i></button>`;
      const b = $('liveAllBtn');
      if (b) b.onclick = () => (LIVE.err ? loadLive(true) : openLiveSheet());
      return;
    }

    const d = d0 || {live: [], upcoming: []};
    if (setCalendarExtLiveItems(calendarExtLiveFrom(d))) setTimeout(requestRender, 0);
    const map = liveMyMap();
    const ids = liveMineIds(d, map);
    const schedLive = scheduleLiveItems(d, map, nowMs, ids);
    const extLive = externalLiveItems(d, schedLive.map(x => x.id));
    if (!d0 && LIVE.err && !schedLive.length && !extLive.length) {
      clearLiveTimer();
      if (el.dataset.sig === 'fail' && el.childElementCount) return;
      el.dataset.sig = 'fail';
      el.innerHTML = `<span class="ls-lead"><i class="ls-dot"></i>LIVE</span>` +
        `<button type="button" class="ls-pill ls-all" id="liveAllBtn">다시 시도<i class="ls-ar" aria-hidden="true">${CHEV_R_SVG}</i></button>`;
      const b = $('liveAllBtn');
      if (b) b.onclick = () => loadLive(true);
      return;
    }
    publishRailLive(d, map, ids, scheduleActiveRailIds(nowMs), extLive);
    const mineLiveAll = sortMineLive(d.live.filter(x => ids.has(x.id)), map);
    const mineLive = schedLive.concat(mineLiveAll.filter(x => !isAlwaysOnLive(x)), extLive);
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => ids.has(x.id)), map);
    /* 달력·목록 카드의 빨간 LIVE — LIVE 바 알약과 같은 생방 id 들(숨긴 라이버 제외,
       상시 Station 제외)을 한 곳에 최신으로 둔다. 바뀌면 달력·목록을 다시 그린다. */
    const othersLive = visibleLiveStreams(
      d.live.filter(x => x && !ids.has(x.id) && (!x.org || x.org === 'Nijisanji') && !isAlwaysOnLive(x)),
      liveBlockedList(), x => ids.has(x.id));
    if (setLiveNowIds(mineLive.concat(othersLive).map(x => x.id))) setTimeout(requestRender, 0);
    armLiveTimer(nowMs);
    const lead = mineLive.length
      ? `<span class="ls-lead"><i class="ls-dot"></i>LIVE</span>`
      : (mineUp.length
        ? `<span class="ls-lead"><i class="ls-dot up"></i>예정</span>`
        : `<button type="button" class="ls-lead" id="liveLeadBtn"><i class="ls-dot"></i>전체</button>`);

    const pills = [];
    mineLive.forEach(x => {
      pills.push(`<button type="button" class="ls-pill is-live" data-lv="${esc(x.id)}"><i class="ls-dot"></i>${esc(liveChName(x, map))}</button>`);
    });
    mineUp.forEach(x => {
      pills.push(`<button type="button" class="ls-pill is-up" data-lv="${esc(x.id)}"><span class="ls-tm">${esc(liveHM(x.start))}</span>${esc(liveChName(x, map))}</button>`);
    });
    mineStations.forEach(x => {
      pills.push(`<button type="button" class="ls-pill is-station" data-lv="${esc(x.id)}">상시 · ${esc(liveChName(x, map))}</button>`);
    });
    const empty = (!mineLive.length && !mineUp.length && !mineStations.length)
      ? `<span class="ls-empty">내 채널은 지금 조용해요</span>` : '';
    const sig = lead + '|' + empty + '|' + pills.join('');
    if (el.dataset.sig === sig && el.childElementCount) return;
    el.dataset.sig = sig;

    el.innerHTML = lead + `<div class="ls-scroll">${empty}${pills.join('')}</div>` +
      `<button type="button" class="ls-pill ls-all" id="liveAllBtn" aria-label="생방 전체 보기">전체<i class="ls-ar" aria-hidden="true">${CHEV_R_SVG}</i></button>`;

    el.querySelectorAll('.ls-pill[data-lv]').forEach(b => {
      b.onclick = () => {
        const it = allLiveItems().find(x => x.id === b.dataset.lv);
        if (it) openLivePreview(it);
      };
    });
    const allBtn = $('liveAllBtn');
    if (allBtn) allBtn.onclick = () => openLiveSheet();
    const leadBtn = $('liveLeadBtn');
    if (leadBtn) leadBtn.onclick = () => openLiveSheet();
  }

function allLiveItems(){
    const d = LIVE.data || {live: [], upcoming: []};
    const map = liveMyMap();
    const ids = liveMineIds(d, map);
    const sched = scheduleLiveItems(d, map, Date.now(), ids);
    return sched.concat(externalLiveItems(d, sched.map(x => x.id)), d.live, d.upcoming);
  }

function liveOpenLabel(item){
    if (!liveIsExternal(item)) return '유튜브에서 보기';
    if (item.src === 'twitcasting') return '트위캐스에서 보기';
    if (item.src === 'twitch') return '트위치에서 보기';
    return '외부 링크에서 보기';
  }

function liveOpenIcon(item){
    return liveIsExternal(item) ? EXT_SVG : YT_SVG;
  }

function openLivePreview(item){
    if (!sheetBody) return;
    const isLive = item.status === 'live';
    const nm = liveChName(item, liveMyMap());
    const v = liveViews(item.views);
    const href = safeUrl(liveHref(item));
    const img = liveImg(item) || PLACEHOLDER;
    sheetBody.innerHTML =
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot${isLive ? '' : ' up'}"></i>${isLive ? '생방 중' : '예정'}</h3><button type="button" class="sheet-close" id="closeSheet">${X_SVG}</button></div>` +
      `<a class="lp-thumb" href="${esc(href)}" target="_blank" rel="noopener">` +
        `<img src="${esc(safeImgUrl(img))}" data-fallback="${PLACEHOLDER}" alt=""></a>` +
      `<div class="lp-title">${esc(item.title || '제목 없음')}</div>` +
      `<div class="lp-sub">${esc(nm)} · ${esc(liveWhen(item))}${v ? ` · <b class="v">${esc(v)}명</b> 시청` : ''}</div>` +
      `<a class="lp-open" href="${esc(href)}" target="_blank" rel="noopener">${liveOpenIcon(item)}<span>${esc(liveOpenLabel(item))}</span></a>` +
      `<button type="button" class="lp-all" id="lpAll">생방 전체 보기</button>`;
    sheetBack.classList.add('open');
    $('closeSheet').onclick = closeSheet;
    const all = $('lpAll');
    if (all) all.onclick = () => openLiveSheet();
  }

function openLiveSheet(){
    if (!sheetBody) return;
    LIVE.blockPanel = false;
    loadLive(!LIVE.data);
    renderLiveSheet();
    sheetBack.classList.add('open');
    const c = $('closeSheet');
    if (c) c.onclick = closeSheet;
  }

function liveCard(item, map){
    const isLive = item.status === 'live';
    const v = liveViews(item.views);
    const when = isLive ? 'LIVE' : (liveWhen(item) || '예정');
    return `<a class="lv-card" href="${esc(safeUrl(liveHref(item)))}" target="_blank" rel="noopener">` +
      `<span class="lv-thumb"><img src="${esc(safeImgUrl(liveImg(item) || PLACEHOLDER))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
        `<b class="lv-badge${isLive ? '' : ' up'}">${esc(when)}</b>` +
        (v ? `<span class="lv-views">${esc(v)}명</span>` : '') +
      `</span>` +
      `<span class="lv-card-main">` +
        `<span class="lv-ch">${esc(liveChName(item, map))}</span>` +
        `<span class="lv-title">${esc(item.title || '제목 없음')}</span>` +
      `</span></a>`;
  }

function liveGrid(list, map){
    return `<div class="lv-grid">${list.map(x => liveCard(x, map)).join('')}</div>`;
  }

function renderLiveSheet(){
    if (!sheetBody) return;
    if (LIVE.blockPanel) { renderLiveBlockPanel(); return; }
    const d = LIVE.data || ((LIVE.sched && LIVE.sched.at) ? {live: [], upcoming: []} : null);
    if (!d) {
      sheetBody.innerHTML = `<div id="liveSheetRoot"><div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>Live Now</h3>` +
        `<button type="button" class="sheet-close" id="closeSheet">${X_SVG}</button></div>` +
        `<div class="lv-none">${LIVE.err ? '생방 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' : '생방 목록을 불러오는 중…'}</div></div>`;
      const c = $('closeSheet');
      if (c) c.onclick = closeSheet;
      return;
    }
    const map = liveMyMap();
    const ids = liveMineIds(d, map);
    const schedLive = scheduleLiveItems(d, map, Date.now(), ids);
    const extLive = externalLiveItems(d, schedLive.map(x => x.id));
    const mineLiveAll = sortMineLive(d.live.filter(x => ids.has(x.id)), map);
    const mineLive = schedLive.concat(mineLiveAll.filter(x => !isAlwaysOnLive(x)), extLive);
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => ids.has(x.id)), map);
    const blocked = liveBlockedList();
    const others = visibleLiveStreams(
      d.live.filter(x => !ids.has(x.id) && (!x.org || x.org === 'Nijisanji') && !isAlwaysOnLive(x)),
      blocked, x => ids.has(x.id));
    const otherStations = visibleLiveStreams(
      d.live.filter(x => !ids.has(x.id) && (!x.org || x.org === 'Nijisanji') && isAlwaysOnLive(x)),
      blocked, x => ids.has(x.id));
    const f = LIVE.filter;
    const shown = others.filter(x => f === 'all' || x.branch === f);

    let html = `<div id="liveSheetRoot">` +
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>Live Now</h3><button type="button" class="sheet-close" id="closeSheet">${X_SVG}</button></div>`;

    html += `<div class="live-sec"><div class="live-sec-h"><b class="lv-sec-b">${STAR_SVG}Favorites</b>` +
      `<span>생방 ${mineLive.length} · 예정 ${mineUp.length}</span></div>`;
    if (!mineLive.length && !mineUp.length) {
      html += `<div class="lv-none">지금은 내 최애 생방·예정이 없어요</div>`;
    } else {
      html += liveGrid(mineLive.concat(mineUp), map);
    }
    if (mineStations.length) {
      html += `<div class="lv-station-row"><span class="lv-station-lbl">상시</span>` +
        mineStations.map(x => `<a class="lv-station-chip" href="${esc(safeUrl(liveWatchUrl(x.id)))}" target="_blank" rel="noopener">${esc(liveChName(x, map))} Station</a>`).join('') +
        `</div>`;
    }
    html += `</div>`;

    html += `<div class="live-sec"><div class="live-sec-h"><span class="lv-sec-l"><b class="lv-sec-b">${GLOBE_SVG}All Streams</b>` +
      `<button type="button" class="lv-block${blocked.length ? ' on' : ''}" id="lvBlockBtn" aria-label="숨긴 라이버 ${blocked.length}명 — 숨김 설정">${GEAR_SVG}${blocked.length ? `<em>${blocked.length}</em>` : ''}</button>` +
      `</span>` +
      `<span class="lv-filters">` +
        ['all', 'JP', 'EN'].map(k => `<button type="button" class="lv-f${f === k ? ' on' : ''}" data-lvf="${k}">${k === 'all' ? '전체' : k}</button>`).join('') +
      `</span></div>`;
    if (!shown.length) html += `<div class="lv-none">${blocked.length ? '숨긴 라이버 말고는 지금 생방이 없어요' : '지금은 다른 생방이 없어요'}</div>`;
    else html += liveGrid(shown, map);
    if (otherStations.length && f !== 'EN') {
      html += `<div class="lv-station-row"><span class="lv-station-lbl">상시</span>` +
        otherStations.map(x => `<a class="lv-station-chip" href="${esc(safeUrl(liveWatchUrl(x.id)))}" target="_blank" rel="noopener">${esc(liveChName(x, map))}</a>`).join('') +
        `</div>`;
    }
    html += `</div></div>`;

    sheetBody.innerHTML = html;
    const c = $('closeSheet');
    if (c) c.onclick = closeSheet;
    const blockBtn = $('lvBlockBtn');
    if (blockBtn) blockBtn.onclick = () => { LIVE.blockPanel = true; LIVE.blockQ = ''; renderLiveSheet(); };
    sheetBody.querySelectorAll('[data-lvf]').forEach(b => {
      b.onclick = () => { LIVE.filter = b.dataset.lvf; renderLiveSheet(); };
    });
  }

/* One row of the hidden-liver list — tap to hide or to bring a liver back. */
function liveBlockRow(it, on){
    const id = String(it.yt || it.key || '');
    const name = String(it.ko || it.en || it.ja || it.key || '').trim() || id;
    const subRaw = [it.ja, it.en].filter(Boolean).join(' · ');
    const sub = subRaw && subRaw !== name ? subRaw : '';
    return `<button type="button" class="lg-lv lvb-row${on ? ' on' : ''}" data-${on ? 'unblock' : 'block'}="${esc(id)}">` +
      `<span class="lg-lv-av"><i style="background:${esc(it.color || 'var(--line)')}"></i>${it.avatar ? `<img src="${esc(safeImgUrl(it.avatar))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-imgerr="hide">` : ''}</span>` +
      `<span class="lg-lv-nm"><b class="nm-k">${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>` +
      `<span class="lvb-act">${on ? '해제' : '숨기기'}</span></button>`;
  }

function renderLiveBlockPanel(){
    if (!sheetBody) return;
    const blocked = liveBlockedList();
    const rows = blocked.map(id => {
      /* 유닛 채널의 유튜브 아이디(팍퇴르즈)는 liverByYt 에 없으니 유닛 사전에서 찾습니다. */
      const lv = (LIVER_DICT.liverByYt && LIVER_DICT.liverByYt.get(id))
        || (LIVER_DICT.units || []).find(u => u && u.yt === id);
      return liveBlockRow(lv ? Object.assign({yt: id}, lv) : {yt: id, ko: id}, true);
    }).join('');
    sheetBody.innerHTML = `<div id="liveSheetRoot">` +
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>숨긴 라이버</h3><button type="button" class="sheet-close" id="closeSheet">${X_SVG}</button></div>` +
      `<div class="lv-block-tip">숨긴 라이버의 방송은 <b>All Streams</b> 에서 빠집니다. 제목에 내 최애·유닛 이름이 있어 <b>Favorites</b> 로 올라온 방송은 숨기지 않아요.</div>` +
      (blocked.length
        ? `<div class="live-sec"><div class="live-sec-h"><b>숨김 ${blocked.length}</b><span>누르면 해제</span></div><div class="lvb-list">${rows}</div></div>`
        : `<div class="lv-none">아직 숨긴 라이버가 없어요</div>`) +
      `<div class="live-sec"><div class="live-sec-h"><b>라이버 추가</b></div>` +
        `<input id="lvBlockQ" class="lvb-q" type="search" placeholder="이름으로 찾기" autocomplete="off" enterkeyhint="search" value="${esc(LIVE.blockQ)}">` +
        `<div id="lvBlockRes" class="lvb-list"><div class="lv-none">이름을 입력하면 라이버 사전에서 찾아 드려요</div></div>` +
      `</div>` +
      `<button type="button" class="lp-all" id="lvBlockBack">Live Now로 돌아가기</button></div>`;

    const c = $('closeSheet');
    if (c) c.onclick = closeSheet;
    const back = $('lvBlockBack');
    if (back) back.onclick = () => { LIVE.blockPanel = false; renderLiveSheet(); };

    const bindRows = root => {
      root.querySelectorAll('[data-block]').forEach(b => {
        b.onclick = () => { saveLiveBlocked(toggleLiveBlock(S.blockedLive, b.dataset.block)); renderLiveSheet(); };
      });
      root.querySelectorAll('[data-unblock]').forEach(b => {
        b.onclick = () => { saveLiveBlocked(toggleLiveBlock(S.blockedLive, b.dataset.unblock)); renderLiveSheet(); };
      });
    };
    bindRows(sheetBody);

    const q = $('lvBlockQ');
    const res = $('lvBlockRes');
    const showResults = () => {
      if (!res) return;
      const term = q ? q.value.trim() : '';
      if (!LIVER_DICT.loaded) {
        res.innerHTML = '<div class="lv-none">라이버 사전을 불러오지 못했어요.</div>';
        return;
      }
      if (!term) {
        res.innerHTML = '<div class="lv-none">이름을 입력하면 라이버 사전에서 찾아 드려요</div>';
        return;
      }
      const list = dictSearch(term, 'liver').filter(it => it.yt).slice(0, 30);
      if (!list.length) {
        res.innerHTML = `<div class="lv-none">'${esc(term)}' 로 찾은 라이버가 없어요</div>`;
        return;
      }
      const on = new Set(liveBlockedList());
      res.innerHTML = list.map(it => liveBlockRow(it, on.has(it.yt))).join('');
      bindRows(res);
    };
    if (q) q.oninput = () => { LIVE.blockQ = q.value; showResults(); };
    if (LIVE.blockQ) showResults();
  }

document.addEventListener('visibilitychange', () => {
    if (!document.hidden && S.tab === 'cal') { renderLiveStrip(); loadLive(); }
  });
