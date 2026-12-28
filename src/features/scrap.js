/**
 * Scrap screen: memo entries, photo grids, and the masonry layout.
 */

import { S } from '../core/store.js';
import { FAC2RS_CH_ID, fac2rsMembersIn } from '../core/fac2rs.js';
import { isUpcoming, matchItem } from '../services/channel-model.js';
import { allItems, extractHashtags, getMemo, isCalOnlyItem, isStar, isTodo, isWatched } from '../services/library.js';
import { hashtagQuery, hitSearch, searchTermsCached } from '../services/search.js';
import { hasSummary } from '../services/summaries.js';
import { tagKeysOf, getTags, itemHasTag } from '../services/tags.js';

export function isMemoMode(){ return S.tab === 'scrap'; }

export function layoutScrapMasonry(){
    const el = document.querySelector('.dl-list');
    if (!el) return;
    if (!layoutScrapMasonry._bound) {
      layoutScrapMasonry._bound = true;
      window.addEventListener('resize', () => layoutScrapMasonry());
      window.addEventListener('orientationchange', () => setTimeout(layoutScrapMasonry, 150));
    }
    const cards = Array.from(el.children);
    if (!cards.length) { el.style.height = ''; return; }
    const GAP = 8;
    el.style.position = 'relative';
    el.style.display = 'block';
    el.style.height = '';
    const W = el.clientWidth;
    if (!W) return;
    const colW = (W - GAP) / 2;
    cards.forEach(c => {
      c.style.position = 'absolute';
      c.style.width = colW + 'px';
      c.style.left = '0px';
      c.style.top = '0px';
      c.style.margin = '0';
    });
    const colH = [0, 0];
    cards.forEach(c => {
      const h = c.getBoundingClientRect().height;
      const col = colH[0] <= colH[1] ? 0 : 1;
      c.style.left = (col * (colW + GAP)) + 'px';
      c.style.top = colH[col] + 'px';
      colH[col] += h + GAP;
    });
    el.style.height = (Math.max(colH[0], colH[1]) - GAP) + 'px';
  }

function noteTextOf(it){
    if (!it) return '';
    if (it.isCustom) return it.summary || '';
    return getMemo(it.id);
  }

function memoEntries(){
    const out = [];
    allItems().forEach(it => {
      if (!it || !it.date) return;
      if (!matchItem(it)) return;
      if (it.isCustom && it.kind !== 'memo') return;
      const note = it.isCustom ? (it.summary || '') : getMemo(it.id);
      if (!it.isCustom && !note) return;
      const imgs = it.isCustom
        ? (Array.isArray(it.imgs) && it.imgs.length ? it.imgs : (it.customImg ? [it.customImg] : []))
        : [];
      out.push({
        id: it.id, item: it, date: it.date, time: it.time || '',
        title: it.koTitle || it.title || '메모', ch: it.ch || '',
        note, imgs, url: it.url || '', custom: !!it.isCustom,
        tweet: it.tweet || null
      });
    });
    out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    return out;
  }

/* 스크랩 탭 — 팍투르즈(FAC2RS) 채널일 때만 쓰는 멤버 필터 ('' 전체 · 'lueur' · 'robuste'). */
let fac2rsPick = '';

export function getFac2rsPick(){ return fac2rsPick; }

export function setFac2rsPick(key){
    fac2rsPick = (key === 'lueur' || key === 'robuste') ? key : '';
  }

export function fac2rsPickActive(){
    return (S.tab === 'scrap' && S.curCh === FAC2RS_CH_ID) ? fac2rsPick : '';
  }

export function memoEntriesViewed(opt){
    const o = opt || {};
    let list = memoEntries();

    if (o.prefix) list = list.filter(e => (e.date || '').startsWith(o.prefix));
    /* `#태그` 검색은 태그 칩 모아보기와 같은 기준(그 스크랩이 걸린 방송의 getTags)으로 거른다. */
    const hq = hashtagQuery(S.query);
    const q = hq === null ? S.query.trim().toLowerCase() : '';
    if (hq) list = list.filter(e => !e.item || e.item.isCustom || itemHasTag(e.item, hq));
    else if (q) { const terms = searchTermsCached(q); list = list.filter(e => hitSearch([e.title, e.note, e.url].join(' '), terms)); }
    if (S.curHash) list = list.filter(e => extractHashtags(e.note).includes(S.curHash));

    if (S.curFilter === 'watched') list = list.filter(e => isWatched(e.id));
    if (S.curFilter === 'unwatched') list = list.filter(e => !isWatched(e.id) && !isUpcoming(e.item || {}));
    if (S.fTodo) list = list.filter(e => isTodo(e.id));
    if (S.fStar) list = list.filter(e => isStar(e.id));
    if (S.doneOnly) list = list.filter(e => !e.item || e.item.isCustom || hasSummary(e.item));
    if (S.curCat !== 'all') list = list.filter(e => !e.item || e.item.isCustom || tagKeysOf(e.item).has(S.curCat));
    if (S.tagPick) list = list.filter(e => !e.item || e.item.isCustom || getTags(e.item).includes(S.tagPick));
    /* 팍투르즈 채널 스크랩 — 고른 멤버(뤼에르·로뷔스트)가 제목·본문에 나오는 것만. */
    const facPick = fac2rsPickActive();
    if (facPick) list = list.filter(e => fac2rsMembersIn(e.title, e.note).some(m => m.key === facPick));
    /* calOnly — 캘린더 calEmoji 배지로만 보이는 항목. 스크랩 목록·검색 결과·개수에서는
       기본으로 빼고, 캘린더(renderCalendar)에 넘길 때만 includeCalOnly: true 로 포함한다. */
    if (!o.includeCalOnly) list = list.filter(e => !isCalOnlyItem(e.item));
    return list;
  }

export function dayHasMemo(list){
    return (list || []).some(x => {
      if (!x) return false;
      if (x.kind === 'memo') return true;
      if (x.isCustom) return false;
      if (x.custom === true || x.item) return true;
      return !!getMemo(x.id);
    });
  }
