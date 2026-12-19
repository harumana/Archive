/**
 * Ledger entry sheet: creating and editing an expense, plus shipment splitting.
 */

import { SHORT_NAMES } from '../core/constants.js';
import { $, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import { LC } from '../core/ledger-core.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { normHex, paletteColor } from '../core/utils/color.js';
import { TODAY, esc } from '../core/utils/format.js';
import { safeImgUrl } from '../core/utils/url.js';
import { sheetHeadHtml } from './channels.js';
import { lgCats, lgCur, lgFetchRate, lgFullName, lgKeyForDictLiver, lgLiverInfo, lgPlaces, lgRateFor, lgUnitMemberKeys, lgUsdRateFor, removeLedgerEntry } from './ledger.js';
import { closeSheet } from './sheet.js';
import { isSubChannel, shortName, tabName } from '../services/channel-model.js';
import { liverOwnChannelOf, dictUnitForChannel } from '../services/ledger-livers.js';
import { saveLedger, saveLedgerMeta, saveLedgerView } from '../services/ledger-store.js';
import { officialAvatarOf } from '../services/liver-colors.js';
import { LIVER_DICT, dictLabel, dictSearch, isRetiredLiver } from '../services/liver-dict.js';
import { normName } from '../services/x-post.js';
import { requestLedgerRender } from '../core/bus.js';

export function lvCandidates(q){
  const nq = normName(q || '');
  const out = [];
  const seen = new Set();

  const push = c => {
    if (!c || seen.has(c.key)) return;
    const matched = !!c.matched;
    if (!matched && nq && !normName(c.name + ' ' + (c.ja || '') + ' ' + c.key + ' ' + (c.alias || '')).includes(nq)) return;
    seen.add(c.key);
    out.push({key: c.key, name: c.name, ja: c.ja || '', color: c.color, avatar: c.avatar || '',
      blurb: c.blurb || '', sub: c.sub || ''});
  };
  const addChannel = (c, sub, matched) => push({
    key: c.id, name: lgFullName(c), ja: c.ja || '',
    color: normHex(c.color) || paletteColor(c.id), avatar: c.avatar || '',
    blurb: '내 채널', sub: sub || '', alias: tabName(c) + ' ' + shortName(c), matched: !!matched
  });

  /* A dictionary unit's one row in the liver search: 'FAC2RS' (unit name only).
     The unit channel and the unit-common row are the same single item. */
  const addUnit = u => {
    if (!u) return;
    const key = 'commonunit:' + u.key;
    if (seen.has(key)) return;
    seen.add(key);
    const label = dictLabel(u, true);
    out.push({key, name: label, ja: '', color: normHex(u.color) || paletteColor(key),
      avatar: u.avatar || '', blurb: '나중에 분류', sub: '유닛 공통', matched: true, commonUnit: label});
  };

  const unitOf = l => (l && l.units && l.units.length ? LIVER_DICT.unitByKey.get(l.units[0]) : null);
  if (nq) {

    dictSearch(q, 'unit').slice(0, 2).forEach(addUnit);
    dictSearch(q, 'unit').slice(0, 2).forEach(u => {
      const sub = dictLabel(u, true);
      (u.members || []).forEach(k => {
        const l = LIVER_DICT.liverByKey.get(k);
        if (!l || isRetiredLiver(l)) return;
        const mine = liverOwnChannelOf(l);
        if (mine) addChannel(mine, sub, true);
        else push({
          key: 'off:' + l.ja, name: l.ko || l.ja, ja: l.ja,
          color: normHex(l.color) || paletteColor(l.key), avatar: l.avatar || '',
          blurb: '니지산지', sub, matched: true
        });
      });
    });
    const chNames = new Set();
    S.channels.forEach(c => {
      if (!c) return;
      [c.name, c.ja, SHORT_NAMES[c.id], c.alias].filter(Boolean).forEach(n => chNames.add(normName(n)));
    });

    dictSearch(q, 'liver').forEach(l => {
      if (isRetiredLiver(l)) return;
      const mine = liverOwnChannelOf(l);
      if (mine) { addChannel(mine, unitOf(l) ? dictLabel(unitOf(l), true) : '', true); return; }
      /* 라이버의 유튜브 아이디가 유닛 채널의 것이거나 여러 라이버가 나눠 쓰면(팍퇴르즈) 개인 키로 남긴다. */
      if (chNames.has(normName(l.ja)) || chNames.has(normName(l.ko))) return;
      const unit = unitOf(l);
      push({
        key: 'off:' + l.ja, name: l.ko || l.ja, ja: l.ja,
        color: normHex(l.color) || paletteColor(l.key), avatar: l.avatar || '',
        blurb: '니지산지', sub: unit ? dictLabel(unit, true) : '', matched: true
      });
    });
  }
  /* 내 채널 — 사전 유닛과 이어지는 유닛 채널(facs 등)은 위의 유닛 항목
     하나로 합치고 따로 내지 않는다. 검색어가 없을 때도 유닛 항목은 한 번만. */
  S.channels.forEach(c => {
    if (!c || c.id === 'collab' || isSubChannel(c)) return;
    const u = dictUnitForChannel(c, LIVER_DICT);
    if (u) {
      if (seen.has('commonunit:' + u.key)) return;
      if (nq) {
        const text = [lgFullName(c), c.name, c.ja, c.alias, c.id, SHORT_NAMES[c.id], tabName(c), shortName(c)]
          .filter(Boolean).map(normName).join(' ');
        if (!text.includes(nq)) return;
      }
      addUnit(u);
      return;
    }
    addChannel(c, '');
  });
  Object.keys(S.ledgerMeta.livers || {}).forEach(k => {
    const m = S.ledgerMeta.livers[k];
    push({key: k, name: m.name || k, ja: m.ja || '', color: normHex(m.color) || paletteColor(k), avatar: m.avatar || '', blurb: '내가 추가'});
  });

  return out.slice(0, 40);
}

/* 유닛을 고르면 그 유닛 멤버 키들을 칩에 바로 채운다 (1/N). 이미 그 유닛
   멤버 전원이 들어가 있으면 다시 눌러 해제한다. */
export function unitPickLivers(current, unitKeys){
  const cur = Array.isArray(current) ? current : [];
  const uk = Array.isArray(unitKeys) ? unitKeys.filter(Boolean) : [];
  if (!uk.length) return cur.slice();
  const allOn = cur.length === uk.length && uk.every(k => cur.includes(k));
  return allOn ? cur.filter(k => !uk.includes(k)) : uk.slice();
}

export function openLedgerSheet(entry, presetDate){
    if (!sheetBody) return;
    const nowIso = new Date().toISOString();
    const d = entry ? Object.assign({}, entry) : {
      id: '', date: presetDate || TODAY, title: '', amount: '', cur: lgCur(),
      rate: lgRateFor(presetDate || TODAY) || LC.DEFAULT_JPY_KRW,
      usdRate: lgUsdRateFor(presetDate || TODAY) || LC.DEFAULT_USD_KRW,
      kind: 'expense', livers: [], category: '굿즈', place: '',
      shipMonth: '', arrived: false, note: '', orderNo: '', groupTotal: 0,
      unassignedCommon: false, commonUnit: '',
      createdAt: '', updatedAt: ''
    };
    d.livers = Array.isArray(d.livers) ? d.livers.slice() : [];
    if (!(Number(d.usdRate) > 0)) d.usdRate = LC.DEFAULT_USD_KRW;
    let rateTouched = !!entry;
    let rateMsg = '';

    const cur = LC.CUR.includes(d.cur) ? d.cur : 'JPY';

    const catChips = lgCats().filter(c => !LC.SHIP_CATS.includes(c));
    if (d.category && LC.SHIP_CATS.includes(d.category) && !catChips.includes(d.category)) catChips.push(d.category);
    const placeChips = lgPlaces();

    sheetBody.innerHTML =
      sheetHeadHtml(entry ? '지출 수정' : '지출 추가', '') +
      `<div class="lg-form">
        <div class="lg-switch wide" id="lgKind" role="group" aria-label="지출/판매">
          <button type="button" data-kind="expense" class="${d.kind !== 'sale' ? 'on' : ''}">지출</button>
          <button type="button" data-kind="sale" class="${d.kind === 'sale' ? 'on' : ''}">판매 <small>순지출에서 빼요</small></button>
        </div>
        ${entry ? '' : `<div class="lg-paste">
          <button type="button" class="lg-paste-toggle" id="lgPasteToggle" aria-expanded="false" aria-controls="lgPasteBox">주문내역 복붙</button>
          <div class="lg-paste-box" id="lgPasteBox" hidden>
            <textarea id="lgPasteText" class="f-in sm" rows="3" placeholder="주문 메일·결제 내역을 그대로 붙여넣어 주세요"></textarea>
            <div class="lg-paste-act"><span id="lgPasteMsg"></span><button type="button" class="btn-mini" id="lgPasteGo">자동 채우기</button></div>
          </div>
        </div>`}
        <div class="form-row">
          <div class="form-group"><label for="lgDate">날짜</label>
            <input id="lgDate" class="f-in sm" type="date" value="${esc(d.date)}"></div>
          <div class="form-group"><label for="lgAmount">금액</label>
            <div class="lg-amt">
              <div class="lg-cur-sw" id="lgCurSw" role="group" aria-label="통화">
                ${LC.CUR.map(c => `<button type="button" data-cur="${c}" class="${cur === c ? 'on' : ''}" aria-label="${c === 'JPY' ? '엔화' : c === 'KRW' ? '원화' : '달러'}">${LC.SYMBOL[c]}</button>`).join('')}
              </div>
              <input id="lgAmount" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" value="${d.amount === '' ? '' : esc(String(d.amount))}">
            </div>
          </div>
        </div>
        <div class="form-group"><label for="lgTitle">품목</label>
          <input id="lgTitle" class="f-in sm" type="text" value="${esc(d.title || '')}" placeholder="예: 니지타운 마스코트 3종" enterkeyhint="done"></div>

        <div class="lg-shipfee" id="lgShipFee" aria-label="부대비용 (선택)">
          <div class="fee">
            <span class="fee-lbl">현지배송</span>
            <div class="fee-in">
              <input id="lgShipFeeLocal" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" aria-label="현지배송비"
                value="${d.localShipping ? esc(String(d.localShipping.amount)) : ''}">
              <button type="button" class="curbtn" data-feecur="local" aria-label="현지배송비 통화">${LC.SYMBOL[(d.localShipping && d.localShipping.currency) || 'JPY'] || '¥'}</button>
            </div>
          </div>
          <div class="fee">
            <span class="fee-lbl">해외배송</span>
            <div class="fee-in">
              <input id="lgShipFeeIntl" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" aria-label="해외배송비"
                value="${d.intlShipping ? esc(String(d.intlShipping.amount)) : ''}">
              <button type="button" class="curbtn" data-feecur="intl" aria-label="해외배송비 통화">${LC.SYMBOL[(d.intlShipping && d.intlShipping.currency) || 'USD'] || '$'}</button>
            </div>
          </div>
          <div class="fee">
            <span class="fee-lbl">수수료</span>
            <div class="fee-in">
              <input id="lgShipFeeFee" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" aria-label="수수료"
                value="${d.fee ? esc(String(d.fee.amount)) : ''}">
              <button type="button" class="curbtn" data-feecur="fee" aria-label="수수료 통화">${LC.SYMBOL[(d.fee && d.fee.currency) || cur] || '¥'}</button>
            </div>
          </div>
        </div>

        <div class="form-group">
          <div class="fg-head"><label>라이버</label>
            <div class="lg-splitmode" id="lgSplitMode" role="group" aria-label="나누는 방법" hidden>
              <button type="button" data-splitmode="even">1/N</button>
              <button type="button" data-splitmode="manual">직접 입력</button>
            </div>
          </div>
          <div class="cf-chips" id="lgLvSel"></div>
          <div class="lg-splitbox" id="lgSplitBox" hidden></div>
          <div class="lg-lv-search">
            <input id="lgLvSearch" class="f-in sm" type="text" placeholder="라이버 이름 검색 (예: 마나 · 히바리)" autocomplete="off">
            <div class="lg-lv-list" id="lgLvList"></div>
          </div>
          <div class="lg-lv-new" id="lgLvNewBox" hidden>
            <input id="lgLvNewName" class="f-in sm" type="text" placeholder="라이버 이름">
            <input id="lgLvNewColor" type="color" value="${esc(paletteColor('new'))}" aria-label="라이버 색">
            <button type="button" id="lgLvNewSave" class="cc-btn yes">추가</button>
            <button type="button" id="lgLvNewCancel" class="cc-btn">✕</button>
          </div>
        </div>

        <div class="form-group"><label>카테고리</label>
          <div class="lg-chips" id="lgCatChips">
            ${catChips.map(c => `<button type="button" class="cpill ${d.category === c ? 'on' : ''}" data-cat-v="${esc(c)}">${esc(c)}</button>`).join('')}
            <button type="button" class="cpill lg-chip-plus" data-chip-add="cat">＋</button>
          </div>
          <div class="lg-chip-add" id="lgCatAdd" hidden><input class="f-in sm" id="lgCatAddIn" placeholder="카테고리 이름"><button type="button" class="cc-btn yes" data-chip-save="cat">추가</button></div>
        </div>

        <details class="memo-more" id="lgMore"${d.place ? ' open' : ''}>
          <summary>추가 옵션 <span class="mm-sub">구매처 · 공구 · 발송 예정월 · 메모</span></summary>
          <div class="mm-body">
            <div class="form-group"><label>구매처 <span class="fg-opt">비워도 돼요</span></label>
              <div class="lg-chips" id="lgPlaceChips">
                ${placeChips.map(c => `<button type="button" class="cpill ${d.place === c ? 'on' : ''}" data-place-v="${esc(c)}">${esc(c)}</button>`).join('')}
                <button type="button" class="cpill lg-chip-plus" data-chip-add="place">＋</button>
              </div>
              <input id="lgPlaceFree" class="f-in sm lg-place-free" type="text" list="lgPlaceList" autocomplete="off"
                placeholder="직접 입력 (라쿠텐 · 메루카리 · 훗타운 …)" value="${placeChips.includes(d.place) ? '' : esc(d.place || '')}">
              <datalist id="lgPlaceList">${placeChips.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
              <div class="lg-chip-add" id="lgPlaceAdd" hidden><input class="f-in sm" id="lgPlaceAddIn" placeholder="구매처 이름"><button type="button" class="cc-btn yes" data-chip-save="place">추가</button></div>
            </div>
            <div class="form-group"><label for="lgGroupTotal">공구 총액 <span class="fg-opt">내가 낸 금액만 위에 넣어요</span></label>
              <div class="lg-group">
                <input id="lgGroupTotal" class="f-in sm" type="number" inputmode="decimal" min="0" placeholder="총액" value="${d.groupTotal ? esc(String(d.groupTotal)) : ''}">
                <div class="lg-split" id="lgSplit">
                  <button type="button" data-split="2">1/2</button>
                  <button type="button" data-split="3">1/3</button>
                  <button type="button" data-split="4">1/4</button>
                </div>
              </div>
            </div>
            <div class="form-group"><label>발송 예정월 <span class="fg-opt">수주 굿즈</span></label>
              <div class="lg-ship-row">
                <select id="lgShipMonth" class="f-in sm"></select>
                <div class="lg-ship-parts" id="lgShipParts">
                  ${LC.SHIP_PARTS.map((p, i) => `<button type="button" class="cpill" data-part="${i}">${p}</button>`).join('')}
                  <button type="button" class="cpill" data-part="-1">지움</button>
                </div>
              </div>
            </div>
            <div class="form-group"><label for="lgOrder">주문번호</label>
              <input id="lgOrder" class="f-in sm" type="text" value="${esc(d.orderNo || '')}" placeholder="예: SN000014090965" autocomplete="off"></div>
            <div class="form-group"><label>환율 <span class="fg-opt">자동으로 채워요 · 필요할 때만</span></label>
              <div class="lg-rate" id="lgRateRow">
                <span>1엔 =</span>
                <input id="lgRate" class="f-in sm" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(String(d.rate || LC.DEFAULT_JPY_KRW))}">
                <span>원 ·</span>
                <span>1$ =</span>
                <input id="lgUsdRate" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" value="${esc(String(d.usdRate || LC.DEFAULT_USD_KRW))}">
                <span>원</span>
              </div>
            </div>
            <div class="form-group"><label for="lgNote">메모</label>
              <textarea id="lgNote" class="f-in sm" rows="2" placeholder="한 줄 메모">${esc(d.note || '')}</textarea></div>
          </div>
        </details>

        <div class="cf-actions">
          <button type="button" class="btn-primary" id="lgSave">${entry ? '저장' : '추가'}</button>
          <button type="button" class="btn-sec" id="lgCancel" style="width:auto;padding:0 16px;display:inline-flex;align-items:center;margin-top:0">취소</button>
        </div>
        ${entry ? '<button type="button" class="ed-reset" id="lgDelBtn">이 기록 삭제</button>' : ''}
      </div>`;

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const dateIn = $('lgDate'), amtIn = $('lgAmount'), titleIn = $('lgTitle'), rateIn = $('lgRate'), usdRateIn = $('lgUsdRate');
    const rateMsgEl = $('lgRateMsg');
    const setRateMsg = text => { if (rateMsgEl) rateMsgEl.textContent = text; };

    const shipSel = $('lgShipMonth');
    (function fillShip(){
      const parts = LC.parseShipMonth(d.shipMonth);
      const base = new Date();
      let opts = '<option value="">없음</option>';
      for (let i = 0; i < 18; i++) {
        const dd = new Date(base.getFullYear(), base.getMonth() + i, 1);
        const ym = `${dd.getFullYear()}-${LC.pad2(dd.getMonth() + 1)}`;
        opts += `<option value="${ym}"${parts && parts.ym === ym ? ' selected' : ''}>${ym.replace('-', '.')}</option>`;
      }
      shipSel.innerHTML = opts;
      if (parts) {
        if (!shipSel.value) shipSel.value = parts.ym;
        $('lgShipParts').querySelectorAll('[data-part]').forEach(b => {
          b.classList.toggle('on', Number(b.dataset.part) === parts.part);
        });
      }
    })();

    function paintCurUI(){
      const sw = $('lgCurSw');
      if (sw) sw.querySelectorAll('[data-cur]').forEach(x => x.classList.toggle('on', x.dataset.cur === d.cur));
    }
    function applyPastedOrder(text){
      const msgEl = $('lgPasteMsg');
      const parsed = LC.parseOrderText(text, LIVER_DICT.livers);
      const done = [];
      if (!text.trim()) { if (msgEl) msgEl.textContent = '붙여넣은 내용이 비어 있어요'; return; }
      if (parsed.date) { dateIn.value = parsed.date; done.push('날짜'); }
      if (parsed.cur) { d.cur = parsed.cur; paintCurUI(); }
      if (parsed.amount > 0) { amtIn.value = String(Math.round(parsed.amount * 100) / 100); done.push('금액'); }
      if (parsed.title) { titleIn.value = parsed.title; done.push('품목'); }
      if (parsed.orderNo) { const o = $('lgOrder'); if (o) o.value = parsed.orderNo; done.push('주문번호'); }
      if (parsed.place) {
        const free = $('lgPlaceFree');
        if (chipsPlaceIncludes(parsed.place)) { d.place = parsed.place; if (free) free.value = ''; }
        else { d.place = ''; if (free) free.value = parsed.place; }
        const box = $('lgPlaceChips');
        if (box) box.querySelectorAll('[data-place-v]').forEach(x => x.classList.toggle('on', x.dataset.placeV === d.place));
        const more = $('lgMore');
        if (more) more.open = true;
        done.push('구매처');
      }
      const feeLocal = $('lgShipFeeLocal'), feeIntl = $('lgShipFeeIntl');
      const shipCur = LC.CUR.includes(parsed.shipCur) ? parsed.shipCur : (LC.CUR.includes(parsed.cur) ? parsed.cur : 'JPY');
      if (parsed.localShip > 0 && feeLocal) { feeLocal.value = String(parsed.localShip); feeCur.local = shipCur; paintFeeCur('local'); done.push('현지배송비'); }
      if (parsed.intlShip > 0 && feeIntl) { feeIntl.value = String(parsed.intlShip); feeCur.intl = shipCur; paintFeeCur('intl'); done.push('해외배송비'); }
      if (parsed.livers && parsed.livers.length) {
        const keys = [];
        parsed.livers.forEach(l => {
          const key = lgKeyForDictLiver(l);
          if (key && !keys.includes(key)) keys.push(key);
        });
        d.livers = keys;
        d.splits = null; splitMode = 'even';
        renderLvSel(); renderLvList();
        done.push(`라이버 ${keys.length}명`);
      }
      if (done.length) {
        if (msgEl) msgEl.textContent = `${done.join(' · ')} 채움 — 확인하고 고쳐 주세요`;
        toast('주문내역에서 ' + done.join(' · ') + '을 채웠어요');
        dateIn.dispatchEvent(new Event('change'));
      } else if (msgEl) {
        msgEl.textContent = '읽을 수 있는 항목이 없었어요 — 직접 넣어 주세요';
      }
    }
    function chipsPlaceIncludes(v){
      return lgPlaces().includes(v);
    }
    const pasteToggle = $('lgPasteToggle');
    if (pasteToggle) {
      pasteToggle.onclick = () => {
        const box = $('lgPasteBox');
        const open = box.hidden;
        box.hidden = !open;
        pasteToggle.classList.toggle('on', open);
        pasteToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) { const ta = $('lgPasteText'); if (ta) ta.focus(); }
      };
      $('lgPasteGo').onclick = () => applyPastedOrder($('lgPasteText').value || '');
    }

    const selBox = $('lgLvSel'), listBox = $('lgLvList'), searchIn = $('lgLvSearch'), newBox = $('lgLvNewBox');

    let splitMode = (d.splits && Object.keys(d.splits).length) ? 'manual' : 'even';
    function splitInputs(){
      const box = $('lgSplitBox');
      return box ? Array.from(box.querySelectorAll('[data-split-in]')) : [];
    }

    function evenSplits(keys, total){
      const out = {};
      const ks = (keys || []).filter(Boolean);
      if (!ks.length) return out;
      const cents = Math.max(0, Math.round((Number(total) || 0) * 100));
      const each = Math.floor(cents / ks.length);
      ks.forEach((k, i) => { out[k] = (i === ks.length - 1 ? cents - each * (ks.length - 1) : each) / 100; });
      return out;
    }
    function readSplitValues(){
      const vals = {};
      let sum = 0;
      splitInputs().forEach(inp => {
        const v = Math.max(0, Math.round((Number(inp.value) || 0) * 100) / 100);
        vals[inp.dataset.splitIn] = v;
        sum += v;
      });
      return {vals, sum: Math.round(sum * 100) / 100};
    }
    function renderSplitFoot(){
      const foot = $('lgSpSum');
      if (!foot) return;
      const amount = Math.abs(Number(amtIn.value) || 0);
      const {sum} = readSplitValues();
      const diff = Math.round((amount - sum) * 100) / 100;
      if (!amount) { foot.textContent = ''; foot.classList.remove('bad'); return; }
      foot.textContent = diff === 0
        ? `합계 ${LC.money(sum, d.cur)}`
        : `합계 ${LC.money(sum, d.cur)} · ${diff > 0 ? '남음' : '넘음'} ${LC.money(Math.abs(diff), d.cur)}`;
      foot.classList.toggle('bad', diff !== 0);
    }
    function renderSplitUI(){
      const seg = $('lgSplitMode'), box = $('lgSplitBox');
      if (!seg || !box) return;
      const many = d.livers.length >= 2;
      seg.hidden = !many;
      if (!many) {
        splitMode = 'even';
        d.splits = null;
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      seg.querySelectorAll('[data-splitmode]').forEach(b => {
        const on = b.dataset.splitmode === splitMode;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (splitMode !== 'manual') {
        d.splits = null;
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      const amount = Math.abs(Number(amtIn.value) || 0);
      const hasAll = d.splits && d.livers.every(k => d.splits[k] !== undefined);
      const anyVal = d.splits && Object.keys(d.splits).some(k => Number(d.splits[k]) > 0);
      if (!hasAll) d.splits = anyVal ? (LC.fitSplits(d.splits || {}, d.livers, amount) || {}) : evenSplits(d.livers, amount);
      const vals = d.splits;
      box.hidden = false;
      box.innerHTML = d.livers.map(k => {
        const info = lgLiverInfo(k);
        return `<label class="lg-sp-row">
          <span class="nm"><i style="background:${esc(info.color)}"></i>${esc(info.name)}</span>
          <input class="f-in sm" data-split-in="${esc(k)}" type="number" inputmode="decimal" min="0" step="1" value="${vals[k] === undefined ? '' : esc(String(vals[k]))}" aria-label="${esc(info.name)} 금액">
        </label>`;
      }).join('') +
      `<div class="lg-sp-foot"><span id="lgSpSum"></span><button type="button" id="lgSpFix">총액에 맞추기</button></div>`;
      renderSplitFoot();
      const fix = $('lgSpFix');
      if (fix) fix.onclick = () => {
        const {vals: cur} = readSplitValues();
        d.splits = LC.fitSplits(cur, d.livers, Math.abs(Number(amtIn.value) || 0));
        renderSplitUI();
      };
      box.oninput = () => {
        const {vals: cur} = readSplitValues();
        d.splits = cur;
        renderSplitFoot();
      };
    }
    function renderLvSel(){
      if (d.unassignedCommon) {

        selBox.innerHTML = `<button type="button" class="cf-chip on" data-lv-common-off="1" style="--ch-c:var(--ink3)"><i class="dot" style="background:var(--ink3)"></i>${esc(d.commonUnit || '유닛')}<span class="x">✕</span></button><span class="cf-hint">차트의 유닛 공통 분류하기에서 나중에 나눠요</span>`;
        renderSplitUI();
        return;
      }
      selBox.innerHTML = d.livers.length
        ? d.livers.map(k => {
            const info = lgLiverInfo(k);
            return `<button type="button" class="cf-chip on" data-lv-off="${esc(k)}" style="--ch-c:${esc(info.color)}"><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}<span class="x">✕</span></button>`;
          }).join('')
        : '<span class="cf-hint">아직 고르지 않았어요 (기타로 들어갑니다)</span>';
      renderSplitUI();
    }
    function renderLvList(){
      const q = searchIn.value;
      const list = lvCandidates(q);
      const rows = list.length
        ? list.map(c => {
            const uk = c.commonUnit ? lgUnitMemberKeys(c.commonUnit) : [];
            const on = d.unassignedCommon
              ? (!!c.commonUnit && d.commonUnit === c.commonUnit)
              : (uk.length
                  ? (d.livers.length === uk.length && uk.every(k => d.livers.includes(k)))
                  : d.livers.includes(c.key));
            return `<button type="button" class="lg-lv${on ? ' on' : ''}${c.commonUnit ? ' lg-lv-common' : ''}" data-lv="${esc(c.key)}"${c.commonUnit ? ` data-cu="${esc(c.commonUnit)}"` : ''}>
              <span class="lg-lv-av"><i style="background:${esc(c.color)}"></i>${c.avatar ? `<img src="${esc(safeImgUrl(c.avatar))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-imgerr="hide">` : ''}</span>
              <span class="lg-lv-nm">${esc(c.name)}${c.ja || c.sub ? `<small>${esc([c.ja, c.sub].filter(Boolean).join(' · '))}</small>` : ''}</span>
              <span class="lg-lv-ck">${on ? '✓' : ''}</span>
            </button>`;
          }).join('')
        : `<div class="lg-lv-none">'${esc(q)}' 로 찾은 라이버가 없어요.<br>아래 <b>＋ 새 라이버</b>로 이름과 색을 직접 넣어 주세요.</div>`;
      listBox.innerHTML = rows + '<button type="button" class="lg-lv-newbtn" id="lgLvNewToggle">＋ 새 라이버 이름·색으로 추가</button>';
      const nbtn = $('lgLvNewToggle');
      if (nbtn) nbtn.onclick = () => {
        newBox.hidden = false;
        const nm = $('lgLvNewName');
        if (nm) { nm.value = searchIn.value.trim(); nm.focus(); }
      };
    }
    renderLvSel();
    renderLvList();
    listBox.hidden = true;

    if (S.lgLvOutside) document.removeEventListener('pointerdown', S.lgLvOutside, true);
    S.lgLvOutside = e => {
      if (!searchIn.isConnected) { document.removeEventListener('pointerdown', S.lgLvOutside, true); return; }
      const t = e.target;
      if (t && t.closest && t.closest('.lg-lv-search')) return;
      listBox.hidden = true;
    };
    document.addEventListener('pointerdown', S.lgLvOutside, true);

    selBox.onclick = e => {
      if (e.target.closest('[data-lv-common-off]')) {
        d.unassignedCommon = false;
        d.commonUnit = '';
        renderLvSel(); renderLvList();
        return;
      }
      const b = e.target.closest('[data-lv-off]');
      if (!b) return;
      d.livers = d.livers.filter(k => k !== b.dataset.lvOff);
      renderLvSel(); renderLvList();
    };
    function pickLiver(c){
      if (!c) return;
      const k = c.key;

      if (k.indexOf('commonunit:') === 0) {
        /* 유닛을 고르면 미분류로 두지 않고 현역 멤버 전원을 칩으로 바로 쪼개
           넣는다 (1/N). 금액 비율은 시트 아래 '직접 입력'으로 고칠 수 있다. */
        const unitKeys = lgUnitMemberKeys(c.commonUnit || '');
        if (unitKeys.length) {
          d.unassignedCommon = false;
          d.commonUnit = '';
          d.livers = unitPickLivers(d.livers, unitKeys);
          d.splits = null;
          splitMode = 'even';
          searchIn.value = '';
          listBox.hidden = true;
          renderLvSel(); renderLvList();
          return;
        }
        /* 사전에 현역 멤버가 없으면 예전 미분류 방식으로 */
        d.unassignedCommon = true;
        d.commonUnit = c.commonUnit || '';
        d.livers = [];
        d.splits = null;
        searchIn.value = '';
        listBox.hidden = true;
        renderLvSel(); renderLvList();
        return;
      }
      const adding = !d.livers.includes(k);
      if (adding) d.unassignedCommon = false;
      d.livers = adding ? d.livers.concat(k) : d.livers.filter(x => x !== k);
      renderLvSel();

      if (adding) { searchIn.value = ''; listBox.hidden = true; }
      renderLvList();
    }
    listBox.onclick = e => {
      const b = e.target.closest('[data-lv]');
      if (!b) return;
      pickLiver({key: b.dataset.lv, commonUnit: b.dataset.cu || ''});
    };
    searchIn.addEventListener('focus', () => { listBox.hidden = false; });
    searchIn.addEventListener('input', () => { listBox.hidden = false; renderLvList(); });
    searchIn.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      pickLiver(lvCandidates(searchIn.value)[0]);
    });

    const splitSeg = $('lgSplitMode');
    if (splitSeg) splitSeg.onclick = e => {
      const b = e.target.closest('[data-splitmode]');
      if (!b) return;
      const next = b.dataset.splitmode === 'manual' ? 'manual' : 'even';
      if (next === splitMode) return;
      splitMode = next;
      if (next === 'manual') d.splits = evenSplits(d.livers, Math.abs(Number(amtIn.value) || 0));
      else d.splits = null;
      renderSplitUI();
    };

    amtIn.addEventListener('input', () => {
      if (splitMode !== 'manual') return;
      const {sum} = readSplitValues();
      if (!sum && Math.abs(Number(amtIn.value) || 0) > 0) {
        d.splits = evenSplits(d.livers, Math.abs(Number(amtIn.value) || 0));
        renderSplitUI();
      } else renderSplitFoot();
    });

    if ($('lgLvNewCancel')) $('lgLvNewCancel').onclick = () => { newBox.hidden = true; };
    if ($('lgLvNewSave')) $('lgLvNewSave').onclick = () => {
      const nm = ($('lgLvNewName').value || '').trim();
      if (!nm) { toast('이름을 적어 주세요'); return; }
      const color = normHex($('lgLvNewColor').value) || paletteColor(nm);
      const key = 'c:' + normName(nm);
      const off = officialAvatarOf(nm);
      S.ledgerMeta.livers = Object.assign({}, S.ledgerMeta.livers || {}, {
        [key]: Object.assign({name: nm, color, updatedAt: new Date().toISOString()},
          off ? {ja: off.ja, avatar: off.avatar} : {})
      });
      if (Array.isArray(S.ledgerMeta.deletedLedgerLivers)) {
        S.ledgerMeta.deletedLedgerLivers = S.ledgerMeta.deletedLedgerLivers.filter(x => x !== key);
      }
      saveLedgerMeta(true);
      if (!d.livers.includes(key)) d.livers.push(key);
      newBox.hidden = true;
      searchIn.value = '';
      renderLvSel(); renderLvList();
      toast(`'${nm}' 라이버를 추가했어요`);
    };

    const kindBox = $('lgKind');
    kindBox.onclick = e => {
      const b = e.target.closest('[data-kind]');
      if (!b) return;
      d.kind = b.dataset.kind === 'sale' ? 'sale' : 'expense';
      kindBox.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('on', x.dataset.kind === d.kind));
    };

    function convertCur(amount, from, to){
      if (from === to) return amount;
      const jpyKrw = Number(rateIn.value) || LC.DEFAULT_JPY_KRW;
      const usdKrw = Number(usdRateIn.value) || LC.DEFAULT_USD_KRW;
      return LC.valueIn({amount, cur: from, rate: jpyKrw, usdRate: usdKrw}, to);
    }
    const roundCur = (v, cur) => cur === 'JPY' || cur === 'USD' ? Math.round(v * 100) / 100 : Math.round(v);
    const curSw = $('lgCurSw');
    curSw.onclick = e => {
      const b = e.target.closest('[data-cur]');
      if (!b) return;
      const next = b.dataset.cur;
      if (next === d.cur) return;
      const prevCur = d.cur;
      const amt = Number(amtIn.value) || 0;
      if (amt > 0) amtIn.value = String(roundCur(convertCur(amt, prevCur, next), next));

      if (d.splits) {
        const sp = {};
        Object.keys(d.splits).forEach(k => {
          sp[k] = roundCur(convertCur(Number(d.splits[k]) || 0, prevCur, next), next);
        });
        d.splits = sp;
        if (splitMode === 'manual') renderSplitUI();
      }
      d.cur = next;
      curSw.querySelectorAll('[data-cur]').forEach(x => x.classList.toggle('on', x.dataset.cur === d.cur));
    };

    const feeCur = {
      local: (d.localShipping && d.localShipping.currency) || 'JPY',
      intl: (d.intlShipping && d.intlShipping.currency) || 'USD',
      fee: (d.fee && d.fee.currency) || cur
    };
    const FEE_KEYS = ['local', 'intl', 'fee'];
    function paintFeeCur(which){
      const b = document.querySelector(`[data-feecur="${which}"]`);
      if (b) b.textContent = LC.SYMBOL[feeCur[which]] || '¥';
    }
    document.querySelectorAll('[data-feecur]').forEach(b => {
      b.onclick = () => {
        const which = FEE_KEYS.includes(b.dataset.feecur) ? b.dataset.feecur : 'local';
        feeCur[which] = LC.CUR[(LC.CUR.indexOf(feeCur[which]) + 1) % LC.CUR.length];
        paintFeeCur(which);
      };
    });
    FEE_KEYS.forEach(paintFeeCur);
    const FEE_INPUT = {local: 'lgShipFeeLocal', intl: 'lgShipFeeIntl', fee: 'lgShipFeeFee'};
    function readCosts(){
      const out = {};
      FEE_KEYS.forEach(k => {
        const inp = $(FEE_INPUT[k]);
        const amt = Math.abs(Number((inp || {}).value) || 0);
        if (amt > 0) out[k] = {amount: Math.round(amt * 100) / 100, currency: feeCur[k]};
      });
      return out;
    }

    const catChipBox = $('lgCatChips'), placeChipBox = $('lgPlaceChips');
    catChipBox.onclick = e => {
      const add = e.target.closest('[data-chip-add]');
      if (add) { $('lgCatAdd').hidden = false; $('lgCatAddIn').focus(); return; }
      const b = e.target.closest('[data-cat-v]');
      if (!b) return;
      d.category = b.dataset.catV;
      catChipBox.querySelectorAll('[data-cat-v]').forEach(x => x.classList.toggle('on', x.dataset.catV === d.category));
    };
    placeChipBox.onclick = e => {
      const add = e.target.closest('[data-chip-add]');
      if (add) { $('lgPlaceAdd').hidden = false; $('lgPlaceAddIn').focus(); return; }
      const b = e.target.closest('[data-place-v]');
      if (!b) return;
      d.place = b.dataset.placeV;
      placeChipBox.querySelectorAll('[data-place-v]').forEach(x => x.classList.toggle('on', x.dataset.placeV === d.place));
      const free = $('lgPlaceFree');
      if (free) free.value = '';
    };

    const placeFree = $('lgPlaceFree');
    if (placeFree) placeFree.addEventListener('input', () => {
      if (!placeFree.value.trim()) return;
      placeChipBox.querySelectorAll('[data-place-v]').forEach(x => x.classList.remove('on'));
    });
    function addCustomChip(kind, value){
      const v = (value || '').trim();
      if (!v) return;
      if (kind === 'cat') {
        S.ledgerMeta.categories = (S.ledgerMeta.categories || []).concat(v).filter((x, i, a) => a.indexOf(x) === i);
        d.category = v;
        saveLedgerMeta(true);
        catChipBox.innerHTML = lgCats().map(c => `<button type="button" class="cpill ${d.category === c ? 'on' : ''}" data-cat-v="${esc(c)}">${esc(c)}</button>`).join('') + '<button type="button" class="cpill lg-chip-plus" data-chip-add="cat">＋</button>';
        $('lgCatAdd').hidden = true;
      } else {
        S.ledgerMeta.places = (S.ledgerMeta.places || []).concat(v).filter((x, i, a) => a.indexOf(x) === i);
        d.place = v;
        saveLedgerMeta(true);
        placeChipBox.innerHTML = lgPlaces().map(c => `<button type="button" class="cpill ${d.place === c ? 'on' : ''}" data-place-v="${esc(c)}">${esc(c)}</button>`).join('') + '<button type="button" class="cpill lg-chip-plus" data-chip-add="place">＋</button>';
        $('lgPlaceAdd').hidden = true;
      }
    }
    ['cat', 'place'].forEach(kind => {
      const box = $(kind === 'cat' ? 'lgCatAdd' : 'lgPlaceAdd');
      const btn = box && box.querySelector('[data-chip-save]');
      if (btn) btn.onclick = () => addCustomChip(kind, $(kind === 'cat' ? 'lgCatAddIn' : 'lgPlaceAddIn').value);
    });
    ['lgCatAddIn', 'lgPlaceAddIn'].forEach(id => {
      const inp = $(id);
      if (!inp) return;
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        addCustomChip(id === 'lgCatAddIn' ? 'cat' : 'place', inp.value);
      });
    });

    $('lgSplit').onclick = e => {
      const b = e.target.closest('[data-split]');
      if (!b) return;
      const n = Number(b.dataset.split);
      const total = Number($('lgGroupTotal').value) || 0;
      if (!(total > 0)) { toast('공구 총액을 먼저 넣어 주세요'); return; }
      const share = d.cur === 'KRW' ? Math.round(total / n) : Math.round(total / n * 100) / 100;
      amtIn.value = String(share);
    };
    $('lgShipParts').onclick = e => {
      const b = e.target.closest('[data-part]');
      if (!b) return;
      const idx = Number(b.dataset.part);
      if (idx < 0) { shipSel.value = ''; d.shipMonth = ''; }
      $('lgShipParts').querySelectorAll('[data-part]').forEach(x => x.classList.toggle('on', Number(x.dataset.part) === idx && idx >= 0));
    };

    async function refreshRate(){
      const date = dateIn.value || TODAY;
      setRateMsg('환율 불러오는 중…');
      const got = await lgFetchRate(date);
      if (got.rate > 0 && !rateTouched) rateIn.value = String(Math.round(got.rate * 100) / 100);
      if (got.usdRate > 0 && !rateTouched) usdRateIn.value = String(Math.round(got.usdRate));
      setRateMsg(got.err ? '환율 못 불러옴 · 직접 고칠 수 있어요' : `${date.replace(/-/g, '.')} 환율`);
    }
    dateIn.addEventListener('change', () => { refreshRate(); });
    rateIn.addEventListener('input', () => { rateTouched = true; });
    usdRateIn.addEventListener('input', () => { rateTouched = true; });
    setRateMsg('1엔 =');
    if (!entry) refreshRate();

    $('lgSave').onclick = () => {
      const date = dateIn.value || TODAY;
      const title = (titleIn.value || '').trim();
      const amount = Math.abs(Number(amtIn.value) || 0);
      const rate = Number(rateIn.value) || LC.DEFAULT_JPY_KRW;
      const usdRate = Number(usdRateIn.value) || LC.DEFAULT_USD_KRW;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('날짜를 골라 주세요'); return; }

      const costs = readCosts();
      if (!(amount > 0) && !Object.keys(costs).length) { toast('금액이나 배송비를 넣어 주세요'); return; }
      if (!title) { toast('품목을 적어 주세요'); return; }

      let splits = null;
      if (splitMode === 'manual' && d.livers.length >= 2 && amount > 0) {
        const {vals, sum} = readSplitValues();
        if (!(sum > 0)) { toast('라이버별 금액을 넣어 주세요'); return; }
        splits = LC.fitSplits(vals, d.livers, amount);
        if (Math.abs(sum - amount) > 0.005) toast(`합계를 총액 ${LC.money(amount, d.cur)}에 맞췄어요`);
      }
      const freePlace = (($('lgPlaceFree') || {}).value || '').trim();
      const place = freePlace || d.place || '';
      if (freePlace && !lgPlaces().includes(freePlace)) {
        S.ledgerMeta.places = (S.ledgerMeta.places || []).concat(freePlace);
        saveLedgerMeta(true);
      }
      const stamp = new Date().toISOString();
      const rec = LC.normEntry({
        id: d.id || LC.newId(),
        date, title, amount, cur: d.cur, rate, usdRate,
        kind: d.kind, livers: d.unassignedCommon ? [] : d.livers, splits: d.unassignedCommon ? null : splits,

        unassignedCommon: !!d.unassignedCommon,
        commonUnit: d.commonUnit || '',
        localShipping: costs.local, intlShipping: costs.intl, fee: costs.fee,
        category: d.category, place,
        shipMonth: shipSel.value ? `${shipSel.value} ${(function(){
          const on = $('lgShipParts').querySelector('[data-part].on');
          return on && Number(on.dataset.part) >= 0 ? LC.SHIP_PARTS[Number(on.dataset.part)] : '상순';
        })()}` : '',
        arrived: !!d.arrived,
        note: ($('lgNote').value || '').trim(),
        orderNo: ($('lgOrder').value || '').trim(),
        groupTotal: Number($('lgGroupTotal').value) || 0,
        createdAt: d.createdAt || stamp,
        updatedAt: stamp
      });
      if (!rec) { toast('기록을 만들지 못했어요'); return; }
      const at = S.ledgerEntries.findIndex(x => x.id === rec.id);
      if (at >= 0) S.ledgerEntries[at] = rec; else S.ledgerEntries.push(rec);
      S.ledgerEntries = LC.sortEntries(S.ledgerEntries);
      saveLedger();
      closeSheet();
      S.ledger.day = rec.date;
      S.ledger.calMonth = rec.date.slice(0, 7);
      saveLedgerView();
      requestLedgerRender();
      toast(entry ? '고쳤어요' : '기록했어요');
    };
    $('lgCancel').onclick = closeSheet;
    if ($('lgDelBtn')) {
      $('lgDelBtn').onclick = () => removeLedgerEntry(d.id, $('lgDelBtn'));
    }
  }

export function openShipSheet(){
    if (!sheetBody) return;
    const list = LC.pendingShipments(S.ledgerEntries);
    const groups = [];
    list.forEach(e => {
      const key = e.shipMonth || '미정';
      let g = groups.find(x => x.key === key);
      if (!g) { g = {key, items: []}; groups.push(g); }
      g.items.push(e);
    });
    sheetBody.innerHTML =
      sheetHeadHtml('배송 대기', `${list.length}건`) +
      `<div class="lg-ship-list">` +
        (groups.length ? groups.map(g => `
          <div class="lg-ship-g">
            <div class="lg-ship-g-head"><b>${esc(g.key)}</b><span>${g.items.length}건</span></div>
            ${g.items.map(e => {
              const who = e.livers.map(k => lgLiverInfo(k).name).filter(Boolean).join(' · ');
              return `<div class="lg-ship-item">
                <div class="lg-ship-main">
                  <b>${esc(e.title || '이름 없는 기록')}</b>
                  <small>${esc([who, e.orderNo ? '주문 ' + e.orderNo : ''].filter(Boolean).join(' · '))}</small>
                </div>
                <button type="button" class="cc-btn yes${e.arrived ? ' on' : ''}" data-ship-done="${esc(e.id)}">${e.arrived ? '도착 ✓' : '도착'}</button>
              </div>`;
            }).join('')}
          </div>`).join('') : '<div class="page-empty">발송 예정월이 적힌 <b>수주 굿즈</b>가 아직 없어요.</div>') +
      `</div>`;
    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });
    sheetBody.querySelectorAll('[data-ship-done]').forEach(b => {
      b.onclick = () => {
        const rec = S.ledgerEntries.find(x => x.id === b.dataset.shipDone);
        if (!rec) return;
        rec.arrived = !rec.arrived;
        rec.updatedAt = new Date().toISOString();
        saveLedger();
        openShipSheet();
        requestLedgerRender();
      };
    });
  }
