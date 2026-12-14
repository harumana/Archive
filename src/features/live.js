/**
 * Live now: the live strip, live sheet, and upcoming list refresh.
 */

import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { $, sheetBack, sheetBody } from '../core/dom.js';
import { PLACEHOLDER } from '../core/icons.js';
import { capGuestLive, liveGuestLabel, liveNameList } from '../core/live-title.js';
import { S } from '../core/store.js';
import { TODAY, esc, pad2 } from '../core/utils/format.js';
import { closeSheet } from './sheet.js';
import { proxyBase } from '../services/custom-videos.js';
import { liveMineChannels, liveSourceTag, matchLiveChannel, matchLiveChannels } from '../services/live-match.js';

const LIVE_TTL = 90 * 1000;

const LIVE = {data: null, at: 0, loading: false, err: '', filter: 'all'};

function liveMyMap(){
    const m = new Map();
    liveMineChannels().forEach(c => {
      const yid = c.ytChannelId || c.channelId;
      if (yid) m.set(yid, c);
    });
    return m;
  }

function liveChName(item, map){
    const c = map && map.get(item.chId);
    if (c) return String(c.alias || SHORT_NAMES[c.id] || c.name || '').trim();
    const gs = matchLiveChannels(item);
    if (gs.length) {
      const nm = liveNameList(gs.map(liveMineName), 2);
      const src = liveSourceTag(item);
      return src ? liveGuestLabel(src, nm) : nm;
    }
    return String(item.chName || '').split('/')[0].trim();
  }

/* A channel of mine inside a guest label: the name the user set, else the Korean
   tab name, so `카이다 하루(마나)` rather than `甲斐田晴(緋八マナ)`. A unit keeps
   its own name (FAC2RS, VΔLZ). */
function liveMineName(c){
    if (!c) return '';
    return String(c.alias || TAB_NAMES[c.id] || SHORT_NAMES[c.id] || c.name || '').trim();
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
   the strip; the rest stay in `🌐 니지산지 지금 생방`. */
const LIVE_GUEST_MAX = 5;

function liveGuestCh(item, map){
    if (!item || (map && map.has(item.chId))) return null;
    return matchLiveChannel(item);
  }

/* Item ids that belong on my strip: everything started on a channel of mine,
   plus up to LIVE_GUEST_MAX guest viewpoints per channel of mine. */
function liveMineIdsOf(list, map){
    const own = [], guests = [];
    (list || []).forEach(x => {
      if (map && map.has(x.chId)) own.push(x);
      else if (liveGuestCh(x, map)) guests.push(x);
    });
    const guestChId = x => {
      const c = liveGuestCh(x, map);
      return c ? c.id : '';
    };
    return new Set(own.concat(capGuestLive(guests, guestChId, LIVE_GUEST_MAX)).map(x => x.id));
  }

function liveMineIds(d, map){
    const ids = liveMineIdsOf(d.live, map);
    liveMineIdsOf(d.upcoming, map).forEach(id => ids.add(id));
    return ids;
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

async function loadLive(force){
    if (LIVE.loading) return;
    if (!force && LIVE.data && Date.now() - LIVE.at < LIVE_TTL) return;
    LIVE.loading = true;
    if (!LIVE.data) renderLiveStrip();
    try {
      const res = await fetch(`${proxyBase()}/holodex/live?org=Nijisanji&hours=24&limit=250`, {cache: 'no-store'});
      if (!res.ok) throw new Error('live ' + res.status);
      const d = await res.json();
      if (!d || !d.ok) throw new Error('live payload');
      LIVE.data = {live: d.live || [], upcoming: d.upcoming || []};
      LIVE.at = Date.now();
      LIVE.err = '';
    } catch (e) {
      LIVE.err = '생방 목록을 불러오지 못했어요';
      console.warn('live load fail', e);
    } finally {
      LIVE.loading = false;
      renderLiveStrip();
      if (sheetBack.classList.contains('open') && $('liveSheetRoot')) renderLiveSheet();
    }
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

function liveFavRank(item, map){
    const c = liveMineCh(item, map);
    if (!c) return 9;
    const isFav = Array.isArray(S.fav) && S.fav.includes(c.id);
    if (isFav && !c.isUnit) return 0;
    if (isFav) return 1;
    if (!c.isUnit) return 2;
    return 3;
  }

function sortMineLive(list, map){
    return list.slice().sort((a, b) => {
      const sa = isAlwaysOnLive(a) ? 1 : 0, sb = isAlwaysOnLive(b) ? 1 : 0;
      if (sa !== sb) return sa - sb;
      const ra = liveFavRank(a, map), rb = liveFavRank(b, map);
      if (ra !== rb) return ra - rb;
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
    if (!show) return;
    if (!LIVE.data && !LIVE.loading) loadLive();

    const d = LIVE.data;
    if (!d) {
      const sig0 = LIVE.err ? 'fail' : 'loading';
      if (el.dataset.sig === sig0 && el.childElementCount) return;
      el.dataset.sig = sig0;
      el.innerHTML = `<span class="ls-lead"><i class="ls-dot"></i>생방</span>` +
        `<button type="button" class="ls-pill ls-all" id="liveAllBtn">${LIVE.err ? '다시 시도' : '불러오는 중…'} ›</button>`;
      const b = $('liveAllBtn');
      if (b) b.onclick = () => (LIVE.err ? loadLive(true) : openLiveSheet());
      return;
    }

    const map = liveMyMap();
    const ids = liveMineIds(d, map);
    const mineLiveAll = sortMineLive(d.live.filter(x => ids.has(x.id)), map);
    const mineLive = mineLiveAll.filter(x => !isAlwaysOnLive(x));
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => ids.has(x.id)), map);
    const lead = mineLive.length
      ? `<span class="ls-lead"><i class="ls-dot"></i>생방</span>`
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
      `<button type="button" class="ls-pill ls-all" id="liveAllBtn" aria-label="생방 전체 보기">전체 ›</button>`;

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
    return d.live.concat(d.upcoming);
  }

function openLivePreview(item){
    if (!sheetBody) return;
    const isLive = item.status === 'live';
    const nm = liveChName(item, liveMyMap());
    const v = liveViews(item.views);
    sheetBody.innerHTML =
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot${isLive ? '' : ' up'}"></i>${isLive ? '생방 중' : '예정'}</h3><button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
      `<a class="lp-thumb" href="${esc(liveWatchUrl(item.id))}" target="_blank" rel="noopener">` +
        `<img src="${esc(liveThumb(item.id))}" data-fallback="${PLACEHOLDER}" alt=""></a>` +
      `<div class="lp-title">${esc(item.title || '제목 없음')}</div>` +
      `<div class="lp-sub">${esc(nm)} · ${esc(liveWhen(item))}${v ? ` · <b class="v">${esc(v)}명</b> 시청` : ''}</div>` +
      `<a class="lp-open" href="${esc(liveWatchUrl(item.id))}" target="_blank" rel="noopener">▶ 유튜브에서 보기</a>` +
      `<button type="button" class="lp-all" id="lpAll">생방 전체 보기</button>`;
    sheetBack.classList.add('open');
    $('closeSheet').onclick = closeSheet;
    const all = $('lpAll');
    if (all) all.onclick = () => openLiveSheet();
  }

function openLiveSheet(){
    if (!sheetBody) return;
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
    return `<a class="lv-card" href="${esc(liveWatchUrl(item.id))}" target="_blank" rel="noopener">` +
      `<span class="lv-thumb"><img src="${esc(liveThumb(item.id))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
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
    const d = LIVE.data;
    if (!d) {
      sheetBody.innerHTML = `<div id="liveSheetRoot"><div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>지금 뭐 볼까</h3>` +
        `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
        `<div class="lv-none">${LIVE.err ? '생방 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' : '생방 목록을 불러오는 중…'}</div></div>`;
      const c = $('closeSheet');
      if (c) c.onclick = closeSheet;
      return;
    }
    const map = liveMyMap();
    const ids = liveMineIds(d, map);
    const mineLiveAll = sortMineLive(d.live.filter(x => ids.has(x.id)), map);
    const mineLive = mineLiveAll.filter(x => !isAlwaysOnLive(x));
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => ids.has(x.id)), map);
    const others = d.live.filter(x => !ids.has(x.id) && (!x.org || x.org === 'Nijisanji') && !isAlwaysOnLive(x));
    const otherStations = d.live.filter(x => !ids.has(x.id) && (!x.org || x.org === 'Nijisanji') && isAlwaysOnLive(x));
    const f = LIVE.filter;
    const shown = others.filter(x => f === 'all' || x.branch === f);

    let html = `<div id="liveSheetRoot">` +
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>지금 뭐 볼까</h3><button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;

    html += `<div class="live-sec"><div class="live-sec-h"><b>⭐ 내 최애 · 유닛</b>` +
      `<span>생방 ${mineLive.length} · 예정 ${mineUp.length}</span></div>`;
    if (!mineLive.length && !mineUp.length) {
      html += `<div class="lv-none">지금은 내 최애 생방·예정이 없어요</div>`;
    } else {
      html += liveGrid(mineLive.concat(mineUp), map);
    }
    if (mineStations.length) {
      html += `<div class="lv-station-row"><span class="lv-station-lbl">상시</span>` +
        mineStations.map(x => `<a class="lv-station-chip" href="${esc(liveWatchUrl(x.id))}" target="_blank" rel="noopener">${esc(liveChName(x, map))} Station</a>`).join('') +
        `</div>`;
    }
    html += `</div>`;

    html += `<div class="live-sec"><div class="live-sec-h"><b>🌐 니지산지 지금 생방</b>` +
      `<span class="lv-filters">` +
        ['all', 'JP', 'EN'].map(k => `<button type="button" class="lv-f${f === k ? ' on' : ''}" data-lvf="${k}">${k === 'all' ? '전체' : k}</button>`).join('') +
      `</span></div>`;
    if (!shown.length) html += `<div class="lv-none">지금은 다른 생방이 없어요</div>`;
    else html += liveGrid(shown, map);
    if (otherStations.length && f !== 'EN') {
      html += `<div class="lv-station-row"><span class="lv-station-lbl">상시</span>` +
        otherStations.map(x => `<a class="lv-station-chip" href="${esc(liveWatchUrl(x.id))}" target="_blank" rel="noopener">${esc(liveChName(x, map))}</a>`).join('') +
        `</div>`;
    }
    html += `</div></div>`;

    sheetBody.innerHTML = html;
    const c = $('closeSheet');
    if (c) c.onclick = closeSheet;
    sheetBody.querySelectorAll('[data-lvf]').forEach(b => {
      b.onclick = () => { LIVE.filter = b.dataset.lvf; renderLiveSheet(); };
    });
  }

document.addEventListener('visibilitychange', () => {
    if (!document.hidden && S.tab === 'cal') loadLive();
  });
