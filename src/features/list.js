/**
 * Episode list rendering: cards, their bindings, and the memo list variant.
 */

import { KIND_LABEL } from '../core/constants.js';
import { epListEl, listCountEl, listTitleEl } from '../core/dom.js';
import { isItemLive } from '../core/live-now.js';
import { BM_SVG, CK_SVG, PLACEHOLDER, PLUS_SVG, QUOTE_SVG, REQ_SVG, STAR_SVG, X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { TODAY, esc, fmtDur, fmtTime } from '../core/utils/format.js';
import { safeImgUrl } from '../core/utils/url.js';
import { openDetail } from './detail.js';
import { chLabel, isUpcoming } from '../services/channel-model.js';
import { extractHashtags, findItemById, getMemo, isPrivateItem, isStar, isTodo, isWatched, privateBadgeHtml, scrapColorOf, thumbSrc, toggleStar, toggleTodo, toggleWatched } from '../services/library.js';
import { ensurePublicSummary, extractReplayUrl, hasPublicSummary, hasSummary, itemTitle, summaryPreviewText, summaryText } from '../services/summaries.js';
import { cardTagBadgesHtml, getTags } from '../services/tags.js';
import { hashtagQuery } from '../services/search.js';
import { pickTagFilter } from './filters.js';
import { isTweetImg, tweetFirstLine } from '../services/x-post.js';
import { requestRender } from '../core/bus.js';
import { FAC2RS_CH_ID, FAC2RS_MEMBERS, fac2rsBadgeHtml, fac2rsFilterHtml, fac2rsMembersIn, fac2rsMembersOfItem, fac2rsSoloMember } from '../core/fac2rs.js';
import { isFac2rsChannel, stripCardCreditTitle, stripScrapTitlePrefix } from '../services/scrap-title.js';
import { getFac2rsPick, setFac2rsPick } from './scrap.js';

/* 목록 제목 — 태그 모아보기 중이면 제목 옆에 해제(✕) 버튼을 붙인다.
   (상단 활성 필터 칩 줄은 CSS 로 숨겨져 있어 눈에 보이는 해제 버튼이 필요하다.) */
function setListTitle(text){
    if (S.tagPick) {
      listTitleEl.innerHTML = `${esc(S.tagPick)} 모아보기<button type="button" class="lt-clear" id="tagPickClear" aria-label="태그 모아보기 해제" title="태그 모아보기 해제">${X_SVG}</button>`;
      const clr = listTitleEl.querySelector('#tagPickClear');
      if (clr) clr.onclick = ev => { ev.stopPropagation(); S.tagPick = ''; requestRender(); };
      return;
    }
    listTitleEl.textContent = text;
  }

export function epCardHtml(it, opt){
    const o = opt || {};
    const rawTitle = itemTitle(it);
    const facMems = fac2rsMembersOfItem(it, rawTitle);
    const facSolo = fac2rsSoloMember(it, rawTitle);
    /* 카드 표시에서만 — 앞 라이버 접두사와 끝 본인 크레딧 괄호를 뗀다(원본 데이터는 그대로). */
    const title = stripCardCreditTitle(stripScrapTitlePrefix(rawTitle, it));
    const watched = isWatched(it.id);
    const todo = isTodo(it.id);
    const star = isStar(it.id);
    const memo = getMemo(it.id);
    const hasSum = hasSummary(it);
    const sum = summaryPreviewText(it);
    const upcoming = isUpcoming(it);
    const tags = getTags(it);
    const priv = isPrivateItem(it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const tagHtml = isItemLive(it)
      ? `<span class="tag live">LIVE</span>`
      : it.isCustom
      ? `<span class="tag custom">${esc(KIND_LABEL[it.kind] || '일정')}</span>`
      : (hasSum ? `<span class="sum-dot" aria-label="요약 있음" title="요약 있음"></span>` : ((upcoming && !watched) ? `<span class="tag up">예정</span>` : ''));

    const catHtml = cardTagBadgesHtml(tags, it);
    const dateTxt = o.shortDate ? (it.date || '').slice(2).replace(/-/g, '') : (o.fullDate ? (it.date || '') : (it.date || '').slice(5).replace('-', '/'));
    return `<div class="ep-card" data-vid="${esc(it.id)}">` +
      `<div class="ep-thumb${priv ? ' is-private' : ''}"><img src="${esc(safeImgUrl(thumbSrc(it)))}"${isTweetImg(thumbSrc(it)) ? ' referrerpolicy="no-referrer"' : ''} data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
      (priv ? privateBadgeHtml() : '') +
      (dStr ? `<span class="dur">${esc(dStr)}</span>` : '') +
      `</div>` +
      `<div class="ep-meta">` +
      `<div class="ep-top">` +
      (facSolo ? fac2rsBadgeHtml([facSolo]) : `<span class="ep-ch">${esc(chLabel(it))}</span>` + fac2rsBadgeHtml(facMems)) +
      `<span>${esc(dateTxt)}${tStr ? ' ' + esc(tStr) : ''}</span>` +
      tagHtml + catHtml +
      (todo ? `<span class="tag todo" title="보관함">${BM_SVG}</span>` : '') +
      `</div>` +
      `<div class="ep-title">${esc(title)}</div>` +
      (memo ? `<div class="ep-memo">${REQ_SVG}${esc(memo)}</div>` : (sum ? `<div class="ep-sum">${esc(sum)}</div>` : '')) +
      `</div>` +
      `<div class="ep-btns">` +
        `<button type="button" class="mini-act star${star ? ' on' : ''}" data-star="${esc(it.id)}" aria-label="즐겨찾기 별" aria-pressed="${star ? 'true' : 'false'}" title="즐겨찾기">${STAR_SVG}</button>` +
        `<button type="button" class="mini-act bm${todo ? ' on' : ''}" data-todo="${esc(it.id)}" aria-label="보관함 담기" aria-pressed="${todo ? 'true' : 'false'}" title="보관함 담기">${BM_SVG}</button>` +
        `<button type="button" class="mini-act chk${watched ? ' on' : ''}" data-chk="${esc(it.id)}" aria-label="시청 완료" aria-pressed="${watched ? 'true' : 'false'}" title="시청 완료">${CK_SVG}</button>` +
      `</div>` +
      `</div>`;
  }

export function bindEpCards(root){
    if (!root) return;
    root.querySelectorAll('[data-star]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleStar(btn.dataset.star); requestRender(); });
    });
    root.querySelectorAll('[data-todo]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleTodo(btn.dataset.todo);
        toast(isTodo(btn.dataset.todo) ? '보관함에 담았어요' : '보관함에서 뺐어요');
        requestRender();
      });
    });
    root.querySelectorAll('[data-chk]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleWatched(btn.dataset.chk); requestRender(); });
    });
    root.querySelectorAll('[data-tag-pick]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); pickTagFilter(btn.dataset.tagPick); });
    });
    root.querySelectorAll('.ep-card').forEach(card => {
      card.addEventListener('click', () => {
        const it = findItemById(card.dataset.vid);
        if (it) openDetail(it);
      });
    });
  }

let pubCardHydrateSeq = 0;

/* Shared summaries are indexed by id only at boot. For the cards on screen, pull their
   bodies a few at a time and fill in the title/snippet in place (memory-cached). */
function hydratePublicCards(items){
    const seq = ++pubCardHydrateSeq;
    const queue = items
      .filter(it => it && !it.isCustom && /^[A-Za-z0-9_-]+$/.test(it.id) && !summaryText(it) && hasPublicSummary(it.id))
      .slice(0, 30);
    if (!queue.length) return;
    let idx = 0;
    const next = () => {
      if (seq !== pubCardHydrateSeq || idx >= queue.length) return Promise.resolve();
      const it = queue[idx++];
      return ensurePublicSummary(it.id).then(rec => {
        if (seq !== pubCardHydrateSeq || !rec) return null;
        const card = epListEl.querySelector(`.ep-card[data-vid="${it.id}"]`);
        const meta = card && card.querySelector('.ep-meta');
        if (!meta) return null;
        const tEl = card.querySelector('.ep-title');
        if (tEl && rec.koTitle) {
          const shown = stripCardCreditTitle(stripScrapTitlePrefix(rec.koTitle, it));
          if (tEl.textContent !== shown) tEl.textContent = shown;
        }
        if (!meta.querySelector('.ep-memo') && !meta.querySelector('.ep-sum')) {
          const preview = extractReplayUrl(rec.text).text;
          if (preview) {
            const sumEl = document.createElement('div');
            sumEl.className = 'ep-sum';
            sumEl.textContent = preview;
            meta.appendChild(sumEl);
          }
        }
        return null;
      }).then(next);
    };
    for (let i = 0; i < 4 && i < queue.length; i++) next();
  }

/* 목록 점진 렌더링 — 처음 40건만 그리고 아래 `더 보기`로 40건씩 이어 붙인다.
   연 보기처럼 수천 건짜리 목록이 한 번에 DOM 에 올라가 덮어쓰지 않게. 탭·달·채널·
   연월 보기·검색어·해시태그·필터가 바뀌면 40건으로 되돌린다. */
const LIST_PAGE = 40;
let listShown = LIST_PAGE;
let listKey = '';
let listSorted = [];

function listStateKey(){
    return [S.tab, S.curMonth, S.curCh, S.zoom, S.query, S.curHash, S.tagPick,
      S.curFilter, S.fTodo ? 1 : 0, S.fStar ? 1 : 0, S.doneOnly ? 1 : 0, S.showShorts ? 1 : 0, S.curCat].join('\u0001');
  }

function listMoreHtml(remaining){
    return `<button type="button" class="list-more" id="listMore">더 보기 <span>(남은 ${remaining}건)</span></button>`;
  }

/* 더 보기 — 이미 그려 둔 카드는 그대로 두고 다음 40건만 만들어 이어 붙인다.
   bindEpCards 도 새 노드 묶음에만 적용하므로 기존 카드에 리스너가 겹치지 않는다. */
function showMoreList(){
    const total = listSorted.length;
    const from = Math.min(listShown, total);
    const next = Math.min(from + LIST_PAGE, total);
    if (next <= from) return;
    listShown = next;
    const slice = listSorted.slice(from, next);
    const moreLeft = total - next;
    const holder = document.createElement('div');
    holder.innerHTML = slice.map(it => epCardHtml(it)).join('');
    bindEpCards(holder);
    const oldBtn = epListEl.querySelector('.list-more');
    const frag = document.createDocumentFragment();
    while (holder.firstChild) frag.appendChild(holder.firstChild);
    if (oldBtn) epListEl.insertBefore(frag, oldBtn); else epListEl.appendChild(frag);
    if (oldBtn) {
      if (moreLeft > 0) oldBtn.innerHTML = `더 보기 <span>(남은 ${moreLeft}건)</span>`;
      else oldBtn.remove();
    }
    hydratePublicCards(listSorted.slice(0, next));
  }

export function renderList(items){
    const sorted = items.slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
    listCountEl.textContent = `${sorted.length}건`;
    const hq = hashtagQuery(S.query);
    const plainQ = S.query.trim() && hq === null;
    setListTitle(S.curHash ? `${S.curHash} 모아보기` : (hq ? `${hq} 모아보기` : (plainQ ? '검색 결과' : ((S.tab === 'cal' && S.zoom === 'year') ? `${S.curMonth.slice(0, 4)}년 목록` : `${Number(S.curMonth.slice(5))}월 목록`))));

    if (!sorted.length) {
      listSorted = []; listKey = ''; listShown = LIST_PAGE;
      epListEl.innerHTML = '<div class="empty-state">조건에 맞는 기록이 없어요.</div>';
      return;
    }
    const key = listStateKey();
    if (key !== listKey) { listKey = key; listShown = LIST_PAGE; }
    listSorted = sorted;
    const upto = Math.min(listShown, sorted.length);
    const shown = sorted.slice(0, upto);
    const more = sorted.length - upto;
    epListEl.innerHTML = shown.map(it => epCardHtml(it)).join('') + (more > 0 ? listMoreHtml(more) : '');
    bindEpCards(epListEl);
    const moreBtn = epListEl.querySelector('.list-more');
    if (moreBtn) moreBtn.onclick = showMoreList;
    hydratePublicCards(shown);
  }

export function renderMemoList(entries, opt){
    const o = opt || {};
    const q = S.query.trim();
    const hq = hashtagQuery(q);
    const plainQ = q && hq === null;
    listCountEl.textContent = `${entries.length}건`;
    setListTitle(S.curHash ? `${S.curHash} 모아보기` : (hq ? `${hq} 모아보기` : (plainQ ? '스크랩 검색 결과' : (o.byMonth ? `${(S.curMonth || TODAY).slice(0, 4)}년 스크랩` : '내 스크랩'))));
    /* 팍투르즈(FAC2RS) 채널일 때만 — 스크랩 멤버 필터 칩 (전체 · 뤼에르 · 로뷔스트). */
    const facPick = getFac2rsPick();
    const facBar = (S.tab === 'scrap' && S.curCh === FAC2RS_CH_ID) ? fac2rsFilterHtml(facPick) : '';
    const bindFacBar = () => {
      epListEl.querySelectorAll('[data-fac2rs]').forEach(b => {
        b.addEventListener('click', () => { setFac2rsPick(b.dataset.fac2rs || ''); requestRender(); });
      });
    };
    if (!entries.length) {
      epListEl.innerHTML = facBar + (facBar && facPick
        ? `<div class="empty-state">${esc((FAC2RS_MEMBERS.find(m => m.key === facPick) || {}).name || '')} 스크랩이 아직 없어요.</div>`
        : '<div class="empty-state">아직 모은 스크랩이 없어요.<br>오른쪽 아래 <b class="ic-inline">' + PLUS_SVG + '</b>로 트윗 캡처·메모를 남겨 보세요.</div>');
      bindFacBar();
      return;
    }
    const DOW = ['일','월','화','수','목','금','토'];
    const monthCounts = {};
    if (o.byMonth) entries.forEach(e => { const mk = (e.date || '').slice(0, 7); monthCounts[mk] = (monthCounts[mk] || 0) + 1; });
    let lastDay = '';
    let lastMonth = '';
    epListEl.innerHTML = facBar + entries.map(e => {
      let head = '';
      if (o.byMonth) {
        const mk = (e.date || '').slice(0, 7);
        if (mk && mk !== lastMonth) {
          lastMonth = mk;
          lastDay = '';
          head += `<div class="memo-month">${Number(mk.slice(5, 7))}월 스크랩 <em>${monthCounts[mk] || 0}개</em></div>`;
        }
      }
      if (e.date !== lastDay) {
        lastDay = e.date;
        const dt = new Date(e.date + 'T00:00:00');
        const dow = isNaN(dt.getTime()) ? '' : ` (${DOW[dt.getDay()]})`;
        head += `<div class="memo-day">${esc(e.date.replace(/-/g, '.'))}${dow}</div>`;
      }
      const ch = e.ch ? (S.chMap[e.ch] ? chLabel({ch: e.ch}) : e.ch) : '';
      const facMems = isFac2rsChannel(e.ch, e.item) ? fac2rsMembersIn(e.title, e.note) : [];
      const titleShown = stripScrapTitlePrefix(e.title, e.item || {ch: e.ch});
      const scrapCol = scrapColorOf(e.item || {ch: e.ch}, facMems);
      const kindTag = e.custom
        ? `<span class="tag custom">${esc(KIND_LABEL.memo)}</span>`
        : '<span class="tag cat">한줄 후기</span>';
      const tags = extractHashtags(e.note).slice(0, 4)
        .map(t => `<span class="tag cat">${esc(t)}</span>`).join('');

      const noteBody = tags ? (e.note || '').replace(/#[0-9A-Za-z가-힣ぁ-んァ-ヶ一-龥_]+/g, '').replace(/[ \t]+$/gm, '').trim() : (e.note || '');
      const tw = e.tweet || null;
      const fulls = (tw && tw.photoFull && tw.photoFull.length) ? tw.photoFull : [];
      const shots = tw
        ? ''
        : ((e.imgs && e.imgs.length)
          ? `<div class="mc-shots">` + e.imgs.slice(0, 2).map((src, i) =>
              `<img src="${esc(safeImgUrl(src))}" alt="" loading="lazy"${isTweetImg(src) ? ' referrerpolicy="no-referrer"' : ''}${fulls[i] ? ` data-full="${esc(safeImgUrl(fulls[i]))}"` : ''}>`).join('') +
            (e.imgs.length > 2 ? `<span class="more">+${e.imgs.length - 2}</span>` : '') + `</div>`
          : (e.custom ? '' : `<div class="mc-shots"><img src="${esc(safeImgUrl(thumbSrc(e.item)))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy"></div>`));
      const quote = tw && tw.quote
        ? `<div class="mc-quote">${QUOTE_SVG}<b>@${esc(tw.quote.handle || '')}</b> ${esc(tweetFirstLine(tw.quote.text, 70))}</div>` : '';
      const titleHtml = tw && tw.handle
        ? `${esc(titleShown)} <span class="mc-handle">@${esc(tw.handle)}</span>`
        : esc(titleShown);
      const body = `<div class="mc-top">${ch ? `<span class="mc-ch">${esc(ch)}</span>` : ''}${fac2rsBadgeHtml(facMems)}${kindTag}</div>` +
        `<div class="mc-title">${titleHtml}</div>` +
        (noteBody ? `<div class="mc-note">${esc(noteBody)}</div>` : '') +
        quote +
        (tags ? `<div class="mc-tags">${tags}</div>` : '');
      const grid = (tw && e.imgs && e.imgs.length)
        ? `<div class="mc-grid n${Math.min(4, e.imgs.length)}">` + e.imgs.slice(0, 4).map((src, i) =>
            `<img src="${esc(safeImgUrl(src))}" alt="" loading="lazy" referrerpolicy="no-referrer"${fulls[i] ? ` data-full="${esc(safeImgUrl(fulls[i]))}"` : ''}>`).join('') + `</div>`
        : '';
      return head + `<div class="memo-card${tw ? ' tw-card' : ''}" data-mid="${esc(e.id)}" style="--scrap-col:${esc(scrapCol)}"><div style="min-width:0">${body}${grid}</div>${shots}</div>`;
    }).join('');
    bindFacBar();
    epListEl.querySelectorAll('.memo-card').forEach(card => {
      card.addEventListener('click', ev => {
        const im = ev.target && ev.target.closest ? ev.target.closest('img[data-full]') : null;
        if (im) { ev.stopPropagation(); const u = safeImgUrl(im.dataset.full); if (u) window.open(u, '_blank', 'noopener'); return; }
        const it = findItemById(card.dataset.mid);
        if (it) openDetail(it);
      });
    });
  }
