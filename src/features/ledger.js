/**
 * Expense tracker screen: charts, calendar view, month/year breakdowns, and bindings.
 */

import { $, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import { CHEV_D_SVG, CHEV_L_SVG, CHEV_R_SVG, PLUS_SVG, REFRESH_SVG } from '../core/icons.js';
import { LC } from '../core/ledger-core.js';
import { rollNumber } from '../core/roll-number.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { normHex, paletteColor } from '../core/utils/color.js';
import { TODAY, esc } from '../core/utils/format.js';
import { safeImgUrl } from '../core/utils/url.js';
import { sheetHeadHtml } from './channels.js';
import { openLedgerSheet, openShipSheet } from './ledger-entry.js';
import { closeSheet, openLgYmPicker } from './sheet.js';
import { isSubChannel, shortName, subChannelOf, tabName, unitLabel, unitTokensOf } from '../services/channel-model.js';
import { dictUnitForChannel, ledgerKeyForDictLiver, ledgerUnitName } from '../services/ledger-livers.js';
import { rerenderLedger, saveLedger, saveLedgerMeta, saveLedgerView } from '../services/ledger-store.js';
import { getLiverAvatar, getLiverColor, getLiverLabel, officialAvatarOf } from '../services/liver-colors.js';
import { LIVER_DICT, dictLabel, dictLiverFor, dictSearch, dictUnitChannelId, dictUnitFor, dictUnitOfLiver, isRetiredLiver } from '../services/liver-dict.js';

export function lgCur(){ return LC.CUR.includes(S.ledger.cur) ? S.ledger.cur : 'JPY'; }

function lgValue(e){ return LC.entryTotalIn(e, lgCur(), {excludeShipping: S.ledger.noShip}); }

function lgMoney(v){ return LC.money(v, lgCur()); }

function lgOtherCur(){ return lgCur() === 'KRW' ? 'JPY' : 'KRW'; }

function lgConvert(amount, fromCur){
    return LC.valueIn({
      amount, cur: fromCur,
      rate: lgRateFor(TODAY) || LC.DEFAULT_JPY_KRW,
      usdRate: lgUsdRateFor(TODAY) || LC.DEFAULT_USD_KRW
    }, lgCur());
  }

function lgMode(){ return S.ledger.net ? 'net' : 'expense'; }

function lgSums(entries){
    const mode = lgMode();
    const out = {};
    LC.CUR.forEach(cur => { out[cur] = LC.sums(entries, e => LC.entryTotalIn(e, cur, {excludeShipping: S.ledger.noShip}), mode); });
    return out;
  }

function lgPrimary(sumAll){ return (sumAll[lgCur()] || {total: 0}).total; }

function lgOther(sumAll){ return (sumAll[lgOtherCur()] || {total: 0}).total; }

function lgPeriodLabel(){
    const p = S.ledger.period;
    if (p === 'month') return `${Number(TODAY.slice(5, 7))}월`;
    if (p === 'year') return `${TODAY.slice(0, 4)}년`;
    return '전체';
  }

export function lgFullName(c){
    if (!c) return '';
    if (isSubChannel(c)) return unitLabel(c);
    const alias = String(c.alias || '').trim();
    if (alias) return alias;
    /* A unit's own channel (FAC2RS) reads as the unit, not as its first member. */
    const unitName = ledgerUnitName(c);
    if (unitName) return unitName;
    const byYt = (LIVER_DICT.loaded && LIVER_DICT.liverByYt)
      ? (LIVER_DICT.liverByYt.get(c.ytChannelId) || LIVER_DICT.liverByYt.get(c.channelId)) : null;
    const d = byYt || dictLiverFor(c.ja, c.name, tabName(c), c.alias, shortName(c));
    return (d && (d.ko || d.en || d.ja)) || c.name || tabName(c) || shortName(c);
  }

export function lgLiverInfo(key){
    if (LC && key === LC.COMMON_KEY) return {key: LC.COMMON_KEY, name: '유닛 공통 (미분류)', ja: '', color: 'var(--ink3)', avatar: '', unit: ''};
    if (!key) return {key: '', name: '기타', ja: '', color: 'var(--ink3)', avatar: '', unit: ''};
    const c = S.chMap[key];
    if (c) {
      const off = c.avatar ? null : officialAvatarOf(c.name, c.ja, tabName(c));
      return {
        key,
        name: lgFullName(c),
        ja: c.ja || '',
        color: normHex(c.color) || paletteColor(key),
        avatar: c.avatar || (off ? off.avatar : ''),
        unit: isSubChannel(c) ? c.id : ''
      };
    }
    const m = S.ledgerMeta.livers[key];
    const bare = String(key).replace(/^(off|c|unit):/, '');
    if (key.indexOf('unit:') === 0) {

      const cid = key.slice(5);
      const ch = S.chMap[cid];
      const u = dictUnitFor(cid, (ch && unitLabel(ch)) || '') || dictUnitForChannel(ch, LIVER_DICT);
      if (u) return {
        key, name: dictLabel(u, true), ja: u.ja || '',
        color: normHex((ch && ch.color) || u.color) || paletteColor(key),
        avatar: (ch && ch.avatar) || u.avatar || '', unit: u.key
      };
      if (ch) return {key, name: unitLabel(ch), ja: '', color: normHex(ch.color) || paletteColor(key), avatar: ch.avatar || '', unit: cid};
    }
    if (m) {
      const d = dictLiverFor(key, m.name, m.ja, bare);
      const off = m.avatar ? null : officialAvatarOf(m.name, m.ja, bare);
      return {
        key,
        name: d ? (d.ko || d.en || d.ja) : (m.name || key),
        ja: m.ja || (d ? d.ja : '') || (off ? off.ja : ''),
        color: normHex(m.color) || getLiverColor(key, m.name) || (off && off.color) || paletteColor(key),
        avatar: m.avatar || (d ? d.avatar : '') || getLiverAvatar(key, bare) || (off ? off.avatar : ''),
        unit: d && d.units && d.units.length ? d.units[0] : ''
      };
    }
    const d = dictLiverFor(key, bare);
    if (d) return {
      key, name: d.ko || d.en || d.ja || d.key, ja: d.ja || '',
      color: normHex(d.color) || paletteColor(key),
      avatar: d.avatar || '',
      unit: d.units && d.units.length ? d.units[0] : ''
    };
    const off = officialAvatarOf(bare);
    return {
      key, name: getLiverLabel(key, bare),
      ja: off ? off.ja : '',
      color: getLiverColor(key, bare) || (off && off.color) || paletteColor(key),
      avatar: getLiverAvatar(key, bare) || (off ? off.avatar : ''), unit: ''
    };
  }

function lgUnitKey(liverKey){
    if (!liverKey) return '';
    const c = S.chMap[liverKey];
    if (c) {
      if (isSubChannel(c)) return 'unit:' + c.id;
      const ownUnit = dictUnitForChannel(c, LIVER_DICT);
      if (ownUnit) return 'unit:' + ownUnit.key;
      const toks = unitTokensOf(c);
      if (toks && toks.length) {
        const sub = subChannelOf(toks[0]);
        return 'unit:' + (sub ? sub.id : toks[0]);
      }
    } else {
      const m = S.ledgerMeta.livers[liverKey];
      if (m && m.unit) {
        const sub = subChannelOf(m.unit);
        return 'unit:' + (sub ? sub.id : m.unit);
      }
    }
    const name = (c && (tabName(c) || shortName(c))) || (S.ledgerMeta.livers[liverKey] && S.ledgerMeta.livers[liverKey].name) || '';
    const u = dictUnitOfLiver(liverKey, name);
    if (u) return 'unit:' + dictUnitChannelId(u);
    return '';
  }

function lgCanonKey(key){
    const s = String(key == null ? '' : key);
    if (!/^(off|c):/.test(s)) return s;
    const l = dictLiverFor(s);
    return l ? 'off:' + l.ja : s;
  }

function lgGroups(entries){
    const mode = lgMode();
    const opt = {cur: lgCur(), excludeShipping: S.ledger.noShip};

    const keyFn = k => k === LC.COMMON_KEY ? k : (S.ledger.byUnit ? lgUnitKey(k) : lgCanonKey(k));
    const items = LC.regroup(LC.explode(entries, e => LC.valueIn(e, lgCur()), opt), keyFn);
    return LC.groupItems(items, mode);
  }

export function lgCats(){
    return LC.CATS.concat(S.ledgerMeta.categories || [])
      .filter(x => String(x).replace(/\s+/g, '') !== '기간합계')
      .filter((x, i, a) => a.indexOf(x) === i);
  }

export function lgPlaces(){
    return LC.PLACES.concat(S.ledgerMeta.places || []).filter((x, i, a) => a.indexOf(x) === i);
  }

const LG_COMMON_SKIP = {rof_mao: ['kenmochi_toya']};

let lgCommonDraft = new Map();

let lgCommonFocus = '';

function lgCommonUnassigned(){
    return LC ? LC.sortEntries(S.ledgerEntries.filter(e => !!e.unassignedCommon)) : [];
  }

function lgCommonClassified(){
    return LC ? LC.sortEntries(S.ledgerEntries.filter(e => !e.unassignedCommon && !!e.commonUnit)) : [];
  }

function lgCommonUnitInfo(entry){
    const raw = String((entry && entry.commonUnit) || '').trim();
    const u = raw ? dictUnitFor(raw) : null;
    return {label: raw || (u ? dictLabel(u, true) : ''), unit: u};
  }

export function lgKeyForDictLiver(liver){
    return ledgerKeyForDictLiver(liver);
  }

function lgCommonMembers(entry){
    const u = lgCommonUnitInfo(entry).unit;
    if (!u || !LIVER_DICT.loaded) return [];
    const skip = LG_COMMON_SKIP[u.key] || [];
    return (u.members || []).filter(k => !skip.includes(k)).map(k => LIVER_DICT.liverByKey.get(k)).filter(l => l && !isRetiredLiver(l));
  }

function lgCommonGuessUnit(keys){
    const ls = (keys || []).map(k => dictLiverFor(k)).filter(Boolean);
    if (!ls.length || ls.length !== keys.length) return '';
    const uk = ls[0].units && ls[0].units.length ? ls[0].units[0] : '';
    if (!uk) return '';
    if (!ls.every(l => l.units && l.units.includes(uk))) return '';
    const u = LIVER_DICT.unitByKey.get(uk);
    return u ? dictLabel(u, true) : '';
  }

function lgEvenAmounts(keys, total){
    const out = {};
    const ks = (keys || []).filter(Boolean);
    if (!ks.length) return out;
    const cents = Math.max(0, Math.round((Number(total) || 0) * 100));
    const each = Math.floor(cents / ks.length);
    ks.forEach((k, i) => { out[k] = (i === ks.length - 1 ? cents - each * (ks.length - 1) : each) / 100; });
    return out;
  }

function lgCommonDraftFor(e){
    let d = lgCommonDraft.get(e.id);
    if (d) return d;
    const sp = (e.splits && typeof e.splits === 'object') ? e.splits : null;
    const keys = e.livers.length ? e.livers.slice() : lgCommonMembers(e).map(l => lgKeyForDictLiver(l)).filter(Boolean);
    const amounts = sp ? {} : lgEvenAmounts(keys, e.amount);
    if (sp) Object.keys(sp).forEach(k => { amounts[k] = Number(sp[k]) || 0; });
    d = {keys, mode: sp ? 'manual' : 'even', amounts, search: false};
    lgCommonDraft.set(e.id, d);
    return d;
  }

function lgCommonBarHtml(){
    const todo = lgCommonUnassigned();
    const done = lgCommonClassified();
    const hot = todo.length > 0;
    const sub = hot
      ? `미분류 ${todo.length}건 · ${todo.slice(0, 2).map(e => e.title || '이름 없는 기록').join(' · ')}`
      : (done.length ? `분류 완료 ${done.length}건` : '미분류 없음');
    return `<button type="button" class="lg-commonbar${hot ? ' hot' : ''}" id="lgCommonBtn" aria-label="유닛 공통 분류하기">` +
      `<span class="lg-cb-box" aria-hidden="true">${LG_ICON_BOX}</span>` +
      `<span class="lg-cb-t"><b>유닛 공통 분류하기</b>${hot ? `<i class="lg-cb-n">${todo.length}</i>` : ''}<small>${esc(sub)}</small></span>` +
      `<span class="lg-cb-go">${hot ? '열기' : '보기'}<i class="ic-ar" aria-hidden="true">${CHEV_R_SVG}</i></span></button>`;
  }

function lgCommonCardHtml(e, done){
    const d = lgCommonDraftFor(e);
    const cu = lgCommonUnitInfo(e);
    const amount = Math.abs(LC.valueIn(e, lgCur()));
    const focus = e.id === lgCommonFocus;
    const chips = d.keys.map(k => {
      const info = lgLiverInfo(k);
      return `<button type="button" class="lg-cc-chip on" data-ccchip="${esc(k)}" aria-pressed="true"><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}</button>`;
    }).join('');
    const search = d.search ? `<div class="lg-cc-search">
        <input type="text" class="lg-cc-in" data-ccsearch="${esc(e.id)}" placeholder="라이버 이름 검색" autocomplete="off" enterkeyhint="search">
        <div class="lg-cc-res" data-ccres="${esc(e.id)}"></div>
      </div>` : '';
    let pv = '';
    if (d.mode === 'manual' && d.keys.length) {
      const vals = LC.fitSplits(d.amounts, d.keys, amount) || {};
      const sum = d.keys.reduce((s, k) => s + (Number(vals[k]) || 0), 0);
      const diff = Math.round((amount - sum) * 100) / 100;
      pv = diff === 0 ? `합계 ${LC.money(sum, lgCur())}` : `합계 ${LC.money(sum, lgCur())} · ${diff > 0 ? '남음' : '넘음'} ${LC.money(Math.abs(diff), lgCur())}`;
    } else if (d.keys.length) {
      const each = amount / d.keys.length;
      pv = d.keys.map(k => `${lgLiverInfo(k).name.split(' ').slice(-1)[0]} ${LC.money(each, lgCur())}`).join(' · ');
    }
    const man = (d.mode === 'manual' && d.keys.length >= 2) ? `<div class="lg-cc-mans">${d.keys.map(k => {
      const info = lgLiverInfo(k);
      return `<label><span><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}</span>
        <input type="number" inputmode="decimal" min="0" step="1" class="lg-cc-in" data-ccamt="${esc(k)}" value="${d.amounts[k] === undefined ? '' : esc(String(d.amounts[k]))}" aria-label="${esc(info.name)} 금액"></label>`;
    }).join('')}</div>` : '';
    return `<div class="lg-cc${focus ? ' focus' : ''}${done ? ' done' : ''}" data-cccard="${esc(e.id)}">
      <div class="lg-cc-h">
        ${cu.label ? `<span class="lg-cc-unit">${esc(cu.label)}</span>` : `<span class="lg-cc-unit">${done ? '공통' : '유닛'}</span>`}
        <span class="lg-cc-date">${esc(String(e.date).slice(5).replace('-', '.'))}</span>
        <span class="lg-cc-amt">${esc((e.kind === 'sale' ? '-' : '') + LC.money(amount, lgCur()))}</span>
      </div>
      <div class="lg-cc-title">${esc(e.title || '이름 없는 기록')}</div>
      <div class="lg-cc-chips">${chips}<button type="button" class="lg-cc-chip more" data-ccmore="${esc(e.id)}">${PLUS_SVG}<span>다른 라이버</span></button></div>
      ${search}${man}
      <div class="lg-cc-foot">
        <div class="lg-cc-seg" role="group" aria-label="나누는 방법">
          <button type="button" data-ccmode="even" class="${d.mode !== 'manual' ? 'on' : ''}">1/N</button>
          <button type="button" data-ccmode="manual" class="${d.mode === 'manual' ? 'on' : ''}">직접 입력</button>
        </div>
        <button type="button" class="lg-cc-go" data-ccapply="${esc(e.id)}">적용</button>
      </div>
      ${pv ? `<div class="lg-cc-pv" data-ccpv="${esc(e.id)}">${esc(pv)}</div>` : ''}
    </div>`;
  }

function openCommonClassSheet(focusId){
    if (!sheetBody || !LC) return;
    lgCommonDraft = new Map();
    lgCommonFocus = focusId || '';
    const paint = () => {
      const todo = lgCommonUnassigned();
      const done = lgCommonClassified();
      sheetBody.innerHTML = sheetHeadHtml('유닛 공통 분류하기', todo.length ? `${todo.length}건 미분류` : '모두 분류했어요') +
        `<div class="lg-cc-wrap">` +
        (todo.length
          ? todo.map(e => lgCommonCardHtml(e, false)).join('')
          : `<div class="lg-cc-empty">미분류 유닛 항목이 없어요.<br>입력할 때 유닛 이름을 골라 두면 여기서 한 번에 나눌 수 있어요.</div>`) +
        `</div>` +
        (done.length ? `<details class="lg-cc-donebox"><summary>분류 완료된 유닛 공통 ${done.length}건 보기</summary><div class="lg-cc-wrap">${done.map(e => lgCommonCardHtml(e, true)).join('')}</div></details>` : '');
      bind();
    };
    const entryOf = id => S.ledgerEntries.find(x => x.id === id);
    const redrawCard = id => {
      const e = entryOf(id);
      const old = sheetBody.querySelector(`[data-cccard="${id}"]`);
      if (!e || !old) return;
      const box = document.createElement('div');
      box.innerHTML = lgCommonCardHtml(e, !e.unassignedCommon);
      old.replaceWith(box.firstElementChild);
    };

    const paintResults = (id) => {
      const e = entryOf(id);
      const res = sheetBody.querySelector(`[data-ccres="${id}"]`);
      const inp = sheetBody.querySelector(`[data-ccsearch="${id}"]`);
      if (!e || !res || !inp) return;
      const d = lgCommonDraftFor(e);
      const q = inp.value.trim();
      const list = (q ? dictSearch(q, 'liver') : []).slice(0, 8).filter(l => !d.keys.includes(lgKeyForDictLiver(l)));
      res.innerHTML = list.length
        ? list.map(l => {
            const key = lgKeyForDictLiver(l);
            const info = lgLiverInfo(key);
            return `<button type="button" class="lg-cc-chip" data-ccadd="${esc(key)}"><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}</button>`;
          }).join('')
        : `<span class="lg-cc-none">${q ? '찾는 라이버가 없어요' : '이름을 입력해 주세요'}</span>`;
    };
    const apply = id => {
      const e = entryOf(id);
      if (!e) return;
      const d = lgCommonDraftFor(e);
      const keys = d.keys.filter(Boolean);
      if (!keys.length) { toast('누구한테 넣을지 먼저 골라 주세요'); return; }
      const total = Math.abs(Number(e.amount) || 0);
      let splits = null;
      if (keys.length >= 2) {
        const base = d.mode === 'manual' && Object.keys(d.amounts || {}).length ? d.amounts : lgEvenAmounts(keys, total);
        splits = LC.fitSplits(base, keys, total);
      }
      const rec = LC.normEntry(Object.assign({}, e, {
        unassignedCommon: false,
        livers: keys,
        splits,
        commonUnit: e.commonUnit || lgCommonGuessUnit(keys),
        updatedAt: new Date().toISOString()
      }));
      if (!rec) return;
      const at = S.ledgerEntries.findIndex(x => x.id === rec.id);
      if (at >= 0) S.ledgerEntries[at] = rec; else S.ledgerEntries.push(rec);
      S.ledgerEntries = LC.sortEntries(S.ledgerEntries);
      lgCommonDraft.delete(id);
      saveLedger();
      const names = keys.map(k => lgLiverInfo(k).name.split(' ').slice(-1)[0]).join('·');
      toast(`${names}에게 배정했어요`);
      paint();
      renderLedgerPage();
    };
    const bind = () => {
      sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });
      const open = sheetBody.querySelector('[data-ccsearch]');
      if (open) open.focus();
    };
    sheetBody.onclick = ev => {
      const t = ev.target.closest('[data-ccchip],[data-ccmore],[data-ccmode],[data-ccapply],[data-ccadd]');
      if (!t || !sheetBody.contains(t)) return;
      if (t.dataset.ccchip && !t.classList.contains('more')) {
        const card = t.closest('[data-cccard]');
        const e = entryOf(card && card.dataset.cccard);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        const k = t.dataset.ccchip;
        d.keys = d.keys.includes(k) ? d.keys.filter(x => x !== k) : d.keys.concat(k);
        if (d.amounts) delete d.amounts[k];
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccmore) {
        const e = entryOf(t.dataset.ccmore);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        d.search = !d.search;
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccadd) {
        const card = t.closest('[data-cccard]');
        const e = entryOf(card && card.dataset.cccard);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        if (!d.keys.includes(t.dataset.ccadd)) d.keys = d.keys.concat(t.dataset.ccadd);
        d.search = false;
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccmode) {
        const card = t.closest('[data-cccard]');
        const e = entryOf(card && card.dataset.cccard);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        const mode = t.dataset.ccmode === 'manual' ? 'manual' : 'even';
        if (mode === d.mode) return;
        d.mode = mode;
        if (mode === 'manual') {
          const total = Math.abs(Number(e.amount) || 0);
          d.amounts = Object.keys(d.amounts || {}).length ? LC.fitSplits(d.amounts, d.keys, total) : lgEvenAmounts(d.keys, total);
        }
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccapply) { apply(t.dataset.ccapply); return; }
    };
    sheetBody.oninput = ev => {
      const srch = ev.target.closest('[data-ccsearch]');
      if (srch) { paintResults(srch.dataset.ccsearch); return; }
      const inp = ev.target.closest('[data-ccamt]');
      if (!inp) return;
      const card = inp.closest('[data-cccard]');
      const e = entryOf(card && card.dataset.cccard);
      if (!e) return;
      const d = lgCommonDraftFor(e);
      d.amounts[inp.dataset.ccamt] = Math.max(0, Number(inp.value) || 0);
      const pv = sheetBody.querySelector(`[data-ccpv="${e.id}"]`);
      if (!pv) return;
      const total = Math.abs(Number(e.amount) || 0);
      const vals = LC.fitSplits(d.amounts, d.keys, total) || {};
      const sum = d.keys.reduce((s, k) => s + (Number(vals[k]) || 0), 0);
      const diff = Math.round((total - sum) * 100) / 100;
      pv.textContent = diff === 0 ? `합계 ${LC.money(sum, lgCur())}` : `합계 ${LC.money(sum, lgCur())} · ${diff > 0 ? '남음' : '넘음'} ${LC.money(Math.abs(diff), lgCur())}`;
    };
    paint();
    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
  }

export function lgRateFor(date){
    const cache = S.ledgerMeta.rates || {};
    if (Number(cache[date]) > 0) return Number(cache[date]);
    const keys = Object.keys(cache).filter(k => k <= date).sort();
    if (keys.length) return Number(cache[keys[keys.length - 1]]);
    return 0;
  }

export function lgUsdRateFor(date){
    const cache = S.ledgerMeta.usdRates || {};
    if (Number(cache[date]) > 0) return Number(cache[date]);
    const keys = Object.keys(cache).filter(k => k <= date).sort();
    if (keys.length) return Number(cache[keys[keys.length - 1]]);
    return 0;
  }

export async function lgFetchRate(date){
    const cachedJpy = lgRateFor(date);
    const cachedUsd = lgUsdRateFor(date);
    if (cachedJpy > 0 && cachedUsd > 0 && (S.ledgerMeta.rates || {})[date] && (S.ledgerMeta.usdRates || {})[date]) {
      return {rate: cachedJpy, usdRate: cachedUsd, cached: true};
    }
    const day = date > TODAY ? 'latest' : date;

    const urls = [
      `https://api.frankfurter.dev/v1/${day}?from=USD&to=KRW,JPY`,
      `https://api.frankfurter.app/${day}?from=USD&to=KRW,JPY`
    ];
    for (let i = 0; i < urls.length; i++) {
      try {
        const res = await fetch(urls[i], {cache: 'force-cache'});
        if (!res.ok) throw new Error('http ' + res.status);
        const js = await res.json();
        const krwPerUsd = js && js.rates ? Number(js.rates.KRW) : 0;
        const jpyPerUsd = js && js.rates ? Number(js.rates.JPY) : 0;
        if (!(krwPerUsd > 0) || !(jpyPerUsd > 0)) throw new Error('no rate');
        const jpyKrw = krwPerUsd / jpyPerUsd;
        const rates = Object.assign({}, S.ledgerMeta.rates || {}, {[date]: jpyKrw});
        const usdRates = Object.assign({}, S.ledgerMeta.usdRates || {}, {[date]: krwPerUsd});
        if (js.date && js.date !== date) { rates[js.date] = jpyKrw; usdRates[js.date] = krwPerUsd; }
        S.ledgerMeta.rates = rates;
        S.ledgerMeta.usdRates = usdRates;
        saveLedgerMeta(true);
        return {rate: jpyKrw, usdRate: krwPerUsd, cached: false};
      } catch (e) {  }
    }
    return {rate: cachedJpy || LC.DEFAULT_JPY_KRW, usdRate: cachedUsd || LC.DEFAULT_USD_KRW, err: true};
  }

/* Last shown totals for the rolling number transition (chart hero · calendar header). */
const lgRoll = { chart: null, cal: null };
let lgChartShown = null;

function rollChartTotal(root){
    const el = root && root.querySelector('.lg-total');
    if (!el || !lgChartShown) return;
    const prev = lgRoll.chart;
    const cur = lgChartShown.cur;
    const from = (prev && prev.cur === cur) ? prev.total : lgChartShown.total;
    rollNumber(el, from, lgChartShown.total, { format: v => LC.money(v, cur) });
    lgRoll.chart = { cur, total: lgChartShown.total };
  }

export function renderLedgerPage(){
    const el = $('ledgerPage');
    if (!el) return;
    if (!LC) {
      el.innerHTML = '<div class="page-empty">가계부 계산기를 불러오지 못했어요. 앱을 완전히 닫았다 다시 열어 주세요.</div>';
      return;
    }
    const v = S.ledger.view;
    el.innerHTML =
      `<div id="lgBody">${v === 'calendar' ? lgCalShellHtml() : lgChartHtml()}</div>` +
      lgDockHtml(v);
    bindLedgerPage(el);
    if (v === 'calendar') renderLedgerCal();
    else rollChartTotal(el);
  }

const LG_ICON_CHART =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="4" y="12.4" width="3.6" height="8" rx="1.1"/><rect x="10.2" y="7.4" width="3.6" height="13" rx="1.1"/><rect x="16.4" y="3.8" width="3.6" height="16.6" rx="1.1"/></svg>';

const LG_ICON_CAL =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.4" y="5" width="17.2" height="15.4" rx="3.2"/><path d="M8 2.8v3.8M16 2.8v3.8M3.4 9.6h17.2"/><path d="M7.8 13.4h2M11 13.4h2M14.2 13.4h2M7.8 16.6h2M11 16.6h2"/></svg>';

const LG_ICON_BOX =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.2 20 7.4v9.2l-8 4.2-8-4.2V7.4l8-4.2Z"/><path d="m4.2 7.6 7.8 4.1 7.8-4.1M12 11.7v9"/></svg>';

const TRUCK_ICON =
    '<svg class="truck" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.6 6.4h9.2c.4 0 .7.3.7.7v6.6H2.6a.7.7 0 0 1-.7-.7V7.1c0-.4.3-.7.7-.7Z" fill="currentColor"/><path d="M12.9 9.3h3.5c.2 0 .5.1.6.3l2.9 2.9c.2.2.3.4.3.6v.6c0 .3-.3.6-.6.6h-6.7V9.3Z" fill="currentColor" opacity=".68"/><circle cx="6.4" cy="16.3" r="1.75" fill="currentColor"/><circle cx="17" cy="16.3" r="1.75" fill="currentColor"/></svg>';

function lgDockHtml(v){

    return `<div class="lg-dock" role="group" aria-label="가계부 보기 전환·지출 추가">
      <div class="lg-seg lg-dock-seg" role="group" aria-label="가계부 보기">
        <button type="button" data-lgview="chart" class="${v === 'chart' ? 'on' : ''}" aria-pressed="${v === 'chart'}" aria-label="통계 차트" title="통계 차트">${LG_ICON_CHART}</button>
        <button type="button" data-lgview="calendar" class="${v === 'calendar' ? 'on' : ''}" aria-pressed="${v === 'calendar'}" aria-label="달력 보기" title="달력 보기">${LG_ICON_CAL}</button>
      </div>
      <button type="button" class="lg-fab" id="lgAddTop" aria-label="지출 추가" title="지출 추가">${PLUS_SVG}</button>
    </div>`;
  }

function lgChartHtml(){
    const L = S.ledger;
    const entries = LC.filterEntries(S.ledgerEntries, {
      period: L.period, today: TODAY, cats: L.cats, places: L.places, noShip: L.noShip
    });
    const both = lgSums(entries);
    const total = lgPrimary(both);
    const other = lgOther(both);
    const rows = lgGroups(entries);
    const activeFilters = L.cats.length + L.places.length + (L.noShip ? 1 : 0);

    const filterPanel = !L.filterOpen ? '' :
      `<div class="lg-filter">
        <div class="lg-frow"><span class="fgl">금액</span>
          <div class="lg-switch" role="group" aria-label="금액 기준">
            <button type="button" data-lgmode="expense" class="${!L.net ? 'on' : ''}">총 지출</button>
            <button type="button" data-lgmode="net" class="${L.net ? 'on' : ''}">순지출 <small>판매 차감</small></button>
          </div>
        </div>
        <div class="lg-frow"><span class="fgl">묶어보기</span>
          <div class="lg-switch" role="group" aria-label="묶어보기">
            <button type="button" data-lgby="liver" class="${!L.byUnit ? 'on' : ''}">라이버별</button>
            <button type="button" data-lgby="unit" class="${L.byUnit ? 'on' : ''}">유닛별</button>
          </div>
        </div>
        <div class="lg-frow"><span class="fgl">보기</span>
          <div class="lg-chips">
            <button type="button" class="cpill${L.noShip ? ' on' : ''}" data-lgnoship="1" aria-pressed="${L.noShip ? 'true' : 'false'}">배송비 제외</button>
          </div>
        </div>
        <div class="lg-frow"><span class="fgl">카테고리</span>
          <div class="lg-chips">${lgCats().map(c => `<button type="button" class="cpill ${L.cats.includes(c) ? 'on' : ''}" data-lgcat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        </div>
        <div class="lg-frow"><span class="fgl">구매처</span>
          <div class="lg-chips">${lgPlaces().map(p => `<button type="button" class="cpill ${L.places.includes(p) ? 'on' : ''}" data-lgplace="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        </div>
      </div>`;

    const donut = rows.length && total > 0
      ? lgDonutSvg(rows, total, other)
      : `<div class="lg-donut-empty">${S.ledgerEntries.length ? '이 기간에 쓴 기록이 없어요' : '아직 기록이 없어요.<br><b class="ic-inline">' + PLUS_SVG + '</b>로 첫 지출을 넣어 보세요'}</div>`;

    lgChartShown = { cur: lgCur(), total };
    const head = L.byUnit ? '유닛별 지출' : '라이버별 지출';
    const list = rows.length
      ? rows.map(r => lgRowHtml(r, total, other)).join('')
      : `<div class="lg-empty-row">${S.ledgerEntries.length ? '기간이나 필터를 바꿔 보세요' : '기록을 넣으면 최애별로 나눠 보여 드려요'}</div>`;

    return `<div class="lg-toolbar">
        <div class="lg-period" role="group" aria-label="기간">
          <button type="button" data-lgperiod="month" class="${L.period === 'month' ? 'on' : ''}">이번 달</button>
          <button type="button" data-lgperiod="year" class="${L.period === 'year' ? 'on' : ''}">올해</button>
          <button type="button" data-lgperiod="all" class="${L.period === 'all' ? 'on' : ''}">전체</button>
        </div>
        <button type="button" class="lg-filter-btn${L.filterOpen ? ' on' : ''}" id="lgFilterBtn">필터${activeFilters ? `<i>${activeFilters}</i>` : ''}<span class="lg-far${L.filterOpen ? ' up' : ''}" aria-hidden="true">${CHEV_D_SVG}</span></button>
      </div>
      ${filterPanel}
      <div class="lg-card">
        <div class="lg-card-top">
          <span>${esc(lgPeriodLabel())} ${L.net ? '순지출' : '지출'}${L.byUnit ? ' · 유닛별' : ''}</span>
          <div class="lg-cur" role="group" aria-label="통화 바꾸기">
            ${LC.CUR.map(c => `<button type="button" data-lgcur="${c}" class="${lgCur() === c ? 'on' : ''}" aria-pressed="${lgCur() === c}" aria-label="${c === 'JPY' ? '엔화' : c === 'KRW' ? '원화' : '달러'}">${LC.SYMBOL[c]}</button>`).join('')}
          </div>
        </div>
        <div class="lg-total">${esc(lgMoney(total))}</div>
        <div class="lg-total-sub">약 ${esc(LC.money(lgOther(both), lgOtherCur()))} · ${entries.length}건</div>
        ${donut}
      </div>
      ${lgCommonBarHtml()}
      <div class="lg-list-sec">
        <div class="lg-list-head"><h3>${esc(head)}</h3><span>${L.byUnit ? '라이버를 유닛으로 묶었어요' : '지출순'}</span></div>
        <div class="lg-rows">${list}</div>
      </div>`;
  }

function lgDonutSvg(rows, total, other){
    const arcs = LC.donut(rows);
    const C = 2 * Math.PI * 46;
    let svg = '';
    arcs.forEach(a => {
      const len = (a.end - a.start) * C;
      const gap = a.pct >= 4 ? Math.min(2.4, len * 0.14) : 0;
      const dash = Math.max(0.6, len - gap);
      svg += `<circle cx="60" cy="60" r="46" fill="none" stroke="${esc(lgLiverInfo(a.key).color)}" stroke-width="17"
        stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}"
        stroke-dashoffset="${(-a.start * C).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
    });
    return `<div class="lg-donut">
      <svg viewBox="0 0 120 120" role="img" aria-label="최애별 지출 비율">
        <circle cx="60" cy="60" r="46" fill="none" stroke="var(--bg2)" stroke-width="17"/>
        ${svg}
      </svg>
      <div class="lg-donut-mid">
        <span>${arcs.length}명 합산</span>
        <b>${esc(LC.shortAmount(total, lgCur()))}</b>
      </div>
    </div>`;
  }

function lgRowHtml(r, total, otherTotal){
    const info = lgLiverInfo(r.key);
    const pct = total > 0 ? (Math.max(0, r.value) / total) * 100 : 0;
    const open = S.ledger.openBucket !== null && S.ledger.openBucket !== undefined && S.ledger.openBucket === r.key;
    const otherCur = lgOtherCur();
    const approx = total > 0 ? otherTotal * (Math.max(0, r.value) / total) : 0;
    const av = `<i style="background:${esc(info.color)}">${esc((info.name || '?').slice(0, 1))}</i>` +
      (info.avatar ? `<img src="${esc(safeImgUrl(info.avatar))}" alt="" referrerpolicy="no-referrer" data-imgerr="retry">` : '');

    let detail = '';
    if (open) {
      const valueOf = e => LC.valueIn(e, lgCur());
      const lines = r.entries.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || b.id || '').localeCompare(String(a.createdAt || a.id || ''))).map(e => {
        const n = e.livers.length;
        const shares = LC.liverShares(e, valueOf);
        const extras = LC.extraValueIn(e, lgCur(), {excludeShipping: S.ledger.noShip});
        let value = 0;
        let inUnit = 0;
        if (r.key === LC.COMMON_KEY) {

          value = valueOf(e) + extras.total;
        } else if (r.key === '') {

          value = (n ? 0 : valueOf(e)) + extras.total;
        } else {
          shares.forEach(s => {
            const k = S.ledger.byUnit ? lgUnitKey(s.key) : lgCanonKey(s.key);
            if (k === r.key) { value += s.value; inUnit++; }
          });
        }
        const frac = n && inUnit ? (S.ledger.byUnit ? inUnit / n : 1 / n) : 1;
        return {e, n, inUnit, frac, split: !!e.splits, value, extras};
      });
      const shown = lines.map(l => Math.round(l.value));

      const saleSum = lines.reduce((a, l, i) => a + (l.e.kind === 'sale' ? shown[i] : 0), 0);
      const base = lines.reduce((a, l, i) => a + (l.e.kind === 'sale' ? 0 : shown[i]), 0) - (lgMode() === 'net' ? saleSum : 0);
      const gap = Math.round(r.value) - base;
      if (gap && lines.length) {
        let pick = -1;
        lines.forEach((l, i) => {
          if (l.e.kind === 'sale') return;
          if (pick < 0 || Math.abs(shown[i]) > Math.abs(shown[pick])) pick = i;
        });
        if (pick < 0) pick = 0;
        shown[pick] += gap;
      }
      detail = `<div class="lg-detail">${lines.map((l, i) => `
        <button type="button" class="lg-dline" data-lgedit="${esc(l.e.id)}">
          <span class="d">${esc(l.e.date.slice(5).replace('-', '.'))}</span>
          <span class="t">${esc(l.e.title || '이름 없는 기록')}${l.e.kind === 'sale' ? ' <b class="sale">판매</b>' : ''}${!l.split && l.frac < 1 ? ` <i class="lg-share" title="${l.n}명이 나눠 낸 금액">${l.inUnit || 1}/${l.n}</i>` : (l.split ? ' <i class="lg-share" title="직접 입력한 금액">직접</i>' : '')}${l.extras.ship ? ' <i class="lg-share" title="현지·해외 배송비">+배송비</i>' : ''}${l.extras.fee ? ' <i class="lg-share" title="수수료">+수수료</i>' : ''}</span>
          <span class="a">${esc((l.e.kind === 'sale' ? '-' : '') + LC.money(Math.abs(shown[i]), lgCur()))}</span>
        </button>`).join('')}
        <div class="lg-dmore">${r.count}건${r.value > 0 && r.sale > 0 ? ` · 판매 ${esc(LC.money(r.sale, lgCur()))} 차감` : ''}</div>
      </div>`;
    }
    return `<div class="lg-rblock${open ? ' open' : ''}">
      <button type="button" class="lg-row" data-lgbucket="${esc(r.key)}" aria-expanded="${open}">
        <span class="lg-av">${av}</span>
        <span class="lg-rmain">
          <span class="lg-rname">${esc(info.name)}</span>
          <span class="lg-rsub">약 ${esc(LC.money(approx, otherCur))} · ${r.count}건</span>
          <span class="lg-gauge"><i style="width:${Math.max(2, Math.min(100, pct)).toFixed(1)}%;background:${esc(info.color)}"></i></span>
        </span>
        <span class="lg-ramt">
          <b>${esc(lgMoney(r.value))}</b>
          <em>${pct > 0 && pct < 1 ? '&lt;1' : Math.round(pct)}%</em>
        </span>
      </button>
      ${detail}
    </div>`;
  }

function lgCalShellHtml(){
    return `<div class="lg-cal-sticky-scope"><div class="lg-cal-head">
        <div class="lg-mnav">
          <button type="button" class="ym-btn" id="lgPrevM" aria-label="이전">${CHEV_L_SVG}</button>
          <button type="button" class="lg-ym" id="lgYmBtn" aria-label="연·월 선택"><b id="lgYmLabel"></b></button>
          <button type="button" class="ym-btn" id="lgNextM" aria-label="다음">${CHEV_R_SVG}</button>
          <div class="seg zoom-pill lg-zoom" id="lgZoomSeg" role="group" aria-label="월 보기 · 연 보기">
            <button type="button" class="mode-btn" data-lgzoom="month" aria-pressed="true">月</button>
            <button type="button" class="mode-btn" data-lgzoom="year" aria-pressed="false">年</button>
          </div>
        </div>
        <div class="lg-cal-sub">
          <span class="lg-cal-total" id="lgCalTotal"></span>
          <button type="button" class="lg-cpill" id="lgCommonPill" aria-label="미분류 유닛 공통" hidden></button>
          <button type="button" class="lg-ship" id="lgShipBtn" aria-label="배송 대기" hidden></button>
        </div>
      </div>
      <div class="lg-calbox" id="lgCalBox"><div id="lgCalInner" class="lg-cal"></div></div>
      <div class="lg-cal-foot"><span id="lgTodayLegend"></span></div></div>
      <div id="lgDayBox"></div>`;
  }

function lgCalEntries(){
    return S.ledger.noShip ? S.ledgerEntries.filter(e => !LC.isShipEntry(e)) : S.ledgerEntries;
  }

export function renderLedgerCal(){
    const inner = $('lgCalInner');
    if (!inner) return;
    const L = S.ledger;
    const yearView = L.lgZoom === 'year';
    const ym = L.calMonth;
    const year = String(ym).slice(0, 4);

    inner.className = yearView ? 'lg-year' : 'lg-cal';
    inner.innerHTML = yearView ? lgYearHtml(year) : lgMonthHtml();

    const label = $('lgYmLabel');
    if (label) label.textContent = yearView ? `${year}년` : String(ym).replace('-', '.');
    const ymBtn = $('lgYmBtn');
    if (ymBtn) ymBtn.setAttribute('aria-label', yearView ? `${year}년 — 연·월 선택` : `${String(ym).replace('-', '.')} — 연·월 선택`);

    const seg = $('lgZoomSeg');
    if (seg) seg.querySelectorAll('[data-lgzoom]').forEach(b => {
      const on = b.dataset.lgzoom === (yearView ? 'year' : 'month');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    const todayLegend = $('lgTodayLegend');
    if (todayLegend) {
      const atNow = yearView ? year === TODAY.slice(0, 4) : ym === TODAY.slice(0, 7);
      todayLegend.innerHTML = atNow
        ? `<span class="lg-today-now" aria-hidden="true"><i></i>오늘</span>`
        : `<button type="button" class="lg-today on" id="lgTodayBtn" aria-label="오늘로 돌아오기" title="오늘로 돌아오기"><span class="lg-today-ico" aria-hidden="true">${REFRESH_SVG}</span>오늘</button>`;
    }

    const totalEl = $('lgCalTotal');
    if (totalEl) {
      const scope = lgCalEntries().filter(e => e.date && (yearView ? String(e.date).slice(0, 4) === year : String(e.date).slice(0, 7) === ym));
      const sum = LC.sums(scope, lgValue, 'net').total;
      totalEl.innerHTML = `${yearView ? esc(year + '년') : Number(ym.slice(5, 7)) + '월'} 합계 <b>${esc(lgMoney(sum))}</b>`;
      const b = totalEl.querySelector('b');
      const prev = lgRoll.cal;
      const cur = lgCur();
      const from = (prev && prev.cur === cur) ? prev.total : sum;
      if (b) rollNumber(b, from, sum, { format: v => LC.money(v, cur) });
      lgRoll.cal = { cur, total: sum };
    }

    const cPill = $('lgCommonPill');
    if (cPill) {
      const todo = lgCommonUnassigned();
      cPill.hidden = !todo.length;
      cPill.innerHTML = todo.length ? `미분류 <b>${todo.length}</b>` : '';
      cPill.setAttribute('aria-label', `미분류 유닛 공통 ${todo.length}건 — 분류하기`);
      cPill.title = '유닛 공통 분류하기';
    }

    const shipBtn = $('lgShipBtn');
    if (shipBtn) {

      const pending = LC.pendingShipments(S.ledgerEntries);
      shipBtn.hidden = !pending.length;
      shipBtn.className = 'lg-ship' + (pending.length ? ' on' : '');
      shipBtn.innerHTML = TRUCK_ICON + `<b>${pending.length}</b>`;
      shipBtn.setAttribute('aria-label', `배송 대기 ${pending.length}건 — 발송 예정 굿즈 열기`);
      shipBtn.title = '발송 예정 굿즈';
    }

    const dayBox = $('lgDayBox');
    if (dayBox) dayBox.innerHTML = yearView ? '' : lgDayHtml();
  }

function lgMonthHtml(){
    const L = S.ledger;
    const ym = L.calMonth;
    const grid = LC.monthGrid(ym);
    const dm = LC.dayMap(lgCalEntries(), lgValue);
    const day = L.day && L.day.slice(0, 7) === ym ? L.day : '';
    const dow = ['일', '월', '화', '수', '목', '금', '토'];

    const cells = grid.map(ds => {
      if (!ds) return '<span class="lg-cell out"></span>';
      const info = dm[ds];
      const val = info ? info.value : 0;
      const dots = info ? lgDayDots(info.entries) : '';
      const cls = ['lg-cell'];
      if (ds === TODAY) cls.push('today');
      if (ds === day) cls.push('sel');
      if (val) cls.push('has');
      return `<button type="button" class="${cls.join(' ')}" data-lgdate="${ds}" aria-label="${ds}">
        <span class="d">${Number(ds.slice(8, 10))}</span>
        ${dots ? `<span class="faces">${dots}</span>` : ''}
        ${val ? `<span class="amt${val < 0 ? ' neg' : ''}">${esc(LC.shortAmount(val, lgCur()))}</span>` : ''}
      </button>`;
    }).join('');

    return `<div class="lg-dow">${dow.map((d, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${d}</span>`).join('')}</div>
      <div class="lg-grid">${cells}</div>`;
  }

function lgYearHtml(year){
    const L = S.ledger;
    const dm = LC.dayMap(lgCalEntries(), lgValue);
    let peak = 0;
    Object.keys(dm).forEach(ds => {
      if (ds.slice(0, 4) !== year) return;
      peak = Math.max(peak, Math.max(0, dm[ds].value));
    });
    const shade = val => {
      if (!(val > 0)) return '';
      const ratio = peak > 0 ? val / peak : 0;
      const pct = ratio >= 0.62 ? 100 : ratio >= 0.32 ? 72 : ratio >= 0.12 ? 44 : 26;
      return `background:color-mix(in srgb,var(--accent) ${pct}%,transparent)`;
    };
    let h = '<div class="grass-months">';
    for (let m = 1; m <= 12; m++) {
      const mk = `${year}-${LC.pad2(m)}`;
      const lead = new Date(Number(year), m - 1, 1).getDay();
      const last = new Date(Number(year), m, 0).getDate();
      let cells = '', total = 0;
      for (let i = 0; i < lead; i++) cells += '<div class="g-cell empty"></div>';
      for (let d = 1; d <= last; d++) {
        const ds = `${mk}-${LC.pad2(d)}`;
        const info = dm[ds];
        const val = info ? Math.max(0, info.value) : 0;
        total += val;
        const cls = ['g-cell'];
        if (ds === TODAY) cls.push('today');
        const tip = `${Number(m)}월 ${d}일 · ${info ? info.count + '건 ' + LC.money(info.value, lgCur()) : '기록 없음'}`;
        cells += `<div class="${cls.join(' ')}" data-lgyday="${ds}" style="${shade(val)}" title="${esc(tip)}" aria-label="${esc(tip)}"></div>`;
      }
      h += `<div class="gm-card"><div class="gm-title" data-lgym="${mk}" role="button" tabindex="0" aria-label="${year}년 ${m}월 달력 열기">${m}월<i class="gm-go" aria-hidden="true">${CHEV_R_SVG}</i><span>${total ? esc(LC.shortAmount(total, lgCur())) : ''}</span></div><div class="gm-grid">${cells}</div></div>`;
    }
    h += '</div>';
    h += `<div class="grass-legend"><span>칸을 누르면 그날 지출 · 월 이름을 누르면 그 달 달력</span>` +
      `<div class="grass-scale">적음 <i style="background:var(--line)"></i>` +
      `<i style="background:color-mix(in srgb,var(--accent) 44%,transparent)"></i>` +
      `<i style="background:color-mix(in srgb,var(--accent) 72%,transparent)"></i>` +
      `<i style="background:var(--accent)"></i> 많음</div></div>`;
    return h;
  }

function lgDayHtml(){
    const L = S.ledger;
    const ym = L.calMonth;
    const day = L.day && L.day.slice(0, 7) === ym ? L.day : '';
    const entries = lgCalEntries()
      .filter(e => e.date && String(e.date).slice(0, 7) === ym && (!day || e.date === day))
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id)));
    const dow = ['일', '월', '화', '수', '목', '금', '토'];
    const label = day
      ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 (${dow[new Date(day + 'T00:00:00').getDay()]}) 내역`
      : `${Number(ym.slice(5, 7))}월 내역`;
    const cards = entries.length ? entries.map(e => lgEntryCardHtml(e)).join('') : `<div class="lg-empty-row">${day ? '이 날은 기록이 없어요' : '이 달은 기록이 없어요'}</div>`;
    const sum = entries.reduce((s, e) => s + (e.kind === 'sale' ? -1 : 1) * lgValue(e), 0);
    return `<div class="lg-day">
        <div class="lg-day-head"><b>${esc(label)}</b><span>${entries.length}건 · ${esc(lgMoney(sum))}</span></div>
        ${cards}
        ${day ? `<button type="button" class="lg-add-date" data-lgadd="${esc(day)}">${PLUS_SVG}<span>이 날짜에 지출 추가</span></button>` : ''}
      </div>`;
  }

export function clearLgSlide(){
    const el = $('lgCalInner');
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
    el.style.willChange = '';
  }

function lgDayDots(entries){
    const seen = [];

    if (entries.some(e => e.unassignedCommon)) seen.push('');
    entries.forEach(e => {
      (e.livers.length ? e.livers : ['']).forEach(k => {
        if (seen.includes(k)) return;
        seen.push(k);
      });
    });
    const shown = seen.slice(0, 3);
    const extra = seen.length - shown.length;
    return shown.map(k => {
      const info = lgLiverInfo(k);
      return info.avatar
        ? `<img src="${esc(safeImgUrl(info.avatar))}" alt="" referrerpolicy="no-referrer" data-imgerr="retry">`
        : `<i style="background:${esc(info.color)}"></i>`;
    }).join('') + (extra > 0 ? `<b>+${extra}</b>` : '');
  }

function lgEntryCardHtml(e){
    const isCommon = !!e.unassignedCommon;
    const cUnit = isCommon ? lgCommonUnitInfo(e).label : '';
    const info = isCommon ? '' : e.livers.map(k => lgLiverInfo(k).name).filter(Boolean).join(' · ');
    const ship = e.shipMonth ? ` · ${e.shipMonth} 발송${e.arrived ? ' (도착)' : ''}` : '';

    const exAll = LC.extraValueIn(e, lgCur(), {excludeShipping: false});
    const ex = LC.extraValueIn(e, lgCur(), {excludeShipping: S.ledger.noShip});
    const sub = isCommon
      ? [cUnit, ship].filter(Boolean).join('')
      : [info, ship].filter(Boolean).join('');
    const costBits = [];
    if (exAll.ship) costBits.push(`배송비 ${esc(LC.money(exAll.ship, lgCur()))}`);
    if (exAll.fee) costBits.push(`수수료 ${esc(LC.money(exAll.fee, lgCur()))}`);
    const costLine = costBits.length
      ? `본품 ${esc(LC.money(LC.valueIn(e, lgCur()), lgCur()))} + ${costBits.join(' + ')}${S.ledger.noShip && exAll.ship ? ' (합계에서 제외)' : ''}`
      : '';
    const amt = (e.kind === 'sale' ? '-' : '') + lgMoney(LC.valueIn(e, lgCur()) + ex.total);
    return `<div class="lg-entry${e.kind === 'sale' ? ' sale' : ''}">
      <div class="lg-e-top">
        ${e.place ? `<span class="lg-tag">${esc(e.place)}</span>` : ''}
        ${e.category ? `<span class="lg-tag cat">${esc(e.category)}</span>` : ''}
        ${isCommon ? '<span class="lg-tag common">유닛 공통 (미분류)</span>' : ''}
        ${e.kind === 'sale' ? '<span class="lg-tag sale">판매</span>' : ''}
        ${e.localShipping || e.intlShipping ? '<span class="lg-tag cost">+배송비</span>' : ''}
        ${e.fee ? '<span class="lg-tag cost">+수수료</span>' : ''}
        ${e.orderNo ? `<span class="lg-oid">주문 ${esc(e.orderNo)}</span>` : ''}
      </div>
      <div class="lg-e-title">${esc(e.title || '이름 없는 기록')}</div>
      ${sub ? `<div class="lg-e-sub">${esc(sub)}</div>` : ''}
      ${costLine ? `<div class="lg-e-cost">${costLine}</div>` : ''}
      <div class="lg-e-foot">
        <span>${e.groupTotal ? `공구 총 ${esc(LC.money(lgConvert(e.groupTotal, e.cur), lgCur()))} 중 내가 낸 금액` : (e.note ? esc(e.note) : '')}</span>
        <b>${esc(amt)}</b>
      </div>
      <div class="lg-e-act">
        ${isCommon ? `<button type="button" class="classify" data-lgclass="${esc(e.id)}">분류하기</button>` : ''}
        <button type="button" data-lgedit="${esc(e.id)}">수정</button>
        <button type="button" data-lgdel="${esc(e.id)}" class="del">삭제</button>
      </div>
    </div>`;
  }

function bindLedgerPage(el){
    el.onclick = e => {
      const t = e.target.closest('button, [data-lgview], [data-lgym], [data-lgyday]');
      if (!t || !el.contains(t)) return;
      if (t.dataset.lgview) { S.ledger.view = t.dataset.lgview; rerenderLedger(); return; }
      if (t.dataset.lgperiod) { S.ledger.period = t.dataset.lgperiod; rerenderLedger(); return; }
      if (t.id === 'lgFilterBtn') { S.ledger.filterOpen = !S.ledger.filterOpen; rerenderLedger(); return; }
      if (t.dataset.lgmode) { S.ledger.net = t.dataset.lgmode === 'net'; rerenderLedger(); return; }
      if (t.dataset.lgby) { S.ledger.byUnit = t.dataset.lgby === 'unit'; S.ledger.openBucket = null; rerenderLedger(); return; }
      if (t.dataset.lgnoship !== undefined) { S.ledger.noShip = !S.ledger.noShip; rerenderLedger(); return; }
      if (t.dataset.lgcat !== undefined) {
        const c = t.dataset.lgcat;
        S.ledger.cats = S.ledger.cats.includes(c) ? S.ledger.cats.filter(x => x !== c) : S.ledger.cats.concat(c);
        rerenderLedger(); return;
      }
      if (t.dataset.lgplace !== undefined) {
        const p = t.dataset.lgplace;
        S.ledger.places = S.ledger.places.includes(p) ? S.ledger.places.filter(x => x !== p) : S.ledger.places.concat(p);
        rerenderLedger(); return;
      }
      if (t.dataset.lgcur) {
        if (!LC.CUR.includes(t.dataset.lgcur) || t.dataset.lgcur === lgCur()) return;
        S.ledger.cur = t.dataset.lgcur; rerenderLedger(); return;
      }
      if (t.dataset.lgbucket !== undefined) {
        const k = t.dataset.lgbucket;
        S.ledger.openBucket = S.ledger.openBucket === k ? null : k;
        rerenderLedger(); return;
      }
      if (t.id === 'lgAddTop') { openLedgerSheet(null, S.ledger.view === 'calendar' ? (S.ledger.day || TODAY) : TODAY); return; }
      if (t.id === 'lgCommonBtn' || t.id === 'lgCommonPill') { openCommonClassSheet(); return; }
      if (t.dataset.lgclass) { openCommonClassSheet(t.dataset.lgclass); return; }
      if (t.dataset.lgdate) {
        S.ledger.day = S.ledger.day === t.dataset.lgdate ? '' : t.dataset.lgdate;
        saveLedgerView(); renderLedgerCal(); return;
      }

      if (t.dataset.lgyday) {
        const ds = t.dataset.lgyday;
        S.ledger.calMonth = ds.slice(0, 7);
        S.ledger.day = ds;
        S.ledger.lgZoom = 'month';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }

      if (t.dataset.lgym) {
        S.ledger.calMonth = t.dataset.lgym;
        S.ledger.day = '';
        S.ledger.lgZoom = 'month';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      if (t.dataset.lgzoom) {
        const z = t.dataset.lgzoom === 'year' ? 'year' : 'month';
        if (z === S.ledger.lgZoom) return;
        S.ledger.lgZoom = z;
        S.ledger.day = '';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      if (t.id === 'lgYmBtn') { openLgYmPicker(); return; }
      if (t.id === 'lgPrevM' || t.id === 'lgNextM') {
        const step = (S.ledger.lgZoom === 'year' ? 12 : 1) * (t.id === 'lgNextM' ? 1 : -1);
        S.ledger.calMonth = LC.addMonth(S.ledger.calMonth, step);
        S.ledger.day = '';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }

      if (t.id === 'lgTodayBtn') {
        S.ledger.calMonth = TODAY.slice(0, 7);
        S.ledger.day = TODAY;
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      if (t.id === 'lgShipBtn') { openShipSheet(); return; }
      if (t.dataset.lgadd) { openLedgerSheet(null, t.dataset.lgadd); return; }
      if (t.dataset.lgedit) { const rec = S.ledgerEntries.find(x => x.id === t.dataset.lgedit); if (rec) openLedgerSheet(rec); return; }
      if (t.dataset.lgdel) { removeLedgerEntry(t.dataset.lgdel, t); return; }
    };

    el.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const t = e.target.closest && e.target.closest('[data-lgym]');
      if (!t || !el.contains(t)) return;
      e.preventDefault();
      t.click();
    };
  }

export function removeLedgerEntry(id, btn){
    if (!id) return;
    if (btn && btn.dataset.armed !== '1') {
      btn.dataset.armed = '1';
      btn.textContent = '한 번 더';
      btn.style.color = 'var(--sun)';
      setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = '삭제'; btn.style.color = ''; } }, 3200);
      return;
    }
    S.ledgerEntries = S.ledgerEntries.filter(e => e.id !== id);
    const gone = S.ledgerMeta.gone || (S.ledgerMeta.gone = {});
    gone[id] = new Date().toISOString();
    S.ledgerMeta.deletedLedgerIds = Object.keys(gone);
    saveLedger();
    if (S.ledger.openBucket !== null && S.ledger.openBucket !== undefined) {
      const still = S.ledgerEntries.some(e => (e.livers.includes(S.ledger.openBucket)
        || (!e.livers.length && !e.unassignedCommon && S.ledger.openBucket === '')
        || (e.unassignedCommon && S.ledger.openBucket === LC.COMMON_KEY)));
      if (!still) S.ledger.openBucket = null;
    }
    renderLedgerPage();
    toast('기록을 지웠어요');
  }
