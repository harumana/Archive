/**
 * Scrap screen: memo entries, photo grids, and the masonry layout.
 */

import { S } from '../core/store.js';
import { isUpcoming, matchItem } from '../services/channel-model.js';
import { allItems, extractHashtags, getMemo, isStar, isTodo, isWatched } from '../services/library.js';
import { photoMap } from '../services/photos.js';
import { hitSearch, searchTermsCached } from '../services/search.js';
import { summaryText } from '../services/summaries.js';
import { tagKeysOf } from '../services/tags.js';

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

export function memoEntriesViewed(opt){
    const o = opt || {};
    let list = memoEntries();

    if (o.prefix) list = list.filter(e => (e.date || '').startsWith(o.prefix));
    const q = S.query.trim().toLowerCase();
    if (q) { const terms = searchTermsCached(q); list = list.filter(e => hitSearch([e.title, e.note, e.url].join(' '), terms)); }
    if (S.curHash) list = list.filter(e => extractHashtags(e.note).includes(S.curHash));

    if (S.curFilter === 'watched') list = list.filter(e => isWatched(e.id));
    if (S.curFilter === 'unwatched') list = list.filter(e => !isWatched(e.id) && !isUpcoming(e.item || {}));
    if (S.fTodo) list = list.filter(e => isTodo(e.id));
    if (S.fStar) list = list.filter(e => isStar(e.id));
    if (S.doneOnly) list = list.filter(e => !e.item || e.item.isCustom || summaryText(e.item) || e.item.status === 'done');
    if (S.curCat !== 'all') list = list.filter(e => !e.item || e.item.isCustom || tagKeysOf(e.item).has(S.curCat));
    return list;
  }

export function memoShotsOf(it){
    if (!it || !it.isCustom) return [];
    const ph = photoMap.get(it.id);
    if (ph && ph.imgs && ph.imgs.length) return ph.imgs;
    if (Array.isArray(it.imgs) && it.imgs.length) return it.imgs;
    return it.customImg ? [it.customImg] : [];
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
