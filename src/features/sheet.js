/**
 * Bottom sheet plumbing: open/close, gestures, and the year-month picker.
 */

import { $, sheetBack, sheetEl } from '../core/dom.js';
import { LC } from '../core/ledger-core.js';
import { S } from '../core/store.js';
import { TODAY, esc, pad2 } from '../core/utils/format.js';
import { sheetHeadHtml } from './channels.js';
import { renderInbox } from './inbox.js';
import { clearLgSlide, renderLedgerCal } from './ledger.js';
import { segReset, segState, syncSegDockPos } from './player.js';
import { saveLedgerView } from '../services/ledger-store.js';
import { requestLedgerRender, requestRender } from '../core/bus.js';

export function closeSheet(){
    S.tagEditOpenId = '';
    S.detailPlOpenId = '';
    S.detailOpenId = '';
    S.sheetMode = '';
    if (segState.player && segState.itemId) {
      segState.open = false;
    } else {
      segReset();
    }
    sheetBack.classList.remove('open');
    if (sheetEl) { sheetEl.style.transition = ''; sheetEl.style.transform = ''; sheetBack.style.backgroundColor = ''; }
    syncSegDockPos();
    if (S.tab === 'inbox') renderInbox();
  }

const YM_ITEM_H = 44;

export const ymBack = $('ymBack'), ymBody = $('ymBody'), ymSheetEl = $('ymSheet');

let ymPick = null;

function availableYears(ym){
    const base = String(ym || S.curMonth || TODAY.slice(0, 7));
    const cy = Number(base.slice(0, 4)) || new Date().getFullYear();
    let min = 0;
    S.items.forEach(it => {
      const y = Number(String(it.date || '').slice(0, 4));
      if (y && (!min || y < min)) min = y;
    });

    if (typeof S.ledgerEntries !== 'undefined' && S.ledgerEntries) S.ledgerEntries.forEach(e => {
      const y = Number(String(e.date || '').slice(0, 4));
      if (y && (!min || y < min)) min = y;
    });

    min = Math.min(min || cy, cy - 8);
    const max = Math.max(new Date().getFullYear(), cy);
    const out = [];
    for (let y = Math.min(min, cy); y <= max; y++) out.push(y);
    return out;
  }

function ymDrumHtml(id, items, sel){
    return `<div class="ym-drum" id="${id}" role="listbox">` +
      `<div class="ym-pad"></div>` +
      items.map(it => `<button type="button" class="ym-item${it.v === sel ? ' on' : ''}" role="option" aria-selected="${it.v === sel ? 'true' : 'false'}" data-v="${it.v}">${esc(it.label)}</button>`).join('') +
      `<div class="ym-pad"></div></div>`;
  }

function openYmWheel(opt){
    if (!ymBack || !ymBody) return;
    const o = opt || {};
    const base = String(o.ym || S.curMonth || TODAY.slice(0, 7));
    const years = availableYears(base);
    const curY = Number(base.slice(0, 4)) || new Date().getFullYear();
    const curM = Number(base.slice(5, 7)) || (new Date().getMonth() + 1);
    ymPick = {year: years.includes(curY) ? curY : years[years.length - 1], month: curM};
    const months = Array.from({length: 12}, (_, i) => ({v: i + 1, label: `${i + 1}월`}));
    ymBody.innerHTML = sheetHeadHtml(o.title || '연 · 월 선택', '') +
      `<div class="ym-wrap"><div class="ym-bar"></div>` +
        ymDrumHtml('ymYears', years.map(y => ({v: y, label: `${y}`})), ymPick.year) +
        ymDrumHtml('ymMonths', months, ymPick.month) +
      `</div>` +
      `<div class="ed-actions"><button type="button" class="btn-primary" id="ymGo">이동</button>` +
        `<button type="button" class="btn-sec" id="ymCancel">취소</button></div>`;
    ymBack.classList.add('open');
    if (ymSheetEl) ymSheetEl.scrollTop = 0;

    const yDrum = $('ymYears'), mDrum = $('ymMonths');
    const bindDrum = (drum, key) => {
      if (!drum) return;
      const items = Array.from(drum.querySelectorAll('.ym-item'));
      let timer = 0;
      const sync = () => {
        const idx = Math.max(0, Math.min(items.length - 1, Math.round(drum.scrollTop / YM_ITEM_H)));
        ymPick[key] = Number(items[idx].dataset.v);
        items.forEach((b, i) => { b.classList.toggle('on', i === idx); b.setAttribute('aria-selected', i === idx ? 'true' : 'false'); });
      };
      drum.addEventListener('scroll', () => {
        clearTimeout(timer);
        timer = setTimeout(sync, 70);
      }, {passive: true});
      items.forEach((b, i) => { b.onclick = () => drum.scrollTo({top: i * YM_ITEM_H, behavior: 'smooth'}); });
      requestAnimationFrame(() => {
        const idx = Math.max(0, items.findIndex(b => Number(b.dataset.v) === ymPick[key]));
        drum.scrollTop = idx * YM_ITEM_H;
      });
    };
    bindDrum(yDrum, 'year');
    bindDrum(mDrum, 'month');

    ymBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeYearMonthPicker; });
    if ($('ymCancel')) $('ymCancel').onclick = closeYearMonthPicker;
    if ($('ymGo')) $('ymGo').onclick = () => {
      const picked = `${ymPick.year}-${pad2(ymPick.month)}`;
      closeYearMonthPicker();
      if (o.onGo) { o.onGo(picked); return; }
      S.curMonth = picked;
      sessionStorage.setItem('bg_month', S.curMonth);
      requestRender();
      window.scrollTo({top: 0, behavior: 'smooth'});
    };
  }

export function openYearMonthPicker(){
    openYmWheel({ym: S.curMonth, title: '연 · 월 선택'});
  }

export function openLgYmPicker(){
    if (!LC) return;
    openYmWheel({
      ym: S.ledger.calMonth,
      title: S.ledger.lgZoom === 'year' ? `${String(S.ledger.calMonth).slice(0, 4)}년` : '연 · 월 선택',
      onGo: picked => {
        S.ledger.calMonth = picked;
        S.ledger.day = '';
        S.ledger.lgZoom = 'month';
        saveLedgerView();
        clearLgSlide();
        if (S.ledger.view === 'calendar' && $('lgCalInner')) renderLedgerCal();
        else requestLedgerRender();
        window.scrollTo({top: 0, behavior: 'smooth'});
      }
    });
  }

export function closeYearMonthPicker(){
    if (ymBack) ymBack.classList.remove('open');
    if (ymSheetEl) { ymSheetEl.style.transform = ''; ymSheetEl.style.transition = ''; }
    if (ymBack) ymBack.style.backgroundColor = '';
  }
