/**
 * Detail sheet for one broadcast: metadata, actions, setlist editor, and hero player.
 */

import { CAT_LABEL, KIND_LABEL } from '../core/constants.js';
import { $, sheetBack, sheetBody } from '../core/dom.js';
import { BM_SVG, EXT_SVG, EYE_OFF_SVG, EYE_SVG, PLACEHOLDER, STAR_SVG, YT_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { esc, fmtClock, fmtDur, fmtTime, isExternalManual, isYtUrl, parseSegTime, parseTsSeconds, playableVideoId, ytUrlOf } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { getFiltered } from './filters.js';
import { openAddForm, openVideoAddForm } from './forms.js';
import { renderList } from './list.js';
import { closeSegPanel, cycleSegRepeat, openSegPanel, renderSegList, segAdvance, segDurationOf, segItemsFor, segNowTime, segNudge, segPanelHtml, segPlayPause, segReset, segState, setMediaSessionFor, syncSegDockPos, syncSegRepeatUI, updateSegUI, ytLinkHref } from './player.js';
import { copyPayload, copyText, pickleRequest } from './share.js';
import { closeSheet } from './sheet.js';
import { summarySectionHtml } from './summary.js';
import { markGone } from '../services/backup.js';
import { chLabel, chObj, isUpcoming } from '../services/channel-model.js';
import { deleteCustomVideo } from '../services/custom-videos.js';
import { scheduleSync } from '../services/drive.js';
import { getMemo, getTs, hiddenSchedules, hideSched, isPrivateItem, isSchedHidden, isStar, isTodo, isWatched, memoShotsOf, privateBadgeHtml, restoreAllScheds, restoreSched, thumbSrc, toggleStar, toggleTodo, toggleWatched } from '../services/library.js';
import { forgetPhotos } from '../services/photos.js';
import { saveUserSeg } from '../services/setlists.js';
import { clearSummary, ensurePublicSummary, hasPublicSummary, hasSummary, itemTitle, publicSummaryRec, setSummary, summaryRec } from '../services/summaries.js';
import { clearUserTags, getTags, getUserTags, setUserTags, tagBadgesHtml, tagEditBoxHtml } from '../services/tags.js';
import { isTweetImg, tweetFirstLine } from '../services/x-post.js';
import { requestRender } from '../core/bus.js';
import { store } from '../core/storage.js';

export function heroImgHtml(it){
    const imgFit = it.isCustom ? 'object-fit:contain;background:#0e1014' : '';
    const twFull = (it.tweet && it.tweet.photoFull) || [];
    const src = thumbSrc(it);
    return `<img src="${esc(safeImgUrl(src))}" data-fallback="${PLACEHOLDER}" alt="" style="${imgFit}"${isTweetImg(src) ? ' referrerpolicy="no-referrer" data-full="' + esc(twFull[0] || src) + '"' : ''}>` +
      (isPrivateItem(it) ? privateBadgeHtml() : '');
  }

function heroPlayNative(vid, it){
    const host = $('heroThumb');
    if (!host || !vid) return;
    segReset();
    host.classList.remove('seg');
    host.classList.add('playing');
    host.onclick = null;
    host.removeAttribute('role');
    host.removeAttribute('tabindex');
    host.innerHTML = `<iframe class="hero-frame" src="https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1&rel=0&modestbranding=1" title="${esc(it ? itemTitle(it) : '')}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    setMediaSessionFor(it, null);
  }

function setupHero(it){
    const host = $('heroThumb');
    if (!host) return;
    const vid = playableVideoId(it);
    if (!vid) {
      /* 유튜브가 아닌 수동 외부 링크는 임베드 플레이어 대신 새 탭으로 연다. */
      if (isExternalManual(it)) {
        const ext = safeUrl(ytUrlOf(it));
        if (!ext) return;
        host.classList.add('tap-play');
        host.setAttribute('role', 'button');
        host.setAttribute('tabindex', '0');
        host.setAttribute('aria-label', '외부 링크 열기');
        const open = () => { try { window.open(ext, '_blank', 'noopener'); } catch (e) {} };
        host.onclick = ev => { ev.stopPropagation(); open(); };
        host.onkeydown = ev => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
        };
      }
      return;
    }
    host.classList.add('tap-play');
    host.setAttribute('role', 'button');
    host.setAttribute('tabindex', '0');
    host.setAttribute('aria-label', '이 방송 이 자리에서 재생');
    host.onclick = ev => { ev.stopPropagation(); heroPlayNative(vid, it); };
    host.onkeydown = ev => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); heroPlayNative(vid, it); }
    };
  }

function saveSegFromForm(it){
    const titleEl = $('slTitle'), sEl = $('slStart'), eEl = $('slEnd');
    const title = ((titleEl && titleEl.value) || '').trim();
    const start = parseSegTime((sEl && sEl.value) || '');
    const end = parseSegTime((eEl && eEl.value) || '');
    if (start == null) { toast('시작 시간을 넣어 주세요'); if (sEl) sEl.focus(); return; }
    if (end != null && end <= start) { toast('끝은 시작보다 뒤여야 해요'); if (eEl) eEl.focus(); return; }
    const vid = playableVideoId(it) || segState.vid;
    if (!vid) return;
    const seg = {
      id: 'us_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: title || ('구간 ' + fmtClock(start)),
      start: start,
      end: end
    };
    if (!saveUserSeg(vid, seg)) { toast('저장하지 못했어요. 공간을 확인해 주세요.'); return; }
    if (titleEl) titleEl.value = '';
    if (eEl) eEl.value = '';
    const form = $('slAddForm');
    if (form) form.hidden = true;
    segState.item = it;
    segState.items = segItemsFor(it);
    const ni = segState.items.findIndex(s => s.user && s.id === seg.id);
    if (ni >= 0) segState.idx = ni;
    renderSegList();
    updateSegUI();
    toast('구간을 저장했어요');
  }

function setupSetlist(it){
    const btn = $('setlistBtn');
    if (btn) btn.onclick = () => {
      if (segState.open && segState.itemId === it.id) closeSegPanel();
      else openSegPanel(it);
    };
    if (!$('setlistPanel')) return;
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    on('slShuffle', () => {
      segState.shuffle = !segState.shuffle;
      const b = $('slShuffle');
      if (b) b.classList.toggle('is-on', segState.shuffle);
      toast(segState.shuffle ? '셔플 켜짐' : '셔플 꺼짐');
    });
    on('slRepeat', cycleSegRepeat);
    on('slPlay', segPlayPause);
    on('slBack10', () => segNudge(-10));
    on('slFwd10', () => segNudge(10));
    on('slPrev', () => segAdvance(-1));
    on('slNext', () => segAdvance(1));
    const seek = $('slSeek');
    if (seek) {
      seek.oninput = () => { segState.dragging = true; };
      seek.onchange = () => {
        segState.dragging = false;
        const cur = segState.items[segState.idx] || null;
        const s0 = cur ? (cur.start || 0) : 0;
        const total = segDurationOf(cur);
        const t = s0 + (Number(seek.value) / 1000) * total;
        if (segState.player && segState.ready) { try { segState.player.seekTo(Math.floor(t), true); } catch (e) {} }
        segState.time = t;
        updateSegUI(t);
      };
    }
    on('slAddBtn', () => {
      const form = $('slAddForm');
      if (!form) return;
      form.hidden = !form.hidden;
      if (!form.hidden) {
        const sEl = $('slStart');
        if (sEl) sEl.value = fmtClock(segNowTime());
        const tEl = $('slTitle');
        if (tEl) setTimeout(() => { try { tEl.focus(); } catch (e) {} }, 60);
      }
    });
    on('slCancelSeg', () => { const f = $('slAddForm'); if (f) f.hidden = true; });
    on('slStartNow', () => { const el = $('slStart'); if (el) el.value = fmtClock(segNowTime()); });
    on('slEndNow', () => { const el = $('slEnd'); if (el) el.value = fmtClock(segNowTime()); });
    on('slSaveSeg', () => saveSegFromForm(it));
  }

function bindSummaryActions(it){
    const pickleBtn = $('pickleBtn');
    if (pickleBtn) {
      pickleBtn.onclick = async () => {
        const ok = await copyText(pickleRequest(it));
        toast(ok ? '복사했어요 · 피클 채팅에 붙여넣어 주세요' : '복사에 실패했어요. 길게 눌러 복사해 주세요.');
      };
    }

    const sumEditBtn = $('sumEditBtn');
    if (sumEditBtn) {
      sumEditBtn.onclick = () => {
        const box = $('sumEditBox');
        if (!box) return;
        const view = $('sumBox');
        if (view) view.style.display = 'none';
        box.style.display = '';
        box.classList.add('sum-edit-open');
        const inp = $('sumInput');
        if (inp) {
          inp.focus();
          try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
          setTimeout(() => { try { inp.scrollIntoView({block: 'center', behavior: 'smooth'}); } catch (e) {} }, 60);
        }
      };
    }
    const sumSaveBtn = $('sumSave');
    if (sumSaveBtn) {
      sumSaveBtn.onclick = () => {
        const inp = $('sumInput');
        const v = ((inp && inp.value) || '').trim();
        if (!v) { toast('요약을 먼저 붙여넣어 주세요'); if (inp) inp.focus(); return; }
        if (!setSummary(it.id, v, 'paste')) { toast('저장하지 못했어요. 공간을 확인해 주세요.'); return; }
        openDetail(it);
        requestRender();
        toast('요약을 저장했어요');
      };
    }
    const sumCancelBtn = $('sumCancel');
    if (sumCancelBtn) sumCancelBtn.onclick = () => openDetail(it);
    const sumClearBtn = $('sumClear');
    if (sumClearBtn) {
      let once = false;
      const hasOrigSum = !it.isSchedule && !it.isCustom && !!it.summary;
      const hasPub = !!publicSummaryRec(it.id);
      sumClearBtn.onclick = () => {
        if (!once) {
          once = true;
          sumClearBtn.textContent = hasOrigSum ? '정말 되돌릴까요?' : (hasPub ? '정말 공용 요약으로?' : '정말 지울까요?');
          return;
        }
        clearSummary(it.id);
        openDetail(it);
        requestRender();
        toast(hasOrigSum ? '원래 요약으로 되돌렸어요' : (hasPub ? '공용 요약으로 되돌렸어요' : '요약을 지웠어요'));
      };
    }
  }

/* No local record yet: fetch the shared summary for this id and swap only the summary
   section in place, so an already-playing hero/segment player is left alone. */
function hydrateSummary(it){
    if (!it || it.isCustom) return;
    if (summaryRec(it.id) || publicSummaryRec(it.id)) return;
    if (!hasPublicSummary(it.id)) return;
    ensurePublicSummary(it.id).then(rec => {
      if (!rec || S.detailOpenId !== it.id) return;
      const host = $('sumSection');
      if (!host) return;
      host.innerHTML = summarySectionHtml(it);
      bindSummaryActions(it);
      const titleEl = document.querySelector('.sheet-title');
      if (titleEl) titleEl.textContent = itemTitle(it);
    });
  }

/* 숨긴 공용 예정 일정 목록 — 캘린더 아래 '숨긴 일정 N건'에서 연다. */
export function openHiddenScheds(){
    const list = hiddenSchedules().slice().sort((a, b) => ((b.date || '') + (b.time || '')).localeCompare((a.date || '') + (a.time || '')));
    S.sheetMode = 'hiddenScheds';
    let h = `<div class="sheet-head">` +
      `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><b style="font-size:15px">숨긴 일정</b>` +
      `<span style="font-size:12px;color:var(--ink3)">${list.length}건 · 내 화면에서만 숨김</span></div>` +
      `<button type="button" class="sheet-close" id="closeSheet" aria-label="닫기">✕</button></div>`;
    if (!list.length) {
      h += `<div class="page-empty">숨긴 일정이 없어요.</div>`;
    } else {
      h += `<div class="hs-list">` + list.map(sc => {
        const ch = chObj(sc);
        const tm = fmtTime(sc.time);
        return `<div class="hs-row" data-sid="${esc(sc.id)}">` +
          `<div class="hs-main" role="button" tabindex="0">` +
            `<div class="hs-meta"><span class="tag" style="background:${esc(ch.color)};color:#0b1116;padding:2px 7px;border-radius:6px">${esc(chLabel(sc))}</span>` +
            `<span>${esc(sc.date || '')}${tm ? ' · ' + esc(tm) : ''}</span></div>` +
            `<div class="hs-title">${esc(itemTitle(sc))}</div></div>` +
          `<button type="button" class="hs-restore" data-restore="${esc(sc.id)}">${EYE_SVG}<span>복원</span></button></div>`;
      }).join('') + `</div>`;
      if (list.length > 1) h += `<div class="hs-actions"><button type="button" class="btn-sec" id="restoreAllSched">모두 복원</button></div>`;
    }
    sheetBody.innerHTML = h;
    const box = $('sheet');
    if (box) box.scrollTop = 0;
    sheetBack.classList.add('open');

    const cl = $('closeSheet');
    if (cl) cl.onclick = closeSheet;
    sheetBody.querySelectorAll('[data-restore]').forEach(b => {
      b.onclick = () => {
        restoreSched(b.dataset.restore);
        requestRender();
        toast('일정을 되살렸어요');
        if (hiddenSchedules().length) openHiddenScheds(); else closeSheet();
      };
    });
    const all = $('restoreAllSched');
    if (all) all.onclick = () => {
      restoreAllScheds();
      requestRender();
      closeSheet();
      toast('숨긴 일정을 모두 되살렸어요');
    };
    sheetBody.querySelectorAll('.hs-main').forEach(row => {
      const open = () => {
        const sid = row.parentElement.dataset.sid;
        const sc = hiddenSchedules().find(x => x.id === sid) || (Array.isArray(S.schedules) ? S.schedules : []).find(x => x && x.id === sid);
        if (!sc) return;
        S.sheetMode = '';
        openDetail(sc);
      };
      row.onclick = open;
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
    });
  }

export function openDetail(it){
    if (S.tagEditOpenId && S.tagEditOpenId !== it.id) S.tagEditOpenId = '';
    S.detailOpenId = it.id;

    const sameSeg = !!(segState.player && segState.itemId === it.id);
    const reopenSeg = sameSeg && segState.open;
    const ch = chObj(it);
    const watched = isWatched(it.id);
    const todo = isTodo(it.id);
    const star = isStar(it.id);
    const memo = getMemo(it.id);
    const tsVal = getTs(it.id);
    const ytUrl = ytUrlOf(it);
    const mainTitle = itemTitle(it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const isMemo = it.isCustom && it.kind === 'memo';
    const isXPost = isMemo && (!!it.tweet || /https?:\/\/(x|twitter)\.com\//i.test(ytUrl));
    const catBadges = isMemo ? '' : tagBadgesHtml(getTags(it));
    const tagOpen = !isMemo && S.tagEditOpenId === it.id;

    let h = `<div class="sheet-head">` +
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">` +
      `<span class="tag" style="background:${esc(ch.color)};color:#0b1116;padding:2px 7px;border-radius:6px">${esc(chLabel(it))}</span>` +
      (it.isCustom ? `<span class="tag custom">${esc(KIND_LABEL[it.kind] || '일정')}</span>` : '') +
      (isXPost ? `<span class="tag" style="background:var(--bg3);color:var(--ink2);padding:2px 7px;border-radius:6px">X</span>` : '') +
      ((!hasSummary(it) && isUpcoming(it)) ? `<span class="tag up">예정</span>` : '') +
      catBadges +
      (isMemo ? '' : `<button type="button" class="tag-edit-btn${tagOpen ? ' on' : ''}" id="tagEditBtn" aria-expanded="${tagOpen ? 'true' : 'false'}" aria-label="태그 수정">✎ 태그</button>`) +
      `<span style="font-size:12px;color:var(--ink3)">${esc(it.date)}${tStr ? ' · ' + esc(tStr) : ''}${dStr ? ' · ' + esc(dStr) : ''}</span>` +
      `</div>` +
      `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;
    if (tagOpen) h += tagEditBoxHtml(it, getTags(it), Array.isArray(getUserTags(it.id)));

    const twFull = (it.tweet && it.tweet.photoFull) || [];
    h += `<div class="hero-thumb${isPrivateItem(it) ? ' is-private' : ''}" id="heroThumb">${heroImgHtml(it)}</div>`;

    if (it.isCustom) {
      const allShots = memoShotsOf(it);
      const shots = allShots.slice(1);
      if (shots.length) h += `<div class="img-gallery">` + shots.map((src, i) =>
        `<img src="${esc(safeImgUrl(src))}" alt=""${isTweetImg(src) ? ' referrerpolicy="no-referrer" data-full="' + esc(safeImgUrl(twFull[i + 1] || src)) + '"' : ''}>`).join('') + `</div>`;
    }
    if (it.tweet && it.tweet.quote) {
      h += `<div class="dt-quote">↪ <b>@${esc(it.tweet.quote.handle || '')}</b> ${esc(tweetFirstLine(it.tweet.quote.text, 120))}</div>`;
    }
    h += `<h3 class="sheet-title">${esc(mainTitle)}</h3>`;
    if (it.title && mainTitle && mainTitle !== it.title) h += `<p class="sheet-rawtitle">${esc(it.title)}</p>`;
    else h += `<div style="height:6px"></div>`;

    const playId = playableVideoId(it);
    let topParts = '';
    if (it.isSchedule) {
      const hidden = isSchedHidden(it.id);
      topParts += hidden
        ? `<button type="button" class="btn-watch sched-hide" id="restoreSchedBtn" title="내 화면에 다시 보이기">${EYE_SVG}<span>복원</span></button>`
        : `<button type="button" class="btn-watch sched-hide" id="hideSchedBtn" title="내 화면에서만 숨기기">${EYE_OFF_SVG}<span>숨기기</span></button>`;
    }
    if (it.isCustom && !it.isSchedule) {
      topParts += `<button type="button" class="btn-watch" id="editCustomBtn">수정</button>`;
      topParts += `<button type="button" class="btn-danger" id="delCustomBtn">삭제</button>`;
    } else if (it.manual) {
      topParts += `<button type="button" class="btn-watch" id="editVideoBtn">수정</button>`;
      topParts += `<button type="button" class="btn-danger" id="delVideoBtn">삭제</button>`;
    }

    const segCnt = playId ? segItemsFor(it).length : 0;
    let bottomParts = '';
    if (playId) {
      bottomParts += `<button type="button" class="setlist-btn" id="setlistBtn" aria-expanded="false" aria-controls="setlistPanel" title="Setlist · 구간 반복">Setlist${segCnt ? ` · ${segCnt}` : ''}</button>`;
    }
    bottomParts += `<div class="act-right">`;

    S.detailYtBase = ''; S.detailYtId = '';
    if (!it.isCustom && ytUrl && isYtUrl(ytUrl)) {
      S.detailYtBase = ytUrl; S.detailYtId = playId;
      bottomParts += `<a class="btn-watch state link-orig" id="linkYtBtn" href="${esc(safeUrl(ytLinkHref(ytUrl, playId)))}" target="_blank" rel="noopener" aria-label="유튜브에서 열기" title="유튜브에서 열기">${YT_SVG}</a>`;
    }
    if (!it.isCustom && isExternalManual(it) && ytUrl) {
      const ext = safeUrl(ytUrl);
      if (ext) bottomParts += `<a class="btn-watch state link-orig" id="linkExtBtn" href="${esc(ext)}" target="_blank" rel="noopener" aria-label="외부에서 열기" title="외부에서 열기">${EXT_SVG}<span>열기</span></a>`;
    }

    if (it.isCustom && ytUrl) {
      bottomParts += `<a class="btn-watch state link-orig" id="linkOrigBtn" href="${esc(safeUrl(ytUrl))}" target="_blank" rel="noopener" title="원문 열기">${EXT_SVG}<span>원문</span></a>`;
    }
    if (!isMemo) {
      bottomParts += `<button type="button" class="btn-watch state bm${todo ? ' todo-on' : ''}" id="todoBtn" title="보관함 담기 · 볼 예정" aria-label="보관함 담기" aria-pressed="${todo ? 'true' : 'false'}">${BM_SVG}</button>`;
    }
    bottomParts += `<button type="button" class="btn-watch state${star ? ' star-on' : ''}" id="starBtn" title="즐겨찾기" aria-label="즐겨찾기 별" aria-pressed="${star ? 'true' : 'false'}">${STAR_SVG}</button>`;
    if (!isMemo) {
      bottomParts += `<button type="button" class="btn-watch state${watched ? ' done-on' : ''}" id="watchBtn" title="시청 완료" aria-label="시청 완료" aria-pressed="${watched ? 'true' : 'false'}">✓</button>`;
    }
    bottomParts += `</div>`;

    h += `<div class="sheet-actions">` +
      (topParts ? `<div class="act-row top">${topParts}</div>` : '') +
      `<div class="act-row bottom">${bottomParts}</div>` +
      `</div>`;

    if (playId) h += segPanelHtml();
    if (!it.isCustom) h += `<div id="sumSection">${summarySectionHtml(it)}</div>`;

    const tsChips = tsVal.split(/[,\n]+/).map(x => x.trim()).filter(Boolean).map(tok => {
      const sec = parseTsSeconds(tok);
      if (sec == null || !ytUrl || it.isCustom || !isYtUrl(ytUrl)) return `<span class="ts-chip">${esc(tok)}</span>`;
      const sep = ytUrl.includes('?') ? '&' : '?';
      return `<a class="ts-chip" href="${esc(safeUrl(ytUrl + sep + 't=' + sec))}" target="_blank" rel="noopener"><span>▶</span>${esc(tok)}</a>`;
    }).join('');

    const hasNote = !!(memo || tsVal);
    h += `<div id="noteView" style="${hasNote ? '' : 'display:none'}">` +
      `<div class="note-box" style="padding:10px 12px">` +
      `<h4 style="margin-bottom:4px">내 기록 <button type="button" id="editNoteBtn" style="font-size:11px;color:var(--ink3);font-weight:700">편집</button></h4>` +
      (memo ? `<p style="font-size:12.5px">${esc(memo)}</p>` : '') +
      (tsChips ? `<div class="ts-chips" style="margin-top:${memo ? '6px' : '2px'}">${tsChips}</div>` : '') +
      `</div></div>`;

    const quickStyle = it.isCustom && it.kind === 'memo' ? 'display:none' : (hasNote ? 'display:none' : 'display:flex');
    h += `<div id="noteQuickRow" class="note-quick" style="${quickStyle}">` +
      `<button type="button" class="tool-btn" id="openMemoBtn">+ 한줄 후기</button>` +
      `<button type="button" class="tool-btn" id="openTsBtn">+ 하이라이트</button>` +
      `</div>`;

    h += `<div id="noteEditBox" class="note-box" style="display:none">` +
      `<h4>내 기록 <span class="saved-badge" id="memoSavedBadge">저장됨</span></h4>` +
      `<div id="memoField"><input type="text" id="memoInput" class="f-in sm" placeholder="한줄 후기나 #태그" value="${esc(memo)}" enterkeyhint="done"></div>` +
      `<div id="tsField" style="display:none"><input type="text" id="tsInput" class="f-in sm" placeholder="하이라이트 시간 (예: 12:30, 1:05:20)" value="${esc(tsVal)}" enterkeyhint="done"></div>` +
      `<div class="note-edit-actions">` +
      `<button type="button" class="btn-mini" id="switchMemo">한줄 후기</button>` +
      `<button type="button" class="btn-mini" id="switchTs">하이라이트</button>` +
      `<button type="button" class="btn-mini primary" id="saveNoteBtn">저장</button>` +
      `</div>` +
      `</div>`;

    if (it.isCustom) {
      if (it.summary) h += `<div class="note-box"><h4>메모</h4><p style="white-space:pre-wrap">${esc(it.summary)}</p></div>`;
    }

    sheetBody.innerHTML = h;
    sheetBack.classList.add('open');
    sheetBody.querySelectorAll('img[data-full]').forEach(im => {
      im.style.cursor = 'zoom-in';
      im.onclick = ev => { ev.stopPropagation(); const u = safeImgUrl(im.dataset.full); if (u) window.open(u, '_blank', 'noopener'); };
    });
    bindSummaryActions(it);
    hydrateSummary(it);

    $('closeSheet').onclick = closeSheet;
    const watchBtnEl = $('watchBtn');
    if (watchBtnEl) {
      watchBtnEl.onclick = () => { toggleWatched(it.id); openDetail(it); requestRender(); };
    }
    const todoBtnEl = $('todoBtn');
    if (todoBtnEl) todoBtnEl.onclick = () => { toggleTodo(it.id); openDetail(it); requestRender(); };
    $('starBtn').onclick = () => { toggleStar(it.id); openDetail(it); requestRender(); };

    const ytOpenBtn = $('ytOpenBtn');
    if (ytOpenBtn) ytOpenBtn.addEventListener('click', () => {
      const base = ytOpenBtn.dataset.yt || '';
      if (!base) return;
      const active = !!(segState.player && segState.itemId === it.id);
      if (!active) return;
      let sec = 0;
      try { sec = segNowTime(); } catch (e) { sec = 0; }
      if (!sec || sec < 0) sec = Math.max(0, Math.floor((segState.items[segState.idx] || {}).start || 0));
      const sep = base.includes('?') ? '&' : '?';
      ytOpenBtn.href = safeUrl(base + sep + 't=' + Math.floor(sec) + 's') || '#';
      try { if (segState.player && segState.player.pauseVideo) segState.player.pauseVideo(); } catch (e) {}
    });

    const tagEditBtn = $('tagEditBtn');
    if (tagEditBtn) tagEditBtn.onclick = () => {
      S.tagEditOpenId = tagOpen ? '' : it.id;
      openDetail(it);
    };
    const tagBox = $('tagEditBox');
    if (tagBox) {
      const applyTags = arr => {
        setUserTags(it.id, arr);
        openDetail(it);
        requestRender();
      };
      tagBox.querySelectorAll('[data-tag-base]').forEach(b => {
        b.onclick = () => {
          const label = CAT_LABEL[b.dataset.tagBase];
          const cur = getTags(it);
          const i = cur.indexOf(label);
          if (i >= 0) cur.splice(i, 1); else cur.push(label);
          applyTags(cur);
        };
      });
      tagBox.querySelectorAll('[data-tag-del]').forEach(b => {
        b.onclick = () => {
          const cur = getTags(it).filter(t => t !== b.dataset.tagDel);
          applyTags(cur);
        };
      });
      const tagIn = $('tagInput');
      const doAddTag = () => {
        const v = ((tagIn && tagIn.value) || '').trim().replace(/^#+/, '');
        if (!v) { if (tagIn) tagIn.focus(); return; }
        const cur = getTags(it);
        if (cur.includes(v)) { toast('이미 있는 태그예요'); return; }
        S.tagFocusNext = true;
        applyTags(cur.concat([v]));
      };
      const tagAddBtn = $('tagAdd');
      if (tagAddBtn) tagAddBtn.onclick = doAddTag;
      if (tagIn) tagIn.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); doAddTag(); }
      });
      const tagResetBtn = $('tagReset');
      if (tagResetBtn) {
        let once = false;
        tagResetBtn.onclick = () => {
          if (!once) { once = true; tagResetBtn.textContent = '정말 자동 태그로?'; return; }
          clearUserTags(it.id);
          openDetail(it);
          requestRender();
          toast('자동 태그로 되돌렸어요');
        };
      }
      const tagDoneBtn = $('tagDone');
      if (tagDoneBtn) tagDoneBtn.onclick = () => { S.tagEditOpenId = ''; openDetail(it); };
      if (S.tagFocusNext) {
        S.tagFocusNext = false;
        if (tagIn) setTimeout(() => { try { tagIn.focus(); } catch (e) {} }, 40);
      }
    }

    const copyBtn = $('copyBtn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const ok = await copyText(copyPayload(it));
        toast(ok ? '복사됨!' : '복사에 실패했어요. 길게 눌러 복사해 주세요.');
      };
    }

    const noteView = $('noteView');
    const noteQuickRow = $('noteQuickRow');
    const noteEditBox = $('noteEditBox');
    const memoField = $('memoField');
    const tsField = $('tsField');
    const memoIn = $('memoInput');
    const tsIn = $('tsInput');
    const badge = $('memoSavedBadge');

    function showField(which){
      memoField.style.display = which === 'memo' ? '' : 'none';
      tsField.style.display = which === 'ts' ? '' : 'none';
      $('switchMemo').classList.toggle('primary', which === 'memo');
      $('switchTs').classList.toggle('primary', which === 'ts');
      const el = which === 'memo' ? memoIn : tsIn;
      setTimeout(() => el && el.focus(), 30);
    }
    function openNoteEditor(which){
      noteView.style.display = 'none';
      noteQuickRow.style.display = 'none';
      noteEditBox.style.display = '';
      showField(which || 'memo');
    }
    const editNoteBtn = $('editNoteBtn');
    if (editNoteBtn) editNoteBtn.onclick = () => openNoteEditor('memo');
    $('openMemoBtn').onclick = () => openNoteEditor('memo');
    $('openTsBtn').onclick = () => openNoteEditor('ts');
    $('switchMemo').onclick = () => showField('memo');
    $('switchTs').onclick = () => showField('ts');

    function savePersonalNote(close){
      const mv = memoIn.value.trim();
      const tv = tsIn.value.trim();
      if (mv) store.setItem('memo_' + it.id, mv); else store.removeItem('memo_' + it.id);
      if (tv) store.setItem('ts_' + it.id, tv); else store.removeItem('ts_' + it.id);
      scheduleSync();
      if (badge) {
        badge.classList.add('show');
        setTimeout(() => badge.classList.remove('show'), 1200);
      }
      renderList(getFiltered());
      if (close) openDetail(it);
    }
    memoIn.addEventListener('change', () => savePersonalNote(false));
    tsIn.addEventListener('change', () => savePersonalNote(false));
    $('saveNoteBtn').onclick = () => savePersonalNote(true);
    [memoIn, tsIn].forEach(inp => inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); savePersonalNote(true); }
    }));

    if (it.isSchedule) {
      const hideBtn = $('hideSchedBtn');
      if (hideBtn) hideBtn.onclick = () => {
        hideSched(it.id);
        closeSheet();
        requestRender();
        toast('일정을 숨겼어요', {label: '취소', onClick: () => { restoreSched(it.id); requestRender(); toast('일정을 되살렸어요'); }});
      };
      const restoreBtn = $('restoreSchedBtn');
      if (restoreBtn) restoreBtn.onclick = () => {
        restoreSched(it.id);
        closeSheet();
        requestRender();
        toast('일정을 되살렸어요');
      };
    }

    if (it.isCustom && !it.isSchedule) {
      $('editCustomBtn').onclick = () => openAddForm(it.date, it);
      const delBtn = $('delCustomBtn');
      let delConfirm = false;
      delBtn.onclick = () => {
        if (!delConfirm) { delConfirm = true; delBtn.textContent = '정말 삭제?'; return; }
        store.removeItem('custom_ev_' + it.id);
        forgetPhotos(it.id);
        markGone('custom_ev_' + it.id);
        scheduleSync(true);
        closeSheet();
        requestRender();
      };
    }

    if (!it.isCustom && it.manual) {
      const editVid = $('editVideoBtn');
      if (editVid) editVid.onclick = () => openVideoAddForm({editId: it.id});
      const delVid = $('delVideoBtn');
      let vidConfirm = false;
      if (delVid) delVid.onclick = () => {
        if (!vidConfirm) { vidConfirm = true; delVid.textContent = '정말 삭제?'; return; }
        deleteCustomVideo(it.id);
        closeSheet();
        requestRender();
        toast('달력에서 뺐어요');
      };
    }

    setupHero(it);
    setupSetlist(it);
    if (reopenSeg) {
      const pn = $('setlistPanel');
      if (pn) pn.hidden = false;
      const sb = $('setlistBtn');
      if (sb) { sb.classList.add('is-on'); sb.setAttribute('aria-expanded', 'true'); }
      segState.items = segItemsFor(it);
      if (segState.idx >= segState.items.length) segState.idx = 0;
      renderSegList();
      updateSegUI();
      syncSegRepeatUI();
    }
    requestAnimationFrame(syncSegDockPos);
    setTimeout(syncSegDockPos, 80);
  }
