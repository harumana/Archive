/**
 * Inbox (“보관함”): watch-later rows, clip cards, and the clip detail sheet.
 */

import { $, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import { CK_SVG, ED_SVG, PLACEHOLDER } from '../core/icons.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { esc } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { chipName, sheetHeadHtml } from './channels.js';
import { bindEpCards, epCardHtml } from './list.js';
import { closeSheet } from './sheet.js';
import { allChannelIds, ensureAll } from '../services/channels.js';
import { clipById, loadClips, saveClips, starIds, starItems, todoIds, todoItems } from '../services/clips.js';
import { clipSrcLabel, fetchClipMeta, fetchTweetInfo, parseClipUrl, tweetFirstLine, tweetIdOf } from '../services/x-post.js';
import { store } from '../core/storage.js';

function clipCardHtml(c){
    const src = clipSrcLabel(c);
    const tw = c.tweet || null;
    const thumb = c.thumb
      ? `<img src="${esc(safeImgUrl(c.thumb))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${PLACEHOLDER}">`
      : `<span class="clip-src-ic">${esc(src)}</span>`;
    const oshi = (c.oshi || []).map(id => {
      const ch = S.chMap[id];
      return `<span class="clip-osh"><i class="dot" style="background:${esc((ch && ch.color) || '#8b93a3')}"></i>${esc(ch ? chipName(ch) : id)}</span>`;
    }).join('');
    const author = tw && tw.handle ? `<span class="clip-hd">@${esc(tw.handle)}</span>`
      : (c.channel ? `<span>${esc(c.channel)}</span>` : '');
    const note = c.note ? `<div class="clip-note">${esc(c.note)}</div>` : '';
    const quote = tw && tw.quote
      ? `<div class="mc-quote">↪ <b>@${esc(tw.quote.handle || '')}</b> ${esc(tweetFirstLine(tw.quote.text, 60))}</div>` : '';
    const extra = tw && tw.photos && tw.photos.length > 1
      ? `<div class="clip-shots">` + tw.photos.slice(1, 4).map((u, i) =>
          `<img src="${esc(safeImgUrl(u))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-full="${esc(safeImgUrl((tw.photoFull || [])[i + 1] || u))}">`).join('') + `</div>`
      : '';
    return `<div class="clip-card${c.watched ? ' seen' : ''}" data-clip="${esc(c.id)}">` +
      `<div class="clip-thumb">${thumb}</div>` +
      `<div class="clip-meta">` +
        `<div class="clip-top"><span class="clip-src">${esc(src)}</span>${author}${oshi}</div>` +
        `<div class="clip-title">${esc(c.title || c.url)}</div>${note}${quote}${extra}` +
      `</div>` +
      `<div class="clip-acts">` +
        `<button type="button" class="mini-act star${c.starred ? ' on' : ''}" data-clipstar="${esc(c.id)}" aria-label="즐겨찾기 별" aria-pressed="${c.starred ? 'true' : 'false'}" title="즐겨찾기">★</button>` +
        `<button type="button" class="mini-act chk${c.watched ? ' on' : ''}" data-clipseen="${esc(c.id)}" aria-label="다 봤음" aria-pressed="${c.watched ? 'true' : 'false'}" title="${c.watched ? '볼 예정으로 되돌리기' : '다 봤음'}">${CK_SVG}</button>` +
        `<button type="button" class="mini-act" data-clipedit="${esc(c.id)}" aria-label="수정" title="수정">${ED_SVG}</button>` +
        `<button type="button" class="mini-act del" data-clipdel="${esc(c.id)}" aria-label="삭제" title="삭제">✕</button>` +
      `</div>` +
      `</div>`;
  }

export function renderInbox(){
    const page = $('inboxPage');
    if (!page) return;
    loadClips();

    const laterItems = todoItems();
    const starredItems = starItems();
    const missing = (todoIds().length + starIds().length) - (laterItems.length + starredItems.length);

    if (missing > 0 && !S.inboxLoading && !S.inboxTried && allChannelIds().length) {
      S.inboxLoading = true;
      S.inboxTried = true;
      ensureAll()
        .then(() => { S.inboxLoading = false; if (S.tab === 'inbox') renderInbox(); })
        .catch(() => { S.inboxLoading = false; });
    }

    const byNew = (a, b) => String(b.updatedAt || b.addedAt || '').localeCompare(String(a.updatedAt || a.addedAt || ''));
    const unseenClips = S.clipItems.filter(c => !c.watched).sort(byNew);
    const starredClips = S.clipItems.filter(c => c.starred)
      .sort((a, b) => (a.watched ? 1 : 0) - (b.watched ? 1 : 0) || byNew(a, b));

    const seg = ['later', 'star'].includes(S.inboxSeg) ? S.inboxSeg : 'later';
    if (S.inboxSeg !== seg) {
      S.inboxSeg = seg;
      try { store.setItem('bg_inbox_seg', seg); } catch (e) {}
    }
    const counts = {
      later: laterItems.length + unseenClips.length,
      star: starredItems.length + starredClips.length
    };

    const segHtml = [['later', '볼 예정'], ['star', '★ 즐겨찾기']]
      .map(([k, label]) => `<button type="button" data-seg="${k}" class="${seg === k ? 'on' : ''}" aria-pressed="${seg === k ? 'true' : 'false'}">${label}<em>${counts[k]}</em></button>`)
      .join('');

    const sec = (title, n, inner) =>
      `<div class="inbox-sec"><div class="inbox-sec-head"><h3>${title}</h3><span class="is-count">${n}개</span></div>${inner}</div>`;
    const links = (arr, empty) => arr.length
      ? `<div class="clip-list">${arr.map(clipCardHtml).join('')}</div>`
      : `<div class="page-empty">${empty}</div>`;
    const casts = (arr, empty) => arr.length
      ? `<div class="ep-list">${arr.map(it => epCardHtml(it, {shortDate: true})).join('')}</div>`
      : `<div class="page-empty">${empty}</div>`;

    let body = '';
    if (seg === 'later') {
      body = sec('볼 예정 방송', laterItems.length,
          casts(laterItems, '볼 예정으로 담아 둔 방송이 없어요.<br>방송 카드의 <b>북마크</b>를 누르면 여기 모여요.')) +
        sec('안 본 링크', unseenClips.length,
          links(unseenClips, '아직 안 본 링크가 없어요.<br>아래 입력창에 링크를 붙여 넣어 키리누키·쇼츠·X 글을 모아 두세요.')) +
        (S.inboxLoading ? `<p class="cf-hint">방송 정보를 불러오는 중…</p>` : '');
    } else if (seg === 'star') {
      body = sec('즐겨찾기 방송', starredItems.length,
          casts(starredItems, '별표(★)를 찍어 둔 방송이 없어요.<br>방송 카드나 상세 화면의 <b>★</b>를 누르면 여기 모여요.')) +
        sec('즐겨찾기 링크', starredClips.length,
          links(starredClips, '별표(★)를 찍어 둔 링크가 없어요.<br>링크 카드의 <b>★</b>로 담아 두세요.')) +
        (S.inboxLoading ? `<p class="cf-hint">방송 정보를 불러오는 중…</p>` : '');
    }

    page.innerHTML =
      `<div class="page-head"><h2>보관함</h2><span class="ph-sub">${counts.later ? counts.later + '개 남음' : '남은 것 없음'}</span></div>` +
      `<div class="inbox-seg" id="inboxSeg" role="group" aria-label="보관함 보기">${segHtml}</div>` +
      body +
      `<div class="inbox-quick"><div class="inbox-quick-in">` +
        `<input id="inboxQuickUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="링크 바로 담기 (유튜브 · X · 블로그)" enterkeyhint="done">` +
        `<button type="button" id="inboxQuickAdd">담기</button>` +
      `</div></div>`;

    const qIn = $('inboxQuickUrl'), qBtn = $('inboxQuickAdd');
    let qBusy = false;
    const quickAdd = async () => {
      if (qBusy) return;
      const raw = (qIn && qIn.value.trim()) || '';
      if (!raw) { if (qIn) qIn.focus(); return; }
      const m = parseClipUrl(raw);
      if (!m) { toast('http로 시작하는 주소를 넣어 주세요'); if (qIn) qIn.focus(); return; }
      qBusy = true;
      if (qBtn) { qBtn.disabled = true; qBtn.textContent = '담는 중…'; }
      const tid = tweetIdOf(raw);
      let info = null;
      try { info = tid ? await fetchTweetInfo(raw) : await fetchClipMeta(m.url); } catch (e) {}
      const twInfo = (tid && info && info.id) ? info : null;
      const now = new Date().toISOString();
      const rec = {
        id: 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        url: m.url,
        kind: m.kind,
        videoId: m.videoId || '',
        thumb: (twInfo && ((twInfo.photos && twInfo.photos[0]) || twInfo.videoThumb)) ||
          (info && info.thumb) ||
          (m.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg` : ''),
        title: (twInfo && (tweetFirstLine(twInfo.text, 90) || twInfo.author)) ||
          (info && info.title) ||
          raw.replace(/^https?:\/\//, '').slice(0, 90),
        channel: (twInfo && twInfo.author) || (info && info.author) || '',
        oshi: [],
        note: '',
        watched: false,
        addedAt: now,
        updatedAt: now
      };
      if (twInfo) {
        rec.tweet = {
          id: String(twInfo.id),
          author: twInfo.author || '',
          handle: twInfo.handle || '',
          text: twInfo.text || '',
          photos: (twInfo.photos || []).slice(0, 4),
          photoFull: (twInfo.photoFull || []).slice(0, 4),
          videoThumb: twInfo.videoThumb || '',
          quote: twInfo.quote || null,
          date: twInfo.date || ''
        };
      } else if (info && info.tweet && info.tweet.id) {
        const tw = info.tweet;
        rec.tweet = {
          id: String(tw.id),
          author: tw.author || '',
          handle: tw.handle || '',
          text: tw.text || '',
          photos: (tw.photos || []).slice(0, 4),
          photoFull: (tw.photoFull || []).slice(0, 4),
          videoThumb: tw.videoThumb || '',
          quote: tw.quote || null,
          date: tw.date || ''
        };
      }
      loadClips();
      S.clipItems.unshift(rec);
      saveClips();
      qBusy = false;
      renderInbox();
      toast('보관함에 담았어요');
    };
    if (qBtn) qBtn.onclick = quickAdd;
    if (qIn) qIn.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); quickAdd(); }
    });

    const segEl = $('inboxSeg');
    if (segEl) segEl.querySelectorAll('[data-seg]').forEach(b => {
      b.onclick = () => {
        S.inboxSeg = b.dataset.seg;
        try { store.setItem('bg_inbox_seg', S.inboxSeg); } catch (e) {}
        renderInbox();
      };
    });

    page.querySelectorAll('.ep-list').forEach(list => bindEpCards(list));
    page.querySelectorAll('[data-clipstar]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); toggleClipStar(b.dataset.clipstar); };
    });
    page.querySelectorAll('[data-clipseen]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); toggleClipSeen(b.dataset.clipseen); };
    });
    page.querySelectorAll('[data-clipedit]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); openClipSheet(clipById(b.dataset.clipedit)); };
    });
    page.querySelectorAll('[data-clipdel]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); askDeleteClip(b.dataset.clipdel, b); };
    });
    page.querySelectorAll('.clip-card img[data-full]').forEach(im => {
      im.onclick = ev => { ev.stopPropagation(); const u = safeImgUrl(im.dataset.full); if (u) window.open(u, '_blank', 'noopener'); };
    });
    page.querySelectorAll('.clip-card').forEach(card => {
      card.onclick = () => {
        const c = clipById(card.dataset.clip);
        const u = safeUrl(c && c.url);
        if (u) window.open(u, '_blank', 'noopener');
      };
    });
  }

function toggleClipStar(id){
    const c = clipById(id);
    if (!c) return;
    c.starred = !c.starred;
    c.updatedAt = new Date().toISOString();
    saveClips();
    toast(c.starred ? '즐겨찾기에 담았어요' : '즐겨찾기에서 뺐어요');
    renderInbox();
  }

function toggleClipSeen(id){
    const c = clipById(id);
    if (!c) return;
    if (!c.watched) {
      if (c.starred) {
        c.watched = true;
        c.updatedAt = new Date().toISOString();
        saveClips();
        toast('다 본 링크라 즐겨찾기에만 남겨 뒀어요');
        renderInbox();
        return;
      }
      removeClip(id);
      toast('다 본 링크라 보관함에서 치웠어요', {label: '되돌리기', onClick: () => restoreClip(c)});
      return;
    }
    c.watched = false;
    c.updatedAt = new Date().toISOString();
    saveClips();
    toast('볼 예정으로 되돌렸어요');
    renderInbox();
  }

function restoreClip(rec){
    if (!rec || !rec.id) return;
    S.clipGone = S.clipGone.filter(x => x !== rec.id);
    if (!S.clipItems.some(x => x.id === rec.id)) S.clipItems.push(rec);
    saveClips();
    if (S.tab === 'inbox') renderInbox();
    toast('되돌렸어요');
  }

function askDeleteClip(id, btn){
    if (S.clipDelPending === id) {
      S.clipDelPending = '';
      removeClip(id);
      toast('보관함에서 지웠어요');
      return;
    }
    S.clipDelPending = id;
    if (btn) {
      btn.textContent = '삭제?';
      btn.classList.add('confirm');
    }
    setTimeout(() => {
      if (S.clipDelPending !== id) return;
      S.clipDelPending = '';
      if (btn && btn.isConnected) { btn.textContent = '✕'; btn.classList.remove('confirm'); }
    }, 2600);
  }

function removeClip(id){
    const at = S.clipItems.findIndex(x => x.id === id);
    const rec = at >= 0 ? S.clipItems[at] : null;
    S.clipItems = S.clipItems.filter(x => x.id !== id);
    if (!S.clipGone.includes(id)) S.clipGone.push(id);
    saveClips();
    if (S.tab === 'inbox') renderInbox();
    return rec;
  }

export function openClipSheet(clip){
    const c = clip || null;
    const sel = new Set(c && Array.isArray(c.oshi) ? c.oshi : []);
    let meta = c ? {url: c.url, kind: c.kind, videoId: c.videoId || ''} : null;
    let thumb = c ? (c.thumb || '') : '';
    let titleAuto = !c || !c.title;
    let chAuto = !c || !c.channel;
    let tweet = (c && c.tweet) || null;
    let busy = false;

    const favChs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const oshiHtml = favChs.length
      ? favChs.map(ch => `<button type="button" class="cf-chip${sel.has(ch.id) ? ' on' : ''}" data-oshi="${esc(ch.id)}" style="--ch-c:${esc(ch.color)}" aria-pressed="${sel.has(ch.id) ? 'true' : 'false'}"><i class="dot" style="background:${esc(ch.color)}"></i>${esc(chipName(ch))}</button>`).join('')
      : '<span class="cf-hint">켜 둔 라이버가 없어요. 라이버 줄에서 먼저 골라 주세요.</span>';

    sheetBody.innerHTML =
      sheetHeadHtml(c ? '링크 수정' : '링크 저장', '') +
      `<div class="clip-form">` +
        `<div class="form-group">` +
          `<label for="cfUrl">주소</label>` +
          `<div class="share-row">` +
            `<input id="cfUrl" class="f-in sm" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="링크를 붙이면 자동으로 채워요" value="${esc(c ? c.url : '')}">` +
            `<button type="button" id="cfFetch">가져오기</button>` +
          `</div>` +
          `<p class="cf-hint" id="cfHint">유튜브·X·블로그 링크 모두 담을 수 있어요. 제목과 사진을 자동으로 채워요.</p>` +
        `</div>` +
        `<div class="cf-preview" id="cfPreview"></div>` +
        `<div class="form-group"><label for="cfTitle">제목</label>` +
          `<input id="cfTitle" class="f-in sm" type="text" value="${esc(c ? c.title : '')}" placeholder="자동으로 못 채우면 직접 적어 주세요" enterkeyhint="done">` +
        `</div>` +
        `<details class="memo-more" id="cfMore">` +
          `<summary>세부 설정 <span class="mm-sub">채널 · 라이버 · 메모</span></summary>` +
          `<div class="mm-body">` +
            `<div class="form-group"><label for="cfCh">채널·올린 사람</label>` +
              `<input id="cfCh" class="f-in sm" type="text" value="${esc(c ? (c.channel || '') : '')}" placeholder="선택" enterkeyhint="done">` +
            `</div>` +
            `<div class="form-group"><label>라이버</label><div class="cf-chips" id="cfOshi">${oshiHtml}</div>` +
              `<p class="cf-hint">고른 라이버 색으로 보관함에서 구분돼요.</p>` +
            `</div>` +
            `<div class="form-group"><label for="cfNote">메모</label>` +
              `<textarea id="cfNote" class="f-in sm" rows="2" placeholder="왜 담아 뒀는지 한 줄">${esc(c ? (c.note || '') : '')}</textarea>` +
            `</div>` +
          `</div>` +
        `</details>` +
        `<div class="cf-actions">` +
          `<button type="button" class="btn-primary" id="cfSave">${c ? '저장' : '보관함에 담기'}</button>` +
          `<button type="button" class="btn-sec" id="cfCancel" style="width:auto;padding:0 16px;display:inline-flex;align-items:center;margin-top:0">취소</button>` +
        `</div>` +
        (c ? `<button type="button" class="ed-reset" id="cfDel">보관함에서 삭제</button>` : '') +
      `</div>`;

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const urlIn = $('cfUrl'), titleIn = $('cfTitle'), chIn = $('cfCh'), noteIn = $('cfNote');
    const setHint = (t, err) => {
      const h = $('cfHint');
      if (!h) return;
      h.textContent = t;
      h.classList.toggle('err', !!err);
    };

    const renderPreview = () => {
      const pv = $('cfPreview');
      if (!pv) return;
      if (!thumb) { pv.innerHTML = ''; return; }
      pv.innerHTML =
        `<div class="cf-thumb"><img src="${esc(safeImgUrl(thumb))}" alt="" referrerpolicy="no-referrer" data-fallback="${PLACEHOLDER}"></div>` +
        `<div class="cf-pv-t"><b>${esc((titleIn && titleIn.value.trim()) || '제목 없음')}</b>` +
        `<small>${esc((tweet && tweet.handle ? '@' + tweet.handle : (chIn && chIn.value.trim())) || (meta && meta.kind === 'youtube' ? 'YouTube' : '링크'))}</small></div>`;
    };
    renderPreview();

    if (titleIn) titleIn.addEventListener('input', () => { titleAuto = false; renderPreview(); });
    if (chIn) chIn.addEventListener('input', () => { chAuto = false; });

    const lookup = async (quiet) => {
      const raw = (urlIn && urlIn.value.trim()) || '';
      if (!raw) return;
      const m = parseClipUrl(raw);
      if (!m) {
        if (!quiet) setHint('http로 시작하는 주소를 넣어 주세요.', true);
        return;
      }
      meta = m;
      if (m.videoId) {
        thumb = `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg`;
        renderPreview();
      }
      if (busy) return;
      busy = true;

      const tid = tweetIdOf(raw);
      if (tid) {
        setHint('X에서 가져오는 중…', false);
        const info = await fetchTweetInfo(raw);
        busy = false;
        if (info) {
          tweet = info;
          if (titleAuto && titleIn) titleIn.value = tweetFirstLine(info.text, 90) || info.author || '';
          if (chAuto && chIn) chIn.value = info.author || '';
          if (info.photos && info.photos.length) thumb = info.photos[0];
          else if (info.videoThumb) thumb = info.videoThumb;
          setHint((info.hasMedia ? '본문과 사진을 가져왔어요.' : '본문을 가져왔어요.') + ' 그대로 담으면 돼요.', false);
          renderPreview();
        } else {
          setHint('X 글을 읽지 못했어요 — 제목을 직접 적어 주세요.', false);
        }
        return;
      }

      setHint('제목을 가져오는 중…', false);
      const info = await fetchClipMeta(m.url);
      busy = false;
      if (info) {
        if (titleAuto && info.title && titleIn) titleIn.value = info.title;
        if (chAuto && info.author && chIn) chIn.value = info.author;
        if (info.thumb) thumb = info.thumb;
        setHint(info.title ? '가져왔어요. 필요하면 고쳐 주세요.' : '제목을 못 가져왔어요 — 직접 적어 주세요.', false);
        renderPreview();
      } else {
        setHint('제목을 못 가져왔어요 — 직접 적어 주세요.', false);
      }
    };
    if ($('cfFetch')) $('cfFetch').onclick = () => lookup(false);
    if (urlIn) {
      let lookTimer = null;
      const lookSoon = () => {
        clearTimeout(lookTimer);
        lookTimer = setTimeout(() => {
          const m = parseClipUrl(urlIn.value.trim());
          if (m && (!meta || meta.url !== m.url)) lookup(true);
        }, 450);
      };
      urlIn.addEventListener('input', lookSoon);
      urlIn.addEventListener('paste', () => setTimeout(lookSoon, 30));
      urlIn.addEventListener('change', () => { if (!meta || meta.url !== urlIn.value.trim()) lookup(false); });
    }
    if ($('cfOshi')) $('cfOshi').querySelectorAll('[data-oshi]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.oshi;
        if (sel.has(id)) sel.delete(id); else sel.add(id);
        b.classList.toggle('on', sel.has(id));
        b.setAttribute('aria-pressed', sel.has(id) ? 'true' : 'false');
      };
    });
    if ($('cfCancel')) $('cfCancel').onclick = closeSheet;

    if ($('cfSave')) $('cfSave').onclick = async () => {
      const raw = (urlIn && urlIn.value.trim()) || '';
      if (!raw) { if (urlIn) urlIn.focus(); setHint('주소를 넣어 주세요.', true); return; }
      const m = parseClipUrl(raw);
      if (!m) { setHint('http로 시작하는 주소를 넣어 주세요.', true); return; }
      const title = ((titleIn && titleIn.value.trim()) || (meta && meta.title) || '').trim();
      const now = new Date().toISOString();
      const rec = {
        id: c ? c.id : 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        url: m.url,
        kind: m.kind,
        videoId: m.videoId || '',
        thumb: thumb || (m.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg` : ''),
        title: title || raw.replace(/^https?:\/\//, '').slice(0, 90),
        channel: (chIn && chIn.value.trim()) || '',
        oshi: Array.from(sel),
        note: (noteIn && noteIn.value.trim()) || '',
        watched: c ? !!c.watched : false,
        addedAt: c ? (c.addedAt || now) : now,
        updatedAt: now
      };
      if (tweet && tweet.id) {
        rec.tweet = {
          id: String(tweet.id),
          author: tweet.author || '',
          handle: tweet.handle || '',
          text: tweet.text || '',
          photos: (tweet.photos || []).slice(0, 4),
          photoFull: (tweet.photoFull || []).slice(0, 4),
          videoThumb: tweet.videoThumb || '',
          quote: tweet.quote || null,
          date: tweet.date || ''
        };
      } else if (c && c.tweet) {
        rec.tweet = c.tweet;
      }
      const at = S.clipItems.findIndex(x => x.id === rec.id);
      if (at >= 0) S.clipItems[at] = rec; else S.clipItems.push(rec);
      saveClips();
      closeSheet();
      toast(c ? '링크를 고쳤어요' : '보관함에 담았어요');
    };

    if ($('cfDel')) {
      const del = $('cfDel');
      let armed = false;
      del.onclick = () => {
        if (!armed) {
          armed = true;
          del.textContent = '한 번 더 누르면 지워져요';
          del.style.color = 'var(--sun)';
          setTimeout(() => { if (del.isConnected) { armed = false; del.textContent = '보관함에서 삭제'; del.style.color = ''; } }, 3200);
          return;
        }
        removeClip(c.id);
        closeSheet();
        toast('보관함에서 지웠어요');
      };
    }
  }
