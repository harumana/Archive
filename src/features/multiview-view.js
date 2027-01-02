/**
 * 리스트 탭 > 멀티뷰 — 자동으로 묶이는 2~4시점 합방 목록과 `+ 멀티뷰 만들기`(커스텀).
 *
 * 자동 묶음은 services/multiview.js 의 판정(multiviewGroups)을 그대로 쓰고, 커스텀 묶음은
 * 사용자가 붙여넣은 유튜브 링크 2~4개를 워커 `/video?ids=` 로 조회해 만든 보관함 링크
 * 레코드(bg_clips · id `mvc_…`)다. 둘 다 왼쪽 세로 레일(S.curCh)로 멤버를 거른다.
 */

import { $, seriesBox, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import { CHEV_D_SVG, EXT_SVG, PLACEHOLDER, PLUS_SVG, STAR_SVG } from '../core/icons.js';
import { PROXY_BASE } from '../core/constants.js';
import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import { toast } from '../core/ui.js';
import { esc } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { requestRender } from '../core/bus.js';
import { closeFloating, openFloating } from '../core/floating.js';
import { sheetHeadHtml } from './channels.js';
import { closeSheet } from './sheet.js';
import { catalogChannelById, catalogIdForYt } from '../services/channels.js';
import { memberShortName, shortName } from '../services/channel-model.js';
import { clipById, saveClips } from '../services/clips.js';
import { thumbSrc } from '../services/library.js';
import { addToList, removeFromList } from '../services/playlists.js';
import { itemTitle } from '../services/summaries.js';
import { stripCardCreditTitle, stripScrapTitlePrefix } from '../services/scrap-title.js';
import { hitSearch, searchTermsCached } from '../services/search.js';
import {
  CUSTOM_MV_MAX, CUSTOM_MV_MIN, adjustCustomMultiview, customMultiviewFromVideos, customMultiviewInRail,
  customMultiviewRecord, customMultiviewUrl, extractYouTubeIds, holodexMultiviewUrl, isCustomMultiview,
  kstPartsOf, loadMultiviewCatalog, multiviewGroupInRail, multiviewGroups, multiviewMembers
} from '../services/multiview.js';

export const MV_SORT_DIR = 'bg_mv_sort_dir';
const DIR_LABEL = {desc: '최신순', asc: '오래된순'};

function mvSortDir(){ return store.getItem(MV_SORT_DIR) === 'asc' ? 'asc' : 'desc'; }

function channelOf(id){
  return (S.chMap && S.chMap[id]) || catalogChannelById(id) || {id, name: id, color: '#8b93a3'};
}

function whenText(date){
  const d = String(date || '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
  return d.slice(5, 10).replace('-', '.');
}

function thumbOfId(id){ return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`; }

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
  const key = 'mv_' + (g.cells || []).map(c => String(c && c.id || '')).sort().join('_');
  return {
    kind: 'auto', g, key, count: (g.cells || []).length,
    thumbs: (g.cells || []).map(c => thumbSrc(c)), members, when, sortKey, title,
    url: holodexMultiviewUrl(g)
  };
}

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
      S.clipItems.push({
        id: m.key, url: m.url, title: mvFavoriteTitle(m),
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
  const cells = m.thumbs.map(t =>
    `<span class="pl-cell"><img src="${esc(safeImgUrl(t))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>`).join('');
  const mems = m.members.map(x =>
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
      `<span class="pl-chev">${EXT_SVG}</span>` +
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
    : `<div class="empty-state">${poolReady ? '묶을 수 있는 2~4시점 합방이 없어요.' : '멀티뷰 묶음을 불러오는 중…'}</div>`;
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
      const u = safeUrl(m && m.url);
      if (u) window.open(u, '_blank', 'noopener');
    };
  });
  box.querySelectorAll('[data-mvc]').forEach(row => {
    row.onclick = () => {
      const rec = clipById(row.dataset.mvc);
      if (rec) openMultiviewSheet(rec);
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
      openMultiviewSheet(prev);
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
    openMultiviewSheet(rec);
  };
}

/* ── 커스텀 멀티뷰: 재생·오프셋 보정 시트 ─────────────────────────────── */

function offsetLabel(v){
  const n = Number(v) || 0;
  return (n > 0 ? '+' : (n < 0 ? '−' : '')) + Math.abs(n) + '초';
}

function cellStartText(c){
  if (c == null || c.start == null) return '';
  const kst = kstPartsOf(c.start);
  if (!kst.clock) return '';
  return `${kst.clock} 시작${c.exact ? '' : ' (예정)'}`;
}

function mvCellHtml(c, i){
  const startTxt = cellStartText(c);
  const who = c.memberId ? memberShortName(channelOf(c.memberId)) : (c.chName || '유튜브');
  return `<div class="mvs-cell">` +
    `<span class="mvs-thumb"><img src="${esc(safeImgUrl(thumbOfId(c.id)))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>` +
    `<div class="mvs-mid">` +
      `<b class="mvs-title">${esc(c.title || c.id)}</b>` +
      `<small class="mvs-meta">${esc([who, startTxt].filter(Boolean).join(' · '))}</small>` +
      `<div class="mvs-adj" role="group" aria-label="시작 오프셋 보정">` +
        `<button type="button" class="mvs-step" data-mvstep="-10" data-mvcell="${i}" aria-label="−10초">−10</button>` +
        `<button type="button" class="mvs-step" data-mvstep="-1" data-mvcell="${i}" aria-label="−1초">−1</button>` +
        `<span class="mvs-off tabular" id="mvsOff${i}">${esc(offsetLabel(c.offset))}</span>` +
        `<button type="button" class="mvs-step" data-mvstep="1" data-mvcell="${i}" aria-label="+1초">+1</button>` +
        `<button type="button" class="mvs-step" data-mvstep="10" data-mvcell="${i}" aria-label="+10초">+10</button>` +
      `</div>` +
    `</div>` +
  `</div>`;
}

function deleteCustomMultiview(rec){
  S.clipItems = (S.clipItems || []).filter(x => x.id !== rec.id);
  if (Array.isArray(S.clipGone) && !S.clipGone.includes(rec.id)) S.clipGone.push(rec.id);
  saveClips();
}

export function openMultiviewSheet(rec){
  if (!rec || !isCustomMultiview(rec)) return;
  const cm = rec.customMv;
  const members = customMembers(rec);
  const when = (whenText(cm.date) + (cm.time ? ' ' + String(cm.time).slice(0, 5) : '')).trim();
  const memHtml = members.map(x =>
    `<span class="mvs-mem"><i class="cdot" style="background:${esc(x.color)}"></i>${esc(x.name)}</span>`).join('');
  const star = Array.isArray(rec.playlists) && rec.playlists.includes('star');
  sheetBody.innerHTML =
    sheetHeadHtml('멀티뷰', '') +
    `<div class="mvs">` +
      `<div class="mvs-sub"><span class="mvs-kind">${cm.cells.length}시점</span>${when ? `<span class="tabular">${esc(when)}</span>` : ''}${memHtml}</div>` +
      `<div class="mvs-cells">${cm.cells.map(mvCellHtml).join('')}</div>` +
      `<p class="mvs-hint">영상마다 ±1초 · ±10초로 시작을 맞춘 뒤 열어 주세요. 바꾼 값은 저장돼요.</p>` +
      `<button type="button" class="pl-submit mvs-open" id="mvsOpen">Holodex에서 열기</button>` +
      `<div class="mvs-foot">` +
        `<button type="button" class="mvs-star${star ? ' on' : ''}" id="mvsStar" aria-pressed="${star ? 'true' : 'false'}">${STAR_SVG}<span>${star ? '즐겨찾기 해제' : '즐겨찾기'}</span></button>` +
        `<button type="button" class="mvs-del" id="mvsDel">삭제</button>` +
      `</div>` +
    `</div>`;
  sheetBack.classList.add('open');
  sheetEl.style.transform = '';
  sheetEl.scrollTop = 0;
  sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

  sheetBody.querySelectorAll('.mvs-step').forEach(btn => {
    btn.onclick = () => {
      const i = Number(btn.dataset.mvcell) || 0;
      const delta = Number(btn.dataset.mvstep) || 0;
      if (!adjustCustomMultiview(rec, i, delta)) return;
      saveClips();
      const off = $('mvsOff' + i);
      if (off) off.textContent = offsetLabel(rec.customMv.cells[i].offset);
    };
  });

  const openBtn = $('mvsOpen');
  if (openBtn) openBtn.onclick = () => {
    const u = safeUrl(customMultiviewUrl(rec));
    if (u) window.open(u, '_blank', 'noopener');
  };

  const starBtn = $('mvsStar');
  if (starBtn) starBtn.onclick = () => {
    const on = Array.isArray(rec.playlists) && rec.playlists.includes('star');
    if (on) removeFromList('star', 'c:' + rec.id);
    else {
      rec.url = customMultiviewUrl(rec, true);
      addToList('star', 'c:' + rec.id);
    }
    const now = !on;
    starBtn.classList.toggle('on', now);
    starBtn.setAttribute('aria-pressed', now ? 'true' : 'false');
    const label = starBtn.querySelector('span');
    if (label) label.textContent = now ? '즐겨찾기 해제' : '즐겨찾기';
    toast(now ? '즐겨찾기에 담았어요' : '즐겨찾기에서 뺐어요');
    renderMultiviewBrowse();
  };

  const del = $('mvsDel');
  if (del) {
    let armed = false;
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
