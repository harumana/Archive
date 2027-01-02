/**
 * Boot sequence: restore state, resolve the preset, gate on Drive auth, and
 * register the service worker.
 */

import { bindEvents, initGestures, initSheetGestures } from './events.js';
import { renderAll } from './render.js';
import { APP_VERSION, OGU_CHANNEL_IDS, OGU_DEFAULT_FAV, PRESET_JJOO, PRESET_KEY, PRESET_OGU, SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { $, epListEl } from '../core/dom.js';
import { CAL_SVG } from '../core/icons.js';
import { builtinEnabled, enableBuiltin, presetChannelIds, presetPersonalIds } from '../core/presets.js';
import { S } from '../core/store.js';
import { setLoading, toast } from '../core/ui.js';
import { TODAY } from '../core/utils/format.js';
import { initSortGuards, renderChips } from '../features/channels.js';
import { wireSegMini } from '../features/player.js';
import { renderSettingsPage } from '../features/settings.js';
import { fetchJSON } from '../services/api.js';
import { applyChannelOverrides, catalogChannelById, catalogExtraIds, canonicalizeScheduleList, customChannels, ensureScope, loadChannelOverrides, loadFav, mergeCustomChannels, prefetchRest, readCatalogExtras, refreshStaleCustom, saveFav, setCatalogLivers } from '../services/channels.js';
import { canonicalizeChannelIds } from '../services/channel-canon.js';
import { loadClips } from '../services/clips.js';
import { isPersonal, loadCustomVideos } from '../services/custom-videos.js';
import { driveConnected, drivePullThenPush, requestToken, restoreSyncSession } from '../services/drive.js';
import { loadLedger, loadLedgerMeta, loadLedgerView } from '../services/ledger-store.js';
import { loadMengenBackup } from '../services/mengen-backup.js';
import { loadMultiviewExtra } from '../services/multiview.js';
import { loadLiverDict } from '../services/liver-dict.js';
import { loadPhotoIndex, migratePhotosToIdb } from '../services/photos.js';
import { loadSearchSynonyms } from '../services/search.js';
import { ensureSetlists, scheduleSubsSync } from '../services/setlists.js';
import { loadPublicSummaryIndex, loadSummaries } from '../services/summaries.js';
import { loadTagRules } from '../services/tags.js';
import { initStorage, store } from '../core/storage.js';

function readBootState(){
    S.fav = loadFav();
    S.curCh = sessionStorage.getItem('bg_ch') || (S.fav[0] || 'all');

    if (S.curCh !== 'all' && !S.chMap[S.curCh] && !isPersonal(S.curCh)) S.curCh = S.fav[0] || 'all';
    S.curMonth = sessionStorage.getItem('bg_month') || TODAY.slice(0, 7);
    S.selectedDay = sessionStorage.getItem('bg_day') || '';

    try { store.removeItem('custom_ev_wp_mechatu_overdrive_20261010'); } catch (_) {}
    const legacy = sessionStorage.getItem('bg_mode') || '';
    const tab = sessionStorage.getItem('bg_tab') || store.getItem('bg_tab') || (legacy === 'series' ? 'series' : legacy === 'scrap' ? 'scrap' : 'cal');
    S.tab = ['cal', 'series', 'songs', 'scrap', 'inbox', 'ledger', 'settings'].includes(tab) ? tab : 'cal';
    const zoom = sessionStorage.getItem('bg_zoom') || (legacy === 'year' ? 'year' : 'month');
    S.zoom = zoom === 'year' ? 'year' : 'month';

    const params = new URLSearchParams(location.search);
    const chParam = params.get('ch');
    if (chParam) {
      const ids = chParam.split(',').map(s => s.trim()).filter(id => isPersonal(id));
      if (ids.length) {
        S.fav = ids;
        saveFav();
        S.curCh = ids.length === 1 ? ids[0] : 'all';
        const names = ids.map(id => TAB_NAMES[id] || id).join(', ');
        toast(`${names} 최애로 열었어요`);
        try { history.replaceState(null, '', location.pathname); } catch (e) {}
      }
    }
  }

function showAuthGate(){
    return new Promise(resolve => {
      const gate = document.createElement('div');
      gate.id = 'authGate';
      gate.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--bg,#0e1116);color:var(--ink,#f3f5f8);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px;text-align:center;';
      gate.innerHTML =
        `<div style="max-width:340px;width:100%;background:var(--card,#181c24);border:1px solid var(--line,rgba(255,255,255,.08));border-radius:20px;padding:28px 22px;box-shadow:0 18px 44px rgba(0,0,0,.35)">` +
          `<div class="auth-ic">${CAL_SVG}</div>` +
          `<h2 style="margin:0 0 8px;font-size:20px;font-weight:800">아카이브</h2>` +
          `<p style="margin:0 0 20px;font-size:13px;line-height:1.55;color:var(--ink2,#a8b0bd)">내 구글 드라이브에 채널·시청 체크·메모를 자동 저장해요.<br>구글 계정으로 로그인해 주세요.</p>` +
          `<button type="button" id="authGateBtn" class="btn-primary" style="width:100%;padding:13px 16px;font-size:14px;font-weight:700;border-radius:12px">구글 계정으로 시작하기</button>` +
          `<div id="authGateMsg" style="margin-top:12px;font-size:12px;min-height:18px;color:var(--sun,#f5b942)"></div>` +
        `</div>`;
      document.body.appendChild(gate);
      const btn = $('authGateBtn');
      const msg = $('authGateMsg');
      btn.onclick = async () => {
        btn.disabled = true;
        msg.textContent = '구글 계정 연결 중…';
        try {
          await requestToken(true);
          msg.textContent = '드라이브 기록 확인 중…';
          await drivePullThenPush(true);
          gate.remove();
          resolve();
        } catch (e) {
          msg.textContent = (e && e.message) || '연결하지 못했어요. 다시 눌러 주세요.';
          btn.disabled = false;
        }
      };
    });
  }

export async function boot(){
    await initStorage();
    if (!driveConnected()) {
      setLoading(false);
      await showAuthGate();
    }
    setLoading(true);
    loadChannelOverrides();
    loadSummaries();
    loadClips();
    loadCustomVideos();
    loadLedger();
    loadLedgerMeta();
    loadLedgerView();
    await Promise.all([loadLiverDict(), loadSearchSynonyms(), loadTagRules(), loadPublicSummaryIndex(), loadMengenBackup(), loadMultiviewExtra()]);

    await loadPhotoIndex();
    try { await migratePhotosToIdb(); } catch (e) { try { console.warn('[archive] 사진 이동 실패', e); } catch (_) {} }

    const params = new URLSearchParams(location.search);
    const presetParam = (params.get('preset') || '').toLowerCase();
    if (store.getItem(PRESET_KEY) === null) {
      let hasMine = false;
      for (const k of store.keys()) {
        if (k && /^(watched_|todo_|star_|memo_|ts_|custom_ev_|bg_fav_ch)/.test(k)) { hasMine = true; break; }
      }
      if (hasMine) store.setItem(PRESET_KEY, PRESET_JJOO);
    }
    if (presetParam === PRESET_OGU) {
      enableBuiltin(true, PRESET_OGU);
      try {
        const allowSet = new Set(OGU_CHANNEL_IDS);
        readCatalogExtras().forEach(id => allowSet.add(id));
        const rawFav = JSON.parse(store.getItem('bg_fav_ch') || 'null');
        if (Array.isArray(rawFav)) {
          const cleaned = rawFav.filter(id => allowSet.has(id) || String(id).startsWith('yt_'));
          if (cleaned.length !== rawFav.length) store.setItem('bg_fav_ch', JSON.stringify(cleaned.length ? cleaned : OGU_DEFAULT_FAV));
        }
      } catch (_) {}
    } else if (presetParam === PRESET_JJOO || presetParam === 'builtin' || presetParam === '1') enableBuiltin(true, PRESET_JJOO);

    try {
      if (builtinEnabled()) {
        const [chDoc, man, scheds] = await Promise.all([
          fetchJSON('data/channels.json?v=' + APP_VERSION),
          fetchJSON('data/manifest.json?v=' + APP_VERSION).catch(() => null),
          fetchJSON('data/schedules.json?v=' + APP_VERSION).catch(() => [])
        ]);
        setCatalogLivers(chDoc.channels || []);
        const allow = new Set(presetChannelIds());
        /* 프리셋 밖의 공식 채널이라도 이 기기가 켜 둔 채널(옛 yt_… 미러 포함)이면 채워 넣는다 */
        catalogExtraIds().forEach(id => { if (catalogChannelById(id)) allow.add(id); });
        S.channels = (chDoc.channels || []).filter(c => allow.has(c.id));
        S.manifest = man;
        S.schedules = canonicalizeScheduleList(Array.isArray(scheds) ? scheds : []);
        S.channels.forEach(c => { if (SHORT_NAMES[c.id]) c.name = SHORT_NAMES[c.id]; S.chMap[c.id] = c; });
      } else {
        S.channels = [];
        S.manifest = null;
        S.schedules = canonicalizeScheduleList(await fetchJSON('data/schedules.json?v=' + APP_VERSION).catch(() => []));
      }
      canonicalizeChannelIds();
      mergeCustomChannels();
      applyChannelOverrides();
    } catch (e) {
      setLoading(false);
      epListEl.innerHTML = '<div class="empty-state">데이터를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</div>';
      console.error(e);
      return;
    }
    readBootState();
    bindEvents();
    ensureSetlists();
    initGestures();
    wireSegMini();
    initSheetGestures();
    initSortGuards();
    try { await ensureScope(S.curCh); } catch (e) { console.warn(e); }
    setLoading(false);
    renderAll();
    if (S.tab === 'settings') renderSettingsPage();
    prefetchRest();
    refreshStaleCustom();
    registerSW();
    S.subsBooted = true;
    scheduleSubsSync();
    if (restoreSyncSession()) {
      drivePullThenPush().then(async ch => {

        const lacksBuiltin = builtinEnabled() && !S.channels.some(c => presetPersonalIds().includes(c.id));
        if (lacksBuiltin) {
          try {
            const [chDoc, man] = await Promise.all([
              fetchJSON('data/channels.json'),
              fetchJSON('data/manifest.json').catch(() => null)
            ]);
            const allow = new Set(presetChannelIds());
            const builtinList = (chDoc.channels || []).filter(c => allow.has(c.id));
            setCatalogLivers(chDoc.channels || []);
            S.channels = builtinList.concat(S.channels.filter(c => !builtinList.some(b => b.id === c.id)));
            S.channels.forEach(c => { S.chMap[c.id] = c; });
            if (man) S.manifest = man;
            S.fav = loadFav();
            if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
            scheduleSubsSync();
            applyChannelOverrides();
            try { await ensureScope(S.curCh); } catch (e) {}
            renderChips();
            renderAll();
          } catch (e) { console.warn('builtin restore fail', e); }
          return;
        }
        if (ch) {
          mergeCustomChannels();
          S.fav = loadFav();
          if (!S.fav.length && customChannels().length) { S.fav = customChannels().map(c => c.id); saveFav(); }
          if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
          scheduleSubsSync();
          refreshStaleCustom();
          renderChips(); renderAll();
        }
      }).catch(() => {});
    }
  }

function registerSW(){
    loadSearchSynonyms();
    loadTagRules();
    const syncKb = () => {
      const el = document.activeElement;
      const isIn = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !el.readOnly && !el.disabled;
      document.body.classList.toggle('kb-open', !!isIn);
    };
    document.addEventListener('focusin', syncKb);
    document.addEventListener('focusout', () => setTimeout(syncKb, 60));
    if (!('serviceWorker' in navigator)) return;
    let hadCtrl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadCtrl) location.reload();
      hadCtrl = true;
    });
    /* Boot waits for storage and the catalog, so the window `load` event may
already have fired by now — register right away in that case. */
    const registerNow = () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    if (document.readyState === 'complete') registerNow();
    else window.addEventListener('load', registerNow, {once: true});
  }
