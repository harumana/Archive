/**
 * Channel UI: the chip bar, channel picker, add/edit sheets, and favourites ordering.
 */

import { $, chipsEl, editBack, editBody, editSheetEl, pickBack, pickBody, pickSheetEl, sheetBack } from '../core/dom.js';
import { CHECK_SVG, CHEV_D_SVG, DOTS_SVG, DRAG_SVG, PENCIL_SVG, PLUS_SVG, REFRESH_SVG, X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { setLoading, toast } from '../core/ui.js';
import { normHex, paletteColor } from '../core/utils/color.js';
import { esc } from '../core/utils/format.js';
import { safeImgUrl } from '../core/utils/url.js';
import { openVideoAddForm } from './forms.js';
import { openSettingsSheet } from './settings.js';
import { closeSheet } from './sheet.js';
import { registerItems } from '../services/api.js';
import { channelByToken, inUnitCalOn, isSubChannel, normKey, relatedSubChannels, shortName, subChannels, tabName, unitLabel, unitOf, unitScopeOn, unitTokensOf } from '../services/channel-model.js';
import { customChannels, deleteCustomChannel, ensureCatalogChannel, ensureScope, mergeCustomChannels, officialCatalogIdForYt, refreshCustomChannel, resetChannelOverride, saveChannelOverride, saveCustomChannels, saveFav, storeCustomChannel } from '../services/channels.js';
import { dictUnitForChannel } from '../services/ledger-livers.js';
import { customCache, fetchAllCustom, fetchCustomChannel, isPersonal } from '../services/custom-videos.js';
import { officialColorFor, pickChannelColor } from '../services/liver-colors.js';
import { LIVER_DICT, dictLabel, dictSearch, dictUnitFor, isRetiredLiver } from '../services/liver-dict.js';
import { normName } from '../services/x-post.js';
import { requestRender } from '../core/bus.js';
import { FAC2RS_MEMBERS } from '../core/fac2rs.js';
import { store } from '../core/storage.js';

function avatarText(c){
    if (c && c.emoji && c.emoji !== '⭐') return c.emoji;
    const n = ((isSubChannel(c) && !c.custom) ? unitLabel(c) : shortName(c) || '?').trim();
    return n.slice(0, 2);
  }

export function chipName(c){
    if (!c) return '';
    if (isSubChannel(c) && !c.custom) return (unitLabel(c) || '').trim();
    const n = (tabName(c) || '').trim();
    if (n.length <= 5) return n;
    if (n.length <= 7 && !/\s/.test(n) && /^[A-Za-z0-9]+$/.test(n)) return n;
    return n.slice(0, 4) + '…';
  }

function avHtml(c){
    const col = (c && c.color) || '#64C8F0';
    if (c && c.avatar) return `<span class="av has-img" style="--c:${esc(col)}"><i class="av-fb">${esc(avatarText(c))}</i><img src="${esc(safeImgUrl(c.avatar))}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
    return `<span class="av" style="--c:${esc(col)}">${esc(avatarText(c))}</span>`;
  }

export function renderChips(){
    const favs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const list = favs.slice();
    if (S.curCh !== 'all' && S.chMap[S.curCh] && !list.some(c => c.id === S.curCh)) list.push(S.chMap[S.curCh]);

    const parts = [`<button type="button" class="avchip${S.curCh === 'all' ? ' on' : ''}" data-ch="all" style="--c:#8b93a3" aria-label="전체 채널">` +
      `<span class="av av-all"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.1" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="3.1" y="13.5" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="13.5" width="7.4" height="7.4" rx="2.3"/></svg></span>` +
      `<span class="av-nm">전체</span></button>`];
    list.forEach(c => {
      parts.push(
        `<button type="button" class="avchip${S.curCh === c.id ? ' on' : ''}${isSubChannel(c) ? ' sub' : ''}" data-ch="${esc(c.id)}" style="--c:${esc(c.color)}" title="${esc(shortName(c))}">` +
        avHtml(c) + `<span class="av-nm">${esc(chipName(c))}</span></button>`
      );
    });
    parts.push(`<button type="button" class="avchip av-more" id="chMoreBtn" style="--c:#8b93a3" aria-label="채널 편집 · 켜기·순서·추가">` +
      `<span class="av">${DOTS_SVG}</span><span class="av-nm">편집</span></button>`);
    chipsEl.innerHTML = parts.join('');
    chipsEl.querySelectorAll('.avchip[data-ch]').forEach(btn => {
      btn.addEventListener('click', () => switchChannel(btn.dataset.ch));
    });
    const moreBtn = $('chMoreBtn');
    if (moreBtn) moreBtn.addEventListener('click', openChannelPicker);
    renderRail();
  }

/* ---- 초슬림 아바타 레일 (2안 · 52px, 이름 생략) — 방송·리스트·곡·스크랩 탭 ---- */
/* 라이버 채널을 고르는 탭이면 왼쪽 세로 레일을 쓴다. 보관함·가계부·설정은 칩 줄도 레일도 없다. */
export function isRailTab(tab){
    return tab === 'cal' || tab === 'series' || tab === 'songs' || tab === 'scrap';
  }

let railLiveIds = new Set();
let railReorderActive = false;
const RAIL_COLLAPSED_KEY = 'bg_rail_collapsed';

function railIsCollapsed(){
    try { return store.getItem(RAIL_COLLAPSED_KEY) === '1'; } catch (e) { return false; }
  }

function railMiniAvHtml(){
    const c = (S.curCh !== 'all' && S.chMap[S.curCh]) ? S.chMap[S.curCh] : null;
    if (!c) {
      return `<span class="brand-rail-av all" id="railMiniAv" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.1" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="3.1" y="13.5" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="13.5" width="7.4" height="7.4" rx="2.3"/></svg></span>`;
    }
    const fb = `<i class="av-fb">${esc(avatarText(c))}</i>`;
    const img = c.avatar ? `<img src="${esc(safeImgUrl(c.avatar))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
    return `<span class="brand-rail-av${c.avatar ? ' has-img' : ''}" id="railMiniAv" style="--c:${esc(c.color || '#64C8F0')}" aria-hidden="true">${fb}${img}</span>`;
  }

function railAvatarHtml(c){
    const fb = `<i class="av-fb">${esc(avatarText(c))}</i>`;
    if (c && c.avatar) return `<span class="rail-av has-img">${fb}<img src="${esc(safeImgUrl(c.avatar))}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
    return `<span class="rail-av">${fb}</span>`;
  }

function applyRailLive(){
    const rail = $('chRail');
    if (!rail) return;
    rail.querySelectorAll('.rail-item[data-ch]').forEach(btn => {
      const id = btn.dataset.ch;
      if (!id || id === 'all') return;
      const want = railLiveIds.has(id);
      const dot = btn.querySelector('.rail-live');
      if (want && !dot) {
        const i = document.createElement('i');
        i.className = 'rail-live';
        i.setAttribute('aria-hidden', 'true');
        btn.appendChild(i);
      } else if (!want && dot) dot.remove();
      const nm = btn.dataset.nm || '';
      const label = want && nm ? `${nm} · 라이브 중` : (nm || '채널');
      btn.title = label;
      btn.setAttribute('aria-label', label);
    });
  }

function syncRailMetrics(){
    const tb = $('tabbar');
    if (!tb) return;
    const h = Math.round(tb.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--tabbar-h', h + 'px');
  }

export function renderRail(){
    const rail = $('chRail');
    if (!rail) return;
    if (railReorderActive) return;   /* 순서를 바꾸는 중에는 다시 그리지 않는다 */
    const hasCh = !!(S.channels && S.channels.length);
    const railTab = isRailTab(S.tab) && hasCh;
    const collapsed = railTab && railIsCollapsed();
    const show = railTab && !collapsed;
    rail.hidden = !show;
    document.body.classList.toggle('rail-on', show);
    document.body.classList.toggle('rail-collapsed', collapsed);
    const openBtn = $('railOpenBtn');
    if (openBtn) {
      openBtn.hidden = !collapsed;
      if (collapsed) {
        const cur = $('railMiniAv');
        if (cur) cur.outerHTML = railMiniAvHtml();
        const c = (S.curCh !== 'all' && S.chMap[S.curCh]) ? S.chMap[S.curCh] : null;
        const nm = c ? (shortName(c) || tabName(c) || '') : '전체';
        openBtn.title = `채널 레일 펼치기 · ${nm}`;
        openBtn.setAttribute('aria-label', `채널 레일 펼치기 (현재 ${nm})`);
      }
    }
    if (!show) return;

    const favs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const list = favs.slice();
    if (S.curCh !== 'all' && S.chMap[S.curCh] && !list.some(c => c.id === S.curCh)) list.push(S.chMap[S.curCh]);
    const allOn = S.curCh === 'all';
    let h = `<button type="button" class="rail-collapse" id="railCollapseBtn" aria-label="채널 레일 접기" title="채널 레일 접기">` +
        `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14.5 6l-6 6 6 6"/></svg>` +
      `</button>` +
      `<div class="rail-scroll">` +
      `<button type="button" class="rail-item rail-all${allOn ? ' on' : ''}" data-ch="all" data-nm="전체" aria-label="전체 채널" title="전체" aria-pressed="${allOn}">` +
        `<span class="rail-av rail-av-all" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.1" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="3.1" y="13.5" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="13.5" width="7.4" height="7.4" rx="2.3"/></svg></span>` +
      `</button>`;
    list.forEach(c => {
      const on = S.curCh === c.id;
      const nm = shortName(c) || tabName(c) || '';
      h += `<button type="button" class="rail-item${on ? ' on' : ''}${isSubChannel(c) ? ' sub' : ''}" data-ch="${esc(c.id)}" data-nm="${esc(nm)}" style="--c:${esc(c.color || '#64C8F0')}" aria-label="${esc(nm)}" title="${esc(nm)}" aria-pressed="${on}">` +
        railAvatarHtml(c) +
      `</button>`;
    });
    h += `</div>` +
      `<button type="button" class="rail-edit" id="railEditBtn" aria-label="채널 편집" title="채널 편집">` +
        `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.2 19.8l1.1-4 10.9-10.9a2 2 0 0 1 2.83 0l.07.07a2 2 0 0 1 0 2.83L8.2 18.7l-4 1.1z"/><path d="M14.8 6.3l2.9 2.9"/></svg>` +
      `</button>`;
    rail.innerHTML = h;
    rail.querySelectorAll('.rail-item[data-ch]').forEach(btn => {
      btn.addEventListener('click', () => switchChannel(btn.dataset.ch));
    });
    const ed = $('railEditBtn');
    if (ed) ed.addEventListener('click', openChannelPicker);
    applyRailLive();
    syncRailMetrics();
  }

/* live.js 가 생방 목록을 갱신할 때 고른 채널 id 를 알려 준다 (import 사이클 없이 DOM 이벤트로). */
document.addEventListener('archive:live', e => {
    const ids = e && e.detail;
    railLiveIds = new Set(Array.isArray(ids) ? ids : []);
    if (isRailTab(S.tab)) applyRailLive();
  });

/* 레일 접기/펼치기 — 상태는 localStorage 에 저장(기본 펼침). 방송·리스트·스크랩 탭 모두 공통. */
document.addEventListener('click', e => {
    const t = e.target && e.target.closest ? e.target.closest('#railCollapseBtn, #railOpenBtn') : null;
    if (!t) return;
    try { store.setItem(RAIL_COLLAPSED_KEY, t.id === 'railCollapseBtn' ? '1' : '0'); } catch (err) {}
    requestRender();
  });

export function bindChipReorder(){
    if (!chipsEl) return;
    const HOLD_MS = 380, MOVE_CANCEL = 8;
    let pressTimer = 0, startX = 0, startY = 0;
    let dragEl = null, dragPid = null, autoTimer = 0, autoDir = 0;
    let suppressClick = false, suppressTimer = 0, dragMoved = false, dragTouch = false;

    const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; } };
    const suppressNextClick = () => {
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressClick = false; }, 700);
    };
    const stopAuto = () => { if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; } autoDir = 0; };

    const moveTo = x => {
      if (!dragEl) return;
      const items = Array.from(chipsEl.querySelectorAll('.avchip[data-ch]'))
        .filter(b => b !== dragEl && b.dataset.ch !== 'all');
      let before = null;
      for (const b of items) {
        const r = b.getBoundingClientRect();
        if (x < r.left + r.width / 2) { before = b; break; }
      }
      const anchor = before || $('chMoreBtn');
      if (anchor) { if (dragEl.nextElementSibling !== anchor) chipsEl.insertBefore(dragEl, anchor); }
      else if (dragEl.nextElementSibling) chipsEl.appendChild(dragEl);
    };

    const finish = (commit) => {
      clearPress();
      stopAuto();
      const el = dragEl;
      if (!el) { dragPid = null; return; }
      dragEl = null;
      dragPid = null;
      el.classList.remove('dragging');
      chipsEl.classList.remove('reordering');

      if (dragMoved || dragTouch) suppressNextClick();
      if (commit) {
        const domOrder = Array.from(chipsEl.querySelectorAll('.avchip[data-ch]'))
          .map(b => b.dataset.ch).filter(id => id && id !== 'all');

        const order = domOrder.filter(id => S.fav.includes(id));
        if (order.length && order.join('|') !== S.fav.join('|')) {
          S.fav = order;
          saveFav();
          renderChips();
          toast('라이버 순서를 바꿨어요');
          return;
        }
      }
      renderChips();
    };

    chipsEl.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const chip = e.target.closest && e.target.closest('.avchip[data-ch]');
      if (!chip || chip.dataset.ch === 'all') return;
      clearPress();
      startX = e.clientX; startY = e.clientY;
      dragTouch = e.pointerType !== 'mouse';
      const pid = e.pointerId;
      pressTimer = setTimeout(() => {
        pressTimer = 0;
        dragEl = chip;
        dragPid = pid;
        dragMoved = false;
        chip.classList.add('dragging');
        chipsEl.classList.add('reordering');

        if (e.pointerType !== 'mouse') suppressNextClick();
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
        moveTo(startX);
      }, HOLD_MS);
    }, {passive: true});

    document.addEventListener('pointermove', e => {
      if (dragEl) {
        if (dragPid !== null && e.pointerId !== dragPid) return;
        if (e.cancelable) e.preventDefault();
        if (!dragMoved) { dragMoved = true; suppressNextClick(); }
        moveTo(e.clientX);
        const r = chipsEl.getBoundingClientRect();
        const dir = e.clientX < r.left + 34 ? -1 : (e.clientX > r.right - 34 ? 1 : 0);
        if (dir !== autoDir) {
          stopAuto();
          autoDir = dir;
          if (dir) autoTimer = setInterval(() => { chipsEl.scrollLeft += dir * 10; }, 16);
        }
        return;
      }
      if (!pressTimer) return;
      if (Math.abs(e.clientX - startX) > MOVE_CANCEL || Math.abs(e.clientY - startY) > MOVE_CANCEL) clearPress();
    }, {passive: false});

    document.addEventListener('pointerup', () => { finish(!!dragEl); }, true);
    document.addEventListener('pointercancel', () => { finish(false); }, true);

    chipsEl.addEventListener('click', e => {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);

    chipsEl.addEventListener('touchmove', e => {
      if (dragEl && e.cancelable) e.preventDefault();
    }, {passive: false});
    chipsEl.addEventListener('contextmenu', e => {
      if (dragEl) e.preventDefault();
    });
  }

/* ---- 세로 레일 롱프레스 순서 변경 ----
   0.4초 꾹 누르면 누른 아이콘이 살짝 커지며 드래그 모드로 들어가고, 위아래로 끌어
   즐겨찾기(bg_fav_ch) 순서를 바꾼다. 스크롤(overflow-y)과 겹치지 않게 롱프레스 전에
   8px 넘게 움직이면(스크롤 시작) 취소하고, 드래그 중에는 touchmove 기본 동작을 막는다. */
let railReorderBound = false;

export function bindRailReorder(){
    const rail = $('chRail');
    if (!rail || railReorderBound) return;
    railReorderBound = true;
    const HOLD_MS = 400, MOVE_CANCEL = 8;
    let pressTimer = 0, startX = 0, startY = 0, lastY = 0;
    let dragEl = null, dragPid = null, autoTimer = 0, autoDir = 0;
    let suppressClick = false, suppressTimer = 0, dragMoved = false, dragTouch = false;

    const scrollEl = () => rail.querySelector('.rail-scroll');
    const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; } };
    const suppressNextClick = () => {
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressClick = false; }, 700);
    };
    const stopAuto = () => { if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; } autoDir = 0; };

    const moveTo = y => {
      if (!dragEl) return;
      const box = scrollEl();
      if (!box) return;
      const items = Array.from(box.querySelectorAll('.rail-item[data-ch]'))
        .filter(b => b !== dragEl && b.dataset.ch !== 'all');
      let before = null;
      for (const b of items) {
        const r = b.getBoundingClientRect();
        if (y < r.top + r.height / 2) { before = b; break; }
      }
      if (before) { if (dragEl.nextElementSibling !== before) box.insertBefore(dragEl, before); }
      else if (dragEl.nextElementSibling) box.appendChild(dragEl);
    };

    const finish = (commit) => {
      clearPress();
      stopAuto();
      railReorderActive = false;
      const el = dragEl;
      const box = scrollEl();
      if (!el) { dragPid = null; return; }
      dragEl = null;
      dragPid = null;
      el.classList.remove('dragging');
      if (box) box.classList.remove('reordering');

      if (dragMoved || dragTouch) suppressNextClick();
      if (commit && el.isConnected && box) {
        const domOrder = Array.from(box.querySelectorAll('.rail-item[data-ch]'))
          .map(b => b.dataset.ch).filter(id => id && id !== 'all');
        const order = domOrder.filter(id => S.fav.includes(id));
        const next = order.concat(S.fav.filter(id => !order.includes(id)));
        if (order.length && next.join('|') !== S.fav.join('|')) {
          S.fav = next;
          saveFav();   /* bg_fav_ch 저장 + 드라이브 동기화(scheduleSync) 트리거 */
          renderRail();
          toast('레일 순서를 바꿨어요');
          return;
        }
      }
      renderRail();
    };

    rail.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const item = e.target.closest && e.target.closest('.rail-item[data-ch]');
      if (!item || item.dataset.ch === 'all') return;
      clearPress();
      startX = e.clientX; startY = e.clientY; lastY = e.clientY;
      dragTouch = e.pointerType !== 'mouse';
      const pid = e.pointerId;
      pressTimer = setTimeout(() => {
        pressTimer = 0;
        if (!item.isConnected) return;
        dragEl = item;
        dragPid = pid;
        dragMoved = false;
        railReorderActive = true;
        item.classList.add('dragging');
        const box = scrollEl();
        if (box) box.classList.add('reordering');
        if (e.pointerType !== 'mouse') suppressNextClick();
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
      }, HOLD_MS);
    }, {passive: true});

    document.addEventListener('pointermove', e => {
      if (dragEl) {
        if (dragPid !== null && e.pointerId !== dragPid) return;
        if (e.cancelable) e.preventDefault();
        if (!dragMoved) { dragMoved = true; suppressNextClick(); }
        lastY = e.clientY;
        moveTo(lastY);
        const box = scrollEl();
        if (box) {
          const r = box.getBoundingClientRect();
          const dir = e.clientY < r.top + 34 ? -1 : (e.clientY > r.bottom - 34 ? 1 : 0);
          if (dir !== autoDir) {
            stopAuto();
            autoDir = dir;
            if (dir) autoTimer = setInterval(() => { box.scrollTop += dir * 10; moveTo(lastY); }, 16);
          }
        }
        return;
      }
      if (!pressTimer) return;
      if (Math.abs(e.clientX - startX) > MOVE_CANCEL || Math.abs(e.clientY - startY) > MOVE_CANCEL) clearPress();
    }, {passive: false});

    document.addEventListener('pointerup', () => { finish(!!dragEl); }, true);
    document.addEventListener('pointercancel', () => { finish(false); }, true);

    rail.addEventListener('click', e => {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);

    rail.addEventListener('touchmove', e => {
      if (dragEl && e.cancelable) e.preventDefault();
    }, {passive: false});
    rail.addEventListener('contextmenu', e => {
      if (dragEl) e.preventDefault();
    });
  }

export async function switchChannel(cid){
    if (cid === S.curCh) return;
    S.curCh = cid;
    sessionStorage.setItem('bg_ch', cid);
    setLoading(true);
    try { await ensureScope(cid); } catch (e) { console.warn(e); }
    setLoading(false);
    requestRender();
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

export function shareUrl(){
    const base = location.origin + location.pathname;
    return `${base}?ch=${S.fav.join(',')}`;
  }

export function openAddChannelSheet(){
    openChannelPicker();
    setTimeout(() => {
      const i = $('ccInput');
      if (i) { i.focus(); i.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    }, 220);
  }

const COLOR_PRESETS = ['#64C8F0','#9B8CFF','#FF8FB1','#F59E0B','#10B981','#3B82F6','#EF4444','#A3A3A3'];

/* 팍투르즈(FAC2RS)는 두 멤버가 유튜브 채널 하나를 같이 쓴다 — 채널 색 편집에서
   멤버 공식 색(뤼에르 #FFBDC2 · 로뷔스트 #AED8F9)을 한 번에 넣도록 전용 버튼을 둔다.
   색·이름은 core/fac2rs.js 한 곳에서 온다(뱃지·스크랩 필터와 같은 값). */
const FAC2RS_MEMBER_COLORS = FAC2RS_MEMBERS;

function fac2rsMembersOf(c){
  if (!c) return null;
  const unit = dictUnitForChannel(c);
  const key = String((unit && unit.key) || '').toLowerCase();
  return (c.id === 'facs' || key === 'fac2rs') ? FAC2RS_MEMBER_COLORS : null;
}

export function sheetHeadHtml(title, sub){
    return `<div class="sheet-head"><b style="font-size:15.5px">${esc(title)}</b>` +
      (sub ? `<span class="ss-headsub">${esc(sub)}</span>` : '') +
      `<button type="button" class="sheet-close" data-sheet-close="1" aria-label="닫기">${X_SVG}</button></div>`;
  }

export function setSec(key, title, sub, body, open){
    return `<details class="set-sec" data-sec="${key}"${open ? ' open' : ''}>` +
      `<summary><span class="ss-t">${esc(title)}</span>` +
        (sub ? `<span class="ss-sub">${esc(sub)}</span>` : '') +
        `<span class="ss-ar" aria-hidden="true">${CHEV_D_SVG}</span></summary>` +
      `<div class="ss-body">${body}</div></details>`;
  }

export function unitTagHtml(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c) return '';
    const toks = [];
    const push = t => {
      const k = normKey(t);
      if (!k || toks.some(x => normKey(x) === k)) return;
      toks.push(t);
    };
    if (c.group) String(c.group).split(/\s*[·・|,]\s*/).map(s => s.trim()).filter(Boolean).forEach(push);
    unitTokensOf(c).forEach(push);
    const seen = new Set();
    const out = [];
    toks.forEach(tok => {
      const sub = channelByToken(tok);
      if (sub && sub.id === id) return;
      const label = sub ? (isSubChannel(sub) ? unitLabel(sub) : shortName(sub)) : tok;
      const k = normKey(label);
      if (!k || seen.has(k)) return;
      seen.add(k);
      if (sub) {
        out.push(`<button type="button" class="unit-tag link" data-unit="${esc(sub.id)}" title="${esc(label)} 달력만 보기">${esc(label)}</button>`);
      } else {
        out.push(`<span class="unit-tag">${esc(label)}</span>`);
      }
    });
    return out.join('');
  }

function setRowHtml(c, on, opt){
    opt = opt || {};
    const units = unitTagHtml(c.id);
    const ck = on
      ? `<button type="button" class="ch-ck on" data-off="${esc(c.id)}" aria-label="${esc(shortName(c))} 끄기" title="끄기">${CHECK_SVG}</button>`
      : `<button type="button" class="ch-ck" data-on="${esc(c.id)}" aria-label="${esc(shortName(c))} 켜기" title="켜기"></button>`;
    return `<div class="ch-row flat${on ? ' on' : ''}" data-row="${esc(c.id)}" data-onrow="${on ? '1' : '0'}">` +
      (on
        ? `<button type="button" class="ch-drag" data-drag="${esc(c.id)}" aria-label="순서 변경 · 꾹 눌러 위아래로">${DRAG_SVG}</button>`
        : `<span class="ch-drag gap" aria-hidden="true"></span>`) +
      `<div class="ch-pick" role="button" tabindex="0" data-fav="${esc(c.id)}" aria-pressed="${on ? 'true' : 'false'}">` +
        `<span class="ch-dot" style="background:${esc(c.color || '#64C8F0')}"></span>` +
        `<span class="ch-nm"><span class="ch-nm-t">${esc(shortName(c))}</span>${units}</span>` +
      `</div>` +
      (opt.custom ? `<button type="button" class="ch-act" data-cc-refresh="${esc(c.id)}" aria-label="${esc(shortName(c))} 최신 영상 새로고침" title="최신 영상 새로고침">${REFRESH_SVG}</button>` : '') +
      `<button type="button" class="ch-act" data-ch-edit="${esc(c.id)}" aria-label="${esc(shortName(c))} 편집" title="편집">${PENCIL_SVG}</button>` +
      (!on && opt.custom ? `<button type="button" class="ch-del" data-ch-del="${esc(c.id)}" aria-label="${esc(shortName(c))} 채널 삭제" title="채널 삭제">${X_SVG}</button>` : '') +
      ck +
    `</div>`;
  }

function subRowHtml(u){
    const cur = S.curCh === u.id;
    const man = S.manifest && S.manifest.channels && S.manifest.channels[u.id];
    const cc = u.custom ? customCache(u.channelId) : null;
    const cnt = (cc && cc.count) || (man && man.count) || 0;
    return `<div class="ch-row${cur ? ' on' : ''}" data-row="${esc(u.id)}" data-onrow="0">` +
      `<div class="ch-pick" role="button" tabindex="0" data-pick="${esc(u.id)}">` +
        `<span class="ch-dot" style="background:${esc(u.color || '#64C8F0')}"></span>` +
        `<span class="ch-nm"><span class="ch-nm-t">${esc(unitLabel(u))}</span>${cur ? '<em class="ch-unit-on" style="margin-left:6px;font-style:normal;font-size:11px;color:var(--accent)">보기 중</em>' : ''}</span>` +
        (cnt ? `<span class="ch-cnt">${cnt}개</span>` : '') +
      `</div>` +
      (u.custom ? `<button type="button" class="ch-act" data-cc-refresh="${esc(u.id)}" aria-label="${esc(unitLabel(u))} 최신 영상 새로고침" title="최신 영상 새로고침">${REFRESH_SVG}</button>` : '') +
      `<button type="button" class="ch-act" data-ch-edit="${esc(u.id)}" aria-label="${esc(unitLabel(u))} 편집" title="편집">${PENCIL_SVG}</button>` +
      `<button type="button" class="ch-ck" data-fav="${esc(u.id)}" aria-label="${esc(unitLabel(u))} 상단 고정"></button>` +
    `</div>`;
  }

function bindChRows(root, after){
    root.querySelectorAll('[data-fav]').forEach(b => {
      b.onclick = () => { if (toggleFavChannel(b.dataset.fav) && after) after(); };
    });
    root.querySelectorAll('[data-on]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.on;
        if (!S.fav.includes(id)) {
          S.fav = S.fav.concat([id]);
          saveFav();
          renderChips();
          requestRender();
          const c = S.chMap[id];
          toast((c ? shortName(c) : id) + ' 켰어요');
        }
        if (after) after();
      };
    });
    root.querySelectorAll('[data-off]').forEach(b => {
      b.onclick = (e) => { e.stopPropagation(); if (toggleFavChannel(b.dataset.off) && after) after(); };
    });
    root.querySelectorAll('[data-pick]').forEach(b => {
      b.onclick = () => {
        const target = b.dataset.pick;
        const next = (S.curCh === target) ? 'all' : target;
        closeChannelPicker();
        switchChannel(next);
      };
    });
    root.querySelectorAll('[data-unit]').forEach(b => {
      b.onclick = (e) => { e.stopPropagation(); closeChannelPicker(); switchChannel(b.dataset.unit); };
    });
    root.querySelectorAll('[data-ch-edit]').forEach(b => { b.onclick = () => openChannelEdit(b.dataset.chEdit); });
    root.querySelectorAll('[data-ch-del]').forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        const id = b.dataset.chDel;
        const c = S.chMap[id];
        if (b.dataset.armed !== '1') {
          b.dataset.armed = '1';
          b.textContent = '삭제?';
          b.classList.add('armed');
          if (b.armTimer) clearTimeout(b.armTimer);
          b.armTimer = setTimeout(() => {
            if (!b.isConnected) return;
            b.dataset.armed = '';
            b.innerHTML = X_SVG;
            b.classList.remove('armed');
          }, 3000);
          return;
        }
        if (b.armTimer) clearTimeout(b.armTimer);
        if (!deleteCustomChannel(id)) { toast('채널을 지우지 못했어요'); return; }
        renderChips();
        requestRender();
        if (after) after();
        toast(`${c ? shortName(c) : id} 채널을 삭제했어요`);
      };
    });
    root.querySelectorAll('.ch-pick[role="button"]').forEach(el => {
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } };
    });
    enableRowSort(root, after);
  }

export let chSort = null;

let chSortEnd = null;

let chSortSuppress = 0;

function enableRowSort(root, after){
    const list = root.querySelector('.ch-list.sorted');
    if (!list) return;
    const onRows = () => Array.from(list.querySelectorAll(':scope > .ch-row[data-onrow="1"]'));
    let press = null;
    let pointerId = null;

    const begin = (row, y, e) => {
      const els = onRows();
      const from = els.indexOf(row);
      if (from < 0) return false;
      const rects = els.map(el => el.getBoundingClientRect());
      const step = els.length > 1 ? (rects[1].top - rects[0].top) : (rects[0].height + 5);
      chSort = {els, step, from, to: from, row, y0: y, moved: false};
      chSortEnd = finish;
      chSortSuppress = Number.MAX_SAFE_INTEGER;
      row.classList.add('sorting');
      document.body.classList.add('ch-sorting');
      if (e && e.pointerId != null) { pointerId = e.pointerId; try { row.setPointerCapture(e.pointerId); } catch (err) {} }
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (err) {} }
      return true;
    };

    const moveTo = (y) => {
      if (!chSort) return;
      const dy = y - chSort.y0;
      if (!chSort.moved && Math.abs(dy) < 3) return;
      chSort.moved = true;
      chSort.row.style.transform = `translateY(${dy}px)`;
      let to = chSort.from + Math.round(dy / chSort.step);
      to = Math.max(0, Math.min(chSort.els.length - 1, to));
      chSort.to = to;
      chSort.els.forEach((el, i) => {
        if (i === chSort.from) return;
        let shift = 0;
        if (chSort.from < to && i > chSort.from && i <= to) shift = -chSort.step;
        else if (to < chSort.from && i >= to && i < chSort.from) shift = chSort.step;
        el.style.transition = 'transform 120ms ease';
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };

    const finish = () => {
      if (!chSort) { cancelPress(); return; }
      const st = chSort;
      chSort = null;
      chSortEnd = null;
      if (pointerId != null) { try { st.row.releasePointerCapture(pointerId); } catch (err) {} pointerId = null; }
      document.body.classList.remove('ch-sorting');
      st.row.classList.remove('sorting');
      st.row.style.transform = '';
      st.els.forEach(el => {
        el.style.transition = 'transform 150ms ease';
        el.style.transform = '';
        setTimeout(() => { el.style.transition = ''; }, 200);
      });
      if (st.to !== st.from) {
        const id = st.row.dataset.row;
        const arr = S.fav.slice();
        const i = arr.indexOf(id);
        if (i >= 0) {
          arr.splice(i, 1);
          arr.splice(Math.min(st.to, arr.length), 0, id);
          S.fav = arr;
          saveFav();
          renderChips();
        }
      }
      cancelPress();
      chSortSuppress = Date.now() + 450;
      if (after) setTimeout(after, 0);
    };

    function cancelPress(){ if (press && press.timer) clearTimeout(press.timer); press = null; }

    list.addEventListener('pointerdown', e => {
      if (chSort) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const row = e.target.closest('.ch-row[data-onrow="1"]');
      if (!row || !list.contains(row)) return;
      const handle = !!e.target.closest('.ch-drag');
      cancelPress();
      press = {row, y: e.clientY, x: e.clientX, timer: 0};
      if (handle) {
        e.preventDefault();
        begin(row, e.clientY, e);
      } else {
        const ev = e;
        press.timer = setTimeout(() => { if (press && press.row === row) begin(row, ev.clientY, ev); }, 220);
      }
    });

    list.addEventListener('pointermove', e => {
      if (chSort) { moveTo(e.clientY); return; }
      if (!press) return;
      if (Math.abs(e.clientY - press.y) > 8 || Math.abs(e.clientX - press.x) > 8) cancelPress();
    });

    list.addEventListener('pointerup', finish);
    list.addEventListener('pointercancel', finish);

    list.addEventListener('click', e => {
      if (Date.now() < chSortSuppress) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

export function initSortGuards(){
    document.addEventListener('touchmove', e => {
      if (chSort && e.cancelable) e.preventDefault();
    }, {passive: false});
    document.addEventListener('pointerup', () => { if (chSortEnd) chSortEnd(); }, {passive: true});
    document.addEventListener('pointercancel', () => { if (chSortEnd) chSortEnd(); }, {passive: true});
  }

function toggleFavChannel(id){
    const on = S.fav.includes(id);
    if (on) {
      if (S.fav.length <= 1) { toast('최애는 1명 이상 골라 주세요'); return false; }
      S.fav = S.fav.filter(x => x !== id);
    } else {
      S.fav = S.fav.concat([id]);
    }
    saveFav();
    renderChips();
    requestRender();
    return true;
  }

function moveFav(id, dir){
    const i = S.fav.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= S.fav.length) return;
    const arr = S.fav.slice();
    arr.splice(i, 1);
    arr.splice(j, 0, id);
    S.fav = arr;
    saveFav();
    renderChips();
    requestRender();
    if (pickBack && pickBack.classList.contains('open')) renderChannelPicker();
    if (sheetBack.classList.contains('open')) openSettingsSheet();
  }

function renderChannelPicker(){
    if (!pickBody) return;
    const prevScroll = pickSheetEl ? pickSheetEl.scrollTop : 0;
    const personal = S.channels.filter(c => isPersonal(c.id) || c.custom);
    const mine = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const rest = personal.filter(c => !S.fav.includes(c.id) && !isSubChannel(c));
    const units = relatedSubChannels(mine);
    const rowsHtml =
      (mine.length ? `<div class="ch-sub">켜진 채널 <em>${mine.length}개</em></div>` : '') +
      mine.map(c => setRowHtml(c, true, {custom: !!c.custom})).join('') +
      (rest.length ? `<div class="ch-sub">꺼진 채널 <em>${rest.length}개</em></div>` +
        rest.map(c => setRowHtml(c, false, {custom: !!c.custom})).join('') : '');
    pickBody.innerHTML = sheetHeadHtml('편집', `${mine.length}개 켜짐 · 꾹 눌러 순서 변경`) +
      `<p class="set-desc">켜 둔 채널만 달력에 떠요. 손잡이나 행을 꾹 눌러 위아래로 끌면 순서가 바뀌고, 체크 원을 누르면 꺼져요. 연필을 누르면 이름·색·같이 띄울 달력을 바꿔요.</p>` +
      `<div class="ch-list sorted flat">${rowsHtml || '<div class="cc-sub">아직 채널이 없어요. 아래에서 추가해요.</div>'}</div>` +
      (units.length ? `<div class="ch-sub">유닛 채널 <em>탭하면 그 유닛 달력</em></div><div class="ch-list">${units.map(subRowHtml).join('')}</div>` : '') +
      `<div class="ss-div"></div>` +
      `<div class="ch-sub">채널 추가 <em>사전에서 이름으로 찾기</em></div>` +
      `<div class="ed-grp-chips" id="ccKindTabs" style="margin-bottom:8px">` +
        `<button type="button" class="cchip on" data-add-kind="liver">라이버</button>` +
        `<button type="button" class="cchip" data-add-kind="unit">유닛</button>` +
      `</div>` +
      `<div class="share-row"><input id="ccDict" placeholder="라이버 · 유닛 이름 검색" autocomplete="off" autocapitalize="off" spellcheck="false"></div>` +
      `<div class="lg-lv-list cc-dict" id="ccDictList"></div>` +
      `<details class="cc-manual" id="ccManual"><summary>채널 주소·핸들로 직접 추가</summary>` +
        `<div class="share-row"><input id="ccInput" placeholder="@handle 또는 채널 주소" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" id="ccAdd">추가</button></div>` +
      `</details>` +
      `<div class="cc-msg" id="ccMsg"></div>` +
      `<div class="ss-div"></div>` +
      `<div class="ch-sub">영상 추가 <em>링크 하나만 달력에</em></div>` +
      `<div class="ed-grp-chips"><button type="button" class="cchip" id="cvOpen">${PLUS_SVG}<span>영상 링크 추가</span></button></div>`;
    pickBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeChannelPicker; });
    bindChRows(pickBody, renderChannelPicker);
    bindChannelAdd(pickBody, renderChannelPicker);
    const cvOpen = pickBody.querySelector('#cvOpen');
    if (cvOpen) cvOpen.onclick = () => {
      closeChannelPicker();
      openVideoAddForm({target: S.curCh !== 'all' ? S.curCh : ''});
    };
    if (pickSheetEl) pickSheetEl.scrollTop = prevScroll;
  }

/* 카탈로그 공식 채널을 재사용한다 — 같은 유튜브 채널을 커스텀(yt_…)으로 새로 만들지 않고
   공식 슬러그 채널을 이 기기 채널 목록에 올려 즐겨찾기에 넣고 그 채널로 바꾼다. */
async function useOfficialChannel(catId){
    const c = ensureCatalogChannel(catId);
    if (!c) return false;
    const name = shortName(c) || catId;
    const already = S.fav.includes(catId);
    if (!already) { S.fav = S.fav.concat([catId]); saveFav(); }
    renderChips();
    requestRender();
    toast(already ? `${name} 채널로 열었어요` : `${name} 추가 완료 · 공식 채널로 켰어요`);
    closeChannelPicker();
    closeSheet();
    await switchChannel(catId);
    return true;
  }

function bindChannelAdd(root, after){
    const ccInput = root.querySelector('#ccInput');
    const ccMsg = root.querySelector('#ccMsg');
    if (!ccInput) return;
    const addBtn = root.querySelector('#ccAdd');
    let addAsUnit = false;
    root.querySelectorAll('[data-add-kind]').forEach(btn => {
      btn.onclick = () => {
        addAsUnit = (btn.dataset.addKind === 'unit');
        root.querySelectorAll('[data-add-kind]').forEach(x => x.classList.toggle('on', x === btn));
        ccInput.placeholder = addAsUnit ? '유닛 @handle 또는 채널 주소' : '라이버 @handle 또는 채널 주소';
        if (addBtn) addBtn.textContent = addAsUnit ? '유닛 추가' : '라이버 추가';
      };
    });
    const setCcMsg = (t, col) => { if (!ccMsg) return; ccMsg.textContent = t || ''; ccMsg.style.color = col || 'var(--ink3)'; };

    const addCustomChannel = async () => {
      const raw = (ccInput.value || '').trim();
      if (!raw) { setCcMsg('핸들(@name)이나 채널 주소를 넣어 주세요'); return; }
      if (addBtn) addBtn.disabled = true;
      setCcMsg('유튜브에서 채널을 찾는 중…');
      try {
        /* 먼저 채널만 찾아본다 — 공식 카탈로그 채널이면 전체 기간을 받아 오지 않고 그
           공식 슬러그를 그대로 재사용한다. */
        const first = await fetchCustomChannel({handle: raw}, '', null, { days: 3650, maxPages: 1 });
        const chId = first.channel && first.channel.id;
        if (!chId) throw new Error('채널 정보를 받지 못했어요.');
        const catId = officialCatalogIdForYt(chId);
        if (catId) { await useOfficialChannel(catId); return; }
        setCcMsg(`${(first.channel && first.channel.title) || raw} 전체 기간 불러오는 중…`);
        const got = await fetchAllCustom({channelId: chId, handle: raw}, d => {
          if (d && d.channel) setCcMsg(`${d.channel.title} 전체 기간 불러오는 중…` + (d.collected ? ` ${d.collected}개` : ''));
          else if (d && d.collected) setCcMsg(`전체 기간 불러오는 중… ${d.collected}개`);
        }, first);
        if (customChannels().some(c => c.channelId === chId)) {
          setCcMsg('이미 추가된 채널이에요.');
          if (addBtn) addBtn.disabled = false;
          return;
        }
        const dup = S.channels.find(c => c.ytChannelId && c.ytChannelId === chId);
        if (dup) {
          setCcMsg(`이미 아카이브에 있는 채널이에요 (${shortName(dup)}).`);
          if (addBtn) addBtn.disabled = false;
          return;
        }
        setCcMsg(`${got.channel.title} 대표 색 고르는 중…`);
        const official = officialColorFor(got.channel.title, got.channel.handle, raw, chId);
        const color = official || await pickChannelColor(got.channel && got.channel.thumbnail, chId);
        const rec = {
          id: 'yt_' + chId,
          channelId: chId,
          name: (got.channel.title || raw).slice(0, 40),
          ytName: (got.channel.title || '').slice(0, 80),
          handle: got.channel.handle || raw,
          avatar: got.channel.thumbnail || '',
          emoji: '⭐', color, unitLabel: addAsUnit ? '유닛' : '내 채널', custom: true,
          isUnit: addAsUnit,
          addedAt: new Date().toISOString()
        };
        saveCustomChannels(customChannels().concat([rec]));
        mergeCustomChannels();
        const { items, saved } = storeCustomChannel(rec, got);
        registerItems(items);
        if (!S.fav.includes(rec.id)) S.fav = S.fav.concat([rec.id]);
        saveFav();
        toast(`${rec.name} 추가 완료 · 전체 ${items.length}개` + (got.truncated ? ' (일부만)' : '') + (saved ? '' : ' · 저장 공간 부족'));
        closeChannelPicker();
        closeSheet();
        await switchChannel(rec.id);
      } catch (e) {
        setCcMsg((e && e.message) || '추가하지 못했어요.', 'var(--sun)');
        if (addBtn) addBtn.disabled = false;
      }
    };

    ccInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCustomChannel(); } });
    if (addBtn) addBtn.onclick = addCustomChannel;

    const dictIn = root.querySelector('#ccDict');
    const dictList = root.querySelector('#ccDictList');
    let dictKind = 'liver';
    let dictBusy = false;

    const DICT_SORT_KEY = 'bg_dict_sort';
    let dictSortDesc = false;
    try { dictSortDesc = store.getItem(DICT_SORT_KEY) === 'desc'; } catch (e) {}
    const KIND_LABEL_ADD = {liver: '라이버', unit: '유닛'};

    function dictStateOf(it){
      if (!it.yt) return {cls: 'none', text: '전용 채널 없음'};
      const mine = S.channels.find(c => c.ytChannelId === it.yt || c.channelId === it.yt);
      if (mine) return {cls: 'have', text: '이미 있음'};
      if (customChannels().some(c => c.channelId === it.yt)) return {cls: 'have', text: '이미 있음'};
      return {cls: '', text: '추가'};
    }
    function renderDictList(){
      if (!dictList) return;
      if (!LIVER_DICT.loaded) {
        dictList.innerHTML = '<div class="lg-lv-none">사전을 아직 불러오지 못했어요.<br>아래 <b>채널 주소·핸들</b>로 직접 추가해 주세요.</div>';
        return;
      }
      const q = dictIn ? dictIn.value : '';
      let kind = dictKind;

      const keep = it => kind === 'unit' || !isRetiredLiver(it);
      let list = dictSearch(q, kind).filter(keep);

      if (!list.length && q.trim()) {
        const other = kind === 'liver' ? 'unit' : 'liver';
        const alt = dictSearch(q, other).filter(it => other === 'unit' || !isRetiredLiver(it));
        if (alt.length) { kind = other; list = alt; }
      }
      if (!list.length) {
        dictList.innerHTML = q.trim()
          ? `<div class="lg-lv-none">'${esc(q)}' 로 찾은 라이버·유닛이 없어요.</div>`
          : `<div class="lg-lv-none">이름을 입력하면 현역 라이버 ${activeLiverCount()}명 · 유닛 ${LIVER_DICT.units.length}개에서 찾아 드려요.</div>`;
        return;
      }
      const isUnit = kind === 'unit';
      const rowHtml = it => {
        const st = dictStateOf(it);
        const subRaw = isUnit
          ? (it.ja || '')
          : [it.ja, it.units && it.units.length ? dictLabel(LIVER_DICT.unitByKey.get(it.units[0]), true) : ''].filter(Boolean).join(' · ');
        const label = dictLabel(it, isUnit);
        const sub = normName(subRaw) === normName(label) ? '' : subRaw;
        return `<button type="button" class="lg-lv cc-dict-row${st.cls === 'have' ? ' on' : ''}" data-dict-add="${esc(it.key)}" data-dict-kind="${isUnit ? 'unit' : 'liver'}"${st.cls === 'have' || st.cls === 'none' ? ' aria-disabled="true"' : ''}>
          <span class="lg-lv-av"><i style="background:${esc(normHex(it.color) || paletteColor(it.key))}"></i>${it.avatar ? `<img src="${esc(safeImgUrl(it.avatar))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-imgerr="hide">` : ''}</span>
          <span class="lg-lv-nm"><b class="nm-k">${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
          <span class="lg-lv-ck${st.cls ? ' ' + st.cls : ''}">${esc(st.text)}</span>
        </button>`;
      };

      const grpHtml = (label, n, sortable) => `<div class="cc-dict-grp">${esc(label)}${n ? ` <em>${n}</em>` : ''}` +
        (sortable
          ? `<button type="button" class="cc-dict-sort${dictSortDesc ? ' desc' : ''}" data-dict-sort="1" aria-pressed="${dictSortDesc}" aria-label="가나다 ${dictSortDesc ? '역순(ㅎ→ㄱ) — 정순으로' : '정순(ㄱ→ㅎ) — 역순으로'}" title="가나다 ${dictSortDesc ? '역순 — 누르면 정순' : '정순 — 누르면 역순'}"><i class="sort-ar${dictSortDesc ? ' up' : ''}" aria-hidden="true">${CHEV_D_SVG}</i></button>`
          : '') +
        `</div>`;
      const byAlpha = (a, b) => String(dictLabel(a, isUnit)).localeCompare(String(dictLabel(b, isUnit)), 'ko');

      if (q.trim()) {
        dictList.innerHTML = list.map(rowHtml).join('');
        return;
      }
      if (isUnit) {
        dictList.innerHTML = list.sort(byAlpha).map(rowHtml).join('');
        return;
      }

      const recKeys = ccRecommendedKeys();
      const seen = new Set();
      const pick = keys => keys.map(k => LIVER_DICT.liverByKey.get(k)).filter(it => it && !isRetiredLiver(it) && !seen.has(it.key))
        .filter(it => { seen.add(it.key); return true; });
      const rec = pick(recKeys);
      const recent = pick(ccRecentKeys());
      const rest = list.filter(it => !seen.has(it.key)).sort(byAlpha);
      if (dictSortDesc) rest.reverse();
      dictList.innerHTML =
        (rec.length ? grpHtml('추천 · 같은 유닛', rec.length) + rec.map(rowHtml).join('') : '') +
        (recent.length ? grpHtml('최근 추가', recent.length) + recent.map(rowHtml).join('') : '') +
        grpHtml('가나다순', rest.length, true) + rest.map(rowHtml).join('');
    }
    function activeLiverCount(){
      if (!LIVER_DICT.loaded) return 0;
      return LIVER_DICT.livers.length - LIVER_DICT.retired.size;
    }

    const CC_RECENT_KEY = 'bg_add_recent';
    function ccRecentKeys(){
      try {
        const a = JSON.parse(store.getItem(CC_RECENT_KEY) || '[]');
        return Array.isArray(a) ? a.filter(x => typeof x === 'string').slice(0, 6) : [];
      } catch (e) { return []; }
    }
    function ccPushRecent(key){
      if (!key) return;
      try {
        store.setItem(CC_RECENT_KEY, JSON.stringify([key].concat(ccRecentKeys().filter(k => k !== key)).slice(0, 6)));
      } catch (e) {}
    }

    function ccRecommendedKeys(){
      if (!LIVER_DICT.loaded) return [];
      const unitKeys = new Set();
      S.fav.map(id => S.chMap[id]).filter(Boolean).forEach(c => {
        const l = LIVER_DICT.liverByYt ? (LIVER_DICT.liverByYt.get(c.ytChannelId) || LIVER_DICT.liverByYt.get(c.channelId)) : null;
        if (l) (l.units || []).forEach(k => unitKeys.add(k));
        const u = dictUnitFor(c.ytName, c.name, c.unitLabel, c.ja);
        if (u) unitKeys.add(u.key);
      });
      if (!unitKeys.size) return [];
      return LIVER_DICT.livers
        .filter(l => !isRetiredLiver(l) && (l.units || []).some(k => unitKeys.has(k)))
        .sort((a, b) => String(dictLabel(a)).localeCompare(String(dictLabel(b)), 'ko'))
        .map(l => l.key);
    }

    async function addDictChannel(it, isUnit){
      if (!it || dictBusy) return;
      const label = dictLabel(it, isUnit);
      if (!it.yt) { setCcMsg(`${label}은(는) 전용 유튜브 채널이 없어요 — 멤버 채널에서 추가해 주세요.`, 'var(--sun)'); return; }
      const st = dictStateOf(it);
      if (st.cls === 'have') { setCcMsg(`이미 추가된 채널이에요 (${label}).`); return; }
      dictBusy = true;
      dictList && dictList.classList.add('busy');
      setCcMsg(`${label} 전체 기간 불러오는 중…`);
      try {
        const catId = officialCatalogIdForYt(it.yt);
        if (catId) {
          if (await useOfficialChannel(catId)) ccPushRecent(it.key);
          return;
        }
        const got = await fetchAllCustom({channelId: it.yt}, d => {
          if (d && d.collected) setCcMsg(`${label} 전체 기간 불러오는 중… ${d.collected}개`);
        });
        const chId = (got.channel && got.channel.id) || it.yt;
        if (customChannels().some(c => c.channelId === chId)) { setCcMsg('이미 추가된 채널이에요.'); return; }
        const dup = S.channels.find(c => c.ytChannelId === chId || c.channelId === chId);
        if (dup) { setCcMsg(`이미 아카이브에 있는 채널이에요 (${shortName(dup)}).`); return; }
        const rec = {
          id: 'yt_' + chId,
          channelId: chId,
          name: label.slice(0, 40),
          ytName: ((got.channel && got.channel.title) || it.ja || label).slice(0, 80),
          handle: (got.channel && got.channel.handle) || '',
          avatar: (got.channel && got.channel.thumbnail) || it.avatar || '',
          emoji: '⭐',
          color: normHex(it.color) || officialColorFor(it.ja, it.ko, it.en, label) || paletteColor(chId),
          unitLabel: isUnit ? '유닛' : '내 채널', custom: true,
          isUnit: !!isUnit,
          addedAt: new Date().toISOString()
        };
        saveCustomChannels(customChannels().concat([rec]));
        mergeCustomChannels();
        const { items, saved } = storeCustomChannel(rec, got);
        registerItems(items);
        if (!S.fav.includes(rec.id)) S.fav = S.fav.concat([rec.id]);
        saveFav();
        ccPushRecent(it.key);
        toast(`${rec.name} 추가 완료 · 전체 ${items.length}개` + (got.truncated ? ' (일부만)' : '') + (saved ? '' : ' · 저장 공간 부족'));
        closeChannelPicker();
        closeSheet();
        await switchChannel(rec.id);
      } catch (e) {
        setCcMsg((e && e.message) || '추가하지 못했어요.', 'var(--sun)');
      } finally {
        dictBusy = false;
        if (dictList) dictList.classList.remove('busy');
      }
    }

    root.querySelectorAll('[data-add-kind]').forEach(btn => {

      const prev = btn.onclick;
      btn.onclick = () => {
        if (prev) prev();
        dictKind = btn.dataset.addKind === 'unit' ? 'unit' : 'liver';
        if (dictIn) dictIn.placeholder = dictKind === 'unit' ? '유닛 이름 검색 (예: 볼택션 · 로후마오)' : '라이버 이름 검색 (예: 마나 · 히바리)';
        renderDictList();
      };
    });
    if (dictIn) {
      dictIn.addEventListener('input', renderDictList);
      dictIn.addEventListener('focus', renderDictList);
      dictIn.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const first = dictSearch(dictIn.value, dictKind)[0];
        if (first) addDictChannel(first, dictKind === 'unit');
      });
    }
    if (dictList) {
      dictList.onclick = e => {
        const sortBtn = e.target.closest('[data-dict-sort]');
        if (sortBtn) {
          e.preventDefault();
          dictSortDesc = !dictSortDesc;
          try { store.setItem(DICT_SORT_KEY, dictSortDesc ? 'desc' : 'asc'); } catch (_) {}
          renderDictList();
          return;
        }
        const b = e.target.closest('[data-dict-add]');
        if (!b) return;
        const isUnit = b.dataset.dictKind === 'unit';
        const row = (isUnit ? LIVER_DICT.unitByKey : LIVER_DICT.liverByKey).get(b.dataset.dictAdd);
        if (row) addDictChannel(row, isUnit);
      };
    }
    renderDictList();

    root.querySelectorAll('[data-cc-refresh]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.ccRefresh;
        const c = customChannels().find(x => x.id === id);
        if (!c) return;
        const label = b.textContent;
        b.disabled = true;
        b.textContent = '…';
        let ok = false;
        try {
          const res = await refreshCustomChannel(c, false);
          S.loadedCh.add(c.id);
          requestRender();
          toast(`${c.name} 최신화 · 새 영상 ${res.added}개 (전체 ${res.total}개)`);
          ok = true;
        } catch (e) {
          setCcMsg((e && e.message) || '최신화하지 못했어요.', 'var(--sun)');
        } finally {
          b.disabled = false;
          b.textContent = label;
          if (ok && after) after();
        }
      };
    });
  }

function openChannelPicker(){
    if (!pickBack) return;
    renderChannelPicker();
    pickBack.classList.add('open');
    if (pickSheetEl) { pickSheetEl.scrollTop = 0; pickSheetEl.style.transform = ''; }
  }

export function closeChannelPicker(){
    if (pickBack) pickBack.classList.remove('open');
    if (pickSheetEl) { pickSheetEl.style.transition = ''; pickSheetEl.style.transform = ''; }
    if (pickBack) pickBack.style.backgroundColor = '';
  }

let editOrigin = 'settings';

export function closeEditSheet(){
    if (editBack) editBack.classList.remove('open');
    if (editSheetEl) { editSheetEl.style.transform = ''; editSheetEl.style.transition = ''; }
    if (editBack) editBack.style.backgroundColor = '';
  }

function openChannelEdit(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c || !editBody) return;
    editOrigin = (pickBack && pickBack.classList.contains('open')) ? 'picker' : 'settings';
    const baseName = c._baseName || c.name || '';
    const picked = new Set(unitOf(id).filter(x => x !== id));
    const isCustomCh = !!c.custom;
    const grpSuggest = [];
    subChannels().forEach(u => {
      if (u.id === id) return;
      const l = unitLabel(u);
      if (l && !grpSuggest.some(g => normKey(g) === normKey(l))) grpSuggest.push(l);
    });
    const curColor = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#64C8F0';
    const curHex = curColor.toUpperCase();
    const facMembers = fac2rsMembersOf(c);
    const unitToggle = {t: '유닛 · 그룹 달력으로 보여주기', e: '켜면 유닛 달력에도 이 채널이 함께 떠요.'};
    editBody.innerHTML = sheetHeadHtml('채널 편집', '') +
      `<div class="ed-hero"><span class="ed-av${c.avatar ? ' has-img' : ''}" id="edAv" style="--c:${esc(curColor)}">${c.avatar ? `<i class="av-fb">${esc(avatarText(c))}</i><img src="${esc(safeImgUrl(c.avatar))}" alt="" referrerpolicy="no-referrer">` : esc(avatarText(c))}</span>` +
        `<div class="ed-hero-t"><b id="edNameShown">${esc(shortName(c))}</b>` +
        `<small>${esc(c.ytName || c.handle || baseName)}</small></div></div>` +
      `<label class="ed-label" for="edName">이름(별칭) <span>비우면 기본 이름</span></label>` +
      `<input class="ed-input" id="edName" maxlength="40" value="${esc(c.alias || baseName)}" placeholder="${esc(baseName)}" autocomplete="off">` +
      `<label class="ed-label" for="edColorHex">채널 색 <span>컬러코드를 직접 넣어도 돼요</span></label>` +
      `<div class="ed-colors"><input type="color" id="edColor" value="${esc(curColor.toLowerCase())}" aria-label="채널 색">` +
        COLOR_PRESETS.map(p => `<button type="button" class="ed-sw" data-sw="${p}" style="background:${p}" aria-label="${p}"></button>`).join('') +
      `</div>` +
      (facMembers
        ? `<div class="ed-mem-colors" role="group" aria-label="FAC2RS 멤버 색">` +
            facMembers.map(m => {
              const on = normHex(m.color) === curHex;
              return `<button type="button" class="ed-mem${on ? ' on' : ''}" data-mem-color="${m.color}" style="--c:${m.color}" aria-pressed="${on ? 'true' : 'false'}">` +
                `<i class="ed-mem-sw" aria-hidden="true"></i>${esc(m.name)}</button>`;
            }).join('') +
          `</div>`
        : '') +
      `<div class="ed-hex-row">` +
        `<input class="ed-input ed-hex" id="edColorHex" maxlength="7" value="${esc(curColor.toUpperCase())}" placeholder="#64C8F0" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="컬러코드 직접 입력">` +
        `<button type="button" class="ed-auto" id="edColorAuto">${officialColorFor(c.ja, c.name, c.ytName, c.handle, c.alias, c.id) ? '공식 색 적용' : '프사 색 자동'}</button>` +
      `</div>` +
      (!isSubChannel(c) || isCustomCh
        ? `<label class="ed-label" for="edGroup">유닛 · 그룹 <span>여러 개면 쉼표나 · 로 구분 · 비우면 표시 안 해요</span></label>` +
          `<input class="ed-input" id="edGroup" maxlength="50" value="${esc(c.group || c.unit || '')}" placeholder="예: Oriens, ROF-MAO, ChroNoiR" autocomplete="off">` +
          (grpSuggest.length
            ? `<div class="ed-grp-chips">${grpSuggest.slice(0, 14).map(g => {
                const curToks = String(c.group || c.unit || '').split(/\s*[·・|,]\s*/).map(normKey).filter(Boolean);
                const on = curToks.includes(normKey(g));
                return `<button type="button" class="cchip${on ? ' on' : ''}" data-grp="${esc(g)}">${esc(g)}</button>`;
              }).join('')}</div>`
            : '')
        : '') +
      (!isSubChannel(c)
        ? `<div class="ed-watch">` +
            `<label class="ed-switch"><span>유닛 달력에 이 라이버 포함</span><input type="checkbox" id="edInUnitCal"${inUnitCalOn(id) ? ' checked' : ''}><i aria-hidden="true"></i></label>` +
            `<label class="ed-switch"><span>개인 달력에 유닛 방송 포함</span><input type="checkbox" id="edScopeUnit"${unitScopeOn(id) ? ' checked' : ''}><i aria-hidden="true"></i></label>` +
          `</div>`
        : '') +
      `<div class="ed-actions"><button type="button" class="btn-primary" id="edSave">저장</button>` +
        `<button type="button" class="btn-sec" id="edCancel">취소</button></div>` +
      (isCustomCh
        ? `<div class="ed-manage">` +
            `<button type="button" class="ed-full" id="edFull">${REFRESH_SVG}<span>전체 다시 받기</span></button>` +
            `<button type="button" class="ed-del" id="edDel">채널 삭제</button>` +
          `</div>`
        : (S.fav.includes(id) ? `<button type="button" class="ed-del soft" id="edOff">이 채널 끄기 · 목록에서 빼기</button>` : '')) +
      `<button type="button" class="ed-reset" id="edReset">기본값으로 되돌리기</button>`;

    if (editBack) editBack.classList.add('open');
    if (editSheetEl) { editSheetEl.scrollTop = 0; editSheetEl.style.transform = ''; }

    const nameInp = $('edName'), colorInp = $('edColor'), hexInp = $('edColorHex'), autoBtn = $('edColorAuto'), unitCb = $('edUnit');
    const nameShown = $('edNameShown'), av = $('edAv');

    const syncColor = (val, keepHex) => {
      const h = normHex(val);
      if (!h) return '';
      if (colorInp) colorInp.value = h.toLowerCase();
      if (hexInp && !keepHex) hexInp.value = h;
      if (av) av.style.setProperty('--c', h);
      editBody.querySelectorAll('[data-mem-color]').forEach(b => {
        const on = normHex(b.dataset.memColor) === h;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      return h;
    };
    const setNameShown = () => {
      const v = (nameInp.value || '').trim();
      nameShown.textContent = v || shortName(Object.assign({}, c, {alias: ''}));
    };
    if (nameInp) nameInp.addEventListener('input', setNameShown);
    editBody.querySelectorAll('[data-sw]').forEach(sw => {
      sw.onclick = () => syncColor(sw.dataset.sw);
    });
    editBody.querySelectorAll('[data-mem-color]').forEach(b => {
      b.onclick = () => syncColor(b.dataset.memColor);
    });
    if (colorInp) colorInp.addEventListener('input', () => syncColor(colorInp.value, true));
    if (hexInp) {
      hexInp.addEventListener('input', () => syncColor(hexInp.value, true));
      hexInp.addEventListener('blur', () => {
        hexInp.value = normHex(hexInp.value) || (colorInp && normHex(colorInp.value)) || curColor.toUpperCase();
      });
      hexInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); hexInp.blur(); } });
    }
    if (autoBtn) autoBtn.onclick = async () => {
      const official = officialColorFor(c.ja, c.name, c.ytName, c.handle, c.alias, c.id);
      if (official) {
        syncColor(official);
        toast('공식 이미지 컬러를 넣었어요');
        return;
      }
      const label = autoBtn.textContent;
      autoBtn.disabled = true;
      autoBtn.textContent = '뽑는 중…';
      try {
        syncColor(await pickChannelColor(c.avatar, c.id || baseName));
        toast(c.avatar ? '프사에서 대표 색을 뽑았어요' : '프리셋에서 골랐어요');
      } catch (e) {
        console.warn('auto color fail', e);
        toast('색을 뽑지 못했어요');
      } finally {
        autoBtn.disabled = false;
        autoBtn.textContent = label;
      }
    };
    const grpInp = $('edGroup');
    const syncGrpChips = () => {
      if (!grpInp) return;
      const curToks = grpInp.value.split(/\s*[·・|,]\s*/).map(normKey).filter(Boolean);
      editBody.querySelectorAll('[data-grp]').forEach(x => {
        x.classList.toggle('on', curToks.includes(normKey(x.dataset.grp)));
      });
    };
    if (grpInp) grpInp.addEventListener('input', syncGrpChips);
    editBody.querySelectorAll('[data-grp]').forEach(b => {
      b.onclick = () => {
        if (!grpInp) return;
        const rawToks = grpInp.value.split(/\s*[·・|,]\s*/).map(s => s.trim()).filter(Boolean);
        const key = normKey(b.dataset.grp);
        const idx = rawToks.findIndex(t => normKey(t) === key);
        if (idx >= 0) rawToks.splice(idx, 1);
        else rawToks.push(b.dataset.grp);
        grpInp.value = rawToks.join(' · ');
        syncGrpChips();
      };
    });
    const edFullBtn = $('edFull');
    if (edFullBtn) {
      edFullBtn.onclick = async () => {
        if (edFullBtn.disabled) return;
        const label = edFullBtn.textContent;
        edFullBtn.disabled = true;
        edFullBtn.textContent = '전체 기간 다시 받는 중…';
        try {
          const res = await refreshCustomChannel(c, true, d => {
            if (d && d.collected) edFullBtn.textContent = `다시 받는 중… ${d.collected}개`;
          });
          S.loadedCh.add(c.id);
          closeEditSheet();
          if (editOrigin === 'picker') renderChannelPicker();
          else if (sheetBack.classList.contains('open')) openSettingsSheet();
          requestRender();
          toast(`${c.name} 전체 ${res.total}개 다시 받았어요`);
        } catch (e) {
          edFullBtn.disabled = false;
          edFullBtn.textContent = label;
          toast((e && e.message) || '다시 받지 못했어요');
        }
      };
    }
    const edDelBtn = $('edDel');
    if (edDelBtn) {
      let once = false;
      edDelBtn.onclick = () => {
        if (!once) {
          once = true;
          edDelBtn.textContent = '정말 삭제할까요?';
          edDelBtn.classList.add('confirm');
          return;
        }
        if (!deleteCustomChannel(id)) return;
        closeEditSheet();
        if (editOrigin === 'picker') renderChannelPicker();
        else if (sheetBack.classList.contains('open')) openSettingsSheet();
        renderChips();
        requestRender();
        toast(`${c.name} 채널을 삭제했어요`);
      };
    }
    const edOffBtn = $('edOff');
    if (edOffBtn) edOffBtn.onclick = () => {
      if (!toggleFavChannel(id)) return;
      closeEditSheet();
      if (editOrigin === 'picker') renderChannelPicker();
      else if (sheetBack.classList.contains('open')) openSettingsSheet();
      toast('채널을 꼈어요 · 설정에서 다시 켤 수 있어요');
    };
    editBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeEditSheet; });
    if ($('edCancel')) $('edCancel').onclick = closeEditSheet;
    if ($('edSave')) $('edSave').onclick = () => {
      const rawAlias = (nameInp && nameInp.value.trim()) || '';
      const patch = {
        alias: (rawAlias === baseName) ? '' : rawAlias,
        color: normHex(hexInp && hexInp.value) || normHex(colorInp && colorInp.value) || curColor,
        members: []
      };

      if (unitCb) patch.isUnit = !!unitCb.checked;
      if (grpInp) patch.group = grpInp.value;
      const inUnitCb = $('edInUnitCal'), scopeCb = $('edScopeUnit');
      if (inUnitCb) patch.inUnitCal = !!inUnitCb.checked;
      if (scopeCb) patch.unitScope = !!scopeCb.checked;
      saveChannelOverride(id, patch);
      closeEditSheet();
      if (editOrigin === 'picker') renderChannelPicker();
      else if (sheetBack.classList.contains('open')) openSettingsSheet();
      renderChips();
      requestRender();
      toast('채널 정보를 저장했어요');
    };
    if ($('edReset')) $('edReset').onclick = () => {
      resetChannelOverride(id);
      closeEditSheet();
      if (editOrigin === 'picker') renderChannelPicker();
      else if (sheetBack.classList.contains('open')) openSettingsSheet();
      renderChips();
      requestRender();
      toast('기본값으로 되돌렸어요');
    };
  }
