/**
 * 리스트 탭 > 멀티뷰 — 자동으로 묶이는 2~5시점 합방 목록과 `+ 멀티뷰 만들기`(커스텀, 2~4개).
 *
 * 자동 묶음은 services/multiview.js 의 판정(multiviewGroups)을 그대로 쓰고, 커스텀 묶음은
 * 사용자가 붙여넣은 유튜브 링크 2~4개를 워커 `/video?ids=` 로 조회해 만든 보관함 링크
 * 레코드(bg_clips · id `mvc_…`)다. 둘 다 왼쪽 세로 레일(S.curCh)로 멤버를 거른다.
 */

import { $, seriesBox, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import { CHECK_SVG, CHEV_D_SVG, EXT_SVG, PLACEHOLDER, PLUS_SVG, STAR_SVG } from '../core/icons.js';
import { PROXY_BASE } from '../core/constants.js';
import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import { toast } from '../core/ui.js';
import { esc } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { requestRender } from '../core/bus.js';
import { closeFloating, openFloating } from '../core/floating.js';
import { sheetHeadHtml } from './channels.js';
import { openDetail } from './detail.js';
import { closeSheet } from './sheet.js';
import { catalogChannelById, catalogIdForYt } from '../services/channels.js';
import { memberShortName, shortName } from '../services/channel-model.js';
import { clipById, saveClips } from '../services/clips.js';
import { findItemById, thumbSrc } from '../services/library.js';
import { addToList, removeFromList } from '../services/playlists.js';
import { itemTitle } from '../services/summaries.js';
import { stripCardCreditTitle, stripScrapTitlePrefix } from '../services/scrap-title.js';
import { hitSearch, searchTermsCached } from '../services/search.js';
import {
  CUSTOM_MV_MAX, CUSTOM_MV_MIN, MV_LAYOUTS, MV_LAYOUT_IDS, MV_LARGE_PICK_MAX, MV_VERIFIED_LARGE_MAX_VIEWS, MV_VERIFIED_MAX_VIEWS,
  actualStartOf, adjustCustomMultiview, adjustMultiviewOffset,
  autoMultiviewUrl, customMultiviewFromVideos, customMultiviewInRail, customMultiviewRecord,
  customMultiviewUrl, extractYouTubeIds, isCustomMultiview, kstPartsOf,
  loadMultiviewCatalog, multiviewExtraChannel, multiviewGroupFromItems, multiviewGroupInRail, multiviewGroups, multiviewGroupUrl, multiviewLargeDefaultPick, multiviewLargeGroupVideo,
  multiviewKeyOf, multiviewLayoutState, multiviewLayoutsForCount, multiviewMembers, multiviewOffsetsOf,
  multiviewOpenButtonState, multiviewOrderedIds, resolveMultiviewLayout, saveMultiviewLayoutState,
  selectedMultiviewUrl, videoIdsFromMultiviewKey, videoIdsFromHolodexMultiviewUrl, parseMultiviewFavoriteTitle
} from '../services/multiview.js';

export const MV_SORT_DIR = 'bg_mv_sort_dir';
const DIR_LABEL = {desc: '최신순', asc: '오래된순'};

function mvSortDir(){ return store.getItem(MV_SORT_DIR) === 'asc' ? 'asc' : 'desc'; }

function channelOf(id){
  return (S.chMap && S.chMap[id]) || catalogChannelById(id) || multiviewExtraChannel(id) || {id, name: id, color: '#8b93a3'};
}

/* 날짜 표기 — 연도를 늘 보이게 `YY.MM.DD` (v2.4.7 · 목록 행·시트 헤더 공통, 예: 27.01.01). */
function whenText(date){
  const d = String(date || '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
  return d.slice(2, 4) + '.' + d.slice(5, 7) + '.' + d.slice(8, 10);
}

function thumbOfId(id){ return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`; }

/* ── 대형 합방(verified_large, v2.4.9) 도우미 ─────────────────────────────
   검증된 대형 합방은 시트에서 일부만 체크해 본다 — 기본 체크는 4명 이하(현재 프리셋 최애
   S.fav → 프리셋 채널 S.chMap → 나머지 순), 사용자는 자유롭게 최대 5명까지 체크한다. */
function isLargeGroup(g){ return !!(g && g.category === 'verified_large'); }

/** 대형 합방 기본 체크 id(최대 MV_LARGE_DEFAULT_PICK명) — 서비스 헬퍼 그대로 */
function largeDefaultPickIds(cells){ return multiviewLargeDefaultPick(cells); }

/** 목록 행의 멤버 칩 — 대형 합방은 프리셋 라이버(없으면 앞 4명)만 짧게 보여준다. */
function rowMembersOf(m){
  if (!m || !m.large) return (m && m.members) || [];
  const preset = S.chMap || {};
  const mine = (m.members || []).filter(x => preset[x.id]);
  return mine.length ? mine : (m.members || []).slice(0, 4);
}

/* ── 자동 묶음 풀 (전체 채널·게스트 색인) ─────────────────────────────── */

let mvPool = null;
let mvPoolLoading = false;
let mvMemo = {key: '', groups: []};

/* 아카이브 전체 색인에서 자동 묶음을 구하고, 이 프리셋(S.chMap) 멤버가 있는 묶음만 남긴다. */
function autoMultiviewGroups(){
  if (!mvPool) {
    if (!mvPoolLoading) {
      mvPoolLoading = true;
      loadMultiviewCatalog().then(items => {
        mvPool = items || [];
        mvPoolLoading = false;
        mvMemo = {key: '', groups: []};
        if (S.tab === 'series') requestRender();
      }).catch(() => { mvPoolLoading = false; });
    }
    return null;
  }
  const chKey = Object.keys(S.chMap || {}).sort().join(',');
  const key = `${mvPool.length}|${chKey}|${(S.schedules || []).length}`;
  if (mvMemo.key === key) return mvMemo.groups;
  const mine = new Set(Object.keys(S.chMap || {}));
  const groups = multiviewGroups(mvPool).filter(g => multiviewMembers(g).some(id => mine.has(id)));
  mvMemo = {key, groups};
  return groups;
}

/** 저장된 커스텀 멀티뷰 레코드(bg_clips) 전부. */
export function customMultiviewRecords(){
  return (S.clipItems || []).filter(c => c && isCustomMultiview(c));
}

/* 커스텀 셀의 표시 멤버 — 아는 채널이면 그 이름·색, 모르는 외부 채널은 워커가 준 이름 그대로. */
function customMembers(rec){
  const out = [];
  const seen = new Set();
  ((rec && rec.customMv && rec.customMv.cells) || []).forEach(cell => {
    const key = cell.memberId || cell.chId || cell.id;
    if (!key || seen.has(key)) return;
    seen.add(key);
    if (cell.memberId) {
      const ch = channelOf(cell.memberId);
      out.push({id: cell.memberId, name: memberShortName(ch) || shortName(ch) || cell.memberId, color: ch.color || '#8b93a3'});
    } else {
      out.push({id: '', name: cell.chName || '유튜브', color: '#8b93a3'});
    }
  });
  return out;
}

function autoDisplay(g){
  const members = multiviewMembers(g).map(id => {
    const c = channelOf(id);
    return {id, name: memberShortName(c) || shortName(c) || id, color: c.color || '#8b93a3'};
  });
  const first = (g.cells && g.cells[0]) || null;
  let title = '';
  if (first) {
    const raw = itemTitle(first) || first.title || '';
    title = stripCardCreditTitle(stripScrapTitlePrefix(raw, first)) || raw;
  }
  const timeTxt = first && first.time ? String(first.time).slice(0, 5) : '';
  const when = first ? (whenText(first.date) + (timeTxt ? ' ' + timeTxt : '')).trim() : '';
  const sortKey = first ? `${first.date || ''} ${timeTxt}`.trim() : '';
  const key = multiviewKeyOf(g.cells);
  return {
    kind: 'auto', g, key, count: (g.cells || []).length, large: isLargeGroup(g),
    thumbs: (g.cells || []).map(c => thumbSrc(c)), members, when, sortKey, title,
    url: autoMultiviewUrl(g)
  };
}

/** 대형 합방의 기본 선택(4명)으로 여는 Holodex 멀티뷰 URL — 목록 ↗ 버튼·즐겨찾기 저장용. */
function largeDefaultUrl(g){ return multiviewGroupUrl(g); }

function customDisplay(rec){
  const cm = rec.customMv;
  const first = cm.cells[0] || {};
  const when = (whenText(cm.date) + (cm.time ? ' ' + String(cm.time).slice(0, 5) : '')).trim();
  return {
    kind: 'custom', rec, key: rec.id, count: cm.cells.length,
    thumbs: cm.cells.map(c => thumbOfId(c.id)), members: customMembers(rec), when,
    sortKey: `${cm.date || ''} ${String(cm.time || '').slice(0, 5)}`.trim(),
    title: first.title || '',
    url: customMultiviewUrl(rec)
  };
}

/** 레일(S.curCh)·검색어(S.query)·정렬 방향을 적용한 표시 목록. */
function buildMultiviewItems(){
  const chId = S.curCh || 'all';
  const customs = customMultiviewRecords();
  const customKeys = new Set(customs.map(r => 'mv_' + r.customMv.cells.map(c => c.id).sort().join('_')));
  const auto = autoMultiviewGroups() || [];
  const items = [];
  auto.forEach(g => {
    if (!multiviewGroupInRail(g, chId)) return;
    const d = autoDisplay(g);
    if (customKeys.has(d.key)) return;   /* 같은 영상 묶음은 커스텀 카드 하나로 */
    items.push(d);
  });
  customs.forEach(r => { if (customMultiviewInRail(r, chId)) items.push(customDisplay(r)); });
  const q = (S.query || '').trim().toLowerCase();
  const shown = q
    ? items.filter(x => hitSearch([x.title, x.when, x.members.map(m => m.name).join(' ')].join(' '), searchTermsCached(q)))
    : items;
  const dir = mvSortDir();
  shown.sort((a, b) => {
    const r = String(a.sortKey).localeCompare(String(b.sortKey)) || String(a.key).localeCompare(String(b.key));
    return dir === 'asc' ? r : -r;
  });
  return {items: shown, poolReady: !!mvPool};
}

/* ── 즐겨찾기 별 — 자동은 클립 레코드(mv_…), 커스텀은 그 레코드 자체의 playlists ── */

function mvStarOn(m){
  const rec = m.kind === 'custom' ? m.rec : clipById(m.key);
  return !!(rec && Array.isArray(rec.playlists) && rec.playlists.includes('star'));
}

function mvFavoriteTitle(m){
  const names = m.members.map(x => x.name).filter(Boolean).join(' · ');
  const t = `멀티뷰 ${m.when} · ${names}${m.title ? ' — ' + m.title : ''}`;
  return t.length > 180 ? t.slice(0, 179) + '…' : t;
}

function toggleMvStar(m){
  if (!m) return;
  const key = 'c:' + m.key;
  if (mvStarOn(m)) {
    removeFromList('star', key);
    toast('즐겨찾기에서 뺐어요');
  } else if (m.kind === 'auto') {
    if (!clipById(m.key)) {
      const now = new Date().toISOString();
      const starUrl = m.large ? (largeDefaultUrl(m.g) || m.url) : m.url;
      S.clipItems.push({
        id: m.key, url: starUrl, title: mvFavoriteTitle(m),
        addedAt: now, updatedAt: now, watched: false, starred: true, playlists: ['star']
      });
      saveClips();
    } else {
      addToList('star', key);
    }
    toast('즐겨찾기에 담았어요');
  } else if (addToList('star', key)) {
    toast('즐겨찾기에 담았어요');
  }
  renderMultiviewBrowse();
}

/* ── 목록 ─────────────────────────────────────────────────────────────── */

function rowHtml(m, idx){
  /* 대형 합방(11시점)은 분할 썸네일을 앞 4장(2×2)만 — 나머지는 시트 참가자 리스트에서 본다 */
  const cells = (m.large ? m.thumbs.slice(0, 4) : m.thumbs).map(t =>
    `<span class="pl-cell"><img src="${esc(safeImgUrl(t))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>`).join('');
  const mems = rowMembersOf(m).map(x =>
    `<span class="pl-ich"><i class="cdot" style="background:${esc(x.color)}"></i>${esc(x.name)}</span>`).join('');
  const star = mvStarOn(m);
  const attr = m.kind === 'custom' ? `data-mvc="${esc(m.rec.id)}"` : `data-mvrow="${idx}"`;
  return `<div class="pl-item is-mv" ${attr}>` +
    `<div class="pl-ithumb is-mv">${cells}</div>` +
    `<div class="pl-imid">` +
      `<div class="pl-imeta">` +
        `<span class="pl-kind">멀티뷰</span>` +
        (m.count ? `<span class="pl-idt tabular">${m.count}시점</span>` : '') +
        (m.when ? `<span class="pl-idt tabular">${esc(m.when)}</span>` : '') +
        (mems ? `<span class="pl-imem">${mems}</span>` : '') +
      `</div>` +
      `<div class="pl-ititle">${esc(m.title)}</div>` +
    `</div>` +
    `<div class="pl-iacts is-mvacts">` +
      `<button type="button" class="pl-mvstar${star ? ' on' : ''}" data-mvstar="${idx}" aria-label="즐겨찾기" aria-pressed="${star ? 'true' : 'false'}" title="${star ? '즐겨찾기 해제' : '즐겨찾기'}">${STAR_SVG}</button>` +
      `<button type="button" class="pl-chev pl-mvext" data-mvext="${idx}" aria-label="Holodex 멀티뷰 열기" title="Holodex 멀티뷰 열기">${EXT_SVG}</button>` +
    `</div>` +
  `</div>`;
}

/* 월 줄의 정렬 컨트롤(시리즈와 같은 #seriesSortBtn/#seriesSortMenu)을 멀티뷰용으로 다시 채운다. */
function bindMvSortControl(dir){
  const sBtn = $('seriesSortBtn'), sMenu = $('seriesSortMenu');
  if (!sBtn || !sMenu) return;
  const arrow = `<i class="sort-ar${dir === 'asc' ? ' up' : ''}" aria-hidden="true">${CHEV_D_SVG}</i>`;
  sBtn.innerHTML = `${DIR_LABEL[dir]}${arrow}`;
  sMenu.innerHTML = ['desc', 'asc'].map(k =>
    `<button type="button" class="sr-sort-opt${k === dir ? ' on' : ''}" data-mvsort="${k}">${DIR_LABEL[k]}${k === dir ? arrow : ''}</button>`).join('');
  sMenu.querySelectorAll('[data-mvsort]').forEach(opt => {
    opt.onclick = e => {
      e.stopPropagation();
      const next = opt.dataset.mvsort === 'asc' ? 'asc' : 'desc';
      try { store.setItem(MV_SORT_DIR, next); } catch (err) {}
      sMenu.hidden = true;
      closeFloating(sMenu);
      sBtn.setAttribute('aria-expanded', 'false');
      renderMultiviewBrowse();
    };
  });
  sBtn.onclick = e => {
    e.stopPropagation();
    const next = sMenu.hidden;
    sMenu.hidden = !next;
    sBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    if (next) openFloating(sBtn, sMenu, {align: 'end', offset: 6});
    else closeFloating(sMenu);
  };
  if (!sMenu.dataset.boundDoc) {
    sMenu.dataset.boundDoc = '1';
    document.addEventListener('click', () => {
      if (!sMenu.hidden) { sMenu.hidden = true; sBtn.setAttribute('aria-expanded', 'false'); closeFloating(sMenu); }
    });
  }
}

export function renderMultiviewBrowse(){
  const box = seriesBox;
  if (!box) return;
  const dir = mvSortDir();
  bindMvSortControl(dir);
  const {items, poolReady} = buildMultiviewItems();
  const q = (S.query || '').trim();
  const empty = q
    ? `<div class="empty-state">“${esc(q.slice(0, 20))}”에 맞는 멀티뷰가 없어요.</div>`
    : `<div class="empty-state">${poolReady ? '묶을 수 있는 2~5시점 합방이 없어요.' : '멀티뷰 묶음을 불러오는 중…'}</div>`;
  box.innerHTML =
    `<div class="mv-head">` +
      `<span class="mv-count tabular">${items.length}건</span>` +
      `<button type="button" class="mv-newbtn" id="mvNewBtn">${PLUS_SVG}<span>멀티뷰 만들기</span></button>` +
    `</div>` +
    (items.length ? `<div class="mv-tab">${items.map(rowHtml).join('')}</div>` : empty);
  const nb = $('mvNewBtn');
  if (nb) nb.onclick = () => openMultiviewCreateSheet();
  box.querySelectorAll('[data-mvrow]').forEach(row => {
    row.onclick = () => {
      const m = items[Number(row.dataset.mvrow)];
      if (m && m.kind === 'auto') openMultiviewSheet(autoSheetModel(m));
    };
  });
  box.querySelectorAll('[data-mvc]').forEach(row => {
    row.onclick = () => {
      const rec = clipById(row.dataset.mvc);
      if (rec) openMultiviewSheet(customSheetModel(rec));
    };
  });
  /* 우측 작은 열기(↗) 버튼 — 바로 Holodex 멀티뷰 새 탭(저장된 레이아웃·자리 순서를 그때그때 반영) */
  box.querySelectorAll('[data-mvext]').forEach(btn => {
    btn.onclick = ev => {
      ev.stopPropagation();
      const m = items[Number(btn.dataset.mvext)];
      const fresh = m && (m.kind === 'auto' ? (m.large ? largeDefaultUrl(m.g) : autoMultiviewUrl(m.g)) : (m.rec ? customMultiviewUrl(m.rec) : m.url));
      const u = safeUrl(fresh || (m && m.url));
      if (u) window.open(u, '_blank', 'noopener');
    };
  });
  box.querySelectorAll('[data-mvstar]').forEach(btn => {
    btn.onclick = ev => { ev.stopPropagation(); toggleMvStar(items[Number(btn.dataset.mvstar)]); };
  });
}

/* ── 커스텀 멀티뷰: 만들기 시트 ───────────────────────────────────────── */

function memberIdForYt(ytId){
  if (!ytId) return '';
  const chMap = S.chMap || {};
  for (const id of Object.keys(chMap)) {
    const c = chMap[id];
    if (c && (c.channelId === ytId || c.ytChannelId === ytId)) return id;
  }
  const cat = catalogIdForYt(ytId);
  return cat || '';
}

function previewRowHtml(id, v, memberId){
  const title = v ? (v.title || id) : '확인 중…';
  let kst = null;
  if (v) {
    const ms = Date.parse(v.actualStartTime || v.scheduledStartTime || '');
    if (Number.isFinite(ms) && ms > 0) kst = kstPartsOf(Math.floor(ms / 1000));
  }
  const who = memberId ? memberShortName(channelOf(memberId)) : (v && v.chName) || '';
  const meta = v
    ? [who, kst && kst.clock ? `${kst.clock} 시작${v.actualStartTime ? '' : ' (예정)'}` : '시작 시각 없음'].filter(Boolean).join(' · ')
    : '';
  return `<div class="mvc-row">` +
    `<span class="mvc-thumb"><img src="${esc(safeImgUrl(thumbOfId(id)))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>` +
    `<span class="mvc-mid">` +
      `<b>${esc(title)}</b>` +
      (meta ? `<small>${esc(meta)}</small>` : '') +
    `</span>` +
  `</div>`;
}

export function openMultiviewCreateSheet(){
  sheetBody.innerHTML =
    sheetHeadHtml('멀티뷰 만들기', '') +
    `<div class="mvc-form">` +
      `<div class="pl-fieldlabel"><span>유튜브 링크</span><em>2~4개 · 줄마다 하나씩</em></div>` +
      `<textarea id="mvcInput" class="mvc-input" rows="4" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="https://www.youtube.com/watch?v=…"></textarea>` +
      `<div class="mvc-status" id="mvcStatus" hidden></div>` +
      `<div class="mvc-list" id="mvcList"></div>` +
      `<button type="button" class="pl-submit mvc-submit" id="mvcSubmit" disabled>만들기</button>` +
    `</div>`;
  sheetBack.classList.add('open');
  sheetEl.style.transform = '';
  sheetEl.scrollTop = 0;
  sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

  const inp = $('mvcInput'), listEl = $('mvcList'), statusEl = $('mvcStatus'), submitBtn = $('mvcSubmit');
  let seq = 0, timer = 0, current = null;

  const setStatus = (text, kind) => {
    if (!statusEl) return;
    if (!text) { statusEl.hidden = true; statusEl.textContent = ''; return; }
    statusEl.hidden = false;
    statusEl.textContent = text;
    statusEl.classList.toggle('is-err', kind === 'err');
  };

  const lookup = async ids => {
    const token = ++seq;
    current = null;
    if (submitBtn) submitBtn.disabled = true;
    setStatus('');
    if (listEl) listEl.innerHTML = ids.map(id => previewRowHtml(id, null)).join('');
    try {
      const res = await fetch(`${PROXY_BASE}/video?ids=${encodeURIComponent(ids.join(','))}`, {cache: 'no-store'});
      if (!res.ok) throw new Error('video ' + res.status);
      const data = await res.json();
      if (token !== seq) return;
      const videos = (data && Array.isArray(data.videos)) ? data.videos : [];
      const missing = (data && Array.isArray(data.missing)) ? data.missing : [];
      if (missing.length) {
        if (listEl) listEl.innerHTML = ids.map(id => previewRowHtml(id, videos.find(v => v.id === id) || null)).join('');
        setStatus(`영상 정보를 찾을 수 없어요 · ${missing.join(', ')}`, 'err');
        return;
      }
      const byId = new Map(videos.map(v => [v.id, v]));
      const ordered = ids.map(id => byId.get(id)).filter(Boolean);
      const group = customMultiviewFromVideos(ordered);
      if (!group) {
        setStatus('영상 2~4개를 확인하지 못했어요. 링크를 다시 확인해 주세요.', 'err');
        return;
      }
      group.cells.forEach(c => { c.memberId = memberIdForYt(c.chId); });
      const memOf = id => { const c = group.cells.find(x => x.id === id); return c ? c.memberId : ''; };
      if (listEl) listEl.innerHTML = ordered.map(v => previewRowHtml(v.id, v, memOf(v.id))).join('');
      current = group;
      if (submitBtn) submitBtn.disabled = false;
    } catch (err) {
      if (token !== seq) return;
      setStatus('영상 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'err');
    }
  };

  const runParse = () => {
    seq++;
    current = null;
    if (submitBtn) submitBtn.disabled = true;
    const ids = extractYouTubeIds(inp.value);
    if (!ids.length) { if (listEl) listEl.innerHTML = ''; setStatus(''); return; }
    if (ids.length < CUSTOM_MV_MIN) {
      if (listEl) listEl.innerHTML = previewRowHtml(ids[0], null);
      setStatus('링크가 2개 이상 있어야 멀티뷰를 만들 수 있어요.', 'err');
      return;
    }
    if (ids.length > CUSTOM_MV_MAX) {
      if (listEl) listEl.innerHTML = ids.map(id => previewRowHtml(id, null)).join('');
      setStatus(`한 번에 4개까지 묶을 수 있어요 · 지금 ${ids.length}개`, 'err');
      return;
    }
    lookup(ids);
  };

  inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runParse, 380); });
  inp.addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(runParse, 60); });
  inp.addEventListener('change', () => { clearTimeout(timer); runParse(); });

  if (submitBtn) submitBtn.onclick = () => {
    if (!current) return;
    const group = current;
    const rec = customMultiviewRecord(group);
    if (!rec) return;
    const prev = clipById(rec.id);
    if (prev && isCustomMultiview(prev)) {
      closeSheet();
      toast('이미 만들어 둔 멀티뷰예요');
      openMultiviewSheet(customSheetModel(prev));
      return;
    }
    const disp = customDisplay(rec);
    rec.title = mvFavoriteTitle(disp);
    rec.url = customMultiviewUrl(rec, true);
    if (Array.isArray(S.clipGone)) S.clipGone = S.clipGone.filter(x => x !== rec.id);
    S.clipItems.unshift(rec);
    saveClips();
    closeSheet();
    toast('멀티뷰를 만들었어요');
    renderMultiviewBrowse();
    openMultiviewSheet(customSheetModel(rec));
  };
}

/* ── 멀티뷰 상세 시트 — 자동 묶음·커스텀 공통 ───────────────────────────── */

function offsetLabel(v){
  const n = Number(v) || 0;
  return (n > 0 ? '+' : (n < 0 ? '−' : '')) + Math.abs(n) + '초';
}

/** 자동 묶음 표시 객체 → 시트 모델. 셀마다 멤버 색·시작 시각·저장된 보정 오프셋을 싣는다. */
function autoSheetModel(m){
  if (!m || m.kind !== 'auto' || !m.g) return null;
  const g = m.g;
  const key = m.key || multiviewKeyOf(g.cells);
  const offs = multiviewOffsetsOf(key);
  const cells = (g.cells || []).map((it, i) => {
    const ch = channelOf(it.ch);
    const st = (g.starts && g.starts[i]) || actualStartOf(it) || null;
    return {
      id: it.id, ch: it.ch,
      title: itemTitle(it) || it.title || it.id,
      who: memberShortName(ch) || shortName(ch) || ch.name || '',
      color: ch.color || '#8b93a3',
      start: st ? st.sec : null,
      exact: !!(st && st.exact),
      offset: Number(offs[it.id]) || 0,
      item: it
    };
  });
  if (cells.length < 2) return null;
  /* syncAt — 실측 검증 묶음이 세션 시작(startAt)을 핀으로 갖고 있으면 그 값을 넘긴다(선택 URL 의 ?t= 고정). */
  return {
    kind: 'auto', key, group: g, rec: null, cells, large: isLargeGroup(g),
    syncAt: g.pinned ? Number(g.t) || 0 : 0,
    members: m.members || [], when: m.when || '', title: m.title || ''
  };
}

/** 커스텀 레코드(bg_clips mvc_…) → 시트 모델. 아카이브에 있는 방송이면 item 을 채운다. */
function customSheetModel(rec){
  if (!rec || !isCustomMultiview(rec)) return null;
  const cm = rec.customMv;
  const cells = cm.cells.map(c => {
    const ch = c.memberId ? channelOf(c.memberId) : null;
    return {
      id: c.id,
      title: c.title || c.id,
      who: ch ? (memberShortName(ch) || shortName(ch)) : (c.chName || '유튜브'),
      color: ch ? (ch.color || '#8b93a3') : '#8b93a3',
      start: c.start != null ? Number(c.start) : null,
      exact: !!c.exact,
      offset: Number(c.offset) || 0,
      item: findItemById(c.id) || null
    };
  });
  const first = cm.cells[0] || {};
  return {
    kind: 'custom', key: rec.id, group: null, rec, cells,
    members: customMembers(rec),
    when: (whenText(cm.date) + (cm.time ? ' ' + String(cm.time).slice(0, 5) : '')).trim(),
    title: first.title || ''
  };
}

function mvModelStarOn(model){
  if (model.kind === 'custom') return !!(model.rec && Array.isArray(model.rec.playlists) && model.rec.playlists.includes('star'));
  const rec = clipById(model.key);
  return !!(rec && Array.isArray(rec.playlists) && rec.playlists.includes('star'));
}

function cellClockText(c){
  if (c == null || c.start == null) return '';
  const kst = kstPartsOf(c.start);
  if (!kst.clock) return '';
  return kst.clock + (c.exact ? '' : ' 예정');
}

/* 레이아웃 선택 칩 아이콘 — 단색 선 SVG(24×16), 시안과 같은 배치 모양. */
const MV_LAYOUT_ICONS = {
  '22': '<rect x="1.9" y="1.9" width="9.5" height="5.6" rx="1.3"/><rect x="12.6" y="1.9" width="9.5" height="5.6" rx="1.3"/><rect x="1.9" y="8.5" width="9.5" height="5.6" rx="1.3"/><rect x="12.6" y="8.5" width="9.5" height="5.6" rx="1.3"/>',
  lr: '<rect x="1.9" y="1.9" width="9.5" height="12.2" rx="1.3"/><rect x="12.6" y="1.9" width="9.5" height="12.2" rx="1.3"/>',
  tb: '<rect x="1.9" y="1.9" width="20.2" height="5.6" rx="1.3"/><rect x="1.9" y="8.5" width="20.2" height="5.6" rx="1.3"/>',
  '12': '<rect x="1.9" y="1.9" width="10.6" height="12.2" rx="1.3"/><rect x="14" y="1.9" width="8.1" height="5.6" rx="1.3"/><rect x="14" y="8.5" width="8.1" height="5.6" rx="1.3"/>',
  '13': '<rect x="1.9" y="1.9" width="11" height="12.2" rx="1.3"/><rect x="14.5" y="1.9" width="7.6" height="3.35" rx="1.15"/><rect x="14.5" y="6.35" width="7.6" height="3.35" rx="1.15"/><rect x="14.5" y="10.8" width="7.6" height="3.3" rx="1.15"/>',
  '5': '<rect x="1.9" y="1.9" width="9.7" height="7.4" rx="1.3"/><rect x="12.4" y="1.9" width="9.7" height="7.4" rx="1.3"/><rect x="1.9" y="9.9" width="6.2" height="4.6" rx="1.15"/><rect x="8.9" y="9.9" width="6.2" height="4.6" rx="1.15"/><rect x="15.9" y="9.9" width="6.2" height="4.6" rx="1.15"/>'
};

function mvLayoutIcon(id){
  return `<svg class="mvg-lic" viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true" focusable="false">${MV_LAYOUT_ICONS[id] || ''}</svg>`;
}

function mvCellAria(c, on){
  return `${(c && c.who) || '유튜브'}${on ? ' 선택됨' : ' 해제됨'} · 누르면 체크·해제, 길게 끌거나 화살표로 자리 이동`;
}

function mvGridCellHtml(c, slot, s, on){
  const who = c.who || '유튜브';
  return `<div class="mvg-cell${on ? ' is-on' : ''}" role="checkbox" tabindex="0" aria-checked="${on ? 'true' : 'false'}"` +
    ` aria-label="${esc(mvCellAria(c, on))}" data-mvgid="${esc(c.id)}" data-slot="${slot}"` +
    ` style="--c:${esc(c.color || '#8b93a3')};grid-column:${s[0] + 1} / span ${s[2]};grid-row:${s[1] + 1} / span ${s[3]}">` +
    `<div class="mvg-cell-in">` +
      `<img src="${esc(safeImgUrl(thumbOfId(c.id)))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}">` +
      `<span class="mvg-check" aria-hidden="true">${CHECK_SVG}</span>` +
      `<span class="mvg-badge"><i></i>${esc(who)}</span>` +
    `</div>` +
  `</div>`;
}

function mvListRowHtml(c, i, on, pick){
  const who = c.who || '유튜브';
  const clock = cellClockText(c);
  const isOn = pick ? !!on : true;
  return `<div class="mvl-row"${pick ? ' data-pick="1"' + (isOn ? ' data-on="1"' : '') : ''} data-id="${esc(c.id)}">` +
    (pick ? `<button type="button" class="mvl-check${isOn ? ' on' : ''}" role="checkbox" aria-checked="${isOn ? 'true' : 'false'}" data-mvtoggle="${i}" aria-label="${esc(who)} ${isOn ? '선택됨 · 누르면 해제' : '해제됨 · 누르면 선택'}">${CHECK_SVG}</button>` : '') +
    `<button type="button" class="mvl-body" data-mvlbody="${i}" aria-label="${esc((c.title || '방송').slice(0, 50))} 상세 보기">` +
      `<span class="mvl-thumb"><img src="${esc(safeImgUrl(thumbOfId(c.id)))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>` +
      `<span class="mvl-mid">` +
        `<b class="mvl-name"><i class="cdot" style="background:${esc(c.color || '#8b93a3')}"></i>${esc(who)}</b>` +
        (clock ? `<span class="mvl-start tabular">${esc(clock)}</span>` : '') +
      `</span>` +
    `</button>` +
    `<span class="mvl-adj" role="group" aria-label="시작 오프셋 보정">` +
      `<button type="button" class="mvs-step" data-mvstep="-10" data-mvcell="${i}" aria-label="10초 앞으로">−10</button>` +
      `<button type="button" class="mvs-step" data-mvstep="-1" data-mvcell="${i}" aria-label="1초 앞으로">−1</button>` +
      `<span class="mvs-off tabular" id="mvsOff${i}">${esc(offsetLabel(c.offset))}</span>` +
      `<button type="button" class="mvs-step" data-mvstep="1" data-mvcell="${i}" aria-label="1초 뒤로">+1</button>` +
      `<button type="button" class="mvs-step" data-mvstep="10" data-mvcell="${i}" aria-label="10초 뒤로">+10</button>` +
    `</span>` +
  `</div>`;
}

function deleteCustomMultiview(rec){
  S.clipItems = (S.clipItems || []).filter(x => x.id !== rec.id);
  if (Array.isArray(S.clipGone) && !S.clipGone.includes(rec.id)) S.clipGone.push(rec.id);
  saveClips();
}

/** 시트 모델(자동·커스텀 공통)을 멀티뷰 상세 시트로 연다. */
export function openMultiviewSheet(model){
  if (!model || !Array.isArray(model.cells) || model.cells.length < 2) return;
  const groupSize = model.cells.length;
  /* 대형 합방(verified_large, v2.4.9) — 전원 리스트 + 체크박스로 최대 5명을 골라 연다.
     미니 그리드는 체크된 시점(기본 4명 이하)만 기존 2~5칸 레이아웃으로 보여준다. */
  const isLarge = !!model.large;
  const byId = new Map(model.cells.map(c => [c.id, c]));
  const checked = new Set(model.cells.map(c => c.id));
  if (isLarge) {
    checked.clear();
    largeDefaultPickIds(model.cells).forEach(id => checked.add(id));
  }
  const savedState = multiviewLayoutState(model.key);
  let layoutPref = savedState.layout;
  let gridLayout = resolveMultiviewLayout(layoutPref, isLarge ? checked.size : groupSize);
  let order = multiviewOrderedIds(model.key, model.cells.map(c => c.id));
  const sep = '<span class="mvs-sep" aria-hidden="true">·</span>';
  const memHtml = isLarge
    ? `${sep}<span class="mvs-mem">${groupSize}명</span>`
    : (model.members || []).map(x =>
      `${sep}<span class="mvs-mem"><i class="cdot" style="background:${esc(x.color)}"></i>${esc(x.name)}</span>`).join('');
  const star = mvModelStarOn(model);
  const btnState = multiviewOpenButtonState(checked.size);
  sheetBody.innerHTML =
    sheetHeadHtml('멀티뷰', '') +
    `<div class="mvs">` +
      `<div class="mvs-sub"><span class="mvs-kind">${groupSize}시점</span>` +
        (model.when ? `${sep}<span class="tabular">${esc(model.when)}</span>` : '') + memHtml +
      `</div>` +
      `<div class="mvg" id="mvgGrid" role="group" aria-label="멀티뷰 배치 미리보기"></div>` +
      `<div class="mvg-chips" id="mvgChips" role="group" aria-label="레이아웃 선택"></div>` +
      `<p class="mvg-hint" id="mvgHint">칸을 눌러 체크·해제 · 길게 끌어 자리 바꾸기</p>` +
      `<div class="mvl-list" id="mvlList"></div>` +
    `</div>` +
    `<div class="mvs-dock">` +
      `<button type="button" class="pl-submit mvs-open" id="mvsOpen" data-mode="${btnState.mode}"${btnState.disabled ? ' disabled' : ''}>${esc(btnState.label)}</button>` +
      `<div class="mvs-foot">` +
        `<button type="button" class="mvs-star${star ? ' on' : ''}" id="mvsStar" aria-pressed="${star ? 'true' : 'false'}">${STAR_SVG}<span>${star ? '즐겨찾기 해제' : '즐겨찾기'}</span></button>` +
        (model.kind === 'custom' ? `<button type="button" class="mvs-del" id="mvsDel">삭제</button>` : '') +
      `</div>` +
    `</div>`;
  sheetBack.classList.add('open');
  sheetEl.style.transform = '';
  sheetEl.scrollTop = 0;
  sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

  const gridEl = $('mvgGrid'), chipsEl = $('mvgChips'), listEl = $('mvlList'), hintEl = $('mvgHint');

  /** 체크 N개를 열 때 실제로 쓸 레이아웃 — 그리드 레이아웃이 N과 안 맞으면 기본값으로 자동 폴백. */
  const effectiveLayoutFor = n => (n >= 2 ? resolveMultiviewLayout(isLarge ? layoutPref : gridLayout, n) : '');
  const orderedCheckedIds = () => order.filter(id => checked.has(id));

  const refreshOpenBtn = () => {
    const st = multiviewOpenButtonState(checked.size);
    const b = $('mvsOpen');
    if (!b) return;
    b.textContent = st.label;
    b.disabled = st.disabled;
    b.dataset.mode = st.mode;
  };

  /* 1줄 힌트 — 대형 합방은 선택 수·상한 안내(최대 5명) */
  const refreshHint = () => {
    if (!hintEl || !isLarge) return;
    hintEl.textContent = checked.size >= MV_LARGE_PICK_MAX
      ? `최대 ${MV_LARGE_PICK_MAX}명 선택됨 · 하나를 풀면 바꿀 수 있어요`
      : `관심 라이버를 체크해 고르세요 · ${checked.size}/${MV_LARGE_PICK_MAX} 선택`;
  };

  /* 행 본문 탭 → 아카이브 방송 상세(openDetail), 아카이브에 없으면 유튜브 열기 */
  const openCell = c => {
    if (!c) return;
    const it = c.item || findItemById(c.id);
    if (it) { openDetail(it); return; }
    const u = safeUrl('https://www.youtube.com/watch?v=' + encodeURIComponent(c.id));
    if (u) window.open(u, '_blank', 'noopener');
  };

  const measureCells = () => {
    const m = new Map();
    gridEl.querySelectorAll('.mvg-cell').forEach(el => { m.set(el.dataset.mvgid, el.getBoundingClientRect()); });
    return m;
  };

  const animateGridSwap = prev => {
    if (typeof requestAnimationFrame !== 'function') return;
    gridEl.querySelectorAll('.mvg-cell').forEach(el => {
      const r0 = prev.get(el.dataset.mvgid);
      if (!r0) return;
      const r1 = el.getBoundingClientRect();
      const dx = r0.left - r1.left, dy = r0.top - r1.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.style.transition = 'none';
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      requestAnimationFrame(() => {
        el.style.transition = 'transform 260ms cubic-bezier(.2,.8,.2,1)';
        el.style.transform = '';
        setTimeout(() => { if (el.isConnected) el.style.transition = ''; }, 320);
      });
    });
  };

  const renderGrid = () => {
    if (isLarge) {
      /* 대형 합방 — 체크된 시점만. 0~1개면 안내, 2~5개면 고른 레이아웃(2×2·좌우/상하 2분할·1+2·1+3·2+3) */
      const ids = orderedCheckedIds();
      if (ids.length < 2) {
        gridEl.classList.add('is-empty');
        gridEl.innerHTML = `<div class="mvg-empty">${ids.length === 0
          ? '아래에서 보고 싶은 라이버를 체크해 보세요'
          : '한 명 더 체크하면 멀티뷰 배치가 보여요'}</div>`;
        return;
      }
      gridEl.classList.remove('is-empty');
      const def = MV_LAYOUTS[resolveMultiviewLayout(layoutPref, ids.length)];
      if (!def) return;
      gridEl.innerHTML = def.slots.map((s, slot) => {
        const c = byId.get(ids[slot]);
        return c ? mvGridCellHtml(c, slot, s, true) : '';
      }).join('');
      return;
    }
    const def = MV_LAYOUTS[gridLayout] || MV_LAYOUTS[resolveMultiviewLayout('', groupSize)];
    if (!def) return;
    gridEl.innerHTML = def.slots.map((s, slot) => {
      const c = byId.get(order[slot]);
      return c ? mvGridCellHtml(c, slot, s, checked.has(c.id)) : '';
    }).join('');
  };

  const bindRowHandlers = () => {
    listEl.querySelectorAll('[data-mvtoggle]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const c = model.cells[Number(btn.dataset.mvtoggle) || 0];
        if (c) toggleCell(c.id);
      };
    });
    listEl.querySelectorAll('[data-mvlbody]').forEach(body => {
      body.onclick = () => openCell(model.cells[Number(body.dataset.mvlbody) || 0]);
    });
    /* −10 · −1 · +1 · +10초 보정 — 커스텀은 레코드에, 자동은 묶음 키별로 저장 */
    listEl.querySelectorAll('.mvs-step').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const i = Number(btn.dataset.mvcell) || 0;
        const delta = Number(btn.dataset.mvstep) || 0;
        const c = model.cells[i];
        if (!c) return;
        if (model.kind === 'custom') {
          if (!adjustCustomMultiview(model.rec, i, delta)) return;
          saveClips();
          c.offset = Number(model.rec.customMv.cells[i].offset) || 0;
        } else {
          const next = adjustMultiviewOffset(model.key, c.id, delta);
          if (next == null) return;
          c.offset = next;
          const fav = clipById(model.key);
          if (fav) {
            const all = new Set(model.cells.map(x => x.id));
            fav.url = savedAutoUrl(all) || fav.url;
            fav.updatedAt = new Date().toISOString();
            saveClips();
          }
        }
        const off = $('mvsOff' + i);
        if (off) off.textContent = offsetLabel(c.offset);
        refreshOpenBtn();
      };
    });
  };

  /* 아래 컴팩트 리스트 — 일반 묶음은 체크된 영상만 슬롯 순서대로 44px 슬림 행,
     대형 합방은 전원을 체크박스와 함께 슬림 행으로(체크된 시점이 그리드·열기 URL 에 올라간다). */
  const renderList = () => {
    if (isLarge) {
      listEl.innerHTML = model.cells.map((c, i) => mvListRowHtml(c, i, checked.has(c.id), true)).join('');
      bindRowHandlers();
      return;
    }
    const rows = [];
    order.forEach(id => {
      if (!checked.has(id)) return;
      const idx = model.cells.findIndex(c => c.id === id);
      if (idx >= 0) rows.push({c: model.cells[idx], i: idx});
    });
    listEl.innerHTML = rows.map(r => mvListRowHtml(r.c, r.i)).join('');
    bindRowHandlers();
  };

  const renderChips = () => {
    const n = isLarge ? checked.size : groupSize;
    if (isLarge && n < 2) { chipsEl.innerHTML = ''; return; }
    const allowed = multiviewLayoutsForCount(n);
    /* 5시점은 레이아웃이 하나(2+3)뿐이다 — 다른 칸 수용 칩들을 전부 비활성으로 늘어놓지 않고 그 하나만 보여주고,
       5시점 미만 묶음은 v2.4.7 처럼 5칩 한 줄 그대로(2+3 칩은 숨김). */
    const chipIds = n === 5 ? allowed : MV_LAYOUT_IDS.filter(id => id !== '5');
    const cur = isLarge ? resolveMultiviewLayout(layoutPref, n) : gridLayout;
    chipsEl.innerHTML = chipIds.map(id => {
      const def = MV_LAYOUTS[id];
      const on = id === cur;
      const off = !allowed.includes(id);
      return `<button type="button" class="mvg-chip${on ? ' on' : ''}" data-mvlayout="${id}" aria-pressed="${on ? 'true' : 'false'}"${off ? ' disabled' : ''}>${mvLayoutIcon(id)}<span>${esc(def.label)}</span></button>`;
    }).join('');
    chipsEl.querySelectorAll('[data-mvlayout]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.mvlayout;
        const cnt = isLarge ? checked.size : groupSize;
        if (!MV_LAYOUTS[id] || !multiviewLayoutsForCount(cnt).includes(id)) return;
        layoutPref = id;
        saveMultiviewLayoutState(model.key, {layout: id});
        gridLayout = resolveMultiviewLayout(layoutPref, cnt);
        syncSavedUrls();
        const prev = measureCells();
        renderGrid();
        renderChips();
        animateGridSwap(prev);
        renderList();
        refreshOpenBtn();
      };
    });
  };

  /* 저장된 즐겨찾기 클립(자동)·커스텀 레코드의 URL 도 바뀐 레이아웃·자리 순서로 맞춘다 */
  const syncSavedUrls = () => {
    if (model.kind === 'custom' && model.rec) {
      model.rec.url = customMultiviewUrl(model.rec, true);
      model.rec.updatedAt = new Date().toISOString();
      saveClips();
      return;
    }
    const fav = clipById(model.key);
    if (fav) {
      const all = new Set(model.cells.map(x => x.id));
      fav.url = savedAutoUrl(all) || fav.url;
      fav.updatedAt = new Date().toISOString();
      saveClips();
    }
  };

  /* 즐겨찾기 저장 URL — 일반 묶음은 전 시점, 대형 합방은 체크한 시점(없으면 기본 4명)으로 연다. */
  const savedAutoUrl = all => {
    const urlAll = selectedMultiviewUrl(model.cells, all, undefined, effectiveLayoutFor(all.size), order, model.syncAt);
    if (urlAll) return urlAll;
    if (!isLarge) return '';
    if (checked.size >= 2) {
      const u = selectedMultiviewUrl(model.cells, checked, undefined, effectiveLayoutFor(checked.size), order, model.syncAt);
      if (u) return u;
    }
    return largeDefaultUrl(model.group);
  };

  /* 자리 스왑 — order 배열에서 두 영상의 슬롯을 맞바꾸고 저장 + 그리드/리스트 갱신 */
  const swapOrder = (idA, idB) => {
    const ia = order.indexOf(idA), ib = order.indexOf(idB);
    if (ia < 0 || ib < 0 || ia === ib) return false;
    const prev = measureCells();
    const tmp = order[ia]; order[ia] = order[ib]; order[ib] = tmp;
    saveMultiviewLayoutState(model.key, {order});
    syncSavedUrls();
    renderGrid();
    animateGridSwap(prev);
    renderList();
    refreshOpenBtn();
    return true;
  };

  /* 칸 탭 = 체크/해제 — 해제한 칸은 흐려지고 아래 리스트·열기 URL 에서 빠진다.
     대형 합방은 체크된 칸만 그리드에 있고 리스트 체크박스로 자유롭게 바꾼다(최대 5명). */
  const toggleCell = id => {
    if (!byId.has(id)) return;
    const on = !checked.has(id);
    if (on && checked.size >= MV_LARGE_PICK_MAX) {
      toast(`최대 ${MV_LARGE_PICK_MAX}명까지 고를 수 있어요`);
      return;
    }
    if (on) checked.add(id); else checked.delete(id);
    if (isLarge) {
      renderGrid();
      renderChips();
      renderList();
      refreshOpenBtn();
      refreshHint();
      return;
    }
    const el = Array.from(gridEl.querySelectorAll('.mvg-cell')).find(x => x.dataset.mvgid === id);
    if (el) {
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-checked', on ? 'true' : 'false');
      el.setAttribute('aria-label', mvCellAria(byId.get(id), on));
    }
    renderList();
    refreshOpenBtn();
  };

  /* ── 그리드 상호작용: 탭=체크 토글 · 마우스 드래그/터치 롱프레스=자리 스왑 · 키보드 Enter=체크, 화살표=자리 이동 ── */
  let drag = null;
  let suppressClickUntil = 0;
  const clearDrop = () => { gridEl.querySelectorAll('.mvg-cell.is-drop').forEach(el => el.classList.remove('is-drop')); };
  const cellOf = ev => (ev.target && ev.target.closest ? ev.target.closest('.mvg-cell') : null);
  const gridCellEl = id => Array.from(gridEl.querySelectorAll('.mvg-cell')).find(x => x.dataset.mvgid === id);
  const beginDrag = d => {
    if (drag !== d || d.active) return;
    d.active = true;
    const srcEl = gridCellEl(d.id);
    if (srcEl) srcEl.classList.add('is-dragging');
    try { if (d.pid != null && gridEl.setPointerCapture) gridEl.setPointerCapture(d.pid); } catch (e) {}
  };
  const endDrag = commit => {
    if (!drag) return;
    const d = drag;
    drag = null;
    clearTimeout(d.timer);
    const srcEl = gridCellEl(d.id);
    if (srcEl) srcEl.classList.remove('is-dragging');
    const tgtId = d.targetEl && d.targetEl.dataset ? d.targetEl.dataset.mvgid : '';
    clearDrop();
    try { if (d.pid != null && gridEl.hasPointerCapture && gridEl.hasPointerCapture(d.pid)) gridEl.releasePointerCapture(d.pid); } catch (e) {}
    if (commit && d.active && tgtId && tgtId !== d.id) swapOrder(d.id, tgtId);
    if (d.moved) suppressClickUntil = Date.now() + 380;
  };
  gridEl.addEventListener('pointerdown', ev => {
    if (ev.button != null && ev.button !== 0) return;
    const cell = cellOf(ev);
    if (!cell || !gridEl.contains(cell)) return;
    if (drag) endDrag(false);
    const touch = ev.pointerType !== 'mouse';
    const d = {id: cell.dataset.mvgid, pid: ev.pointerId, sx: ev.clientX, sy: ev.clientY, active: false, moved: false, timer: 0, targetEl: null, touch};
    d.timer = setTimeout(() => { if (drag === d && !d.moved) beginDrag(d); }, touch ? 380 : 160);
    drag = d;
  });
  gridEl.addEventListener('pointermove', ev => {
    if (!drag || (drag.pid != null && ev.pointerId !== drag.pid)) return;
    if (!drag.active) {
      const dist = Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy);
      if (dist <= (drag.touch ? 10 : 5)) return;
      if (drag.touch) { endDrag(false); return; } /* 터치는 롱프레스 전에 움직이면 시트 스크롤로 양보 */
      drag.moved = true;
      beginDrag(drag);
    }
    if (drag && drag.active) {
      drag.moved = true;
      if (ev.cancelable) ev.preventDefault();
      const under = document.elementFromPoint ? document.elementFromPoint(ev.clientX, ev.clientY) : null;
      const t = under && under.closest ? under.closest('.mvg-cell') : null;
      if (t && gridEl.contains(t) && t.dataset.mvgid !== drag.id) {
        if (drag.targetEl !== t) { clearDrop(); t.classList.add('is-drop'); drag.targetEl = t; }
      } else if (drag.targetEl) { drag.targetEl.classList.remove('is-drop'); drag.targetEl = null; }
    }
  }, {passive: false});
  gridEl.addEventListener('pointerup', ev => {
    if (drag && (drag.pid == null || ev.pointerId === drag.pid)) endDrag(true);
  });
  gridEl.addEventListener('pointercancel', () => endDrag(false));
  gridEl.addEventListener('touchmove', ev => {
    if (drag && drag.active && ev.cancelable) ev.preventDefault();
  }, {passive: false});
  gridEl.addEventListener('click', ev => {
    if (Date.now() < suppressClickUntil) { ev.preventDefault(); ev.stopPropagation(); return; }
    const cell = cellOf(ev);
    if (cell && gridEl.contains(cell)) toggleCell(cell.dataset.mvgid);
  });
  gridEl.addEventListener('keydown', ev => {
    const cell = cellOf(ev);
    if (!cell) return;
    const id = cell.dataset.mvgid;
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggleCell(id); return; }
    const dir = (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') ? -1 : ((ev.key === 'ArrowRight' || ev.key === 'ArrowDown') ? 1 : 0);
    if (!dir) return;
    ev.preventDefault();
    const list = isLarge ? orderedCheckedIds() : order;
    const idx = list.indexOf(id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= list.length) return;
    swapOrder(id, list[j]);
    const next = gridCellEl(id);
    if (next) next.focus();
  });

  renderGrid();
  renderChips();
  renderList();
  refreshHint();

  /* 하단 열기 — 체크 2개 이상이면 그 영상들만(선택 레이아웃·자리 순서) Holodex, 1개면 유튜브, 0개면 비활성 */
  const openBtn = $('mvsOpen');
  if (openBtn) openBtn.onclick = () => {
    const ids = orderedCheckedIds();
    if (ids.length >= 2) {
      const u = safeUrl(selectedMultiviewUrl(model.cells, checked, undefined, effectiveLayoutFor(ids.length), order, model.syncAt));
      if (u) window.open(u, '_blank', 'noopener');
    } else if (ids.length === 1) {
      const u = safeUrl('https://www.youtube.com/watch?v=' + encodeURIComponent(ids[0]));
      if (u) window.open(u, '_blank', 'noopener');
    }
  };

  const starBtn = $('mvsStar');
  if (starBtn) starBtn.onclick = () => {
    const on = mvModelStarOn(model);
    if (on) {
      removeFromList('star', 'c:' + model.key);
    } else if (model.kind === 'custom') {
      model.rec.url = customMultiviewUrl(model.rec, true);
      addToList('star', 'c:' + model.key);
    } else {
      const existing = clipById(model.key);
      if (!existing) {
        const now = new Date().toISOString();
        const all = new Set(model.cells.map(x => x.id));
        S.clipItems.push({
          id: model.key,
          url: savedAutoUrl(all) || autoMultiviewUrl(model.group),
          title: mvFavoriteTitle(model),
          addedAt: now, updatedAt: now, watched: false, starred: true, playlists: ['star']
        });
        saveClips();
      } else {
        addToList('star', 'c:' + model.key);
      }
    }
    const now = mvModelStarOn(model);
    starBtn.classList.toggle('on', now);
    starBtn.setAttribute('aria-pressed', now ? 'true' : 'false');
    const label = starBtn.querySelector('span');
    if (label) label.textContent = now ? '즐겨찾기 해제' : '즐겨찾기';
    toast(now ? '즐겨찾기에 담았어요' : '즐겨찾기에서 뺐어요');
    renderMultiviewBrowse();
  };

  const del = $('mvsDel');
  if (del && model.kind === 'custom') {
    let armed = false;
    const rec = model.rec;
    del.onclick = () => {
      if (!armed) {
        armed = true;
        del.textContent = '한 번 더 누르면 지워져요';
        del.classList.add('is-armed');
        setTimeout(() => {
          if (!del.isConnected) return;
          armed = false;
          del.textContent = '삭제';
          del.classList.remove('is-armed');
        }, 3200);
        return;
      }
      deleteCustomMultiview(rec);
      closeSheet();
      toast('멀티뷰를 지웠어요');
      renderMultiviewBrowse();
    };
  }
}

/* ── 보관함 즐겨찾기 등 다른 곳에서 멀티뷰 클립을 열 때도 같은 시트 ────────── */

function lookupMultiviewItem(id){
  const local = findItemById(id);
  if (mvPool) {
    const hit = mvPool.find(x => x && x.id === id);
    /* 전체 색인(실측 보강 병합)이 로컬 항목보다 정확 — 로컬이 collab·manual 껍데기(ch='collab')로만
       있으면(루이스 캐미 04.04 등) 색인 쪽 개별 채널 항목을 준다(v2.4.8). */
    if (hit && (!local || local.ch === 'collab' || local.ch === 'manual')) return hit;
  }
  if (local) return local;
  return null;
}

/** 전체 색인 풀이 아직 없으면 받아 둔 뒤 cb(true) — 보관함 멀티뷰 행의 이름·날짜를 채우는 데 쓴다. */
export function primeMultiviewPool(cb){
  if (mvPool) { if (cb) cb(true); return; }
  loadMultiviewCatalog().then(items => { if (!mvPool) mvPool = items || []; if (cb) cb(true); })
    .catch(() => { if (cb) cb(false); });
}

/* 예전에 담아 둔 자동 즐겨찾기 제목(`멀티뷰 12.25 20:01 · 카나토 · 세라프 — 제목`)에서
   시각·이름·제목을 되살린다 — 항목을 아직 못 찾았을 때의 폴백. */
const parseFavoriteTitle = parseMultiviewFavoriteTitle;

function clipIdsOk(ids){
  if (!Array.isArray(ids) || ids.length < CUSTOM_MV_MIN) return false;
  if (ids.length <= MV_VERIFIED_MAX_VIEWS) return true;
  /* 6시점 이상은 verified_large 대형 합방 즐겨찾기만 허용(v2.4.9) */
  return ids.length <= MV_VERIFIED_LARGE_MAX_VIEWS && ids.some(id => multiviewLargeGroupVideo(id));
}

function clipVideoIdsOf(rec){
  const byKey = videoIdsFromMultiviewKey(rec && rec.id);
  if (clipIdsOk(byKey)) return byKey;
  const byUrl = videoIdsFromHolodexMultiviewUrl(rec && rec.url);
  if (clipIdsOk(byUrl)) return byUrl;
  return [];
}

/** 보관함 목록에 담긴 멀티뷰 클립(커스텀 mvc_… · 자동 즐겨찾기 mv_… · holodex 멀티뷰 링크)이면
 *  목록 행에 그대로 쓰는 표시 정보(ids·when·title·members)를, 아니면 null 을 돌려준다. */
export function multiviewClipInfo(rec){
  if (!rec) return null;
  if (isCustomMultiview(rec)) {
    const cm = rec.customMv;
    const ids = cm.cells.map(c => c.id);
    const when = (whenText(cm.date) + (cm.time ? ' ' + String(cm.time).slice(0, 5) : '')).trim();
    return {kind: 'custom', ids, count: ids.length, when, title: (cm.cells[0] && cm.cells[0].title) || rec.title || '', members: customMembers(rec)};
  }
  const ids = clipVideoIdsOf(rec);
  if (ids.length < CUSTOM_MV_MIN) return null;
  /* 키에서 복원한 id 순서는 시작 시각과 무관(정렬된 id) — 실제 시작 시각 순으로 세운다 */
  const foundRaw = ids.map(id => lookupMultiviewItem(id));
  const ordered = foundRaw.map((it, i) => ({it, i, st: it ? actualStartOf(it) : null}))
    .sort((a, b) => ((a.st && a.st.sec) || 0) - ((b.st && b.st.sec) || 0) || a.i - b.i);
  const found = ordered.map(x => x.it);
  const shownIds = ordered.map((x, i) => (x.it ? x.it.id : ids[x.i] || ids[i])).filter(Boolean);
  const parsed = parseFavoriteTitle(rec.title);
  const members = [];
  const seen = new Set();
  found.forEach(it => {
    if (!it || !it.ch) return;
    const c = channelOf(it.ch);
    const name = memberShortName(c) || shortName(c) || String(it.ch);
    if (!name || seen.has(name)) return;
    seen.add(name);
    members.push({id: it.ch, name, color: c.color || '#8b93a3'});
  });
  let when = '', title = '';
  const first = found.find(Boolean);
  if (first) {
    when = (whenText(first.date) + (first.time ? ' ' + String(first.time).slice(0, 5) : '')).trim();
    const raw = itemTitle(first) || first.title || '';
    title = stripCardCreditTitle(stripScrapTitlePrefix(raw, first)) || raw;
  }
  if (!when && parsed.when) when = parsed.when;
  /* 별을 누를 때 적어 둔 제목의 시각(YY.MM.DD 형식)이 있으면 우선 — 마나 통방송(13:01)처럼 앞선 시점이 낀
     v2.4.8 04.04 묶음에서도 보관함 행이 세션 시각(18:04)을 그대로 보여준다. */
  if (parsed.when && /^\d{2}\.\d{2}\.\d{2}\s/.test(parsed.when)) when = parsed.when;
  if (!title && parsed.title) title = parsed.title;
  if (!members.length && parsed.names.length) parsed.names.forEach(n => members.push({id: '', name: n, color: '#8b93a3'}));
  return {kind: 'auto', ids: shownIds, count: ids.length, when, title: title || rec.title || '', members, resolved: foundRaw.every(Boolean)};
}

function openAutoSheetFromItems(items){
  const g = multiviewGroupFromItems(items);
  if (!g) return false;
  const model = autoSheetModel(autoDisplay(g));
  if (!model) return false;
  openMultiviewSheet(model);
  return true;
}

/** 클립 레코드가 멀티뷰(커스텀 mvc_… 또는 자동 즐겨찾기 mv_…)면 멀티뷰 시트를 연다.
 *  멀티뷰가 아닌 일반 링크면 false 를 돌려주고 호출 쪽이 기존처럼 URL 을 연다. */
export function openMultiviewSheetForClip(rec){
  if (!rec) return false;
  if (isCustomMultiview(rec)) {
    const model = customSheetModel(rec);
    if (!model) return false;
    openMultiviewSheet(model);
    return true;
  }
  const ids = clipVideoIdsOf(rec);
  if (!clipIdsOk(ids) || ids.length < 2) return false;
  const found = ids.map(lookupMultiviewItem);
  if (found.every(Boolean)) return openAutoSheetFromItems(found);
  /* 전체 색인 풀이 아직 안 올라왔으면 불러온 뒤 시트를 열고, 그래도 없으면 링크를 연다 */
  loadMultiviewCatalog().then(items => {
    if (!mvPool) mvPool = items || [];
    const again = ids.map(lookupMultiviewItem);
    if (again.every(Boolean)) openAutoSheetFromItems(again);
    else { const u = safeUrl(rec.url); if (u) window.open(u, '_blank', 'noopener'); }
  }).catch(() => { const u = safeUrl(rec.url); if (u) window.open(u, '_blank', 'noopener'); });
  return true;
}
