/**
 * Broadcast calendar: month grid, year heat-map, day strip, and anniversary markers.
 */

import { ANNIS, KIND_LABEL } from '../core/constants.js';
import { $, anniStripEl, calGridEl, grassBox, monthLabelEl } from '../core/dom.js';
import { isItemLive } from '../core/live-now.js';
import { CAKE_SVG, CHEV_R_SVG, CK_SVG, LIKE_SVG, PARTY_SVG, PLACEHOLDER, PLUS_SVG, REFRESH_SVG, STAR_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { TODAY, esc, fmtTime, pad2 } from '../core/utils/format.js';
import { safeImgUrl } from '../core/utils/url.js';
import { openDetail } from './detail.js';
import { passCommonFilter } from './filters.js';
import { openAddForm } from './forms.js';
import { gotoTodayInCalendar } from './layout.js';
import { dayHasMemo, isMemoMode, layoutScrapMasonry, memoEntriesViewed } from './scrap.js';
import { chLabel, channelTextName, coverOf, isChannelOn, isClip, isShort, tabName, watchUnitIds } from '../services/channel-model.js';
import { allItems, findItemById, getMemo, hasRealThumb, isCalOnlyItem, isPrivateItem, isSchedFallbackThumb, isStar, isWatched, memoShotsOf, privateBadgeHtml, schedColorOf, scrapColorOf, thumbSrc, toggleWatched } from '../services/library.js';
import { hasSummary, itemTitle } from '../services/summaries.js';
import { requestRender, requestZoom } from '../core/bus.js';
import { FAC2RS_CH_ID, fac2rsBadgeHtml, fac2rsMembersIn, fac2rsMembersOfItem, fac2rsSoloMember } from '../core/fac2rs.js';
import { isFac2rsChannel, stripScrapTitlePrefix } from '../services/scrap-title.js';
import { store } from '../core/storage.js';

/* 기념일 마크 — 컬러 이모지 대신 단색 선 SVG (생일=케이크, 데뷔=반짝). */
const anniIconHtml = a => (a && a.isDebut) ? PARTY_SVG : CAKE_SVG;

export function renderAnni(){
    const watch = S.curCh === 'all' ? [] : watchUnitIds(S.curCh);
    const pool = ANNIS.filter(a => {
      if (S.curCh === 'all') return isChannelOn(a.ch);
      return a.ch === S.curCh || watch.includes(a.ch);
    });
    if (!pool.length) { anniStripEl.style.display = 'none'; return; }
    const now = new Date(TODAY + 'T00:00:00');
    let best = null;
    pool.forEach(a => {
      const y = Number(TODAY.slice(0, 4));
      let dt = new Date(`${y}-${a.md}T00:00:00`);
      if (dt < now) dt = new Date(`${y + 1}-${a.md}T00:00:00`);
      const diff = Math.round((dt - now) / 86400000);
      const nth = a.isDebut && a.year ? (dt.getFullYear() - a.year) : 0;
      if (diff <= 30 && (!best || diff < best.diff)) best = Object.assign({diff, nth}, a);
    });
    if (best) {
      anniStripEl.style.display = '';
      const dTxt = best.diff === 0 ? '오늘!' : `D-${best.diff}`;
      const title = best.isDebut && best.nth > 0 ? `${best.label} ${best.nth}주년` : best.label;
      anniStripEl.innerHTML =
        `<span class="anni-lead"><i class="anni-ic" aria-hidden="true">${anniIconHtml(best)}</i>다가오는 기념일 · <b>${esc(title)}</b> (${best.md.replace('-', '/')})</span>` +
        `<b class="tabular">${dTxt}</b>`;
      return;
    }

    const debut = S.curCh !== 'all' && ANNIS.find(a => a.ch === S.curCh && a.isDebut && a.year);
    if (debut) {
      const d0 = new Date(`${debut.year}-${debut.md}T00:00:00`);
      const days = Math.round((now - d0) / 86400000) + 1;
      if (days > 0) {
        anniStripEl.style.display = '';
        anniStripEl.innerHTML =
          `<span class="anni-lead"><i class="anni-ic" aria-hidden="true">${anniIconHtml(debut)}</i><b>${esc(debut.label)}</b> (${debut.year}.${debut.md.replace('-', '.')})</span>` +
          `<b class="tabular">D+${days.toLocaleString()}</b>`;
        return;
      }
    }
    anniStripEl.style.display = 'none';
  }

/* 방송 달력 상하 2분할(시안 A) — 그날 실제 썸네일이 있는 실제 방송에서 쇼츠(isShort·ytType 'short')와
   클립(切り抜き)을 뺀 뒤 시각 오름차순(빈 시각은 뒤, 같으면 id 순)으로 thumbSrc 중복 없이 최대 2장을 고른다.
   쇼츠·클립이 실제 방송을 밀어내지 않게 하는 것이 핵심이다. */
function calSplitPhotos(visualList){
    const seen = new Set();
    const photos = [];
    const sorted = visualList
      .filter(it => it && !isShort(it) && it.ytType !== 'short' && !isClip(it))
      .slice()
      .sort((a, b) => {
        const ta = String(a.time || '').trim();
        const tb = String(b.time || '').trim();
        if (!ta && tb) return 1;
        if (ta && !tb) return -1;
        if (ta !== tb) return ta.localeCompare(tb);
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    for (const it of sorted) {
      const src = thumbSrc(it);
      if (!src || seen.has(src)) continue;
      seen.add(src);
      photos.push(src);
      if (photos.length >= 2) break;
    }
    return photos;
}

/* 일별 스트립 정렬 — 실제 방송(쇼츠·클립 아님)을 먼저, 클립·쇼츠는 뒤. 같은 그룹 안에서는
   시각 오름차순, 빈 시각은 뒤, 같으면 id 순(방송 달력 2분할 calSplitPhotos 와 같은 기준). */
function dayLivesSorted(list){
    const group = it => (isShort(it) || isClip(it)) ? 1 : 0;
    return list.slice().sort((a, b) => {
      const ga = group(a), gb = group(b);
      if (ga !== gb) return ga - gb;
      const ta = String(a.time || '').trim();
      const tb = String(b.time || '').trim();
      if (!ta && tb) return 1;
      if (ta && !tb) return -1;
      if (ta !== tb) return ta.localeCompare(tb);
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }

function renderDayLives(sourceItems, forceDate){
    const el = $('dayLives');
    if (!el) return;
    const ds = forceDate || S.selectedDay || (S.curMonth === TODAY.slice(0, 7) ? TODAY : '');
    if (!ds || (!forceDate && !ds.startsWith(S.curMonth))) { el.innerHTML = ''; return; }

    if (isMemoMode()) {
      const rows = sourceItems.filter(x => x.date === ds).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
      const mm = Number(ds.slice(5, 7)), dd = Number(ds.slice(8, 10));
      let h = `<div class="dl-head"><b>${mm}/${dd} · 스크랩 ${rows.length}개</b></div>`;
      if (!rows.length) {
        h += '<div class="dl-empty">이 날 스크랩이 아직 없어요 · 오른쪽 아래 <b class="ic-inline">' + PLUS_SVG + '</b>로 바로 남겨요.</div>';
      } else {

        h += '<div class="dl-list">' + rows.map(r => {
          const note = r.note != null ? r.note : (r.isCustom ? (r.summary || '') : getMemo(r.id));
          const title = r.title || r.koTitle || '메모';
          const shots = memoShotsOf(r);
          const shot = shots[0] || '';
          const more = shots.length > 1 ? `<span class="dl-memo-more">${PLUS_SVG}<span>${shots.length - 1}</span></span>` : '';
          const noteTxt = (note || '').replace(/[ \t]+$/gm, '').trim();
          const facMems = isFac2rsChannel(r.ch, r) ? fac2rsMembersIn(title, noteTxt) : [];
          const titleShown = stripScrapTitlePrefix(title, r);
          const scrapCol = scrapColorOf(r, facMems);
          const metaBits = [];
          if (r.ch && S.chMap[r.ch]) metaBits.push(tabName(S.chMap[r.ch]));
          else if (r.chName) metaBits.push(channelTextName(r.chName));
          if (r.time) metaBits.push(fmtTime(r.time) || r.time);
          const meta = metaBits.length ? `<em class="dl-memo-meta">${esc(metaBits.join(' · '))}</em>` : '';
          return `<div class="dl-memo${shot ? ' has-shot' : ''}" data-mid="${esc(r.id)}" style="--scrap-col:${esc(scrapCol)}">` +
            (shot ? `<div class="dl-memo-shot"><img src="${esc(safeImgUrl(shot))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">${more}</div>` : '') +
            `<div class="dl-memo-body">${meta}${facMems.length ? `<div class="fac-line">${fac2rsBadgeHtml(facMems)}</div>` : ''}<b>${esc(titleShown)}</b>` +
            `<span>${esc(noteTxt || '사진만 있는 메모')}</span></div></div>`;
        }).join('') + '</div>';
      }
      el.innerHTML = h;
      layoutScrapMasonry();
      el.querySelectorAll('.dl-memo').forEach(card => {
        card.addEventListener('click', () => {
          const it = findItemById(card.dataset.mid);
          if (it) openDetail(it);
        });
      });
      return;
    }
    const list = dayLivesSorted(sourceItems.filter(x => x.date === ds));
    const mm = Number(ds.slice(5, 7)), dd = Number(ds.slice(8, 10));
    const md = ds.slice(5);
    const dayAnnis = ANNIS.filter(a => a.md === md && (S.curCh === 'all' || a.ch === S.curCh || watchUnitIds(S.curCh).includes(a.ch)));
    const anniStr = dayAnnis.map(a => ` <span class="dl-anni-ic" aria-hidden="true">${anniIconHtml(a)}</span>${a.label}`).join('');
    let html = `<div class="dl-head"><b>${mm}/${dd} · ${list.length}개${esc(anniStr)}</b></div>`;
    if (!list.length) {
      html += '<div class="dl-empty">잡힌 일정이 없어요 · 오른쪽 아래 <b class="ic-inline">' + PLUS_SVG + '</b>로 영상을 넣어요.</div>';
      el.innerHTML = html;
      return;
    }
    html += '<div class="dl-grid">';
    list.forEach(it => {
      const w = isWatched(it.id);
      const priv = isPrivateItem(it);
      const tStr = fmtTime(it.time);
      const ttl = itemTitle(it);
      const facMems = fac2rsMembersOfItem(it, ttl);
      const facSolo = fac2rsSoloMember(it, ttl);
      const ttlShown = stripScrapTitlePrefix(ttl, it);
      html += `<div class="dl-card" data-id="${esc(it.id)}">`;
      html += `<div class="dl-thumb${priv ? ' is-private' : ''}"><img src="${esc(safeImgUrl(thumbSrc(it)))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`;
      if (priv) html += privateBadgeHtml();
      if (isItemLive(it)) html += `<span class="dl-live">LIVE</span>`;
      // 예고 카드에는 시각이 카드 안에 찍혀 있어 어두운 시각 딱지를 겹쳐 두지 않는다.
      if (tStr && !isSchedFallbackThumb(it)) html += `<span class="dl-tm">${esc(tStr)}</span>`;
      html += `<button type="button" class="dl-chk${w ? ' on' : ''}" data-chk="${esc(it.id)}" aria-label="체크">${CK_SVG}</button>`;
      html += `</div>`;
      if (facSolo) html += `<div class="dl-name">${fac2rsBadgeHtml([facSolo])}</div>`;
      else if (S.curCh === 'all' || watchUnitIds(S.curCh).length) html += `<div class="dl-name">${esc(chLabel(it))}${fac2rsBadgeHtml(facMems)}</div>`;
      else if (facMems.length) html += `<div class="dl-name">${fac2rsBadgeHtml(facMems)}</div>`;
      html += `<div class="dl-title">${it.isCustom ? '[' + esc(KIND_LABEL[it.kind] || '일정') + '] ' : ''}${esc(ttlShown)}</div>`;
      html += `</div>`;
    });
    html += '</div>';
    el.innerHTML = html;
    el.querySelectorAll('.dl-chk').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleWatched(btn.dataset.chk); requestRender(); });
    });
    el.querySelectorAll('.dl-card').forEach(card => {
      card.addEventListener('click', () => {
        const it = findItemById(card.dataset.id);
        if (it) openDetail(it);
      });
    });
  }

export function renderCalendar(items){
    const [y, m] = S.curMonth.split('-').map(Number);
    monthLabelEl.textContent = `${y}.${pad2(m)}`;

    /* calOnly — 캘린더 calEmoji 배지로만 보이는 항목. 그날의 사진·개수·제목·목록에는 넣지 않고
       emojiByDay(calOnlyByDay)로만 모은다. 일반 항목의 calEmoji 가 우선한다. */
    const byDay = {};
    const emojiByDay = {};
    const calOnlyByDay = {};
    const dayItems = [];
    (Array.isArray(items) ? items : []).forEach(it => {
      if (!it || !it.date || !it.date.startsWith(S.curMonth)) return;
      const d = Number(it.date.slice(8, 10));
      const hasEmoji = typeof it.calEmoji === 'string' && !!it.calEmoji.trim();
      if (isCalOnlyItem(it)) {
        if (hasEmoji) (calOnlyByDay[d] = calOnlyByDay[d] || []).push(it);
        return;
      }
      (byDay[d] = byDay[d] || []).push(it);
      dayItems.push(it);
      if (hasEmoji) (emojiByDay[d] = emojiByDay[d] || []).push(it);
    });

    const firstDow = new Date(y, m - 1, 1).getDay();
    const lastDay = new Date(y, m, 0).getDate();
    let html = '';
    for (let i = 0; i < firstDow; i++) html += '<div class="day-cell empty"></div>';

    for (let d = 1; d <= lastDay; d++) {
      const ds = `${y}-${pad2(m)}-${pad2(d)}`;
      const md = ds.slice(5);
      const dow = (firstDow + d - 1) % 7;
      const list = byDay[d] || [];
      const dayAnni = ANNIS.find(a => a.md === md && (S.curCh === 'all' || a.ch === S.curCh || watchUnitIds(S.curCh).includes(a.ch)));
      const cls = ['day-cell'];
      if (dow === 0) cls.push('sun');
      if (dow === 6) cls.push('sat');
      if (ds === TODAY) cls.push('today');
      if (list.length) cls.push('has');

      // 직접 추가한 일정 중 실제 이미지가 없는 건 썸네일 대신 예고 카드로 보여 준다.
      const visualList = list.filter(hasRealThumb);
      const cover = coverOf(visualList);

      const isScrapCal = isMemoMode();
      // 일반 방송 달력: 실제 방송 썸네일 시각 순 최대 2장(쇼츠 제외). 스크랩 달력은 기존 g2/g3/g4 그대로.
      const calPhotos = isScrapCal ? [] : calSplitPhotos(visualList);
      const dayPhotos = [];
      if (isScrapCal && list.length) {
        const seen = new Set();
        list.forEach(x => {
          const arr = memoShotsOf(x);
          const s = arr[0] || x.customImg || '';
          if (s && !seen.has(s) && dayPhotos.length < 4) { seen.add(s); dayPhotos.push(s); }
        });
      }
      const coverSrc = dayPhotos[0] || (!isScrapCal ? (calPhotos[0] || (cover ? thumbSrc(cover) : '')) : '');

      const hasDone = list.some(x => hasSummary(x));
      const hasStar = list.some(x => isStar(x.id));
      const hasMemo = dayHasMemo(list);

      // 사진이 하나도 없는 예고·일정뿐인 날 — 흰 다이어리 카드 + 라이버 컬러 바 (2안).
      const schedMode = !isScrapCal && !coverSrc && !dayPhotos.length && list.length > 0;
      if (schedMode) cls.push('sched');
      const schedTop = schedMode
        ? list.slice().sort((a, b) => String(a.time || '99:99').localeCompare(String(b.time || '99:99')))[0]
        : null;
      const schedCol = schedTop ? (schedColorOf(schedTop) || '#9aa3b2') : '';
      const schedLbl = schedTop && isItemLive(schedTop)
        ? 'LIVE'
        : (schedTop && schedTop.kind === 'memo'
          ? (KIND_LABEL.memo || '스크랩')
          : (schedTop && schedTop.date && schedTop.date < TODAY
            ? (KIND_LABEL[schedTop.kind] || '일정')
            : '예정'));
      /* 실제 썸네일이 있는 칸에서도 방송 중인 일정을 LIVE 로 표시한다. */
      const hasLiveSched = !isScrapCal && list.some(isItemLive);

      html += `<div class="${cls.join(' ')}"${schedMode ? ` style="--sched-col:${schedCol}"` : ''} data-day="${ds}">`;
      html += `<div class="day-num"><span class="d">${d}</span>`;
      if (schedMode) html += `<span class="sched-tag${schedLbl === 'LIVE' ? ' live' : ''}">${esc(list.length > 1 ? String(list.length) : schedLbl)}</span>`;
      else if (hasLiveSched) html += `<span class="cnt-badge live">LIVE</span>`;
      else if (list.length > 1) html += `<span class="cnt-badge">${list.length}</span>`;
      else if (dayAnni) html += `<span class="day-anni-ic" aria-hidden="true">${anniIconHtml(dayAnni)}</span>`;
      html += `</div>`;
      if (schedMode) {
        const rawT = String(schedTop.time || '').trim();
        const tTxt = /^\d{1,2}:\d{2}$/.test(rawT) ? rawT : '미정';
        const sTitle = String(itemTitle(schedTop) || '').trim();
        html += `<div class="sched-body"><span class="sched-time">${esc(tTxt)}</span>` +
          (sTitle ? `<span class="day-title">${esc(sTitle)}</span>` : '') + `</div>`;
      } else if (isScrapCal && list.length && !dayPhotos.length) {

        html += `<div class="day-nophoto" aria-hidden="true">${LIKE_SVG}</div>`;
      } else if (coverSrc || dayPhotos.length) {
        html += `<div class="thumb-stack">`;
        if (isScrapCal && dayPhotos.length >= 2) {
          const gCls = dayPhotos.length === 2 ? 'g2' : (dayPhotos.length === 3 ? 'g3' : 'g4');
          html += `<div class="cal-photo-grid ${gCls}">` +
            dayPhotos.map(s => `<img src="${esc(safeImgUrl(s))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`).join('') +
            `</div>`;
        } else if (!isScrapCal && calPhotos.length >= 2) {
          html += `<div class="cal-photo-grid split-v">` +
            calPhotos.slice(0, 2).map(s => `<img src="${esc(safeImgUrl(s))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`).join('') +
            `</div>`;
        } else {
          html += `<img src="${esc(safeImgUrl(coverSrc))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`;
        }
        if (hasDone) html += `<span class="done-dot"></span>`;
        if (hasStar) html += `<span class="star-mark">${STAR_SVG}</span>`;
        if (list.every(x => isWatched(x.id))) html += `<span class="w-mark">${CK_SVG}</span>`;
        html += `</div>`;
      } else if (!isScrapCal && list.length) {
        const shortTitle = String(itemTitle(list[0]) || '').trim();
        if (shortTitle) html += `<div class="day-title">${esc(shortTitle)}</div>`;
      }
      const calEmojiItem = (emojiByDay[d] || [])[0] || (calOnlyByDay[d] || [])[0];
      if (calEmojiItem) html += `<span class="cal-emoji-mark" aria-hidden="true">${esc(calEmojiItem.calEmoji.trim())}</span>`;
      if (hasMemo) html += `<span class="memo-mark" title="메모 있음"></span>`;
      html += `</div>`;
    }

    calGridEl.innerHTML = html;
    calGridEl.querySelectorAll('.day-cell:not(.empty)').forEach(cell => {
      cell.addEventListener('click', () => {
        S.selectedDay = cell.dataset.day;
        sessionStorage.setItem('bg_day', S.selectedDay);
        calGridEl.querySelectorAll('.day-cell.sel').forEach(c => c.classList.remove('sel'));
        cell.classList.add('sel');

        if (isMemoMode() && !dayItems.some(x => x.date === S.selectedDay)) {
          openAddForm(S.selectedDay, null, {kind: 'memo'});
          return;
        }
        renderDayLives(dayItems);
      });
    });
    if (S.selectedDay) {
      const sel = calGridEl.querySelector(`.day-cell[data-day="${S.selectedDay}"]`);
      if (sel) sel.classList.add('sel');
    }
    renderDayLives(dayItems);
  }

export function renderGrass(scrap, list){
    const year = (S.curMonth || TODAY.slice(0, 7)).slice(0, 4);
    monthLabelEl.textContent = `${year}년`;
    const ch = S.chMap[S.curCh];
    const baseCol = S.curCh === 'all' ? '#64C8F0' : ((ch && ch.color) || '#64C8F0');
    /* 그 해 목록은 renderAll 이 이미 걸러 넘겨줄 수 있다(연 보기 전환) — 없으면 여기서 거른다. */
    const yearItems = list || (scrap
      ? memoEntriesViewed({prefix: year}).map(e => e.item)
      : (() => {
          const q = S.query.trim().toLowerCase();
          return allItems().filter(it => {
            if (!it.date || !it.date.startsWith(year + '-')) return false;
            return passCommonFilter(it, q);
          });
        })());
    const byDay = {};
    yearItems.forEach(it => { if (it && it.date) (byDay[it.date] = byDay[it.date] || []).push(it); });

    const backToToday = year !== TODAY.slice(0, 4);
    let h = '';
    if (!scrap || backToToday) {

      h += `<div class="grass-head">` + (scrap ? '' : `<div class="seg zoom-pill gm-seg" role="group" aria-label="잔디 보기 — 전체 · 시청완료">` +
        `<button type="button" class="mode-btn${S.grassMode === 'all' ? ' on' : ''}" id="gmAll" aria-pressed="${S.grassMode !== 'watched'}">전체</button>` +
        `<button type="button" class="mode-btn${S.grassMode === 'watched' ? ' on' : ''}" id="gmWatch" aria-pressed="${S.grassMode === 'watched'}">시청완료</button>` +
        `</div>`) +
        (backToToday ? `<button type="button" class="lg-today on grass-today" id="grassTodayBtn" aria-label="오늘로 돌아오기" title="오늘로 돌아오기"><span class="lg-today-ico" aria-hidden="true">${REFRESH_SVG}</span>오늘</button>` : '') +
        `</div>`;
    }
    h += `<div class="grass-months">`;
    for (let m = 1; m <= 12; m++) {
      const mKey = `${year}-${pad2(m)}`;
      const firstDow = new Date(Number(year), m - 1, 1).getDay();
      const lastDay = new Date(Number(year), m, 0).getDate();
      let mCount = 0, cells = '';
      for (let i = 0; i < firstDow; i++) cells += `<div class="g-cell empty"></div>`;
      for (let d = 1; d <= lastDay; d++) {
        const ds = `${mKey}-${pad2(d)}`;
        const list = byDay[ds] || [];
        const cnt = (!scrap && S.grassMode === 'watched') ? list.filter(x => isWatched(x.id)).length : list.length;
        mCount += cnt;
        let bg = '';
        if (cnt === 1) bg = `background:color-mix(in srgb,${baseCol} 42%,transparent)`;
        else if (cnt === 2) bg = `background:color-mix(in srgb,${baseCol} 72%,transparent)`;
        else if (cnt >= 3) bg = `background:${baseCol}`;
        const cls = ['g-cell'];
        if (ds === TODAY) cls.push('today');
        if (ds === S.selectedDay) cls.push('sel');
        cells += `<div class="${cls.join(' ')}" data-gday="${ds}" style="${bg}" title="${ds} · ${cnt}건"></div>`;
      }
      h += `<div class="gm-card"><div class="gm-title" data-gm="${m}" role="button" tabindex="0" aria-label="${year}년 ${m}월 달력 열기">${m}월<i class="gm-go" aria-hidden="true">${CHEV_R_SVG}</i><span>${mCount}</span></div><div class="gm-grid">${cells}</div></div>`;
    }
    h += `</div>`;
    h += `<div class="grass-legend"><span>${scrap ? '칸을 누르면 그날 스크랩 · 빈 칸은 새 스크랩' : '칸을 누르면 그날 방송이 아래에 떠요'}</span>` +
      `<div class="grass-scale">적음 <i style="background:var(--line)"></i>` +
      `<i style="background:color-mix(in srgb,${baseCol} 42%,transparent)"></i>` +
      `<i style="background:color-mix(in srgb,${baseCol} 72%,transparent)"></i>` +
      `<i style="background:${baseCol}"></i> 많음</div></div>`;
    grassBox.innerHTML = h;

    if ($('gmAll')) $('gmAll').onclick = () => { S.grassMode = 'all'; store.setItem('bg_grass_mode', 'all'); requestRender(); };
    if ($('gmWatch')) $('gmWatch').onclick = () => { S.grassMode = 'watched'; store.setItem('bg_grass_mode', 'watched'); requestRender(); };
    if ($('monthTodayBtn')) $('monthTodayBtn').onclick = gotoTodayInCalendar;
    if ($('grassTodayBtn')) $('grassTodayBtn').onclick = gotoTodayInCalendar;

    const openMonth = (m) => {
      S.curMonth = `${year}-${pad2(m)}`;
      sessionStorage.setItem('bg_month', S.curMonth);
      S.selectedDay = '';
      requestZoom('month');
    };
    /* 칸(365개)·월 제목마다 리스너를 붙이지 않고 잔디 상자 하나에 맡긴다(위임) —
       전환할 때마다 수백 개를 등록하지 않게. */
    const pickDay = (el) => {
      const ds = el.dataset.gday;
      S.selectedDay = ds;
      sessionStorage.setItem('bg_day', ds);
      grassBox.querySelectorAll('.g-cell.sel').forEach(c => c.classList.remove('sel'));
      el.classList.add('sel');

      if (scrap && !(byDay[ds] || []).length) { openAddForm(ds, null, {kind: 'memo'}); return; }
      renderDayLives(yearItems, S.selectedDay);
    };
    grassBox.onclick = ev => {
      const t = ev.target && ev.target.closest ? ev.target.closest('[data-gday],[data-gm]') : null;
      if (!t) return;
      if (t.dataset.gday) pickDay(t);
      else if (t.dataset.gm) openMonth(t.dataset.gm);
    };
    grassBox.onkeydown = ev => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const t = ev.target && ev.target.closest ? ev.target.closest('[data-gm]') : null;
      if (!t) return;
      ev.preventDefault();
      openMonth(t.dataset.gm);
    };
    renderDayLives(yearItems, S.selectedDay || TODAY);
  }
