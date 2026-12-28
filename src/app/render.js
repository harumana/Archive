import { EVENTS, on } from '../core/bus.js';
/**
 * Top-level render coordinator: decides which screen and panes to repaint.
 */

import { $, calColEl, grassBox, inboxPageEl, ledgerPageEl, seriesBox, settingsPageEl, sideColEl, syncTimeEl } from '../core/dom.js';
import { S } from '../core/store.js';
import { fmtUpdated } from '../core/utils/format.js';
import { renderAnni, renderCalendar, renderGrass } from '../features/calendar.js';
import { isRailTab, renderChips } from '../features/channels.js';
import { getFiltered } from '../features/filters.js';
import { renderInbox } from '../features/inbox.js';
import { renderActiveFilters, renderEmptyHome, syncHeaderVar, syncMonthToday, syncPageFab } from '../features/layout.js';
import { renderLedgerPage } from '../features/ledger.js';
import { renderList, renderMemoList } from '../features/list.js';
import { renderLiveStrip } from '../features/live.js';
import { memoEntriesViewed } from '../features/scrap.js';
import { renderSeriesPage, seriesView } from '../features/series.js';
import { isSubChannel, shortName, unitLabel } from '../services/channel-model.js';

/** Screens and services ask for a repaint through the bus instead of importing this module. */
on(EVENTS.RENDER, () => renderAll());
on(EVENTS.LEDGER_RENDER, () => renderLedgerPage());

export function renderAll(){
    document.querySelectorAll('.cpill[data-cat]').forEach(x => x.classList.toggle('on', x.dataset.cat === S.curCat));
    const allState = S.curFilter === 'all' && !S.fTodo && !S.fStar;
    document.querySelectorAll('[data-watch-f]').forEach(x => {
      const k = x.dataset.watchF;
      x.classList.toggle('on', k === 'all' ? allState : (S.curFilter === k));
    });
    const flagOn = {todo: S.fTodo, star: S.fStar, done: S.doneOnly, shorts: !S.showShorts};
    document.querySelectorAll('[data-flag]').forEach(x => {
      const on = !!flagOn[x.dataset.flag];
      x.classList.toggle('on', on);
      if (x.getAttribute('role') === 'switch') x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    const starTool = $('toggleStarBtn');
    if (starTool) {
      starTool.classList.toggle('on', S.fStar);
      starTool.hidden = (S.tab === 'series');
    }
    const fltTool = $('toggleFilterBtn');
    const hideFlt = (S.tab === 'series' || S.tab === 'scrap');
    if (fltTool) fltTool.hidden = hideFlt;
    if (hideFlt && $('filterDrawer') && $('filterDrawer').classList.contains('open')) {
      $('filterDrawer').classList.remove('open');
      if (fltTool) fltTool.classList.remove('on');
    }
    const sortWrap = $('seriesSortWrap');
    if (sortWrap) sortWrap.hidden = (S.tab !== 'series' || seriesView() === 'setlist');
    const isSetlistView = (S.tab === 'series' && seriesView() === 'setlist');

    const likeTool = $('toggleLikeSongsBtn');
    if (likeTool) likeTool.hidden = !isSetlistView;
    const slgPlayTool = $('slgPlayBtn'), slgShufTool = $('slgShufBtn');
    if (slgPlayTool) slgPlayTool.hidden = !isSetlistView;
    if (slgShufTool) slgShufTool.hidden = !isSetlistView;
    const tsBtn = $('toggleSearchBtn');
    if (tsBtn) {
      tsBtn.hidden = false;
      tsBtn.classList.toggle('on', isSetlistView ? !!(S.slSearchOpen || (S.slq || '').trim()) : ($('searchDrawer') && $('searchDrawer').classList.contains('open')));
      tsBtn.classList.toggle('has-active', isSetlistView ? !!(S.slq || '').trim() : !!S.query.trim());
    }
    if (isSetlistView && $('searchDrawer') && $('searchDrawer').classList.contains('open')) {
      $('searchDrawer').classList.remove('open');
    }
    const anyFilter = S.curFilter !== 'all' || S.fTodo || S.curCat !== 'all' || !S.showShorts || S.doneOnly || !!S.curHash || !!S.tagPick || !!S.query.trim();
    $('toggleFilterBtn').classList.toggle('has-active', anyFilter);
    renderActiveFilters();

    document.querySelectorAll('.tb-btn').forEach(b => {
      const on = b.dataset.tab === S.tab;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('zoomMonth').classList.toggle('on', S.zoom === 'month');
    $('zoomYear').classList.toggle('on', S.zoom === 'year');
    $('zoomMonth').setAttribute('aria-pressed', S.zoom === 'month' ? 'true' : 'false');
    $('zoomYear').setAttribute('aria-pressed', S.zoom === 'year' ? 'true' : 'false');
    const zoomPill = $('zoomPill');
    if (zoomPill) zoomPill.hidden = (S.tab === 'series' || S.tab === 'inbox' || S.tab === 'settings' || S.tab === 'ledger');
    syncTimeEl.textContent = S.manifest ? fmtUpdated(S.manifest.updated) : '';
    const chN = $('monthChName');
    if (chN) {
      const c = S.chMap[S.curCh];
      chN.textContent = (S.curCh === 'all' || !c) ? '' : (isSubChannel(c) ? unitLabel(c) : shortName(c));
    }

    const tab = S.tab, zoom = S.zoom;
    const isPage = (tab === 'inbox' || tab === 'settings' || tab === 'ledger');
    const hasCh = !!S.channels.length;
    // 방송·리스트·스크랩 탭은 헤더 칩 줄 대신 왼쪽 세로 레일을 쓴다. 나머지 탭은 기존 칩 줄 그대로.
    const chipsWrap = $('chipsWrap');
    if (chipsWrap) chipsWrap.hidden = isPage || (isRailTab(tab) && hasCh);

    renderChips();
    syncHeaderVar();
    renderAnni();
    renderLiveStrip();

    const brandSub = $('brandSub');
    if (brandSub) {
      if (tab === 'inbox') brandSub.textContent = '보관함';
      else if (tab === 'settings') brandSub.textContent = '설정';
      else if (tab === 'ledger') brandSub.textContent = '가계부';
      else {
        const c = S.chMap[S.curCh];
        brandSub.textContent = (S.curCh === 'all' || !c) ? '전체' : (isSubChannel(c) ? unitLabel(c) : shortName(c));
      }
    }

    syncPageFab(tab, hasCh);
    syncMonthToday(tab);
    const calLike = (tab !== 'series' && !isPage);
    if (calColEl) calColEl.style.display = isPage ? 'none' : '';
    if (inboxPageEl) inboxPageEl.hidden = (tab !== 'inbox');
    if (settingsPageEl) settingsPageEl.hidden = (tab !== 'settings');
    if (ledgerPageEl) ledgerPageEl.hidden = (tab !== 'ledger');
    const gearBtn = $('settingsBtn');
    if (gearBtn) gearBtn.classList.toggle('on', tab === 'settings');
    if (isPage) {

      $('calBox').style.display = 'none';
      grassBox.style.display = 'none';
      seriesBox.style.display = 'none';
      const sv0 = $('seriesViewSeg');
      if (sv0) sv0.hidden = true;
      $('dayLives').style.display = 'none';
      if (sideColEl) sideColEl.style.display = 'none';
      if (tab === 'inbox') renderInbox();
      if (tab === 'ledger') renderLedgerPage();

      return;
    }
    $('calBox').style.display = (calLike && zoom === 'month' && hasCh) ? '' : 'none';
    grassBox.style.display = (calLike && zoom === 'year' && hasCh) ? '' : 'none';
    seriesBox.style.display = (tab === 'series' && hasCh) ? '' : 'none';
    const seriesViewEl = $('seriesViewSeg');
    if (seriesViewEl) seriesViewEl.hidden = !(tab === 'series' && hasCh);
    $('dayLives').style.display = (calLike && hasCh) ? '' : 'none';
    if (sideColEl) sideColEl.style.display = (tab === 'series') ? 'none' : '';

    const mrow = document.querySelector('.month-row');
    if (mrow) mrow.classList.toggle('nav-off', tab === 'series');

    if (!hasCh) { renderEmptyHome(); return; }

    if (tab === 'scrap') {
      if (zoom === 'year') {
        const year = S.curMonth.slice(0, 4);
        renderGrass(true);
        renderMemoList(memoEntriesViewed({prefix: year}), {byMonth: true});
      } else {
        /* 캘린더에는 calOnly 항목의 calEmoji 배지도 넘기고, 목록·개수에서는 뺀다. */
        const calItems = memoEntriesViewed({prefix: S.curMonth, includeCalOnly: true}).map(e => e.item);
        const entries = memoEntriesViewed({prefix: S.curMonth});
        renderCalendar(calItems);
        renderMemoList(entries);
      }
      return;
    }
    if (tab === 'series') { renderSeriesPage(); return; }

    if (zoom === 'year') {
      /* 그 해 목록을 한 번만 걸러 잔디·목록이 같이 쓴다 — 수천 건을 두 번 거르던 걸 줄인다. */
      const yearItems = getFiltered(S.curMonth.slice(0, 4));
      renderGrass(false, yearItems);
      renderList(yearItems);
    } else {
      const items = getFiltered();
      renderCalendar(items);
      renderList(items);
    }
  }
