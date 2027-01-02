/**
 * Detail sheet for one broadcast: metadata, actions, setlist editor, and hero player.
 */

import { CAT_LABEL, KIND_LABEL } from '../core/constants.js';
import { isItemLive } from '../core/live-now.js';
import { $, sheetBack, sheetBody } from '../core/dom.js';
import { BM_SVG, CHEV_D_SVG, CK_SVG, ED_SVG, EXT_SVG, LIST_SVG, MV_SVG, PLACEHOLDER, PLAY_SVG, PLUS_SVG, QUOTE_SVG, STAR_SVG, YT_SVG, X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { esc, fmtClock, fmtDur, fmtTime, isExternalManual, isYtUrl, parseSegTime, parseTsSeconds, playableVideoId, ytUrlOf } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { getFiltered, pickTagFilter } from './filters.js';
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
import { allItems, getMemo, getTs, isPrivateItem, isStar, isTodo, isWatched, memoShotsOf, privateBadgeHtml, thumbSrc, toggleStar, toggleTodo, toggleWatched } from '../services/library.js';
import { multiviewButtonHtml } from '../services/multiview.js';
import { addToList, createPlaylist, customLists, isInList, loadPlaylists, playlistExists, playlistName, removeFromList } from '../services/playlists.js';
import { parseScheduleLink, scheduleFormPayload, scheduleLinkHint, scheduleLinkOf, SCHED_SUMMARY_MAX, SCHED_TITLE_MAX } from '../core/schedule-edit.js';
import { fac2rsBadgeHtml, fac2rsMembersOfItem, fac2rsSoloMember } from '../core/fac2rs.js';
import { stripScrapTitlePrefix } from '../services/scrap-title.js';
import { applyScheduleDeleteLocal, applyScheduleUpdateLocal, deleteSharedSchedule, scheduleApiErrorText, updateSharedSchedule } from '../services/shared-schedules.js';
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

/**
 * 사진 없는 텍스트 스크랩(kind: memo) — 상세 시트에서 '예정' 폴백 카드를 띄우지 않는다.
 * 실제 사진·썸네일·유튜브 videoId 가 있는 스크랩과 예정 일정(isSchedule)은 그대로 보여 준다.
 */
function isTextMemoScrap(it){
    if (!it || !it.isCustom || it.isSchedule || it.kind !== 'memo') return false;
    if (memoShotsOf(it).length) return false;
    if (it.customImg || it.thumb || it.videoId || it.manualThumb) return false;
    return true;
  }

/* ── 상세 시트: 내 목록(재생목록) 담기 패널 ───────────────── */

/** 담을 목록 칩 = 내 목록만. 볼 예정(북마크)·즐겨찾기(별)는 바로 위 버튼 줄에 있어 중복이라 뺀다(v2.2.85). */
function detailPlIds(){
    return customLists().map(l => l.id).filter(playlistExists);
  }

/** 상세 시트 '담을 목록' 칩 HTML — 내 목록 + 새 목록. */
export function detailPlaylistChipsHtml(key){
    return detailPlIds().map(id => {
      const on = isInList(id, key);
      return `<button type="button" class="dt-pl-chip${on ? ' on' : ''}" data-dpl="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(playlistName(id))}</button>`;
    }).join('') +
      `<button type="button" class="dt-pl-chip is-new" id="detailPlNewBtn">${PLUS_SVG}<span>새 목록</span></button>`;
  }

export function detailPlaylistPanelHtml(it, open){
    return `<div class="dt-pl" id="detailPlPanel"${open ? '' : ' hidden'}>` +
      `<div class="dt-pl-head"><span>담을 목록</span><em>여러 개 선택</em></div>` +
      `<div class="dt-pl-chips" id="detailPlChips">${detailPlaylistChipsHtml('v:' + it.id)}</div>` +
      `<div class="dt-pl-new" id="detailPlNew" hidden>` +
        `<input type="text" id="detailPlNewIn" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="새 목록 이름">` +
        `<button type="button" id="detailPlNewOk">만들기</button>` +
      `</div>` +
    `</div>`;
  }

function bindDetailPlaylist(it){
    const btn = $('plListBtn');
    const panel = $('detailPlPanel');
    const chips = $('detailPlChips');
    if (!btn || !panel || !chips) return;
    const key = 'v:' + it.id;
    /* 칩 토글은 상세 시트를 다시 그리지 않는다 — 재생 중인 hero/구간 플레이어를 건드리지 않도록. */
    const syncRowButtons = () => {
      const t = $('todoBtn'), st = $('starBtn');
      if (t) { const on = isInList('later', key); t.classList.toggle('todo-on', on); t.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      if (st) { const on = isInList('star', key); st.classList.toggle('star-on', on); st.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      btn.classList.toggle('list-on', customLists().some(l => isInList(l.id, key)));
    };
    const toggleChip = b => {
      const id = b.dataset.dpl;
      const name = playlistName(id) || '목록';
      if (isInList(id, key)) removeFromList(id, key); else addToList(id, key);
      const now = isInList(id, key);
      b.classList.toggle('on', now);
      b.setAttribute('aria-pressed', now ? 'true' : 'false');
      syncRowButtons();
      requestRender();
      toast(now ? `${name}에 담았어요` : `${name}에서 뺐어요`);
    };
    const bindChips = () => {
      chips.querySelectorAll('[data-dpl]').forEach(b => { b.onclick = () => toggleChip(b); });
      const nb = $('detailPlNewBtn');
      if (nb) nb.onclick = () => {
        const box = $('detailPlNew');
        if (!box) return;
        box.hidden = false;
        const inp = $('detailPlNewIn');
        if (inp) { inp.value = ''; inp.focus(); }
      };
    };
    const repaintChips = () => { chips.innerHTML = detailPlaylistChipsHtml(key); bindChips(); };
    const createNow = () => {
      const inp = $('detailPlNewIn');
      const name = (inp && inp.value.trim()) || '';
      if (!name) { if (inp) inp.focus(); return; }
      const l = createPlaylist(name);
      if (!l) return;
      addToList(l.id, key);
      const box = $('detailPlNew');
      if (box) box.hidden = true;
      syncRowButtons();
      repaintChips();
      requestRender();
      toast(`${l.name}에 담았어요`);
    };
    bindChips();
    const okBtn = $('detailPlNewOk');
    if (okBtn) okBtn.onclick = createNow;
    const newIn = $('detailPlNewIn');
    if (newIn) newIn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); createNow(); } });

    btn.onclick = () => {
      const willOpen = panel.hidden;
      S.detailPlOpenId = willOpen ? it.id : '';
      panel.hidden = !willOpen;
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      btn.classList.toggle('is-on', willOpen);
      if (willOpen) repaintChips();
    };
  }

export function openDetail(it){
    if (S.tagEditOpenId && S.tagEditOpenId !== it.id) S.tagEditOpenId = '';
    if (S.detailPlOpenId && S.detailPlOpenId !== it.id) S.detailPlOpenId = '';
    S.detailOpenId = it.id;
    loadPlaylists();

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
    const facMems = fac2rsMembersOfItem(it, mainTitle);
    const facSolo = fac2rsSoloMember(it, mainTitle);
    const titleShown = stripScrapTitlePrefix(mainTitle, it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const isMemo = it.isCustom && it.kind === 'memo';
    const isXPost = isMemo && (!!it.tweet || /https?:\/\/(x|twitter)\.com\//i.test(ytUrl));
    const catBadges = isMemo ? '' : tagBadgesHtml(getTags(it), it);
    const tagOpen = !isMemo && S.tagEditOpenId === it.id;

    let h = `<div class="sheet-head">` +
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">` +
      (facSolo
        ? `<span class="tag" style="background:${esc(facSolo.color)};color:#0b1116;padding:2px 7px;border-radius:6px">${esc(facSolo.name)}</span>`
        : `<span class="tag" style="background:${esc(ch.color)};color:#0b1116;padding:2px 7px;border-radius:6px">${esc(chLabel(it))}</span>` + fac2rsBadgeHtml(facMems)) +
      (it.isCustom ? `<span class="tag custom">${esc(KIND_LABEL[it.kind] || '일정')}</span>` : '') +
      (isXPost ? `<span class="tag" style="background:var(--bg3);color:var(--ink2);padding:2px 7px;border-radius:6px">X</span>` : '') +
      (isItemLive(it) ? `<span class="tag live">LIVE</span>` : ((!hasSummary(it) && !watched && isUpcoming(it)) ? `<span class="tag up">예정</span>` : '')) +
      catBadges +
      (isMemo ? '' : `<button type="button" class="tag-edit-btn${tagOpen ? ' on' : ''}" id="tagEditBtn" aria-expanded="${tagOpen ? 'true' : 'false'}" aria-label="태그 수정">${ED_SVG}태그</button>`) +
      `<span style="font-size:12px;color:var(--ink3)">${esc(it.date)}${tStr ? ' · ' + esc(tStr) : ''}${dStr ? ' · ' + esc(dStr) : ''}</span>` +
      `</div>` +
      `<button type="button" class="sheet-close" id="closeSheet">${X_SVG}</button></div>`;
    if (tagOpen) h += tagEditBoxHtml(it, getTags(it), Array.isArray(getUserTags(it.id)));

    const twFull = (it.tweet && it.tweet.photoFull) || [];
    if (!isTextMemoScrap(it)) h += `<div class="hero-thumb${isPrivateItem(it) ? ' is-private' : ''}" id="heroThumb">${heroImgHtml(it)}</div>`;

    if (it.isCustom) {
      const allShots = memoShotsOf(it);
      const shots = allShots.slice(1);
      if (shots.length) h += `<div class="img-gallery">` + shots.map((src, i) =>
        `<img src="${esc(safeImgUrl(src))}" alt=""${isTweetImg(src) ? ' referrerpolicy="no-referrer" data-full="' + esc(safeImgUrl(twFull[i + 1] || src)) + '"' : ''}>`).join('') + `</div>`;
    }
    if (it.tweet && it.tweet.quote) {
      h += `<div class="dt-quote">${QUOTE_SVG}<b>@${esc(it.tweet.quote.handle || '')}</b> ${esc(tweetFirstLine(it.tweet.quote.text, 120))}</div>`;
    }
    h += `<h3 class="sheet-title">${esc(titleShown)}</h3>`;
    if (it.title && mainTitle && mainTitle !== it.title) h += `<p class="sheet-rawtitle">${esc(it.title)}</p>`;
    else h += `<div style="height:6px"></div>`;

    const playId = playableVideoId(it);
    let topParts = '';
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
      bottomParts += `<button type="button" class="setlist-btn" id="setlistBtn" aria-expanded="false" aria-controls="setlistPanel" title="Setlist · 구간 반복"><span>Setlist${segCnt ? ` · ${segCnt}` : ''}</span>${CHEV_D_SVG}</button>`;
    }
    bottomParts += `<div class="act-right">`;
    /* 같은 시간대 동시 합방(2~4시점)이면 Holodex 멀티뷰 싱크 바로가기를 선 아이콘 하나로 — 회색 박스 없이 기존 .btn-watch 선 스타일 그대로. */
    if (!it.isCustom) bottomParts += multiviewButtonHtml(it, allItems(), MV_SVG);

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
      const inList = customLists().some(l => isInList(l.id, 'v:' + it.id));
      const plOpen = S.detailPlOpenId === it.id;
      bottomParts += `<button type="button" class="btn-watch state pl-list${inList ? ' list-on' : ''}${plOpen ? ' is-on' : ''}" id="plListBtn" title="내 목록에 담기" aria-label="내 목록에 담기" aria-expanded="${plOpen ? 'true' : 'false'}" aria-controls="detailPlPanel">${LIST_SVG}</button>`;
      bottomParts += `<button type="button" class="btn-watch state${watched ? ' done-on' : ''}" id="watchBtn" title="시청 완료" aria-label="시청 완료" aria-pressed="${watched ? 'true' : 'false'}">${CK_SVG}</button>`;
    }
    bottomParts += `</div>`;

    h += `<div class="sheet-actions">` +
      (topParts ? `<div class="act-row top">${topParts}</div>` : '') +
      `<div class="act-row bottom">${bottomParts}</div>` +
      `</div>`;

    if (!isMemo) h += detailPlaylistPanelHtml(it, S.detailPlOpenId === it.id);
    if (playId) h += segPanelHtml();
    if (!it.isCustom) h += `<div id="sumSection">${summarySectionHtml(it)}</div>`;

    const tsChips = tsVal.split(/[,\n]+/).map(x => x.trim()).filter(Boolean).map(tok => {
      const sec = parseTsSeconds(tok);
      if (sec == null || !ytUrl || it.isCustom || !isYtUrl(ytUrl)) return `<span class="ts-chip">${esc(tok)}</span>`;
      const sep = ytUrl.includes('?') ? '&' : '?';
      return `<a class="ts-chip" href="${esc(safeUrl(ytUrl + sep + 't=' + sec))}" target="_blank" rel="noopener"><span class="ts-play" aria-hidden="true">${PLAY_SVG}</span>${esc(tok)}</a>`;
    }).join('');

    const hasNote = !!(memo || tsVal);
    h += `<div id="noteView" style="${hasNote ? '' : 'display:none'}">` +
      `<div class="note-box">` +
      `<h4 style="margin-bottom:4px">내 기록 <button type="button" id="editNoteBtn" style="font-size:11px;color:var(--ink3);font-weight:700">편집</button></h4>` +
      (memo ? `<p style="font-size:12.5px">${esc(memo)}</p>` : '') +
      (tsChips ? `<div class="ts-chips" style="margin-top:${memo ? '6px' : '2px'}">${tsChips}</div>` : '') +
      `</div></div>`;

    const quickStyle = it.isCustom && it.kind === 'memo' ? 'display:none' : (hasNote ? 'display:none' : 'display:flex');
    h += `<div id="noteQuickRow" class="note-quick" style="${quickStyle}">` +
      `<button type="button" class="tool-btn" id="openMemoBtn">${PLUS_SVG}<span>한줄 후기</span></button>` +
      `<button type="button" class="tool-btn" id="openTsBtn">${PLUS_SVG}<span>하이라이트</span></button>` +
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

    if (it.isSchedule) {
      h += `<div class="sched-act">` +
        `<button type="button" class="sched-act-btn" id="schedEditBtn">수정</button>` +
        `<button type="button" class="sched-act-btn del" id="schedDelBtn">삭제</button>` +
        `</div>`;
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
    bindDetailPlaylist(it);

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
    /* 상세 시트의 태그 칩을 누르면 시트를 닫고 그 태그가 붙은 방송만 모아 본다.
       편집 상자 안의 토글(data-tag-base)·삭제 버튼(data-tag-del)과는 별개다. */
    sheetBody.querySelectorAll('[data-tag-pick]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        closeSheet();
        pickTagFilter(b.dataset.tagPick);
      };
    });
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
      const editBtn = $('schedEditBtn');
      if (editBtn) editBtn.onclick = () => openScheduleEdit(it);
      const delBtn = $('schedDelBtn');
      if (delBtn) delBtn.onclick = () => openScheduleDelete(it);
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

/* ── 공용 예정 일정 수정 ───────────────────────────────────── */

const SCHED_FORM_MSG = {
  invalid_date: '날짜를 확인해 주세요',
  invalid_time: '시각은 20:00 형식이나 미정으로 넣어 주세요',
  invalid_title: '제목을 넣어 주세요 (120자까지, < > 없이)',
  invalid_link: '유튜브 링크나 11자리 영상 ID를 확인해 주세요',
  invalid_summary: '메모가 너무 길어요 (1000자까지, < > 없이)'
};

function openScheduleEdit(it){
    const linkInit = scheduleLinkOf(it);
    const h = `<div class="sheet-head">` +
      `<b style="font-size:15.5px">예정 일정 수정</b>` +
      `<button type="button" class="sheet-close" id="closeSheet" aria-label="닫기">${X_SVG}</button></div>` +
      `<div class="form-row">` +
        `<div class="form-group"><label for="seDate">날짜</label><input type="date" id="seDate" class="f-in" value="${esc(it.date || '')}"></div>` +
        `<div class="form-group"><label for="seTime">시각</label><input type="text" id="seTime" class="f-in" autocomplete="off" spellcheck="false" placeholder="20:00 · 미정" value="${esc(it.time || '')}"></div>` +
      `</div>` +
      `<div class="form-group"><label for="seTitle">제목</label><input type="text" id="seTitle" class="f-in" maxlength="${SCHED_TITLE_MAX}" value="${esc(it.title || '')}"></div>` +
      `<div class="form-group"><label for="seLink">유튜브 링크 <span class="fg-opt">videoId 자동 추출</span></label>` +
        `<input type="url" id="seLink" class="f-in" inputmode="url" autocomplete="off" spellcheck="false" placeholder="youtu.be/…" value="${esc(linkInit)}">` +
        `<div class="se-hint" id="seHint"></div>` +
      `</div>` +
      `<div class="form-group"><label for="seSummary">메모 <span class="fg-opt">선택</span></label>` +
        `<textarea id="seSummary" class="f-in" rows="3" maxlength="${SCHED_SUMMARY_MAX}">${esc(it.summary || '')}</textarea></div>` +
      `<div class="se-actions">` +
        `<button type="button" class="btn-sec" id="seCancel">취소</button>` +
        `<button type="button" class="btn-primary" id="seSave">공용 저장</button>` +
      `</div>`;
    sheetBody.innerHTML = h;
    const box = $('sheet');
    if (box) box.scrollTop = 0;
    sheetBack.classList.add('open');

    $('closeSheet').onclick = closeSheet;
    $('seCancel').onclick = () => openDetail(it);

    const linkEl = $('seLink'), hintEl = $('seHint');
    const syncHint = () => {
      hintEl.textContent = scheduleLinkHint(linkEl.value);
      const vid = parseScheduleLink(linkEl.value).videoId;
      hintEl.classList.toggle('warn', !!linkEl.value.trim() && !vid);
    };
    linkEl.addEventListener('input', syncHint);
    syncHint();

    const saveBtn = $('seSave');
    saveBtn.onclick = async () => {
      if (saveBtn.disabled) return;
      const checked = scheduleFormPayload({
        date: $('seDate').value,
        time: $('seTime').value,
        title: $('seTitle').value,
        link: linkEl.value,
        summary: $('seSummary').value
      });
      if (!checked.ok) { toast(SCHED_FORM_MSG[checked.error] || '입력값을 확인해 주세요'); return; }
      saveBtn.disabled = true;
      saveBtn.textContent = '저장 중…';
      try {
        const res = await updateSharedSchedule(it.id, checked.value);
        const updated = res.item || Object.assign({}, it, checked.value);
        applyScheduleUpdateLocal(updated);
        requestRender();
        openDetail(updated);
        toast('공용 일정이 수정됐어요');
      } catch (e) {
        toast(scheduleApiErrorText(e));
        saveBtn.disabled = false;
        saveBtn.textContent = '공용 저장';
      }
    };
  }

/* ── 공용 예정 일정 삭제 ───────────────────────────────────── */

function openScheduleDelete(it){
    const when = it.time ? `${it.date || ''} · ${it.time}` : (it.date || '');
    const h = `<div class="sched-del-wrap">` +
      `<div class="sched-del-title">공용 일정에서 삭제할까요?</div>` +
      `<div class="sched-del-name">${esc(itemTitle(it))}</div>` +
      `<div class="sched-del-when">${esc(when)}</div>` +
      `<div class="sched-del-warn">언니 화면에서도 함께 삭제돼요 (복구 가능)</div>` +
      `<div class="sched-del-acts">` +
        `<button type="button" class="btn-sec" id="sdCancel">취소</button>` +
        `<button type="button" class="btn-danger-solid" id="sdOk">삭제</button>` +
      `</div>` +
      `<p class="sched-del-foot">실수로 지워도 깃허브 기록에 남아 있어<br>마루에게 말씀하시면 바로 복구해 드려요</p>` +
      `</div>`;
    sheetBody.innerHTML = h;
    const box = $('sheet');
    if (box) box.scrollTop = 0;
    sheetBack.classList.add('open');

    $('sdCancel').onclick = () => openDetail(it);
    const okBtn = $('sdOk');
    okBtn.onclick = async () => {
      if (okBtn.disabled) return;
      okBtn.disabled = true;
      okBtn.textContent = '삭제 중…';
      try {
        await deleteSharedSchedule(it.id);
        applyScheduleDeleteLocal(it.id);
        closeSheet();
        requestRender();
        toast('공용 일정이 삭제됐어요');
      } catch (e) {
        toast(scheduleApiErrorText(e));
        okBtn.disabled = false;
        okBtn.textContent = '삭제';
      }
    };
  }
