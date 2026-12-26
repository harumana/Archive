/**
 * Settings screen: sections, toggles, channel management entry points, and sync controls.
 */

import { APP_VERSION } from '../core/constants.js';
import { $ } from '../core/dom.js';
import { builtinEnabled, enableBuiltin } from '../core/presets.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { TODAY, esc, fmtUpdated } from '../core/utils/format.js';
import { safeUrl } from '../core/utils/url.js';
import { renderChips, setSec, shareUrl } from './channels.js';
import { copyText } from './share.js';
import { closeSheet } from './sheet.js';
import { applyChannelOverrides, customChannels, disableBuiltin, loadChannelOverrides, loadFav, mergeCustomChannels, refreshStaleCustom, saveFav } from '../services/channels.js';
import { canonicalizeChannelIds } from '../services/channel-canon.js';
import { loadClips, mergeClipsPayload, todoIds } from '../services/clips.js';
import { CUSTOM_VID_KEY, mergeCustomVideos } from '../services/custom-videos.js';
import { DRIVE_ON_KEY, TOKEN_KEY, driveConnected, drivePullThenPush, requestToken, syncState } from '../services/drive.js';
import { LEDGER_KEY, LEDGER_META_KEY, mergeLedgerRemote } from '../services/ledger-store.js';
import { allItems } from '../services/library.js';
import { backupValueOf, storeCustomKey } from '../services/photos.js';
import { scheduleSubsSync } from '../services/setlists.js';
import { SUM_PREFIX, loadSummaries, normSummaryRec } from '../services/summaries.js';
import { loadTags, normTagList, saveTagMap, userTagCount } from '../services/tags.js';
import { requestRefresh, requestRender, requestTab } from '../core/bus.js';
import { store } from '../core/storage.js';

/** 지금 보고 있는 화면의 주소 — 프리셋(?preset=) 같은 쿼리는 그대로 두고 해시만 뺀다 */
function appPageUrl(){
    const u = new URL(location.href);
    return u.origin + u.pathname + u.search;
  }

function settingsSectionsHtml(prevOpen){
    const p = prevOpen || {};
    const keys = [];
    for (const k of store.keys()) {
      if (k && /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/.test(k)) keys.push(k);
    }
    const watchedCnt = keys.filter(k => k.startsWith('watched_')).length;
    const total = S.manifest ? S.manifest.total : allItems().length;
    const up = (S.manifest && S.manifest.updated) || '';

    const presetBody =
      `<p class="set-desc">니지산지 8명 기본 채널 목록이에요. 숨겨도 켜 둔 채널·시청 기록은 이 기기에 그대로 남아요. 채널을 켜고 끌 때는 라이버 줄의 편집 버튼을 눌러요.</p>` +
      (builtinEnabled()
        ? `<button type="button" class="btn-sec set-hide" id="presetOff">기본 채널 화면에서 숨기기</button>`
        : `<button type="button" class="btn-sec" id="presetOn" style="width:100%">기본 채널 다시 보이기</button>`);

    const driveBody =
      `<p class="set-desc">내 구글 계정에 채널 목록·별칭·색·순서·시청 체크·한줄 후기·보관함 링크·설정을 자동 저장해요. 다른 기기에서 같은 계정으로 연결하면 그대로 복원되고, <b>이 기기에 있는 기록은 지우지 않고 합칩니다</b>. (영상 목록은 용량이 커서 저장하지 않고 다시 받아요)</p>` +
      (driveConnected()
        ? `<div class="drive-state"><b><i class="drive-dot" aria-hidden="true"></i>연결됨</b><small>${syncState.lastSaved ? esc(fmtUpdated(new Date(syncState.lastSaved).toISOString())) + ' 저장' : '곧 첫 저장'}</small></div>` +
          `<div class="cc-ask" style="margin-top:8px"><button type="button" class="cc-btn yes" id="driveNow">지금 동기화</button><button type="button" class="cc-btn no" id="driveOff">연결 해제</button></div>`
        : `<button type="button" class="btn-primary" id="driveOn" style="display:block;width:100%;text-align:center">구글 계정으로 연결</button>`) +
      `<div class="cc-msg" id="driveMsg">${esc(syncState.err || syncState.note || '')}</div>`;

    const appUrl = appPageUrl();
    const linkBody =
      `<p class="set-desc">지금 보고 있는 이 화면 그대로를 사파리 같은 외부 브라우저에서 열거나, 주소를 복사해 둘 수 있어요. 프리셋(<b>?preset=</b>)도 같이 넘어가요.</p>` +
      `<a class="btn-primary" id="appOpen" href="${esc(safeUrl(appUrl))}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;text-decoration:none">외부 링크로 열기</a>` +
      `<div class="share-row" style="margin-top:6px"><input id="appUrl" readonly value="${esc(appUrl)}"><button type="button" id="appCopy">앱 링크 복사</button></div>`;

    const backupBody =
      `<p class="set-desc">지금 내 최애 조합으로 열리는 링크예요.</p>` +
      `<div class="share-row"><input id="shareUrl" readonly value="${esc(shareUrl())}"><button type="button" id="shareCopy">링크 복사</button></div>` +
      `<button type="button" class="btn-sec" id="shareNative" style="display:none">공유하기</button>` +
      `<div class="ss-div"></div>` +
      `<p class="set-desc">체크·찜·별표·한줄 후기·별칭·순서·태그·보관함 링크·직접 추가한 일정을 파일로 내보내거나 다시 불러와요. 기존 미니앱에서 내보낸 archive-backup 파일도 복원돼요.</p>` +
      `<a class="btn-primary" id="exportBtn" style="display:block;text-align:center" download="archive-backup-${TODAY}.json">JSON 파일로 백업 내보내기</a>` +
      `<label class="btn-sec" for="importFile">백업 파일에서 복원하기</label>` +
      `<input type="file" id="importFile" accept="application/json,.json" style="display:none">` +
      `<div id="backupMsg" style="font-size:12px;color:var(--done);text-align:center;margin-top:8px"></div>`;

    const dataBody =
      `<div class="meta-list">` +
        `<div><span>마지막 갱신</span><b>${esc(fmtUpdated(up) || '-')}</b></div>` +
        `<div><span>전체 방송</span><b>${total}건</b></div>` +
        `<div><span>내가 본 방송</span><b>${watchedCnt}건</b></div>` +
        `<div><span>볼 예정 방송</span><b>${todoIds().length}건</b></div>` +
        `<div><span>보관함 링크</span><b>${S.clipItems.length}개</b></div>` +
        `<div><span>내가 고친 태그</span><b>${userTagCount()}건</b></div>` +
        `<div><span>켜 둔 채널</span><b>${S.fav.length}개</b></div>` +
      `</div>` +
      `<button type="button" class="btn-sec" id="dataRefresh" style="width:100%;margin-top:10px">지금 새로고침 <small style="font-weight:600;color:var(--ink3)">· 내 라이버 최근 방송까지</small></button>`;

    return setSec('link', '외부 링크', '사파리로 열기 · 주소 복사', linkBody, !!p.link) +
      setSec('drive', '구글 드라이브 동기화', driveConnected() ? '연결됨' : '기기 바뀜 대비', driveBody, !!p.drive) +
      setSec('backup', '공유 · 백업', '', backupBody, !!p.backup) +
      setSec('preset', '기본 채널', builtinEnabled() ? '켜짐' : '숨김', presetBody, !!p.preset) +
      setSec('data', '데이터', '', dataBody, !!p.data);
  }

export function renderSettingsPage(){
    const el = $('settingsPage');
    if (!el) return;
    const prevOpen = {};
    el.querySelectorAll('details.set-sec').forEach(d => { prevOpen[d.dataset.sec] = d.open; });
    el.innerHTML =
      `<div class="page-head"><h2>설정</h2><span class="ph-sub">아카이브 ${esc(APP_VERSION)}</span></div>` +
      settingsSectionsHtml(prevOpen);
    bindSettingsPage();
  }

export function openSettingsSheet(){ requestTab('settings'); }

function bindSettingsPage(){
    const root = $('settingsPage');
    if (!root) return;

    const keys = [];
    for (const k of store.keys()) {
      if (k && /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|seg_|bg_)/.test(k)) keys.push(k);
    }
    const payload = {};
    keys.forEach(k => { const v = backupValueOf(k, store.getItem(k)); if (v !== null) payload[k] = v; });
    const exportBtn = $('exportBtn');
    if (exportBtn) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
      exportBtn.href = URL.createObjectURL(blob);
    }

    if ($('presetOff')) $('presetOff').onclick = () => { disableBuiltin(); renderChips(); requestRender(); renderSettingsPage(); toast('기본 채널을 화면에서 숨겼어요 (기록은 그대로)'); };
    if ($('presetOn')) $('presetOn').onclick = () => { enableBuiltin(true); toast('기본 채널을 다시 불러왔어요'); setTimeout(() => location.reload(), 350); };

    const driveMsg = $('driveMsg');
    const setDriveMsg = (t, col) => { if (!driveMsg) return; driveMsg.textContent = t || ''; driveMsg.style.color = col || 'var(--ink3)'; };
    if ($('driveOn')) $('driveOn').onclick = async () => {
      const btn = $('driveOn');
      if (btn) btn.disabled = true;
      setDriveMsg('구글 계정 연결 중…');
      try {
        await requestToken(true);
        setDriveMsg('드라이브와 합치는 중…');
        await drivePullThenPush();
        mergeCustomChannels();
        S.fav = loadFav();
        if (!S.fav.length && customChannels().length) { S.fav = customChannels().map(c => c.id); saveFav(); }
        if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
        refreshStaleCustom();
        renderChips(); requestRender(); renderSettingsPage();
        toast('구글 드라이브와 연결했어요');
      } catch (e) {
        setDriveMsg((e && e.message) || '연결하지 못했어요.', 'var(--sun)');
        if (btn) btn.disabled = false;
      }
    };
    if ($('driveNow')) $('driveNow').onclick = async () => {
      const btn = $('driveNow');
      if (btn) btn.disabled = true;
      setDriveMsg('동기화 중…');
      try {
        await drivePullThenPush(true);
        mergeCustomChannels();
        S.fav = loadFav();
        if (!S.fav.length && customChannels().length) { S.fav = customChannels().map(c => c.id); saveFav(); }
        if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
        refreshStaleCustom();
        renderChips(); requestRender(); renderSettingsPage();
        toast('드라이브와 동기화했어요');
      } catch (e) {
        setDriveMsg((e && e.message) || '동기화 실패', 'var(--sun)');
        if (btn) btn.disabled = false;
      }
    };
    if ($('driveOff')) $('driveOff').onclick = () => {
      syncState.token = ''; syncState.exp = 0; syncState.fileId = '';
      try { store.removeItem(TOKEN_KEY); store.removeItem(DRIVE_ON_KEY); } catch (e) {}
      toast('드라이브 연결을 끊었어요');
      setTimeout(() => location.reload(), 300);
    };

    if ($('appCopy')) $('appCopy').onclick = async () => {
      const ok = await copyText(appPageUrl());
      toast(ok ? '앱 링크를 복사했어요!' : '복사에 실패했어요. 주소를 길게 눌러 복사해 주세요.');
    };
    const appUrlInput = $('appUrl');
    if (appUrlInput) appUrlInput.onclick = () => appUrlInput.select();

    if ($('shareCopy')) $('shareCopy').onclick = async () => {
      const ok = await copyText(shareUrl());
      toast(ok ? '링크 복사됨!' : '복사에 실패했어요.');
    };
    if (navigator.share) {
      const nb = $('shareNative');
      if (nb) {
        nb.style.display = '';
        nb.onclick = () => {
          navigator.share({
            title: '아카이브',
            text: '내 최애 방송 아카이브',
            url: shareUrl()
          }).catch(() => {});
        };
      }
    }

    if ($('dataRefresh')) $('dataRefresh').onclick = async () => {
      const b = $('dataRefresh');
      if (b) b.disabled = true;
      await requestRefresh();
      renderSettingsPage();
    };

    const imp = $('importFile');
    if (imp) imp.onchange = () => {
      if (!imp.files || !imp.files[0]) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const obj = JSON.parse(r.result);
          let cnt = 0;
          Object.keys(obj).forEach(k => {
            if (/^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|seg_|bg_)/.test(k)) {

              if (k === LEDGER_KEY || k === LEDGER_META_KEY) return;

              if (k === CUSTOM_VID_KEY) {
                try { if (mergeCustomVideos(JSON.parse(obj[k]))) cnt++; } catch (e) {}
                return;
              }

              if (k.indexOf('custom_ev_') === 0) { if (storeCustomKey(k, obj[k])) cnt++; return; }
              store.setItem(k, obj[k]);
              cnt++;
            }
          });
          if (obj && obj.customVideos) { if (mergeCustomVideos(obj.customVideos)) cnt++; }

          if (obj && obj.summaries && typeof obj.summaries === 'object') {
            Object.keys(obj.summaries).forEach(id => {
              const rec = normSummaryRec(obj.summaries[id]);
              if (!rec) return;
              try { store.setItem(SUM_PREFIX + id, JSON.stringify(rec)); cnt++; } catch (e) {}
            });
          }

          if (obj && obj.tags && typeof obj.tags === 'object' && !Array.isArray(obj.tags)) {
            const mine = loadTags(true);
            Object.keys(obj.tags).forEach(id => {
              if (!Array.isArray(obj.tags[id])) return;
              if (mine[id] !== undefined) return;
              mine[id] = normTagList(obj.tags[id]);
              cnt++;
            });
            saveTagMap(true);
          }

          if (obj && obj.clips) { if (mergeClipsPayload(obj.clips)) cnt++; }

          if (obj && (obj.ledger || obj.ledgerMeta)) {
            if (mergeLedgerRemote(obj)) cnt++;
          } else {
            let led = null, lmeta = null;
            try { led = JSON.parse(obj[LEDGER_KEY] || 'null'); } catch (e) { led = null; }
            try { lmeta = JSON.parse(obj[LEDGER_META_KEY] || 'null'); } catch (e) { lmeta = null; }
            if (led || lmeta) { if (mergeLedgerRemote({ledger: led || [], ledgerMeta: lmeta || {}})) cnt++; }
          }
          const msg = $('backupMsg');
          if (msg) {
            msg.style.color = 'var(--done)';
            msg.textContent = `${cnt}개 기록을 복원했어요!`;
          }
          loadChannelOverrides();
          loadSummaries();
          loadTags(true);
          loadClips();
          mergeCustomChannels();
          canonicalizeChannelIds();
          applyChannelOverrides();
          try {
            const fav = JSON.parse(store.getItem('bg_fav_ch') || 'null');
            if (Array.isArray(fav) && fav.length) S.fav = fav;
          } catch (e) {}
          scheduleSubsSync();
          renderChips();
          requestRender();
        } catch (e) {
          const msg = $('backupMsg');
          if (msg) {
            msg.style.color = 'var(--sun)';
            msg.textContent = '올바른 백업 파일이 아니에요.';
          }
        }
      };
      r.readAsText(imp.files[0]);
    };

    root.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });
  }
