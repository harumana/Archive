/**
 * Page chrome: header sizing, sticky month row, floating action button, and month shifting.
 */

import { CAT_LABEL } from '../core/constants.js';
import { $, epListEl } from '../core/dom.js';
import { FOLDER_SVG, PLUS_SVG, REFRESH_SVG, X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { TODAY, esc, pad2 } from '../core/utils/format.js';
import { openAddChannelSheet } from './channels.js';
import { requestRender } from '../core/bus.js';
import { store } from '../core/storage.js';

export function renderEmptyHome(){
    epListEl.innerHTML =
      `<div class="home-empty">` +
        `<div class="he-emoji">${FOLDER_SVG}</div>` +
        `<b>아직 채널이 없어요</b>` +
        `<p>좋아하는 유튜버의 핸들(@name)이나 채널 주소를 넣으면<br>처음 영상부터 전체 기간이 이 달력에 차곡차곡 쌓여요.<br>추가한 채널은 내 브라우저와 내 구글 드라이브에만 저장돼요.</p>` +
        `<button type="button" class="btn-primary" id="homeAdd" style="display:inline-flex;padding:10px 18px">${PLUS_SVG}<span>채널 추가</span></button>` +
      `</div>`;
    const add = $('homeAdd');
    if (add) add.onclick = openAddChannelSheet;
  }

export function shiftMonth(delta){
    const [y, m] = S.curMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    S.curMonth = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
    sessionStorage.setItem('bg_month', S.curMonth);
    requestRender();
  }

export function syncHeaderVar(){
    const hdr = document.querySelector('header.top');
    if (!hdr) return;
    const h = Math.round(hdr.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--hdr-h', h + 'px');
    const mrow = document.querySelector('.month-row');
    if (mrow) {
      const mh = Math.round(mrow.getBoundingClientRect().height);
      if (mh > 0) document.documentElement.style.setProperty('--mrow-h', mh + 'px');
    }
  }

export function watchHeaderSize(){
    const hdr = document.querySelector('header.top');
    if (hdr && typeof ResizeObserver === 'function') {
      try { new ResizeObserver(() => syncHeaderVar()).observe(hdr); } catch (e) {}
    }
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(() => syncHeaderVar()).catch(() => {});
    }
  }

export function syncPageFab(tab, hasCh){
    const fab = $('pageFab');
    const on = !!hasCh && (tab === 'inbox' || ((tab === 'cal' || tab === 'scrap') && S.zoom === 'month'));
    if (fab) {
      fab.hidden = !on;
      const label = tab === 'inbox' ? '링크 담기' : (tab === 'scrap' ? '새 스크랩' : '영상 추가');
      fab.setAttribute('aria-label', label);
      fab.title = label;
    }

    document.body.classList.toggle('fab-on', on || tab === 'ledger');
  }

export function syncMonthToday(tab){
    const legend = $('calTodayLegend');
    if (!legend) return;
    const on = tab === 'cal' || tab === 'scrap';
    legend.hidden = !on;
    if (!on) { legend.innerHTML = ''; return; }
    const yearView = S.zoom === 'year';
    const atNow = yearView
      ? S.curMonth.slice(0, 4) === TODAY.slice(0, 4)
      : S.curMonth === TODAY.slice(0, 7);
    legend.innerHTML = atNow
      ? `<span class="lg-today-now" aria-hidden="true"><i></i>오늘</span>`
      : `<button type="button" class="lg-today on" id="monthTodayBtn" aria-label="오늘로 돌아오기" title="오늘로 돌아오기"><span class="lg-today-ico" aria-hidden="true">${REFRESH_SVG}</span>오늘</button>`;
    const b = $('monthTodayBtn');
    if (b) b.onclick = gotoTodayInCalendar;
  }

export function gotoTodayInCalendar(){
    S.curMonth = TODAY.slice(0, 7);
    sessionStorage.setItem('bg_month', S.curMonth);
    S.selectedDay = TODAY;
    sessionStorage.setItem('bg_day', TODAY);
    requestRender();
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

export function renderActiveFilters(){
    const el = $('activeFilters');
    if (!el) return;
    const chips = [];
    if (S.curFilter === 'unwatched') chips.push(['未', 'watch']);
    else if (S.curFilter === 'watched') chips.push(['完', 'watch']);
    if (S.fTodo) chips.push(['보관함', 'todo']);
    if (S.fStar) chips.push(['즐겨찾기', 'star']);
    if (S.doneOnly) chips.push(['요약만', 'done']);
    if (!S.showShorts) chips.push(['쇼츠·클립 숨김', 'shorts']);
    if (S.curCat !== 'all') chips.push([CAT_LABEL[S.curCat] || S.curCat, 'cat']);
    if (S.tagPick) chips.push([S.tagPick, 'tag']);
    if (S.curHash) chips.push([S.curHash, 'hash']);
    if (S.query.trim()) chips.push([`“${S.query.trim().slice(0, 12)}”`, 'query']);
    const drawerOpen = !!$('filterDrawer') && $('filterDrawer').classList.contains('open');
    if (!chips.length || drawerOpen) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = chips.map(([label, key]) =>
      `<button type="button" class="af-chip${key === 'star' ? ' heart' : ''}" data-af="${key}">${esc(label)}<i aria-hidden="true">${X_SVG}</i></button>`
    ).join('');
    el.querySelectorAll('[data-af]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.af;
        if (k === 'watch') S.curFilter = 'all';
        else if (k === 'todo') S.fTodo = false;
        else if (k === 'star') S.fStar = false;
        else if (k === 'done') { S.doneOnly = false; store.setItem('bg_done_only', '0'); }
        else if (k === 'shorts') { S.showShorts = true; store.setItem('bg_show_shorts', '1'); }
        else if (k === 'cat') S.curCat = 'all';
        else if (k === 'tag') S.tagPick = '';
        else if (k === 'hash') S.curHash = '';
        else if (k === 'query') { S.query = ''; const si = $('searchInput'); if (si) si.value = ''; const sc = $('searchClr'); if (sc) sc.classList.remove('show'); }
        requestRender();
      };
    });
  }
