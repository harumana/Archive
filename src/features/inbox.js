/**
 * Inbox (“보관함”): 재생목록 홈(볼 예정·즐겨찾기 + 내 목록), 목록 안 화면,
 * 링크 담기 바텀시트, 링크 수정 시트.
 *
 * 목록 모델은 services/playlists.js — 기본 목록 2개는 예전 todo_/star_ 키와
 * 클립 레코드의 playlists 배열을 그대로 쓰고, 사용자 목록만 bg_playlists 에 쌓는다.
 */

import { $, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import {
  ARROW_L_SVG, BM_SVG, CHECK_CIRCLE_SVG, CHEV_R_SVG, CLIPBOARD_SVG, DOTS_SVG, EXT_SVG,
  CK_SVG, LINK_FAV_FALLBACK, LINK_SVG, LOCK_SVG, MV_SVG, PLACEHOLDER, PLUS_SVG, REPLAY_SVG, SORT_SVG, STAR_SVG, X_SVG
} from '../core/icons.js';
import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import { TAB_NAMES } from '../core/constants.js';
import { toast } from '../core/ui.js';
import { esc } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { chipName, sheetHeadHtml } from './channels.js';
import { openDetail } from './detail.js';
import { closeSheet } from './sheet.js';
import { allChannelIds, catalogChannelById, ensureAll } from '../services/channels.js';
import { chLabel, chObj, isSubChannel, memberShortName } from '../services/channel-model.js';
import { clipById, loadClips, saveClips, toggleClipWatched } from '../services/clips.js';
import { allItems, findItemById, isStar, isTodo, isWatched, thumbSrc, toggleStar, toggleTodo, toggleWatched } from '../services/library.js';
import { backupMemberCounts, loadMengenBackup, mengenBackupItems, mengenBackupReady } from '../services/mengen-backup.js';
import { holodexMultiviewUrl, loadMultiviewCatalog, multiviewGroups, multiviewMembers } from '../services/multiview.js';
import { stripCardCreditTitle, stripScrapTitlePrefix } from '../services/scrap-title.js';
import { itemTitle } from '../services/summaries.js';
import {
  addToList, createPlaylist, customList, customLists, deletePlaylist, inboxTotalCount, isClipList, isDefaultList,
  loadPlaylists, missingVideoCount, playlistCounts, playlistEntries, playlistExists, playlistName,
  removeFromList, renamePlaylist
} from '../services/playlists.js';
import { clipSrcLabel, fetchClipMeta, fetchTweetInfo, parseClipUrl, tweetFirstLine, tweetIdOf } from '../services/x-post.js';

const TYPES = [
  ['all', '전체'],
  ['video', '방송'],
  ['link', '링크']
];

/* ---------- small presentation helpers ---------- */

function clipDomain(c){
    try { return new URL(c && c.url).hostname.replace(/^www\./i, '').toLowerCase(); } catch (e) { return ''; }
  }

function clipFavUrl(c){
    const d = clipDomain(c);
    return d ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=64` : '';
  }

function clipDateText(c){
    const iso = String(c && (c.addedAt || c.updatedAt) || '');
    return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(5, 10).replace('-', '.') : '';
  }

function countText(c){
    return `방송 ${c.video} · 링크 ${c.link}`;
  }

function entryCellHtml(e){
    if (e.type === 'video') {
      const src = thumbSrc(e.item);
      return `<span class="pl-cell"><img src="${esc(safeImgUrl(src))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>`;
    }
    const c = e.clip;
    if (c && c.thumb) {
      return `<span class="pl-cell"><img src="${esc(safeImgUrl(c.thumb))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>`;
    }
    return `<span class="pl-cell is-lk">${LINK_SVG}</span>`;
  }

function collageCells(entries){
    const cells = entries.slice(0, 4).map(entryCellHtml);
    while (cells.length < 4) cells.push('<span class="pl-cell is-empty"></span>');
    return cells.join('');
  }

function pinnedCardHtml(id){
    const counts = playlistCounts(id);
    const entries = playlistEntries(id);
    const badge = id === 'star' ? STAR_SVG : BM_SVG;
    return `<button type="button" class="pl-card" data-plopen="${esc(id)}">` +
      `<span class="pl-collage"><span class="pl-cbadge">${badge}</span>${collageCells(entries)}</span>` +
      `<span class="pl-card-body">` +
        `<span class="pl-card-title">${esc(playlistName(id))}</span>` +
        `<span class="pl-card-sub tabular">${esc(countText(counts))}</span>` +
      `</span>` +
    `</button>`;
  }

function listRowHtml(l){
    const counts = playlistCounts(l.id);
    const entries = playlistEntries(l.id);
    const thumbCls = entries.length === 0 ? 'pl-row-thumb is-empty'
      : (entries.length === 1 ? 'pl-row-thumb is-one' : 'pl-row-thumb');
    return `<button type="button" class="pl-row" data-plopen="${esc(l.id)}">` +
      `<span class="${thumbCls}">${entries.length ? (entries.length === 1 ? entryCellHtml(entries[0]) : collageCells(entries)) : LINK_SVG}</span>` +
      `<span class="pl-mid">` +
        `<span class="pl-name">${esc(l.name)}</span>` +
        `<span class="pl-sub tabular">${esc(countText(counts))}</span>` +
      `</span>` +
      `<span class="pl-chev">${CHEV_R_SVG}</span>` +
    `</button>`;
  }

function videoMetaHtml(e){
    const it = e.item;
    const chc = S.chMap && S.chMap[it.ch];
    const col = (chc && chc.color) || '#8b93a3';
    const dateTxt = String(it.date || '').slice(5).replace('-', '.');
    const timeTxt = String(it.time || '').slice(0, 5);
    const when = (dateTxt + (timeTxt ? ' ' + timeTxt : '')).trim();
    return `<span class="pl-kind">방송</span>` +
      `<span class="pl-ich"><i class="cdot" style="background:${esc(col)}"></i>${esc(chLabel(it))}</span>` +
      (when ? `<span class="pl-idt tabular">${esc(when)}</span>` : '');
  }

function videoEntryHtml(e){
    const it = e.item;
    const done = isWatched(it.id);
    const dur = String(it.duration || '').trim();
    const title = itemTitle(it);
    return `<div class="pl-item is-video${done ? ' done' : ''}" data-plrow="1" data-plkey="${esc(e.key)}" data-vid="${esc(it.id)}">` +
      `<div class="pl-ithumb">` +
        `<img src="${esc(safeImgUrl(thumbSrc(it)))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}">` +
        (dur ? `<span class="dur tabular">${esc(dur)}</span>` : '') +
      `</div>` +
      `<div class="pl-imid">` +
        `<div class="pl-imeta">${videoMetaHtml(e)}</div>` +
        `<div class="pl-ititle">${esc(title)}</div>` +
      `</div>` +
      `<div class="pl-iacts">` +
        `<button type="button" class="pl-ck${done ? ' on' : ''}" data-plcheck="${esc(e.key)}" aria-label="완료" aria-pressed="${done ? 'true' : 'false'}" title="${done ? '완료 해제' : '완료'}">${CHECK_CIRCLE_SVG}</button>` +
        `<button type="button" class="pl-im" data-plmenu="${esc(e.key)}" aria-label="더보기" title="더보기">${DOTS_SVG}</button>` +
      `</div>` +
    `</div>`;
  }

function linkEntryHtml(e){
    const c = e.clip || {};
    const done = !!c.watched;
    const dom = clipDomain(c) || clipSrcLabel(c);
    const when = clipDateText(c);
    const fav = clipFavUrl(c);
    const title = c.title || c.url || '';
    return `<div class="pl-item is-link${done ? ' done' : ''}" data-plrow="1" data-plkey="${esc(e.key)}" data-clip="${esc(c.id)}">` +
      `<div class="pl-ithumb is-link">` +
        (fav ? `<img class="fav" src="${esc(fav)}" alt="" loading="lazy" decoding="async" data-fallback="${LINK_FAV_FALLBACK}">`
          : `<span class="pl-fav-fb">${LINK_SVG}</span>`) +
      `</div>` +
      `<div class="pl-imid">` +
        `<div class="pl-imeta">` +
          `<span class="pl-kind is-link">링크</span>` +
          `<span class="pl-ich">${esc(dom)}</span>` +
          (when ? `<span class="pl-idt tabular">${esc(when)}</span>` : '') +
        `</div>` +
        `<div class="pl-ititle">${esc(title)}</div>` +
      `</div>` +
      `<div class="pl-iacts">` +
        `<button type="button" class="pl-ck${done ? ' on' : ''}" data-plcheck="${esc(e.key)}" aria-label="완료" aria-pressed="${done ? 'true' : 'false'}" title="${done ? '완료 해제' : '완료'}">${CHECK_CIRCLE_SVG}</button>` +
        `<button type="button" class="pl-im" data-plmenu="${esc(e.key)}" aria-label="더보기" title="더보기">${DOTS_SVG}</button>` +
      `</div>` +
    `</div>`;
  }

function entryHtml(e){
    return e.type === 'video' ? videoEntryHtml(e) : linkEntryHtml(e);
  }

function emptyText(listId){
    if (listId === 'later') return '볼 예정으로 담아 둔 게 없어요';
    if (listId === 'star') return '별표한 게 없어요';
    return '아직 비어 있어요';
  }

/* ---------- 보관함 기본 폴더: 멘겐 백업 · 멀티뷰 모아보기 ---------- */

export const FOLDER_MENGEN = 'mengen-backup';
export const FOLDER_MULTIVIEW = 'multiview';

export function isBuiltinFolder(id){
    return id === FOLDER_MENGEN || id === FOLDER_MULTIVIEW;
  }

/* 기본 폴더에 직접 담은 링크(클립 레코드 playlists 에 폴더 id 포함) — 최신 담은 순. */
function folderAddedLinks(folderId){
    return playlistEntries(folderId).filter(e => e.type === 'link');
  }

function addedLinksCount(folderId){
    return (S.clipItems || []).filter(c => c && Array.isArray(c.playlists) && c.playlists.includes(folderId)).length;
  }

function channelOf(id){
    return S.chMap[id] || catalogChannelById(id) || {id, name: id, color: '#8b93a3'};
  }

/* 멤버 칩 순서 — 개인 라이버는 탭 이름표 순서(마나·하루·타이가·레오…),
   유닛 채널은 한글 이름순(리지지·팍투르즈). 모르는 채널은 뒤에 이름순. */
const UNIT_LIKE_IDS = new Set(['facs']); /* 쌍둥이 공용 채널은 유닛 이름(팍투르즈)으로 */
function orderedMemberIds(ids){
    const tabIdx = new Map(Object.keys(TAB_NAMES).map((k, i) => [k, i]));
    const row = id => {
      const c = channelOf(id);
      const isUnit = UNIT_LIKE_IDS.has(id) || isSubChannel(c);
      const tab = tabIdx.has(id) ? tabIdx.get(id) : 1e9;
      return {id, isUnit, tab, label: memberShortName(c)};
    };
    return ids.map(row).sort((a, b) => {
      if (a.isUnit !== b.isUnit) return a.isUnit ? 1 : -1;
      if (!a.isUnit && a.tab !== b.tab) return a.tab - b.tab;
      return a.label.localeCompare(b.label) || String(a.id).localeCompare(String(b.id));
    }).map(x => x.id);
  }

function whenText(date){
    const d = String(date || '');
    if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
    return d.slice(5, 10).replace('-', '.');
  }

/* data/mengen-backup.json 행 → 화면용. 앱에 이미 있는 방송 항목이면 그 값(시각·길이)을 우선한다. */
function backupDisplayItems(){
    return mengenBackupItems().map(row => {
      const it = S.items.get(row.id) || null;
      const ch = channelOf(row.ch);
      const rawTitle = row.title || (it && it.title) || row.id;
      const titleItem = it || {id: row.id, ch: row.ch, title: rawTitle, koTitle: row.title};
      const title = stripCardCreditTitle(stripScrapTitlePrefix(rawTitle, titleItem));
      return {
        id: row.id,
        chId: row.ch,
        chName: memberShortName(ch),
        color: ch.color || '#8b93a3',
        when: whenText((it && it.date) || row.date),
        duration: (it && it.duration) || row.duration || '',
        title: title || rawTitle,
        thumb: it ? thumbSrc(it) : `https://i.ytimg.com/vi/${encodeURIComponent(row.id)}/mqdefault.jpg`,
        url: row.url,
        date: (it && it.date) || row.date || '',
        time: (it && it.time) || row.time || '',
        updatedAt: row.updatedAt || ''
      };
    });
  }

let mvMemo = {key: '', groups: []};
let mvPool = null;      /* 전체 채널·게스트 색인 항목 — 한 번 불러오면 세션 동안 유지 */
let mvPoolLoading = false;

/* 멀티뷰 묶기 풀은 현재 프리셋이 아니라 아카이브의 전체 채널+게스트 색인에서 모은다.
   표시는 현재 프리셋(S.chMap) 멤버가 1명 이상 포함된 묶음만. */
function inboxMultiviewGroups(){
    if (!mvPool) {
      if (!mvPoolLoading) {
        mvPoolLoading = true;
        loadMultiviewCatalog().then(items => {
          mvPool = items || [];
          mvPoolLoading = false;
          mvMemo = {key: '', groups: []};
          if (S.tab === 'inbox' && (S.inboxList === FOLDER_MULTIVIEW || !S.inboxList)) renderInbox();
        }).catch(() => { mvPoolLoading = false; });
      }
      return [];
    }
    const chKey = Object.keys(S.chMap || {}).sort().join(',');
    const key = `${mvPool.length}|${chKey}|${(S.schedules || []).length}`;
    if (mvMemo.key === key) return mvMemo.groups;
    const mine = new Set(Object.keys(S.chMap || {}));
    const groups = multiviewGroups(mvPool).filter(g => multiviewMembers(g).some(id => mine.has(id)));
    mvMemo = {key, groups};
    return groups;
  }

function mvGroupDisplay(g){
    const members = multiviewMembers(g).map(id => {
      const c = channelOf(id);
      return {id, name: memberShortName(c), color: c.color || '#8b93a3'};
    });
    const first = (g.cells && g.cells[0]) || null;
    let title = '';
    if (first) {
      const raw = itemTitle(first) || first.title || '';
      title = stripCardCreditTitle(stripScrapTitlePrefix(raw, first)) || raw;
    }
    const when = first ? (whenText(first.date) + (first.time ? ' ' + String(first.time).slice(0, 5) : '')).trim() : '';
    const key = 'mv_' + (g.cells || []).map(c => String(c && c.id || '')).sort().join('_');
    return {
      g,
      key,
      count: (g.cells || []).length,
      url: holodexMultiviewUrl(g),
      cells: (g.cells || []).map(c => ({thumb: thumbSrc(c)})),
      members,
      when,
      title
    };
  }

function collageFromThumbs(list){
    const cells = list.slice(0, 4).map(x =>
      `<span class="pl-cell"><img src="${esc(safeImgUrl(x && x.thumb))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>`);
    while (cells.length < 4) cells.push('<span class="pl-cell is-empty"></span>');
    return cells.join('');
  }

function folderCardHtml(id, badge, title, sub, entries){
    return `<button type="button" class="pl-card" data-plopen="${esc(id)}">` +
      `<span class="pl-collage"><span class="pl-cbadge">${badge}</span>${collageFromThumbs(entries)}</span>` +
      `<span class="pl-card-body">` +
        `<span class="pl-card-title">${esc(title)}</span>` +
        `<span class="pl-card-sub tabular">${esc(sub)}</span>` +
      `</span>` +
    `</button>`;
  }

/* ── 보관함 폴더 정렬·멀티뷰 즐겨찾기 상태 ─────────────────────────────── */

const MG_SORT_KEY = 'bg_mg_sort_key';   /* date | updatedAt */
const MG_SORT_DIR = 'bg_mg_sort_dir';   /* desc | asc */
const MV_SORT_DIR = 'bg_mv_sort_dir';   /* desc | asc */

function mgSortKey(){
    return store.getItem(MG_SORT_KEY) === 'updatedAt' ? 'updatedAt' : 'date';
  }
function mgSortDir(){ return store.getItem(MG_SORT_DIR) === 'asc' ? 'asc' : 'desc'; }
function mvSortDir(){ return store.getItem(MV_SORT_DIR) === 'asc' ? 'asc' : 'desc'; }

const DIR_LABEL = {desc: '최신순', asc: '오래된순'};

/* 방향 토글 — 무테두리 슬림 pill + 단색 선 위아래 화살표 */
function sortDirHtml(dir, id){
    return `<button type="button" class="pl-sortpill" id="${id}" data-sortdir="${dir}" aria-label="정렬 방향 ${DIR_LABEL[dir]}" title="정렬 방향">` +
      `<span>${DIR_LABEL[dir]}</span>${SORT_SVG}</button>`;
  }

/* 멘겐 백업 기준 토글 — 방송일 ↔ 백업일 */
function mgSortSegHtml(){
    const key = mgSortKey();
    const b = (k, label) => `<button type="button" class="pl-segbtn${key === k ? ' on' : ''}" data-mgsort="${k}" aria-pressed="${key === k ? 'true' : 'false'}">${label}</button>`;
    return `<span class="pl-sortseg" role="group" aria-label="정렬 기준">${b('date', '방송일')}${b('updatedAt', '백업일')}</span>`;
  }

function sortedMengenList(list){
    const key = mgSortKey(), dir = mgSortDir();
    const arr = list.slice();
    arr.sort((a, b) => {
      let r;
      if (key === 'updatedAt') {
        r = String(a.updatedAt || '0000').localeCompare(String(b.updatedAt || '0000'));
        if (r === 0) r = (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || '');
      } else {
        r = (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || '');
      }
      if (r === 0) r = String(a.id).localeCompare(String(b.id));
      return dir === 'asc' ? r : -r;
    });
    return arr;
  }

function sortedMultiviewGroups(groups){
    const dir = mvSortDir();
    const arr = groups.slice();
    const key = g => {
      const c = (g && g.cells && g.cells[0]) || null;
      return c ? `${c.date || ''} ${c.time || ''}` : '';
    };
    arr.sort((a, b) => {
      const r = key(a).localeCompare(key(b)) || String(a.cells[0] && a.cells[0].id || '').localeCompare(String(b.cells[0] && b.cells[0].id || ''));
      return dir === 'asc' ? r : -r;
    });
    return arr;
  }

/* ── 멀티뷰 즐겨찾기 — 보관함 링크(클립) 레코드 + 즐겨찾기 목록 그대로 사용 ── */
function mvFavoriteOn(m){
    const c = clipById(m.key);
    return !!(c && Array.isArray(c.playlists) && c.playlists.includes('star'));
  }

function mvFavoriteTitle(m){
    const names = m.members.map(x => x.name).filter(Boolean).join(' · ');
    const t = `멀티뷰 ${m.when} · ${names}${m.title ? ' — ' + m.title : ''}`;
    return t.length > 180 ? t.slice(0, 179) + '…' : t;
  }

function toggleMvFavorite(m){
    if (!m || !m.url) return;
    const key = 'c:' + m.key;
    if (mvFavoriteOn(m)) {
      removeFromList('star', key);
      toast('즐겨찾기에서 뺐어요');
      renderInbox();
      return;
    }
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
    renderInbox();
  }

function replayPillHtml(b){
    return `<button type="button" class="pl-replay" data-mgreplay="${esc(b.id)}" aria-label="백업 재생" title="백업 재생">${REPLAY_SVG}재생</button>`;
  }

function backupRowHtml(b){
    const done = isWatched(b.id);
    const star = isStar(b.id);
    const todo = isTodo(b.id);
    return `<div class="pl-item is-video${done ? ' done' : ''}" data-mgrow="1" data-vid="${esc(b.id)}">` +
      `<div class="pl-ithumb">` +
        `<img src="${esc(safeImgUrl(b.thumb))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}">` +
        (b.duration ? `<span class="dur tabular">${esc(b.duration)}</span>` : '') +
      `</div>` +
      `<div class="pl-imid">` +
        `<div class="pl-imeta">` +
          `<span class="pl-kind">멘겐</span>` +
          `<span class="pl-ich"><i class="cdot" style="background:${esc(b.color)}"></i>${esc(b.chName)}</span>` +
          (b.when ? `<span class="pl-idt tabular">${esc(b.when)}</span>` : '') +
          replayPillHtml(b) +
        `</div>` +
        `<div class="pl-ititle">${esc(b.title)}</div>` +
      `</div>` +
      `<div class="pl-iacts is-mini">` +
        `<button type="button" class="mini-act star${star ? ' on' : ''}" data-mgstar="${esc(b.id)}" aria-label="즐겨찾기 별" aria-pressed="${star ? 'true' : 'false'}" title="즐겨찾기">${STAR_SVG}</button>` +
        `<button type="button" class="mini-act bm${todo ? ' on' : ''}" data-mgtodo="${esc(b.id)}" aria-label="보관함 담기" aria-pressed="${todo ? 'true' : 'false'}" title="보관함 담기">${BM_SVG}</button>` +
        `<button type="button" class="mini-act chk${done ? ' on' : ''}" data-mgcheck="${esc(b.id)}" aria-label="시청 완료" aria-pressed="${done ? 'true' : 'false'}" title="시청 완료">${CK_SVG}</button>` +
      `</div>` +
    `</div>`;
  }

function mvRowHtml(m, idx){
    const cells = m.cells.map(c =>
      `<span class="pl-cell"><img src="${esc(safeImgUrl(c.thumb))}" alt="" loading="lazy" decoding="async" data-fallback="${PLACEHOLDER}"></span>`).join('');
    const mems = m.members.map(x =>
      `<span class="pl-ich"><i class="cdot" style="background:${esc(x.color)}"></i>${esc(x.name)}</span>`).join('');
    const star = mvFavoriteOn(m);
    return `<div class="pl-item is-mv" data-mvrow="${idx}">` +
      `<div class="pl-ithumb is-mv">${cells}</div>` +
      `<div class="pl-imid">` +
        `<div class="pl-imeta">` +
          `<span class="pl-kind">멀티뷰</span>` +
          (m.count ? `<span class="pl-idt tabular">${m.count}시점</span>` : '') +
          (m.when ? `<span class="pl-idt tabular">${esc(m.when)}</span>` : '') +
          mems +
        `</div>` +
        `<div class="pl-ititle">${esc(m.title)}</div>` +
      `</div>` +
      `<div class="pl-iacts is-mvacts">` +
        `<button type="button" class="pl-mvstar${star ? ' on' : ''}" data-mvstar="${idx}" aria-label="즐겨찾기" aria-pressed="${star ? 'true' : 'false'}" title="${star ? '즐겨찾기 해제' : '즐겨찾기'}">${STAR_SVG}</button>` +
        `<span class="pl-chev">${EXT_SVG}</span>` +
      `</div>` +
    `</div>`;
  }

function bindBackupRows(page){
    page.querySelectorAll('[data-mgrow]').forEach(row => {
      row.onclick = () => {
        const id = row.dataset.vid;
        const b = backupDisplayItems().find(x => x.id === id);
        const it = findItemById(id) || (b ? {
          id: b.id, ch: b.chId, title: b.title, koTitle: b.title,
          date: b.date, time: b.time, duration: b.duration
        } : null);
        if (it) openDetail(it);
      };
    });
    page.querySelectorAll('[data-mgreplay]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const b = backupDisplayItems().find(x => x.id === btn.dataset.mgreplay);
        const u = safeUrl(b && b.url);
        if (u) window.open(u, '_blank', 'noopener');
      };
    });
    page.querySelectorAll('[data-mgstar]').forEach(btn => {
      btn.onclick = ev => { ev.stopPropagation(); toggleStar(btn.dataset.mgstar); renderInbox(); };
    });
    page.querySelectorAll('[data-mgtodo]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        toggleTodo(btn.dataset.mgtodo);
        toast(isTodo(btn.dataset.mgtodo) ? '보관함에 담았어요' : '보관함에서 뺐어요');
        renderInbox();
      };
    });
    page.querySelectorAll('[data-mgcheck]').forEach(btn => {
      btn.onclick = ev => { ev.stopPropagation(); toggleWatched(btn.dataset.mgcheck); renderInbox(); };
    });
  }

function folderHeadHtml(title, total, controlsHtml){
    return `<div class="pl-dhead">` +
      `<button type="button" class="pl-back" id="plBack" aria-label="보관함">${ARROW_L_SVG}</button>` +
      `<div class="pl-dtitle"><h2>${esc(title)}</h2><span class="tabular">${total}</span></div>` +
      (controlsHtml || '') +
    `</div>`;
  }

function bindSortControls(page, onMengen){
    page.querySelectorAll('[data-mgsort]').forEach(b => {
      b.onclick = () => { store.setItem(MG_SORT_KEY, b.dataset.mgsort === 'updatedAt' ? 'updatedAt' : 'date'); renderInbox(); };
    });
    const d = $('plSortDir');
    if (d) d.onclick = () => {
      const cur = onMengen ? mgSortDir() : mvSortDir();
      const next = cur === 'asc' ? 'desc' : 'asc';
      store.setItem(onMengen ? MG_SORT_DIR : MV_SORT_DIR, next);
      renderInbox();
    };
  }

function memberChipHtml(id, label, count, color, on){
    return `<button type="button" class="pl-fchip${on ? ' on' : ''}" data-plmember="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}">` +
      (color ? `<i class="cdot" style="background:${esc(color)}"></i>` : '') +
      `${esc(label)}<em class="tabular">${count}</em></button>`;
  }

function bindFolderChrome(page){
    const back = $('plBack');
    if (back) back.onclick = () => { S.inboxList = ''; S.inboxType = 'all'; S.inboxMember = ''; renderInbox(); window.scrollTo({top: 0}); };
    page.querySelectorAll('[data-plmember]').forEach(b => {
      b.onclick = () => { S.inboxMember = b.dataset.plmember || ''; renderInbox(); };
    });
  }

function renderMengenFolder(page){
    const all = backupDisplayItems();
    const added = folderAddedLinks(FOLDER_MENGEN);
    const counts = backupMemberCounts(mengenBackupItems());
    const memberIds = orderedMemberIds(counts.map(x => x.id));
    const countOf = new Map(counts.map(x => [x.id, x.count]));
    let active = S.inboxMember;
    if (active && !countOf.has(active)) { active = ''; S.inboxMember = ''; }
    const shown = sortedMengenList(active ? all.filter(b => b.chId === active) : all);
    const addedShown = active ? [] : added;
    const total = all.length + added.length;
    const chips = memberChipHtml('', '전체', total, '', !active) +
      memberIds.map(id => {
        const c = channelOf(id);
        return memberChipHtml(id, memberShortName(c), countOf.get(id) || 0, c.color, active === id);
      }).join('');
    const controls = mgSortSegHtml() + sortDirHtml(mgSortDir(), 'plSortDir');
    const rowsHtml = addedShown.map(entryHtml).join('') + shown.map(backupRowHtml).join('');
    page.innerHTML =
      folderHeadHtml('멘겐 백업', total, controls) +
      `<div class="pl-filter" role="group" aria-label="멤버">${chips}</div>` +
      (rowsHtml ? `<div class="pl-list">${rowsHtml}</div>`
        : `<div class="page-empty">${esc(active ? memberShortName(channelOf(active)) + ' 멘겐 백업이 없어요' : '백업해 둔 멘겐 방송이 없어요')}</div>`);
    bindFolderChrome(page);
    bindSortControls(page, true);
    bindEntryRows(page);
    bindBackupRows(page);
  }

function renderMultiviewFolder(page){
    const groups = inboxMultiviewGroups();
    const added = folderAddedLinks(FOLDER_MULTIVIEW);
    const counts = new Map();
    groups.forEach(g => multiviewMembers(g).forEach(ch => counts.set(ch, (counts.get(ch) || 0) + 1)));
    const memberIds = orderedMemberIds(Array.from(counts.keys()));
    let active = S.inboxMember;
    if (active && !counts.has(active)) { active = ''; S.inboxMember = ''; }
    const shown = sortedMultiviewGroups(groups.filter(g => !active || multiviewMembers(g).includes(active)))
      .map(mvGroupDisplay);
    const addedShown = active ? [] : added;
    const total = groups.length + added.length;
    const chips = memberChipHtml('', '전체', total, '', !active) +
      memberIds.map(id => {
        const c = channelOf(id);
        return memberChipHtml(id, memberShortName(c), counts.get(id) || 0, c.color, active === id);
      }).join('');
    const controls = sortDirHtml(mvSortDir(), 'plSortDir');
    const rowsHtml = addedShown.map(entryHtml).join('') + shown.map(mvRowHtml).join('');
    page.innerHTML =
      folderHeadHtml('멀티뷰 모아보기', total, controls) +
      `<div class="pl-filter" role="group" aria-label="멤버">${chips}</div>` +
      (rowsHtml ? `<div class="pl-list">${rowsHtml}</div>`
        : `<div class="page-empty">${esc(active ? memberShortName(channelOf(active)) + ' 멀티뷰 묶음이 없어요' : (mvPool ? '2~4시점으로 묶이는 합방이 없어요' : '멀티뷰 묶음을 불러오는 중…'))}</div>`);
    bindFolderChrome(page);
    bindSortControls(page, false);
    bindEntryRows(page);
    page.querySelectorAll('[data-mvrow]').forEach(row => {
      row.onclick = () => {
        const m = shown[Number(row.dataset.mvrow)];
        const u = safeUrl(m && m.url);
        if (u) window.open(u, '_blank', 'noopener');
      };
    });
    page.querySelectorAll('[data-mvstar]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        toggleMvFavorite(shown[Number(btn.dataset.mvstar)]);
      };
    });
  }

/* ---------- inbox page ---------- */

export function renderInbox(){
    const page = $('inboxPage');
    if (!page) return;
    loadClips();
    loadPlaylists();

    if (S.inboxList && !isBuiltinFolder(S.inboxList) && !playlistExists(S.inboxList)) S.inboxList = '';

    const unloadedCh = allChannelIds().some(id => !S.loadedCh.has(id));
    if ((missingVideoCount() > 0 || unloadedCh) && !S.inboxLoading && !S.inboxTried && allChannelIds().length) {
      S.inboxLoading = true;
      S.inboxTried = true;
      ensureAll()
        .then(() => { S.inboxLoading = false; if (S.tab === 'inbox') renderInbox(); })
        .catch(() => { S.inboxLoading = false; });
    }

    if (S.inboxList === FOLDER_MENGEN) renderMengenFolder(page);
    else if (S.inboxList === FOLDER_MULTIVIEW) renderMultiviewFolder(page);
    else if (S.inboxList) renderInboxList(page, S.inboxList);
    else renderInboxHome(page);
  }

function renderInboxHome(page){
    const lists = customLists();
    const backup = backupDisplayItems();
    const addedMengen = addedLinksCount(FOLDER_MENGEN);
    const addedMv = addedLinksCount(FOLDER_MULTIVIEW);
    if (!mengenBackupReady()) {
      loadMengenBackup().then(() => { if (S.tab === 'inbox' && !S.inboxList) renderInbox(); });
    }
    const mvGroups = inboxMultiviewGroups();
    const mvThumbs = [];
    for (const g of mvGroups) {
      for (const c of (g.cells || [])) {
        mvThumbs.push({thumb: thumbSrc(c)});
        if (mvThumbs.length >= 4) break;
      }
      if (mvThumbs.length >= 4) break;
    }
    page.innerHTML =
      `<div class="page-head"><h2>보관함</h2><span class="ph-sub tabular">${inboxTotalCount()}개</span></div>` +
      `<div class="pl-pinned">${pinnedCardHtml('later')}${pinnedCardHtml('star')}` +
        folderCardHtml(FOLDER_MENGEN, LOCK_SVG, '멘겐 백업', `방송 ${backup.length}` + (addedMengen ? ` · 링크 ${addedMengen}` : ''), backup) +
        folderCardHtml(FOLDER_MULTIVIEW, MV_SVG, '멀티뷰 모아보기', `2~4시점 싱크 ${mvGroups.length}건` + (addedMv ? ` · 링크 ${addedMv}` : ''), mvThumbs) +
      `</div>` +
      `<div class="pl-sec-head"><b>내 목록</b><span class="tabular">${lists.length}</span></div>` +
      (lists.length ? `<div class="pl-mylist">${lists.map(listRowHtml).join('')}</div>` : '') +
      `<button type="button" class="pl-newrow" id="plNewBtn">${PLUS_SVG}<span>새 목록 만들기</span></button>` +
      (S.inboxLoading ? `<p class="cf-hint pl-loading">방송 정보를 불러오는 중…</p>` : '');

    page.querySelectorAll('[data-plopen]').forEach(b => {
      b.onclick = () => {
        S.inboxList = b.dataset.plopen;
        S.inboxType = 'all';
        S.inboxMember = '';
        renderInbox();
        window.scrollTo({top: 0});
      };
    });
    const nb = $('plNewBtn');
    if (nb) nb.onclick = () => openPlaylistSheet(null);
  }

function renderInboxList(page, listId){
    const all = playlistEntries(listId);
    const counts = {all: all.length, video: 0, link: 0};
    all.forEach(e => { counts[e.type]++; });
    const both = counts.video > 0 && counts.link > 0;
    const type = both && ['video', 'link'].includes(S.inboxType) ? S.inboxType : 'all';
    if (S.inboxType !== type) S.inboxType = type;
    const shown = type === 'all' ? all : all.filter(e => e.type === type);

    const filterHtml = both
      ? `<div class="pl-filter" role="group" aria-label="종류">` + TYPES.map(([k, label]) =>
          `<button type="button" class="pl-fchip${type === k ? ' on' : ''}" data-pltype="${k}" aria-pressed="${type === k ? 'true' : 'false'}">` +
          `${label}<em class="tabular">${counts[k]}</em></button>`).join('') + `</div>`
      : '';

    page.innerHTML =
      `<div class="pl-dhead">` +
        `<button type="button" class="pl-back" id="plBack" aria-label="보관함">${ARROW_L_SVG}</button>` +
        `<div class="pl-dtitle"><h2>${esc(playlistName(listId))}</h2><span class="tabular">${counts.all}</span></div>` +
        (isDefaultList(listId) ? ''
          : `<button type="button" class="pl-dmore" id="plMenuBtn" aria-label="목록 관리" title="목록 관리">${DOTS_SVG}</button>`) +
      `</div>` +
      filterHtml +
      (shown.length ? `<div class="pl-list">${shown.map(entryHtml).join('')}</div>`
        : `<div class="page-empty">${esc(emptyText(listId))}</div>`) +
      (S.inboxLoading ? `<p class="cf-hint pl-loading">방송 정보를 불러오는 중…</p>` : '');

    const back = $('plBack');
    if (back) back.onclick = () => { S.inboxList = ''; S.inboxType = 'all'; S.inboxMember = ''; renderInbox(); window.scrollTo({top: 0}); };
    const menuBtn = $('plMenuBtn');
    if (menuBtn) menuBtn.onclick = () => openPlaylistSheet(listId);

    page.querySelectorAll('[data-pltype]').forEach(b => {
      b.onclick = () => { S.inboxType = b.dataset.pltype; renderInbox(); };
    });

    bindEntryRows(page);
  }

/* 목록 행(방송·링크) 탭/완료/더보기 바인딩 — 기본 목록과 폴더의 직접 담은 링크가 같이 쓴다. */
function bindEntryRows(page){
    page.querySelectorAll('.pl-item[data-plrow]').forEach(row => {
      row.onclick = () => {
        const key = row.dataset.plkey || '';
        if (key.indexOf('v:') === 0) {
          const it = findItemById(row.dataset.vid || key.slice(2));
          if (it) openDetail(it);
          return;
        }
        const c = clipById(row.dataset.clip || key.slice(2));
        const u = safeUrl(c && c.url);
        if (u) window.open(u, '_blank', 'noopener');
      };
    });
    page.querySelectorAll('[data-plcheck]').forEach(b => {
      b.onclick = ev => { ev.stopPropagation(); toggleEntryDone(b.dataset.plcheck); };
    });
    page.querySelectorAll('[data-plmenu]').forEach(b => {
      b.onclick = ev => { ev.stopPropagation(); openEntryMenu(b.dataset.plmenu); };
    });
  }

function toggleEntryDone(key){
    if (!key) return;
    if (key.indexOf('v:') === 0) {
      toggleWatched(key.slice(2));
    } else if (key.indexOf('c:') === 0) {
      toggleClipWatched(key.slice(2));
    }
    renderInbox();
  }

/* ---------- entry actions (⋯) ---------- */

function openEntryMenu(key){
    if (!key) return;
    const listId = S.inboxList;
    const isVideo = key.indexOf('v:') === 0;
    const listNm = playlistName(listId);
    sheetBody.innerHTML =
      sheetHeadHtml(isVideo ? '방송' : '링크', '') +
      `<div class="pl-sheet-acts">` +
        (!isVideo ? `<button type="button" class="pl-sheet-act" id="plActEdit">${LINK_SVG}<span>링크 수정</span></button>` : '') +
        (!isVideo ? `<button type="button" class="pl-sheet-act" id="plActOpen">${EXT_SVG}<span>링크 열기</span></button>` : '') +
        `<button type="button" class="pl-sheet-act is-del" id="plActRemove">${X_SVG}<span>${esc(listNm)}에서 빼기</span></button>` +
      `</div>`;
    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const edit = $('plActEdit');
    if (edit) edit.onclick = () => openClipSheet(clipById(key.slice(2)));
    const open = $('plActOpen');
    if (open) open.onclick = () => {
      const c = clipById(key.slice(2));
      const u = safeUrl(c && c.url);
      if (u) window.open(u, '_blank', 'noopener');
    };
    const rm = $('plActRemove');
    if (rm) rm.onclick = () => {
      removeFromList(listId, key);
      closeSheet();
      toast(`${listNm}에서 뺐어요`);
    };
  }

/* ---------- playlist create / manage sheet ---------- */

export function openPlaylistSheet(listId){
    const editing = listId ? customList(listId) : null;
    sheetBody.innerHTML =
      sheetHeadHtml(editing ? '목록 관리' : '새 목록', '') +
      `<div class="pl-nameform">` +
        `<div class="pl-fieldlabel"><span>목록 이름</span><em>최대 40자</em></div>` +
        `<div class="pl-inputwrap">` +
          `<span class="pl-cic">${BM_SVG}</span>` +
          `<input id="plNameIn" type="text" maxlength="40" autocomplete="off" enterkeyhint="done" value="${esc(editing ? editing.name : '')}" placeholder="예: 자기 전 라디오">` +
        `</div>` +
        `<button type="button" class="pl-submit" id="plNameSave">${editing ? '이름 바꾸기' : '만들기'}</button>` +
        (editing ? `<button type="button" class="ed-reset" id="plNameDel">목록 삭제</button>` : '') +
      `</div>`;
    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const inp = $('plNameIn'), save = $('plNameSave');
    const submit = () => {
      const name = (inp && inp.value.trim()) || '';
      if (!name) { if (inp) inp.focus(); return; }
      if (editing) {
        renamePlaylist(editing.id, name);
        closeSheet();
        toast('이름을 바꿨어요');
      } else {
        const l = createPlaylist(name);
        closeSheet();
        if (l) toast('목록을 만들었어요');
      }
    };
    if (save) save.onclick = submit;
    if (inp) inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });

    if (editing) {
      const del = $('plNameDel');
      let armed = false;
      if (del) del.onclick = () => {
        if (!armed) {
          armed = true;
          del.textContent = '한 번 더 누르면 지워져요';
          del.style.color = 'var(--sun)';
          setTimeout(() => { if (del.isConnected) { armed = false; del.textContent = '목록 삭제'; del.style.color = ''; } }, 3200);
          return;
        }
        if (S.inboxList === editing.id) S.inboxList = '';
        deletePlaylist(editing.id);
        closeSheet();
        toast('목록을 지웠어요');
      };
    }
  }

/* ---------- 링크 담기 bottom sheet ---------- */

function blankClipRecord(raw, m){
    return {
      id: 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      url: m.url,
      kind: m.kind,
      videoId: m.videoId || '',
      thumb: m.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg` : '',
      title: raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '').slice(0, 90),
      channel: '',
      oshi: [],
      note: '',
      watched: false,
      starred: false,
      playlists: [],
      addedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

function applyTweetInfo(rec, tw){
    if (!tw || !tw.id) return;
    rec.tweet = {
      id: String(tw.id),
      author: tw.author || '',
      handle: tw.handle || '',
      text: tw.text || '',
      photos: (tw.photos || []).slice(0, 4),
      photoFull: (tw.photoFull || []).slice(0, 4),
      videoThumb: tw.videoThumb || '',
      quote: tw.quote || null,
      date: tw.date || ''
    };
    if (tweetFirstLine(tw.text, 90) || tw.author) rec.title = tweetFirstLine(tw.text, 90) || tw.author;
    if (tw.author) rec.channel = tw.author;
    if (tw.photos && tw.photos.length) rec.thumb = tw.photos[0];
    else if (tw.videoThumb) rec.thumb = tw.videoThumb;
  }

export function openAddLinkSheet(opts){
    const o = opts || {};
    loadClips();
    loadPlaylists();
    const sel = new Set();
    const def = o.listId && playlistExists(o.listId) ? o.listId : 'later';
    sel.add(def);
    let detected = null;
    let seq = 0;

    const chipsHtml = () => {
      const ids = ['later', 'star', FOLDER_MENGEN, FOLDER_MULTIVIEW].concat(customLists().map(l => l.id));
      return ids.map(id =>
          `<button type="button" class="pl-dchip${sel.has(id) ? ' on' : ''}" data-plchip="${esc(id)}" aria-pressed="${sel.has(id) ? 'true' : 'false'}">${esc(playlistName(id))}</button>`
        ).join('') +
        `<button type="button" class="pl-dchip is-new" id="plChipNew">${PLUS_SVG}새 목록</button>`;
    };

    sheetBody.innerHTML =
      sheetHeadHtml('링크 담기', '') +
      `<div class="pl-add">` +
        `<button type="button" class="pl-clipchip" id="plPasteBtn">` +
          `<span class="pl-cc-ic">${CLIPBOARD_SVG}</span>` +
          `<span class="pl-cct"><b>붙여넣은 링크 자동 감지</b><span class="pl-curl" id="plClipTxt">복사해 둔 주소를 읽어요</span></span>` +
          `<span class="pl-paste">붙여넣기</span>` +
        `</button>` +
        `<div class="pl-fieldlabel"><span>링크 주소</span><em>유튜브 · X · 그 외</em></div>` +
        `<div class="pl-inputwrap">` +
          `<span class="pl-cic">${LINK_SVG}</span>` +
          `<input id="plUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…" enterkeyhint="done">` +
          `<button type="button" class="pl-clr" id="plUrlClr" aria-label="지우기" title="지우기">${X_SVG}</button>` +
        `</div>` +
        `<div class="pl-detect" id="plDetect" hidden></div>` +
        `<div class="pl-fieldlabel"><span>담을 목록</span><em>여러 개 선택</em></div>` +
        `<div class="pl-chips" id="plChips">${chipsHtml()}</div>` +
        `<div class="pl-newbox" id="plNewBox" hidden>` +
          `<input id="plNewName" type="text" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="새 목록 이름">` +
          `<button type="button" id="plNewCreate">만들기</button>` +
        `</div>` +
        `<button type="button" class="pl-submit" id="plSubmit" disabled>담기</button>` +
      `</div>`;

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const urlIn = $('plUrl');
    const detectEl = $('plDetect');
    const submitBtn = $('plSubmit');
    const chipsEl = $('plChips');
    const newBox = $('plNewBox');

    const syncSubmit = () => {
      if (submitBtn) submitBtn.disabled = !detected;
    };

    const renderDetect = () => {
      if (!detectEl) return;
      if (!detected) { detectEl.hidden = true; detectEl.innerHTML = ''; syncSubmit(); return; }
      detectEl.hidden = false;
      if (detected.type === 'video') {
        const it = detected.item;
        const dur = String(it.duration || '').trim();
        const dateTxt = String(it.date || '').slice(5).replace('-', '.');
        const timeTxt = String(it.time || '').slice(0, 5);
        detectEl.innerHTML =
          `<div class="pl-pvlabel"><i></i>방송으로 판별했어요</div>` +
          `<div class="pl-pv">` +
            `<span class="pl-pv-thumb"><img src="${esc(safeImgUrl(thumbSrc(it)))}" alt="" decoding="async" data-fallback="${PLACEHOLDER}">` +
              (dur ? `<span class="dur tabular">${esc(dur)}</span>` : '') + `</span>` +
            `<span class="pl-pv-t">` +
              `<span class="pl-pv-badges"><span class="pl-pv-b">방송</span><span class="pl-pv-ch">${esc(chLabel(it))}</span>` +
                `<span class="pl-pv-dt tabular">${esc((dateTxt + (timeTxt ? ' ' + timeTxt : '')).trim())}</span></span>` +
              `<b>${esc(itemTitle(it))}</b>` +
            `</span>` +
          `</div>`;
        syncSubmit();
        return;
      }
      const c = detected.rec;
      const dom = clipDomain(c) || clipSrcLabel(c);
      const fav = clipFavUrl(c);
      const label = detected.loading ? '링크를 확인하는 중…' : (detected.title ? '링크로 담아요' : '링크로 담아요 — 제목은 주소로 들어가요');
      detectEl.innerHTML =
        `<div class="pl-pvlabel${detected.loading ? ' is-wait' : ''}"><i></i>${esc(label)}</div>` +
        `<div class="pl-pv">` +
          `<span class="pl-pv-thumb${c.thumb ? '' : ' is-link'}">` +
            (c.thumb ? `<img src="${esc(safeImgUrl(c.thumb))}" alt="" decoding="async" data-fallback="${PLACEHOLDER}">`
              : (fav ? `<img class="fav" src="${esc(fav)}" alt="" decoding="async" data-fallback="${LINK_FAV_FALLBACK}">` : LINK_SVG)) +
          `</span>` +
          `<span class="pl-pv-t">` +
            `<span class="pl-pv-badges"><span class="pl-pv-b pl-lk">링크</span><span class="pl-pv-ch">${esc(dom)}</span></span>` +
            `<b>${esc(c.title || c.url)}</b>` +
          `</span>` +
        `</div>`;
      syncSubmit();
    };

    const runDetect = async raw => {
      const m = parseClipUrl(raw);
      const token = ++seq;
      if (!m) { detected = null; renderDetect(); return; }
      if (m.kind === 'youtube' && m.videoId) {
        const it = findItemById(m.videoId);
        if (it) { detected = {type: 'video', item: it}; renderDetect(); return; }
      }
      const rec = blankClipRecord(raw, m);
      detected = {type: 'link', meta: m, rec, loading: true, title: ''};
      renderDetect();
      const tid = tweetIdOf(raw);
      let info = null;
      try { info = tid ? await fetchTweetInfo(raw) : await fetchClipMeta(m.url); } catch (e) { info = null; }
      if (token !== seq) return;
      if (tid && info && info.id) {
        applyTweetInfo(rec, info);
        detected.title = rec.title;
      } else if (info) {
        if (info.title) rec.title = String(info.title).trim().slice(0, 120);
        if (info.author) rec.channel = String(info.author);
        if (info.thumb) rec.thumb = String(info.thumb);
        if (info.tweet && info.tweet.id) applyTweetInfo(rec, info.tweet);
        detected.title = rec.title;
      }
      detected.loading = false;
      renderDetect();
    };

    let timer = 0;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const raw = (urlIn && urlIn.value.trim()) || '';
        if (!raw) { seq++; detected = null; renderDetect(); return; }
        runDetect(raw);
      }, 420);
    };
    if (urlIn) {
      urlIn.addEventListener('input', soon);
      urlIn.addEventListener('paste', () => setTimeout(soon, 30));
      urlIn.addEventListener('change', () => { const raw = urlIn.value.trim(); if (raw) runDetect(raw); });
      urlIn.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); const raw = urlIn.value.trim(); if (raw) runDetect(raw); }
      });
    }
    const clr = $('plUrlClr');
    if (clr) clr.onclick = () => { if (urlIn) { urlIn.value = ''; urlIn.focus(); } seq++; detected = null; renderDetect(); };

    const pasteBtn = $('plPasteBtn');
    if (pasteBtn) pasteBtn.onclick = async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.readText) {
          const t = (await navigator.clipboard.readText()) || '';
          if (t.trim()) {
            if (urlIn) urlIn.value = t.trim();
            runDetect(t.trim());
            return;
          }
        }
      } catch (e) {}
      if (urlIn) urlIn.focus();
      const txt = $('plClipTxt');
      if (txt) txt.textContent = '입력칸을 눌러 붙여넣어 주세요';
    };

    const bindChips = () => {
      if (chipsEl) {
        chipsEl.innerHTML = chipsHtml();
        chipsEl.querySelectorAll('[data-plchip]').forEach(b => {
          b.onclick = () => {
            const id = b.dataset.plchip;
            if (sel.has(id)) sel.delete(id); else sel.add(id);
            b.classList.toggle('on', sel.has(id));
            b.setAttribute('aria-pressed', sel.has(id) ? 'true' : 'false');
          };
        });
        const nb = $('plChipNew');
        if (nb) nb.onclick = () => {
          if (!newBox) return;
          newBox.hidden = false;
          const ni = $('plNewName');
          if (ni) { ni.value = ''; ni.focus(); }
        };
      }
    };
    bindChips();

    const createNow = () => {
      const ni = $('plNewName');
      const name = (ni && ni.value.trim()) || '';
      if (!name) { if (ni) ni.focus(); return; }
      const l = createPlaylist(name);
      if (!l) return;
      sel.add(l.id);
      if (newBox) newBox.hidden = true;
      bindChips();
    };
    const newCreate = $('plNewCreate');
    if (newCreate) newCreate.onclick = createNow;
    const newName = $('plNewName');
    if (newName) newName.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); createNow(); } });

    if (submitBtn) submitBtn.onclick = () => {
      if (!detected) return;
      const ids = Array.from(sel).filter(id => playlistExists(id));
      if (!ids.length) { toast('담을 목록을 골라 주세요'); return; }
      if (detected.type === 'video') {
        const it = detected.item;
        const normalIds = ids.filter(id => !isClipList(id));
        const clipIds = ids.filter(isClipList);
        let added = 0;
        normalIds.forEach(id => { if (addToList(id, 'v:' + it.id)) added++; });
        if (clipIds.length) {
          loadClips();
          let c = S.clipItems.find(x => x && x.videoId === it.id && Array.isArray(x.playlists) && x.playlists.some(id => isClipList(id)));
          const now = new Date().toISOString();
          if (!c) {
            const vu = `https://www.youtube.com/watch?v=${it.id}`;
            c = blankClipRecord(vu, {url: vu, kind: 'youtube', videoId: it.id});
            c.title = (itemTitle(it) || it.title || '').slice(0, 120) || c.title;
            c.channel = chLabel(it);
            c.thumb = thumbSrc(it);
            c.addedAt = now;
            S.clipItems.unshift(c);
          }
          clipIds.forEach(id => { if (!c.playlists.includes(id)) { c.playlists.push(id); added++; } });
          c.updatedAt = now;
          saveClips();
        }
        closeSheet();
        toast(added ? '목록에 담았어요' : '이미 담겨 있어요');
        return;
      }
      const rec = detected.rec;
      rec.playlists = ids.slice();
      rec.starred = ids.includes('star');
      rec.updatedAt = new Date().toISOString();
      loadClips();
      S.clipItems.unshift(rec);
      saveClips();
      closeSheet();
      toast('목록에 담았어요');
    };
  }

/* ---------- 링크 수정 시트 (기존 보관함 링크 편집) ---------- */

export function openClipSheet(clip){
    const c = clip || null;
    const sel = new Set(c && Array.isArray(c.oshi) ? c.oshi : []);
    const inLists = new Set(c && Array.isArray(c.playlists) ? c.playlists : []);
    let meta = c ? {url: c.url, kind: c.kind, videoId: c.videoId || ''} : null;
    let thumb = c ? (c.thumb || '') : '';
    let titleAuto = !c || !c.title;
    let chAuto = !c || !c.channel;
    let tweet = (c && c.tweet) || null;
    let busy = false;

    const listChipHtml = () => {
      const ids = ['later', 'star', FOLDER_MENGEN, FOLDER_MULTIVIEW].concat(customLists().map(l => l.id)).filter(playlistExists);
      if (!ids.length) return '';
      return `<div class="form-group"><label>담긴 목록</label><div class="pl-chips" id="cfLists">` +
        ids.map(id => `<button type="button" class="pl-dchip${inLists.has(id) ? ' on' : ''}" data-cflist="${esc(id)}" aria-pressed="${inLists.has(id) ? 'true' : 'false'}">${esc(playlistName(id))}</button>`).join('') +
        `</div></div>`;
    };

    const favChs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const oshiHtml = favChs.length
      ? favChs.map(ch => `<button type="button" class="cf-chip${sel.has(ch.id) ? ' on' : ''}" data-oshi="${esc(ch.id)}" style="--ch-c:${esc(ch.color)}" aria-pressed="${sel.has(ch.id) ? 'true' : 'false'}"><i class="dot" style="background:${esc(ch.color)}"></i>${esc(chipName(ch))}</button>`).join('')
      : '<span class="cf-hint">켜 둔 라이버가 없어요. 라이버 줄에서 먼저 골라 주세요.</span>';

    sheetBody.innerHTML =
      sheetHeadHtml(c ? '링크 수정' : '링크 저장', '') +
      `<div class="clip-form">` +
        `<div class="form-group">` +
          `<label for="cfUrl">주소</label>` +
          `<div class="share-row">` +
            `<input id="cfUrl" class="f-in sm" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="링크를 붙이면 자동으로 채워요" value="${esc(c ? c.url : '')}">` +
            `<button type="button" id="cfFetch">가져오기</button>` +
          `</div>` +
          `<p class="cf-hint" id="cfHint">유튜브·X·블로그 링크 모두 담을 수 있어요. 제목과 사진을 자동으로 채워요.</p>` +
        `</div>` +
        `<div class="cf-preview" id="cfPreview"></div>` +
        `<div class="form-group"><label for="cfTitle">제목</label>` +
          `<input id="cfTitle" class="f-in sm" type="text" value="${esc(c ? c.title : '')}" placeholder="자동으로 못 채우면 직접 적어 주세요" enterkeyhint="done">` +
        `</div>` +
        listChipHtml() +
        `<details class="memo-more" id="cfMore">` +
          `<summary>세부 설정 <span class="mm-sub">채널 · 라이버 · 메모</span></summary>` +
          `<div class="mm-body">` +
            `<div class="form-group"><label for="cfCh">채널·올린 사람</label>` +
              `<input id="cfCh" class="f-in sm" type="text" value="${esc(c ? (c.channel || '') : '')}" placeholder="선택" enterkeyhint="done">` +
            `</div>` +
            `<div class="form-group"><label>라이버</label><div class="cf-chips" id="cfOshi">${oshiHtml}</div>` +
              `<p class="cf-hint">고른 라이버 색으로 보관함에서 구분돼요.</p>` +
            `</div>` +
            `<div class="form-group"><label for="cfNote">메모</label>` +
              `<textarea id="cfNote" class="f-in sm" rows="2" placeholder="왜 담아 뒀는지 한 줄">${esc(c ? (c.note || '') : '')}</textarea>` +
            `</div>` +
          `</div>` +
        `</details>` +
        `<div class="cf-actions">` +
          `<button type="button" class="btn-primary" id="cfSave">${c ? '저장' : '보관함에 담기'}</button>` +
          `<button type="button" class="btn-sec" id="cfCancel" style="width:auto;padding:0 16px;display:inline-flex;align-items:center;margin-top:0">취소</button>` +
        `</div>` +
        (c ? `<button type="button" class="ed-reset" id="cfDel">보관함에서 삭제</button>` : '') +
      `</div>`;

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const urlIn = $('cfUrl'), titleIn = $('cfTitle'), chIn = $('cfCh'), noteIn = $('cfNote');
    const setHint = (t, err) => {
      const h = $('cfHint');
      if (!h) return;
      h.textContent = t;
      h.classList.toggle('err', !!err);
    };

    const renderPreview = () => {
      const pv = $('cfPreview');
      if (!pv) return;
      if (!thumb) { pv.innerHTML = ''; return; }
      pv.innerHTML =
        `<div class="cf-thumb"><img src="${esc(safeImgUrl(thumb))}" alt="" referrerpolicy="no-referrer" data-fallback="${PLACEHOLDER}"></div>` +
        `<div class="cf-pv-t"><b>${esc((titleIn && titleIn.value.trim()) || '제목 없음')}</b>` +
        `<small>${esc((tweet && tweet.handle ? '@' + tweet.handle : (chIn && chIn.value.trim())) || (meta && meta.kind === 'youtube' ? 'YouTube' : '링크'))}</small></div>`;
    };
    renderPreview();

    if (titleIn) titleIn.addEventListener('input', () => { titleAuto = false; renderPreview(); });
    if (chIn) chIn.addEventListener('input', () => { chAuto = false; });

    const lookup = async (quiet) => {
      const raw = (urlIn && urlIn.value.trim()) || '';
      if (!raw) return;
      const m = parseClipUrl(raw);
      if (!m) {
        if (!quiet) setHint('http로 시작하는 주소를 넣어 주세요.', true);
        return;
      }
      meta = m;
      if (m.videoId) {
        thumb = `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg`;
        renderPreview();
      }
      if (busy) return;
      busy = true;

      const tid = tweetIdOf(raw);
      if (tid) {
        setHint('X에서 가져오는 중…', false);
        const info = await fetchTweetInfo(raw);
        busy = false;
        if (info) {
          tweet = info;
          if (titleAuto && titleIn) titleIn.value = tweetFirstLine(info.text, 90) || info.author || '';
          if (chAuto && chIn) chIn.value = info.author || '';
          if (info.photos && info.photos.length) thumb = info.photos[0];
          else if (info.videoThumb) thumb = info.videoThumb;
          setHint((info.hasMedia ? '본문과 사진을 가져왔어요.' : '본문을 가져왔어요.') + ' 그대로 담으면 돼요.', false);
          renderPreview();
        } else {
          setHint('X 글을 읽지 못했어요 — 제목을 직접 적어 주세요.', false);
        }
        return;
      }

      setHint('제목을 가져오는 중…', false);
      const info = await fetchClipMeta(m.url);
      busy = false;
      if (info) {
        if (titleAuto && info.title && titleIn) titleIn.value = info.title;
        if (chAuto && info.author && chIn) chIn.value = info.author;
        if (info.thumb) thumb = info.thumb;
        setHint(info.title ? '가져왔어요. 필요하면 고쳐 주세요.' : '제목을 못 가져왔어요 — 직접 적어 주세요.', false);
        renderPreview();
      } else {
        setHint('제목을 못 가져왔어요 — 직접 적어 주세요.', false);
      }
    };
    if ($('cfFetch')) $('cfFetch').onclick = () => lookup(false);
    if (urlIn) {
      let lookTimer = null;
      const lookSoon = () => {
        clearTimeout(lookTimer);
        lookTimer = setTimeout(() => {
          const m = parseClipUrl(urlIn.value.trim());
          if (m && (!meta || meta.url !== m.url)) lookup(true);
        }, 450);
      };
      urlIn.addEventListener('input', lookSoon);
      urlIn.addEventListener('paste', () => setTimeout(lookSoon, 30));
      urlIn.addEventListener('change', () => { if (!meta || meta.url !== urlIn.value.trim()) lookup(false); });
    }
    if ($('cfOshi')) $('cfOshi').querySelectorAll('[data-oshi]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.oshi;
        if (sel.has(id)) sel.delete(id); else sel.add(id);
        b.classList.toggle('on', sel.has(id));
        b.setAttribute('aria-pressed', sel.has(id) ? 'true' : 'false');
      };
    });
    sheetBody.querySelectorAll('[data-cflist]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.cflist;
        if (inLists.has(id)) inLists.delete(id); else inLists.add(id);
        b.classList.toggle('on', inLists.has(id));
        b.setAttribute('aria-pressed', inLists.has(id) ? 'true' : 'false');
      };
    });
    if ($('cfCancel')) $('cfCancel').onclick = closeSheet;

    if ($('cfSave')) $('cfSave').onclick = async () => {
      const raw = (urlIn && urlIn.value.trim()) || '';
      if (!raw) { if (urlIn) urlIn.focus(); setHint('주소를 넣어 주세요.', true); return; }
      const m = parseClipUrl(raw);
      if (!m) { setHint('http로 시작하는 주소를 넣어 주세요.', true); return; }
      const title = ((titleIn && titleIn.value.trim()) || (meta && meta.title) || '').trim();
      const now = new Date().toISOString();
      const lists = Array.from(inLists).filter(id => playlistExists(id));
      const rec = {
        id: c ? c.id : 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        url: m.url,
        kind: m.kind,
        videoId: m.videoId || '',
        thumb: thumb || (m.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg` : ''),
        title: title || raw.replace(/^https?:\/\//, '').slice(0, 90),
        channel: (chIn && chIn.value.trim()) || '',
        oshi: Array.from(sel),
        note: (noteIn && noteIn.value.trim()) || '',
        watched: c ? !!c.watched : false,
        starred: lists.includes('star'),
        playlists: lists,
        addedAt: c ? (c.addedAt || now) : now,
        updatedAt: now
      };
      if (tweet && tweet.id) {
        rec.tweet = {
          id: String(tweet.id),
          author: tweet.author || '',
          handle: tweet.handle || '',
          text: tweet.text || '',
          photos: (tweet.photos || []).slice(0, 4),
          photoFull: (tweet.photoFull || []).slice(0, 4),
          videoThumb: tweet.videoThumb || '',
          quote: tweet.quote || null,
          date: tweet.date || ''
        };
      } else if (c && c.tweet) {
        rec.tweet = c.tweet;
      }
      const at = S.clipItems.findIndex(x => x.id === rec.id);
      if (at >= 0) S.clipItems[at] = rec; else S.clipItems.push(rec);
      saveClips();
      closeSheet();
      toast(c ? '링크를 고쳤어요' : '보관함에 담았어요');
    };

    if ($('cfDel')) {
      const del = $('cfDel');
      let armed = false;
      del.onclick = () => {
        if (!armed) {
          armed = true;
          del.textContent = '한 번 더 누르면 지워져요';
          del.style.color = 'var(--sun)';
          setTimeout(() => { if (del.isConnected) { armed = false; del.textContent = '보관함에서 삭제'; del.style.color = ''; } }, 3200);
          return;
        }
        removeClip(c.id);
        closeSheet();
        toast('보관함에서 지웠어요');
      };
    }
  }

function removeClip(id){
    const rec = clipById(id);
    S.clipItems = S.clipItems.filter(x => x.id !== id);
    if (!S.clipGone.includes(id)) S.clipGone.push(id);
    saveClips();
    if (S.tab === 'inbox') renderInbox();
    return rec;
  }
