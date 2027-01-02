/**
 * Global event wiring: tabs, gestures, sheet backdrops, and refresh actions.
 */

import { renderAll } from './render.js';
import { CATALOG_LIVER_IDS, APP_VERSION } from '../core/constants.js';
import { $, editBack, editSheetEl, grassBox, pickBack, pickSheetEl, sheetBack, sheetEl, syncTimeEl } from '../core/dom.js';
import { installImgErrorHandler } from '../core/img-error.js';
import { LC } from '../core/ledger-core.js';
import { builtinEnabled } from '../core/presets.js';
import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import { setLoading, toast } from '../core/ui.js';
import { TODAY } from '../core/utils/format.js';
import { bindChipReorder, bindRailReorder, chSort, closeChannelPicker, closeEditSheet, renderChips } from '../features/channels.js';
import { openDetail } from '../features/detail.js';
import { getFiltered } from '../features/filters.js';
import { openAddForm, openVideoAddForm } from '../features/forms.js';
import { openAddLinkSheet } from '../features/inbox.js';
import { renderActiveFilters, shiftMonth, syncHeaderVar, watchHeaderSize } from '../features/layout.js';
import { renderLedgerCal } from '../features/ledger.js';
import { syncSegDockPos } from '../features/player.js';
import { seriesView } from '../features/series.js';
import { renderSetlistBrowse } from '../features/setlist.js';
import { renderSettingsPage } from '../features/settings.js';
import { closeSheet, closeYearMonthPicker, openYearMonthPicker, ymBack, ymSheetEl } from '../features/sheet.js';
import { fetchJSON, registerItems } from '../services/api.js';
import { isMyChannelOn, isUpcoming } from '../services/channel-model.js';
import { allChannelIds, canonicalizeScheduleList, catalogRefreshIds, ensureAll, ensureScope, mergeCustomChannels } from '../services/channels.js';
import { loadClips } from '../services/clips.js';
import { driveConnected, drivePullThenPush, syncState } from '../services/drive.js';
import { saveLedgerView } from '../services/ledger-store.js';
import { isTodo, isWatched } from '../services/library.js';
import { refreshTarget, refreshTargets, targetName } from '../services/live-cache.js';
import { ensureSetlists } from '../services/setlists.js';
import { loadPublicSummaryIndex } from '../services/summaries.js';

/* At the top of the page — tolerates the rubber-band overscroll (negative y on
iOS)
   and a fractional scroll offset. */
function atTop(){
    const y = Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0, (document.body && document.body.scrollTop) || 0);
    return y <= 1;
  }

function sheetOpen(){ return sheetBack.classList.contains('open'); }

function openSheetEl(){
    if (ymBack && ymBack.classList.contains('open') && ymSheetEl) return ymSheetEl;
    if (editBack && editBack.classList.contains('open') && editSheetEl) return editSheetEl;
    if (pickBack && pickBack.classList.contains('open') && pickSheetEl) return pickSheetEl;
    if (sheetBack.classList.contains('open') && sheetEl) return sheetEl;
    return null;
  }

function anySheetOpen(){ return !!openSheetEl(); }

export function initSheetGestures(){
    const NO_DRAG = 'input,textarea,select,option,[contenteditable=""],[contenteditable="true"],.ym-drum,.ch-drag,[data-nodrag]';
    const CLOSE_PX = 84;
    const FLICK_PX = 28;
    const FLICK_V = 0.65;
    let box = null, sy = 0, sx = 0, dy = 0, axis = null, dragging = false;
    let v = 0, yLast = 0, tLast = 0;

    const reset = el => {
      if (!el) return;
      el.classList.remove('dragging');
      el.style.transition = '';
      el.style.transform = '';
      const back = el.parentElement;
      if (back) back.style.backgroundColor = '';
    };

    function closeFor(el){
      const pairs = [[ymSheetEl, closeYearMonthPicker], [editSheetEl, closeEditSheet], [pickSheetEl, closeChannelPicker], [sheetEl, closeSheet]];
      for (const [node, fn] of pairs) {
        if (node && node === el && typeof fn === 'function') { fn(); return true; }
      }
      return false;
    }

    function atSheetTop(el, target){
      let n = target;
      while (n && n !== el && n.nodeType === 1) {
        if (n.scrollTop > 1) return false;
        n = n.parentElement;
      }
      return (el.scrollTop || 0) <= 1;
    }

    window.addEventListener('touchstart', e => {
      box = null; dragging = false; axis = null; dy = 0; v = 0;
      if (chSort) return;
      if (e.touches.length !== 1) return;
      const el = openSheetEl();
      if (!el) return;
      const t = e.target;
      if (!(t === el || el.contains(t))) return;
      if (t.closest && t.closest(NO_DRAG)) return;
      const p = e.touches[0];
      box = el; sy = p.clientY; sx = p.clientX;
      yLast = p.clientY; tLast = Date.now();
    }, {passive: true});

    window.addEventListener('touchmove', e => {
      if (!box) return;
      if (chSort) { dragging = false; reset(box); box = null; return; }
      if (e.touches.length !== 1) return;
      const p = e.touches[0];
      const dx = p.clientX - sx;
      dy = p.clientY - sy;

      if (axis === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        axis = (Math.abs(dy) > Math.abs(dx) * 1.2) ? 'y' : 'x';
        if (axis === 'x') { box = null; return; }
      }
      if (dy <= 0) { if (dragging) { dragging = false; reset(box); } return; }
      if (!atSheetTop(box, e.target)) { if (dragging) { dragging = false; reset(box); } return; }
      dragging = true;
      box.classList.add('dragging');
      if (e.cancelable) e.preventDefault();
      const d = dy > 140 ? 140 + (dy - 140) * 0.32 : dy;
      box.style.transform = `translateY(${d}px)`;
      if (box === sheetEl) syncSegDockPos();
      const back = box.parentElement;
      if (back) back.style.backgroundColor = `rgba(0,0,0,${Math.max(0.06, 0.55 - d / 700)})`;
      const now = Date.now(), dt = now - tLast;
      if (dt > 0) v = (p.clientY - yLast) / dt;
      yLast = p.clientY; tLast = now;
    }, {passive: false});

    const finish = () => {
      const el = box, was = dragging, dist = dy, vel = v;
      box = null; dragging = false; axis = null; dy = 0; v = 0;
      if (!el || !was) return;
      el.classList.remove('dragging');
      const flick = vel >= FLICK_V && dist >= FLICK_PX;
      if (dist >= CLOSE_PX || flick) {
        el.style.transition = 'transform 200ms cubic-bezier(.32,.72,.35,1)';
        el.style.transform = 'translateY(102%)';
        setTimeout(() => { reset(el); if (!closeFor(el)) { const b = el.parentElement; if (b) b.classList.remove('open'); } }, 190);
      } else {
        el.style.transition = 'transform 240ms cubic-bezier(.22,.9,.3,1.04)';
        el.style.transform = '';
        setTimeout(() => reset(el), 260);
      }
    };
    window.addEventListener('touchend', finish, {passive: true});
    window.addEventListener('touchcancel', finish, {passive: true});
  }

let refreshBusy = false;

function setRefreshBusy(on){
  refreshBusy = on;
  const btn = $('refreshBtn');
  if (!btn) return;
  btn.classList.toggle('spinning', on);
  btn.disabled = on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
}

/** Pull-to-refresh · header refresh button · settings "지금 새로고침" all land here. */
export async function softRefresh(){
  if (refreshBusy) return;
  setRefreshBusy(true);
  try {
    await runRefresh();
  } catch (e) {
    console.warn('refresh fail', e);
    toast('새로고침에 실패했어요');
  } finally {
    setRefreshBusy(false);
  }
}

async function runRefresh(){
  toast('새로고침 중…');
  S.setlistMap = null; S.setlistPromise = null;

  /* 1) Google Drive backup first — latest summaries and settings show up right away,
     before the slower channel feed and live checks. */
  if (driveConnected()) {
    try { await drivePullThenPush(); mergeCustomChannels(); }
    catch (e) { syncState.err = (e && e.message) || '동기화 실패'; }
  }
  const syncErr = driveConnected() ? (syncState.err || '') : '';

  /* 2) Data reload for the tab that is open — schedules are shared by every tab
     (calendar entries and day lists), so reload them on every refresh: a new
     upcoming event in data/schedules.json must appear without a full restart. */
  try {
    const scheds = await fetchJSON('data/schedules.json?v=' + APP_VERSION).catch(() => null);
    if (Array.isArray(scheds)) S.schedules = canonicalizeScheduleList(scheds);
  } catch (e) { console.warn('schedules refresh fail', e); }
  /* 공용 방송 요약 인덱스도 다시 읽어 초록 점·`요약` 딱지가 새로고침 즉시 반영되게 한다. */
  try { await loadPublicSummaryIndex(true); } catch (e) { console.warn('summary index refresh fail', e); }
  let label = '';
  let added = 0;
  const pageLabels = {
    scrap: '스크랩',
    ledger: '가계부',
    inbox: '보관함',
    series: '시리즈',
    settings: '설정'
  };
  if (S.tab === 'scrap' || S.tab === 'ledger' || S.tab === 'inbox' || S.tab === 'series' || S.tab === 'settings') {
    label = pageLabels[S.tab] || '페이지';
    syncTimeEl.textContent = `${label} 동기화 중…`;
    if (S.tab === 'series' && builtinEnabled()) {
      try {
        const man = await fetchJSON('data/manifest.json').catch(() => null);
        if (man) S.manifest = man;
        const ids = catalogRefreshIds();
        await Promise.all(ids.map(id => fetchJSON(`data/channels/${encodeURIComponent(id)}.json`)
          .then(doc => registerItems(doc.items))
          .catch(() => {})));
        const gids = Array.from(S.loadedGuest).filter(id => CATALOG_LIVER_IDS.has(id) && isMyChannelOn(id));
        await Promise.all(gids.map(id => fetchJSON(`data/guests/${encodeURIComponent(id)}.json`)
          .then(doc => registerItems(doc.items))
          .catch(() => {})));
      } catch (e) {}
    }
    await ensureSetlists().catch(() => {});
    renderChips();
    renderAll();
  } else {
    if (builtinEnabled()) {
      try {
        const man = await fetchJSON('data/manifest.json').catch(() => null);
        if (man) S.manifest = man;

        const ids = catalogRefreshIds();
        await Promise.all(ids.map(id => fetchJSON(`data/channels/${encodeURIComponent(id)}.json`)
          .then(doc => registerItems(doc.items))
          .catch(() => {})));

        const gids = Array.from(CATALOG_LIVER_IDS).filter(id => S.loadedGuest.has(id) && isMyChannelOn(id));
        await Promise.all(gids.map(id => fetchJSON(`data/guests/${encodeURIComponent(id)}.json`)
          .then(doc => registerItems(doc.items))
          .catch(() => {})));
      } catch (e) {}
    }

    const targets = refreshTargets();
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      syncTimeEl.textContent = `${targetName(t)} 최근 방송 확인 중… ${i + 1}/${targets.length}`;
      try { added += await refreshTarget(t); }
      catch (e) { console.warn('pull refresh fail', t.id, e); }
    }
    await ensureSetlists().catch(() => {});
    renderChips();
    renderAll();
  }

  /* 3) App code update — check the deployed service worker/version and reload
     into a newer build when one exists; otherwise land on the completion toast. */
  if (await applyAppUpdateIfAny()) return;

  if (syncErr) { toast(`동기화 실패 · ${syncErr}`); return; }
  if (label) toast(`${label} 최신으로 불러왔어요`);
  else toast('최신으로 불러왔어요' + (added ? ` · 새 방송 ${added}개` : ''));
}

/* Compare the deployed service-worker version with this build. A newer version is
   asked to take over (skipWaiting + clients.claim); the page reloads into it. */
async function applyAppUpdateIfAny(){
  if (!('serviceWorker' in navigator)) return false;
  const sw = navigator.serviceWorker;
  let reg = null;
  try { reg = await sw.getRegistration(); } catch (e) { reg = null; }

  let remoteVer = '';
  try {
    const res = await fetch('sw.js?t=' + Date.now(), {cache: 'no-store'});
    if (res.ok) {
      const m = (await res.text()).match(/archive-v(\d+(?:\.\d+)*)/);
      if (m) remoteVer = 'v' + m[1];
    }
  } catch (e) {}

  const versionChanged = !!remoteVer && remoteVer !== APP_VERSION;
  const hasWaiting = !!(reg && reg.waiting);
  if (!versionChanged && !hasWaiting) {
    if (reg) { try { await reg.update(); } catch (e) {} }
    return false;
  }

  toast('새 버전으로 업데이트하는 중…');
  if (reg) {
    try { const p = reg.update(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
    try {
      const w = reg.waiting || reg.installing;
      if (w && w.postMessage) w.postMessage({type: 'SKIP_WAITING'});
    } catch (e) {}
  }
  await new Promise(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { sw.removeEventListener('controllerchange', finish); } catch (e) {}
      resolve();
    };
    try { sw.addEventListener('controllerchange', finish); } catch (e) { finish(); return; }
    setTimeout(finish, 1800);
  });
  location.reload();
  return true;
}

export function initGestures(){
    const ptr = $('ptr');
    let startY = 0, dist = 0, pulling = false, active = false;
    let sx = 0, sy = 0, t0 = 0, swipeOn = false, swipeKind = '', axis = null;
    let slideEl = null, animating = false, animStart = 0, suppressClick = false, cleanTimer = 0, snapTimer = 0, swipeSeq = 0;
    const AXIS_LOCK = 8;
    const AXIS_RATIO = 1.04;
    const SWIPE_MIN = 38;
    const SWIPE_FLICK = 20;
    const FLICK_MS = 280;
    const PULL_READY = 64;   /* visual pull distance (finger travels 2x) needed to refresh */

    const FOLLOW = 0.5;
    const FOLLOW_MAX = 48;
    const OUT_MS = 80;
    const IN_MS = 100;
    const SLIDE_PX = 24;
    const EASE = 'cubic-bezier(.22,1,.36,1)';
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    function resetPtr(){
      if (ptr) { ptr.style.transform = ''; ptr.classList.remove('on', 'ready'); }
    }
    function clearSlide(el){
      if (!el) return;
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
      el.style.willChange = '';
    }
    function swipeTarget(kind, el){
      return kind === 'ledger' ? ($('lgCalInner') || el) : el;
    }

    function commitSwipe(el, dx, kind){
      const dir = dx < 0 ? -1 : 1;
      const shift = () => {
        if (kind === 'ledger') {
          const step = (S.ledger.lgZoom === 'year' ? 12 : 1) * (dir < 0 ? 1 : -1);
          S.ledger.calMonth = LC.addMonth(S.ledger.calMonth, step);
          S.ledger.day = '';
          saveLedgerView();
          renderLedgerCal();
        } else {
          shiftMonth(S.zoom === 'year' ? (dir < 0 ? 12 : -12) : (dir < 0 ? 1 : -1));
        }
      };

      if (reduceMotion) { clearSlide(el); shift(); animating = false; return; }

      const outPx = SLIDE_PX;
      const token = ++swipeSeq;
      animating = true; animStart = Date.now();
      el.style.willChange = 'transform, opacity';
      el.style.transition = `transform ${OUT_MS}ms ${EASE}, opacity ${OUT_MS}ms linear`;
      el.style.transform = `translate3d(${dir * outPx}px,0,0)`;
      el.style.opacity = '0.55';

      setTimeout(() => {
        if (token !== swipeSeq) return;
        if (kind !== 'ledger') {
          el.style.transition = 'none';
          el.style.transform = `translate3d(${-dir * outPx}px,0,0)`;
          el.style.opacity = '0.55';
        }
        shift();
        const target = swipeTarget(kind, el);
        if (!target || !target.isConnected) { animating = false; clearSlide(el); return; }
        if (kind === 'ledger') {
          target.style.transition = 'none';
          target.style.transform = `translate3d(${-dir * outPx}px,0,0)`;
          target.style.opacity = '0.55';
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (token !== swipeSeq) return;
          target.style.transition = `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
          target.style.transform = 'translate3d(0,0,0)';
          target.style.opacity = '1';
          clearTimeout(cleanTimer);
          cleanTimer = setTimeout(() => {
            if (token !== swipeSeq) return;
            clearSlide(target);
            animating = false;
          }, IN_MS + 40);
        }));
      }, OUT_MS);
    }

    window.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) { pulling = false; swipeOn = false; axis = null; return; }
      const t = e.touches[0];
      cancelSnap();
      suppressClick = false;
      startY = t.clientY; dist = 0; active = false; axis = null; slideEl = null; swipeKind = '';
      if (animating && Date.now() - animStart > 900) {
        animating = false;
        clearSlide($('lgCalInner')); clearSlide($('calBox')); clearSlide(grassBox);
      }
      if (animating) { pulling = false; swipeOn = false; axis = 'lock'; return; }
      pulling = !anySheetOpen() && atTop();
      sx = t.clientX; sy = t.clientY; t0 = Date.now();
      const lgInner = e.target.closest && e.target.closest('#lgCalInner');
      const box = lgInner || (e.target.closest && e.target.closest('#calBox, #grassBox'));
      swipeKind = lgInner ? 'ledger' : (box ? 'cal' : '');
      swipeOn = !!box && !anySheetOpen() && S.tab !== 'series'
        && !(swipeKind === 'ledger' && S.ledger.view !== 'calendar');
      slideEl = swipeOn ? box : null;
    }, {passive: true});

    window.addEventListener('touchmove', e => {
      if (e.touches.length !== 1) return;

      if (anySheetOpen()) return;
      const t = e.touches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;

      /* At the top of the page a downward drag is a pull-to-refresh. Cancel the
         browser's own gesture as soon as the finger clearly moves down: on iOS a
         single un-prevented move lets Safari's scroll view take over and fire
         touchcancel mid-pull. (4px keeps ordinary taps/clicks untouched.) */
      if (pulling && dy >= 4 && dy >= Math.abs(dx) && atTop()) {
        if (e.cancelable) e.preventDefault();
      }

      if (axis === null) {
        if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
        if (swipeOn && Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
          axis = 'x';
          suppressClick = true;
          pulling = false; active = false; dist = 0;
          resetPtr();
          if (slideEl) { slideEl.style.transition = 'none'; slideEl.style.willChange = 'transform'; }
        } else {
          axis = 'y';
          swipeOn = false;
          slideEl = null;
        }
      }

      if (axis === 'x') {

        if (e.cancelable) e.preventDefault();
        if (slideEl) {

          const follow = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, dx * FOLLOW));
          slideEl.style.transition = 'none';
          slideEl.style.transform = `translate3d(${follow}px,0,0)`;
          slideEl.style.opacity = String(Math.max(0.9, 1 - Math.abs(follow) / 900));
        }
        return;
      }

      if (pulling && !anySheetOpen() && atTop()) {
        if (dy > 0) {
          dist = Math.min(120, dy * 0.5);
          if (dist > 6) {
            active = true;
            if (ptr) {
              ptr.style.transform = `translateY(${dist}px)`;
              ptr.classList.add('on');
              ptr.classList.toggle('ready', dist >= PULL_READY);
            }
            if (e.cancelable) e.preventDefault();
          }
        }
      }
    }, {passive: false});

    window.addEventListener('touchend', e => {
      const go = pulling && active && dist >= PULL_READY;
      const dx = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientX - sx : 0;
      const wasX = axis === 'x';
      const el = slideEl, kind = swipeKind;
      const dt = t0 ? Date.now() - t0 : 9999;
      pulling = false; active = false; dist = 0; axis = null; slideEl = null; swipeKind = '';
      resetPtr();

      if (wasX && el) {
        const flick = dt <= FLICK_MS && Math.abs(dx) >= SWIPE_FLICK;
        if (swipeOn && (Math.abs(dx) >= SWIPE_MIN || flick)) {
          swipeOn = false;
          commitSwipe(el, dx, kind);
        } else {
          swipeOn = false;

          el.style.transition = reduceMotion ? '' : `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
          el.style.transform = 'translateX(0)';
          el.style.opacity = '1';
          snapTimer = setTimeout(() => { clearSlide(el); }, IN_MS + 50);
        }
      }
      if (suppressClick) setTimeout(() => { suppressClick = false; }, 350);
      if (go) softRefresh();
    }, {passive: true});

    window.addEventListener('touchcancel', () => {
      const go = pulling && active && dist >= PULL_READY;
      const el = slideEl, kind = swipeKind;
      pulling = false; active = false; dist = 0; axis = null; swipeOn = false; slideEl = null; swipeKind = '';
      resetPtr();
      if (el) {
        const target = swipeTarget(kind, el);
        if (target) {
          target.style.transition = `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
          target.style.transform = 'translateX(0)';
          target.style.opacity = '1';
          cancelSnap();
          snapTimer = setTimeout(() => clearSlide(target), IN_MS + 50);
        }
      }
      if (go) softRefresh();
    }, {passive: true});

    window.addEventListener('click', e => {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);

    function cancelSnap(){ if (snapTimer) { clearTimeout(snapTimer); snapTimer = 0; } }
  }

function bindBackdropClose(back, closeFn){
    if (!back || typeof closeFn !== 'function') return;
    let fromBack = false, px = 0, py = 0;
    const off = () => { fromBack = false; };
    back.addEventListener('pointerdown', e => {
      if (e.target !== back) { fromBack = false; return; }
      fromBack = true; px = e.clientX; py = e.clientY;
    }, true);

    back.addEventListener('pointermove', e => {
      if (fromBack && Math.abs(e.clientX - px) + Math.abs(e.clientY - py) > 12) fromBack = false;
    }, true);
    back.addEventListener('pointercancel', off, true);
    back.addEventListener('click', e => {
      if (e.target !== back || !fromBack) { off(); return; }
      off();

      if (!back.classList.contains('open')) return;
      closeFn();
    });
  }

import { EVENTS, on } from '../core/bus.js';

/** Bus subscriptions for screen-level intents raised by features. */
on(EVENTS.TAB, tab => setTab(tab));
on(EVENTS.ZOOM, zoom => setZoom(zoom));
on(EVENTS.REFRESH, () => softRefresh());

export function bindEvents(){
    bindChipReorder();
    bindRailReorder();
    installImgErrorHandler();

    window.addEventListener('resize', () => { syncHeaderVar(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { syncHeaderVar(); }, 160));
    watchHeaderSize();
    bindBackdropClose(sheetBack, closeSheet);
    bindBackdropClose(ymBack, closeYearMonthPicker);
    bindBackdropClose(editBack, closeEditSheet);
    bindBackdropClose(pickBack, closeChannelPicker);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (ymBack && ymBack.classList.contains('open')) closeYearMonthPicker();
      else if (sheetBack.classList.contains('open')) closeSheet();
    });

    $('prevM').onclick = () => shiftMonth(S.zoom === 'year' ? -12 : -1);
    $('nextM').onclick = () => shiftMonth(S.zoom === 'year' ? 12 : 1);
    const mlb = $('monthLabel');
    if (mlb) mlb.onclick = () => openYearMonthPicker();

    document.querySelectorAll('[data-watch-f]').forEach(p => {
      p.addEventListener('click', () => {
        const v = p.dataset.watchF;
        S.curFilter = v;
        if (v === 'all') { S.fTodo = false; S.fStar = false; }
        renderAll();
      });
    });
    document.querySelectorAll('[data-flag]').forEach(p => {
      p.addEventListener('click', () => {
        const f = p.dataset.flag;
        if (f === 'todo') S.fTodo = !S.fTodo;
        else if (f === 'star') S.fStar = !S.fStar;
        else if (f === 'done') { S.doneOnly = !S.doneOnly; store.setItem('bg_done_only', S.doneOnly ? '1' : '0'); }
        else if (f === 'shorts') { S.showShorts = !S.showShorts; store.setItem('bg_show_shorts', S.showShorts ? '1' : '0'); }
        renderAll();
      });
    });

    const pageFab = $('pageFab');
    if (pageFab) pageFab.onclick = () => {
      const day = S.selectedDay || TODAY;
      if (S.tab === 'inbox') openAddLinkSheet({listId: S.inboxList || 'later'});
      else if (S.tab === 'scrap') openAddForm(day, null, {kind: 'memo'});
      else openVideoAddForm({date: day, target: S.curCh !== 'all' ? S.curCh : ''});
    };
    document.querySelectorAll('.cpill[data-cat]').forEach(p => {
      p.addEventListener('click', () => { S.curCat = p.dataset.cat; renderAll(); });
    });

    const searchDrawer = $('searchDrawer'), filterDrawer = $('filterDrawer');
    const starBtn = $('toggleStarBtn');
    if (starBtn) starBtn.onclick = () => { S.fStar = !S.fStar; renderAll(); };
    const tsBtn = $('toggleSearchBtn'), tfBtn = $('toggleFilterBtn');
    tsBtn.onclick = () => {
      if (S.tab === 'series' && seriesView() === 'setlist') {
        S.slSearchOpen = !S.slSearchOpen;
        tsBtn.classList.toggle('on', S.slSearchOpen);
        renderSetlistBrowse();
        if (S.slSearchOpen) { setTimeout(() => { const q = $('slgQ'); if (q) q.focus(); }, 50); }
        return;
      }
      const open = !searchDrawer.classList.contains('open');
      searchDrawer.classList.toggle('open', open);
      tsBtn.classList.toggle('on', open);
      if (open) { filterDrawer.classList.remove('open'); tfBtn.classList.remove('on'); setTimeout(() => searchInput.focus(), 50); }
      renderActiveFilters();
    };
    tfBtn.onclick = () => {
      const open = !filterDrawer.classList.contains('open');
      filterDrawer.classList.toggle('open', open);
      tfBtn.classList.toggle('on', open);
      if (open) { searchDrawer.classList.remove('open'); tsBtn.classList.remove('on'); }
      renderActiveFilters();
    };

    const searchInput = $('searchInput'), searchClr = $('searchClr');
    let searchTimer = null, searchAllLoaded = false, composing = false;
    function applySearchNow(){
      clearTimeout(searchTimer);
      S.query = searchInput.value;
      searchClr.classList.toggle('show', !!S.query);
      if (S.query.trim() && !searchAllLoaded) {
        searchAllLoaded = true;
        setLoading(true);
        ensureAll().then(() => { setLoading(false); renderAll(); });
      } else {
        renderAll();
      }
    }
    searchInput.addEventListener('compositionstart', () => { composing = true; });
    searchInput.addEventListener('compositionend', () => {
      composing = false;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applySearchNow, 220);
    });
    searchInput.addEventListener('input', e => {
      searchClr.classList.toggle('show', !!searchInput.value);
      if (composing || (e && e.isComposing)) return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applySearchNow, 260);
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        composing = false;
        applySearchNow();
        searchInput.blur();
      }
    });
    searchClr.onclick = () => {
      clearTimeout(searchTimer);
      searchInput.value = '';
      S.query = '';
      searchClr.classList.remove('show');
      renderAll();
    };

    $('randBtn').onclick = () => {
      let pool = getFiltered().filter(x => !isWatched(x.id) && !isUpcoming(x));
      const todoPool = pool.filter(x => isTodo(x.id));
      if (todoPool.length) pool = todoPool;
      if (!pool.length) pool = getFiltered();
      if (!pool.length) return;
      openDetail(pool[Math.floor(Math.random() * pool.length)]);
    };

    document.querySelectorAll('.tb-btn').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
    const gearBtn = $('settingsBtn');
    if (gearBtn) gearBtn.onclick = () => setTab('settings');
    const refreshBtn = $('refreshBtn');
    if (refreshBtn) refreshBtn.onclick = () => { softRefresh(); };
    $('zoomMonth').onclick = () => setZoom('month');
    $('zoomYear').onclick = () => setZoom('year');

    document.addEventListener('error', e => {
      const t = e.target;
      if (t && t.tagName === 'IMG' && t.dataset.fallback && t.src !== t.dataset.fallback) {
        t.src = t.dataset.fallback;
      }
    }, true);
  }

export async function setTab(t){
    const TABS = ['cal', 'series', 'scrap', 'inbox', 'ledger', 'settings'];
    S.tab = TABS.includes(t) ? t : 'cal';
    sessionStorage.setItem('bg_tab', S.tab);
    try { store.setItem('bg_tab', S.tab); } catch (_) {}
    if (S.tab === 'inbox') { loadClips(); S.clipDelPending = ''; S.inboxTried = false; S.inboxList = ''; S.inboxType = 'all'; S.inboxMember = ''; }
    if (S.tab === 'settings') renderSettingsPage();
    if ((S.tab !== 'cal' || S.zoom === 'year') && S.loadedCh.size < allChannelIds().length) {
      setLoading(true);
      try { await ensureScope(S.curCh); } catch (e) {}
      setLoading(false);
    }
    renderAll();
    if (S.tab === 'inbox' || S.tab === 'settings' || S.tab === 'ledger') window.scrollTo({top: 0});
  }

export function setZoom(z){
    S.zoom = z === 'year' ? 'year' : 'month';
    sessionStorage.setItem('bg_zoom', S.zoom);
    /* 새 화면을 그리기 전에 맨 위로 즉시 올린다 — 부드러운 스크롤(behavior:'smooth')이
       큰 목록 렌더 뒤에 겹치면 레이아웃을 한 번 더 잡느라 전환이 버벅였다. */
    window.scrollTo(0, 0);
    renderAll();
  }
