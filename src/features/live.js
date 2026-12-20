/**
 * Live now: the live strip, live sheet, and upcoming list refresh.
 */

import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { $, sheetBack, sheetBody } from '../core/dom.js';
import { GEAR_SVG, GLOBE_SVG, PLACEHOLDER, STAR_SVG } from '../core/icons.js';
import { normalizeBlocked, toggleLiveBlock, visibleLiveStreams } from '../core/live-block.js';
import { isMineStation, stationYtIds } from '../core/live-station.js';
import { capGuestLive, liveGuestLabel, liveNameList } from '../core/live-title.js';
import { S } from '../core/store.js';
import { TODAY, esc, pad2 } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { closeSheet } from './sheet.js';
import { proxyBase } from '../services/custom-videos.js';
import { isUnitChannel, liveMineChannels, liveSourceTag, matchLiveChannel, matchLiveChannels } from '../services/live-match.js';
import { LIVER_DICT, dictSearch } from '../services/liver-dict.js';
import { store } from '../core/storage.js';

const LIVE_TTL = 90 * 1000;

const LIVE = {data: null, at: 0, loading: false, err: '', filter: 'all', blockPanel: false, blockQ: ''};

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

/* 방송 탭 레일의 라이브 빨간 점 — 지금 생방 중인 내 채널 id 들을 DOM 이벤트로 알려 준다.
   상시(Station·24h) 스트림은 점을 계속 켜 두지 않는다. */
function publishRailLive(d, map, ids){
    const out = [];
    (d.live || []).forEach(x => {
      if (!x || !ids.has(x.id) || isAlwaysOnLive(x)) return;
      const c = liveMineCh(x, map);
      if (c && c.id && out.indexOf(c.id) < 0) out.push(c.id);
    });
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
      el.innerHTML = `<span class="ls-lead"><i class="ls-dot"></i>LIVE</span>` +
        `<button type="button" class="ls-pill ls-all" id="liveAllBtn">${LIVE.err ? '다시 시도' : '불러오는 중…'} ›</button>`;
      const b = $('liveAllBtn');
      if (b) b.onclick = () => (LIVE.err ? loadLive(true) : openLiveSheet());
      return;
    }

    const map = liveMyMap();
    const ids = liveMineIds(d, map);
    publishRailLive(d, map, ids);
    const mineLiveAll = sortMineLive(d.live.filter(x => ids.has(x.id)), map);
    const mineLive = mineLiveAll.filter(x => !isAlwaysOnLive(x));
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => ids.has(x.id)), map);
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
      `<a class="lp-thumb" href="${esc(safeUrl(liveWatchUrl(item.id)))}" target="_blank" rel="noopener">` +
        `<img src="${esc(safeImgUrl(liveThumb(item.id)))}" data-fallback="${PLACEHOLDER}" alt=""></a>` +
      `<div class="lp-title">${esc(item.title || '제목 없음')}</div>` +
      `<div class="lp-sub">${esc(nm)} · ${esc(liveWhen(item))}${v ? ` · <b class="v">${esc(v)}명</b> 시청` : ''}</div>` +
      `<a class="lp-open" href="${esc(safeUrl(liveWatchUrl(item.id)))}" target="_blank" rel="noopener">▶ 유튜브에서 보기</a>` +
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
    return `<a class="lv-card" href="${esc(safeUrl(liveWatchUrl(item.id)))}" target="_blank" rel="noopener">` +
      `<span class="lv-thumb"><img src="${esc(safeImgUrl(liveThumb(item.id)))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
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
    const d = LIVE.data;
    if (!d) {
      sheetBody.innerHTML = `<div id="liveSheetRoot"><div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>Live Now</h3>` +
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
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>Live Now</h3><button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;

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
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>숨긴 라이버</h3><button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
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
    if (!document.hidden && S.tab === 'cal') loadLive();
  });
