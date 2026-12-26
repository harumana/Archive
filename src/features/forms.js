/**
 * Add/edit forms for manual events and videos, including image compression.
 */

import { KIND_LABEL } from '../core/constants.js';
import { $, sheetBack, sheetBody } from '../core/dom.js';
import { CHEV_D_SVG, PLACEHOLDER, PLUS_SVG, QUOTE_SVG, X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { TODAY, chipDate, esc, externalVideoId, fmtDur, isYtUrl } from '../core/utils/format.js';
import { safeImgUrl } from '../core/utils/url.js';
import { chipName, switchChannel } from './channels.js';
import { isMemoMode } from './scrap.js';
import { closeSheet } from './sheet.js';
import { clearGone } from '../services/backup.js';
import { chLabel, isSubChannel, shortName, watchUnitIds } from '../services/channel-model.js';
import { customVideoById, isPersonal, manualTargetsOf, upsertCustomVideo } from '../services/custom-videos.js';
import { memoShotsOf } from '../services/library.js';
import { compressImageFile, forgetPhotos, idbPhotoPut, photoMap, shrinkDataUrl, stripCustomForLocal } from '../services/photos.js';
import { channelByTweetAuthor, fetchClipMeta, fetchTweetInfo, isTweetImg, parseClipUrl, tweetFirstLine, tweetIdOf } from '../services/x-post.js';
import { requestRender, requestTab } from '../core/bus.js';
import { store } from '../core/storage.js';

export function openAddForm(defaultDate, editItem, opts){
    const o = opts || {};
    const MAX_IMGS = 4;
    const isEdit = !!editItem;
    const st = {
      date: (editItem && editItem.date) || defaultDate || S.selectedDay || TODAY,
      time: (editItem && editItem.time) || '',
      ch: (editItem && editItem.ch) || (S.curCh !== 'all' ? S.curCh : 'mana'),
      kind: (editItem && editItem.kind) || o.kind || (isMemoMode() ? 'memo' : 'mengen'),
      title: (editItem && editItem.title) || '',
      url: (editItem && editItem.url) || '',
      body: (editItem && editItem.summary) || '',
      tweet: (editItem && editItem.tweet) || null
    };
    let imgs = editItem ? memoShotsOf(editItem).slice() : [];
    let fallbackImg = '';
    let touched = { title: !!st.title, body: !!st.body, date: isEdit };
    let twState = st.tweet ? 'done' : '';
    let busy = false;
    let refreshShots = () => {};
    let refreshChip = () => {};

    const chOpts = () => S.channels.filter(c => isPersonal(c.id))
      .map(c => `<option value="${c.id}"${st.ch === c.id ? ' selected' : ''}>${esc(shortName(c))}</option>`).join('');
    const kindOpts = () => Object.keys(KIND_LABEL)
      .map(k => `<option value="${k}"${st.kind === k ? ' selected' : ''}>${esc(KIND_LABEL[k])}</option>`).join('');

    function imgsBlock(){
      return `<div class="form-group"><label>사진 <span style="font-weight:600;color:var(--ink3)">(여러 장 가능)</span></label>` +
        `<div class="img-pick-box">` +
          `<div class="img-add-row">` +
            `<div class="img-list" id="fImgList"></div>` +
            `<label class="img-pick-btn" for="fImg">사진 고르기</label>` +
            `<span class="img-hint" id="fImgHint"></span>` +
          `</div>` +
          `<input type="file" id="fImg" accept="image/*" multiple>` +
        `</div></div>`;
    }

    function render(){
      const isMemo = st.kind === 'memo';
      const head = `<div class="sheet-head"><b style="font-size:15.5px" id="fHeadTitle">${isEdit ? '수정' : (isMemo ? '새 스크랩' : '새 일정')}</b>` +
        (isMemo
          ? `<label class="f-date-chip" title="날짜 바꾸기"><span id="fDateTxt">${esc(chipDate(st.date))}</span><i>${CHEV_D_SVG}</i>` +
            `<input type="date" id="fDate" value="${esc(st.date)}" aria-label="날짜"></label>`
          : '') +
        `<button type="button" class="sheet-close" id="closeSheet">${X_SVG}</button></div>`;

      if (isMemo) {
        sheetBody.innerHTML = head +
          `<div class="mp-photo" id="fPhotoBox">` +
            `<img id="fPhoto" alt="" hidden>` +
            `<div class="mp-ph" id="fPhotoEmpty">달력에 채울 사진<span>X 링크를 넣으면 첫 사진이 자동으로 들어와요</span></div>` +
            `<label class="mp-ph-btn" for="fImg">${PLUS_SVG}<span>사진 바꾸기</span></label>` +
            `<input type="file" id="fImg" accept="image/*" multiple>` +
          `</div>` +
          `<div class="form-group">` +
            `<label for="fUrl">링크 <span class="fg-opt">선택</span></label>` +
            `<input type="url" id="fUrl" class="f-in" inputmode="url" autocomplete="off" spellcheck="false" placeholder="X(트위터) 링크를 붙이면 자동으로 채워요" value="${esc(st.url)}">` +
          `</div>` +
          `<div class="tw-prev" id="fTwPrev" hidden></div>` +
          `<div class="form-group">` +
            `<label for="fMemo">내용 · 한줄 메모 <span class="fg-opt">선택</span></label>` +
            `<textarea id="fMemo" class="f-in" rows="3" placeholder="X 링크를 붙이면 본문이 여기로 들어와요">${esc(st.body)}</textarea>` +
          `</div>` +
          `<button type="button" class="btn-primary" id="fSave">${isEdit ? '저장' : '스크랩 저장'}</button>` +
          `<details class="memo-more" id="fMore">` +
            `<summary>세부 설정 <span class="mm-sub">라이버 · 태그</span></summary>` +
            `<div class="mm-body">` +
              `<div class="form-group"><label>라이버</label><select id="fCh" class="f-in">${chOpts()}</select></div>` +
              `<div class="form-group"><label for="fTitle">제목 · 작성자</label><input type="text" id="fTitle" class="f-in" value="${esc(st.title)}" placeholder="비워 두면 내용 첫 줄"></div>` +
              `<div class="form-group"><label>사진 <span style="font-weight:600;color:var(--ink3)" id="fImgHint"></span></label>` +
                `<div class="img-list" id="fImgList"></div>` +
              `</div>` +
              `<div class="form-group"><label for="fTags">#태그</label><input type="text" id="fTags" class="f-in" value="" placeholder="#태그 (선택 · 내용에 함께 저장돼요)"></div>` +
              `<div class="form-group"><label for="fKind">구분</label><select id="fKind" class="f-in">${kindOpts()}</select></div>` +
            `</div>` +
          `</details>`;
      } else {
        sheetBody.innerHTML = head +
          `<div class="form-row">` +
            `<div class="form-group"><label>날짜</label><input type="date" id="fDate" class="f-in" value="${esc(st.date)}"></div>` +
            `<div class="form-group"><label>시간</label><input type="time" id="fTime" class="f-in" value="${esc(st.time)}"></div>` +
          `</div>` +
          `<div class="form-row">` +
            `<div class="form-group"><label>라이버</label><select id="fCh" class="f-in">${chOpts()}</select></div>` +
            `<div class="form-group"><label>구분</label><select id="fKind" class="f-in">${kindOpts()}</select></div>` +
          `</div>` +
          `<div class="form-group"><label for="fTitle">제목</label><input type="text" id="fTitle" class="f-in" placeholder="예: 마나 멘겐 / 크리스마스 콘서트" value="${esc(st.title)}"></div>` +
          imgsBlock() +
          `<div class="form-group"><label for="fUrl">참고 링크</label><input type="url" id="fUrl" class="f-in" placeholder="https://..." value="${esc(st.url)}"></div>` +
          `<div class="form-group"><label for="fMemo">메모</label><textarea id="fMemo" class="f-in" placeholder="메모">${esc(st.body)}</textarea></div>` +
          `<div class="form-group"><label for="fTags">#태그</label><input type="text" id="fTags" class="f-in" placeholder="#태그 (선택 · 메모에 함께 저장돼요)" value=""></div>` +
          `<button type="button" class="btn-primary" id="fSave">${isEdit ? '저장' : '추가'}</button>`;
      }

      sheetBack.classList.add('open');
      $('closeSheet').onclick = closeSheet;

      function renderImgs(){
        const listEl = $('fImgList');
        const hintEl = $('fImgHint');
        if (listEl) {
          listEl.innerHTML = imgs.map((src, i) =>
            `<div class="img-thumb"><img src="${esc(safeImgUrl(src))}" alt=""${isTweetImg(src) ? ' referrerpolicy="no-referrer"' : ''}>` +
            `<button type="button" class="img-del" data-del="${i}" aria-label="사진 빼기">${X_SVG}</button></div>`
          ).join('');
          listEl.querySelectorAll('[data-del]').forEach(b => {
            b.onclick = () => { imgs.splice(Number(b.dataset.del), 1); renderImgs(); };
          });
        }
        if (hintEl) hintEl.textContent = imgs.length ? `(${imgs.length}/${MAX_IMGS})` : '';
        renderPhoto();
      }

      function renderPhoto(){
        const img = $('fPhoto'), empty = $('fPhotoEmpty');
        if (!img) return;
        const src = imgs[0] || fallbackImg || '';
        const box = $('fPhotoBox');
        if (box) box.classList.toggle('is-av', /profile_images/.test(src));
        if (src) {
          img.src = src;
          img.setAttribute('referrerpolicy', 'no-referrer');
          img.hidden = false;
          if (empty) empty.hidden = true;
        } else {
          img.hidden = true;
          img.removeAttribute('src');
          if (empty) empty.hidden = false;
        }
      }
      renderImgs();

      const fDateEl = $('fDate');
      const syncChip = () => { const t = $('fDateTxt'); if (t) t.textContent = chipDate(fDateEl ? fDateEl.value : st.date); };
      syncChip();
      refreshShots = renderImgs;
      refreshChip = () => { if (fDateEl) fDateEl.value = st.date; syncChip(); };

      const fImg = $('fImg');
      if (fImg) fImg.onchange = async () => {
        const files = Array.from(fImg.files || []);
        fImg.value = '';
        const added = [];
        for (const file of files) {
          try { added.push(await compressImageFile(file, 900, 0.78)); } catch (e) {}
        }
        if (!added.length) return;
        if (isMemo) {

          const room = MAX_IMGS - imgs.length;
          if (room <= 0 && imgs.length) { imgs[0] = added[0]; }
          else imgs = added.slice(0, MAX_IMGS).concat(imgs).slice(0, MAX_IMGS);
          if (added.length > 1 || imgs.length > MAX_IMGS) toast(`사진은 ${MAX_IMGS}장까지 담을 수 있어요`);
        } else {
          for (const data of added) {
            if (imgs.length >= MAX_IMGS) { toast(`사진은 ${MAX_IMGS}장까지 담을 수 있어요`); break; }
            imgs.push(data);
          }
        }
        renderImgs();
      };

      if ($('fTitle')) $('fTitle').addEventListener('input', () => { touched.title = true; });
      if ($('fMemo')) $('fMemo').addEventListener('input', () => { touched.body = true; });
      if (fDateEl) fDateEl.addEventListener('change', () => { touched.date = true; st.date = fDateEl.value; syncChip(); });
      if ($('fCh')) $('fCh').addEventListener('change', () => { st.ch = $('fCh').value; });
      if ($('fKind')) $('fKind').onchange = () => {
        readDom();
        st.kind = $('fKind').value;
        touched = { title: !!st.title, body: !!st.body, date: true };
        render();
      };

      if (isMemo) bindMemo();

      $('fSave').onclick = async () => {
        readDom();
        const kind = st.kind;
        const rawTitle = (st.title || '').trim();
        const tagRaw = ($('fTags') ? $('fTags').value.trim() : '');
        const body = (st.body || '').trim();
        if (!st.date) { if ($('fDate')) $('fDate').focus(); return; }
        if (kind === 'memo') {
          if (!body && !rawTitle && !imgs.length && !st.tweet) {
            if ($('fMemo')) $('fMemo').focus();
            return;
          }
        } else if (!rawTitle && !body && !imgs.length) {
          if ($('fTitle')) $('fTitle').focus();
          return;
        }
        const summary = [body, tagRaw].filter(Boolean).join('\n');
        const fallback = (st.tweet && st.tweet.author) || summary.split('\n')[0] || '';
        const title = rawTitle || fallback.slice(0, 60) || '메모';
        const id = (editItem && editItem.id) || ('c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        const obj = {
          id, isCustom: true, ch: st.ch || 'mana',
          kind, date: st.date,
          time: st.time || '', title,
          url: (st.url || '').trim(),
          summary,

          customImg: imgs.length ? '' : (fallbackImg || ''), imgs: imgs.slice(), status: 'done'
        };
        if (kind === 'memo' && st.tweet && st.tweet.id) {
          obj.tweet = {
            id: String(st.tweet.id),
            author: st.tweet.author || '',
            handle: st.tweet.handle || '',
            text: st.tweet.text || '',
            photos: (st.tweet.photos || []).slice(0, 4),
            photoFull: (st.tweet.photoFull || []).slice(0, 4),
            videoThumb: st.tweet.videoThumb || '',
            quote: st.tweet.quote || null,
            date: st.tweet.date || ''
          };
          if (!obj.url) obj.url = st.tweet.url || '';
        }
        const ok = await saveCustomItem(obj);
        if (!ok) {
          toast('사진이 커서 저장하지 못했어요. 사진 수를 줄여 다시 시도해 주세요.');
          return;
        }
        S.selectedDay = st.date; sessionStorage.setItem('bg_day', S.selectedDay);
        S.curMonth = st.date.slice(0, 7); sessionStorage.setItem('bg_month', S.curMonth);
        closeSheet();
        requestRender();
        toast(kind === 'memo' ? '스크랩을 저장했어요' : '일정을 저장했어요');
      };

      if (isMemo) renderTwPreview();
    }

    function readDom(){
      const v = id => { const el = $(id); return el ? el.value : undefined; };
      if (v('fDate') !== undefined) st.date = v('fDate');
      if (v('fTime') !== undefined) st.time = v('fTime');
      if (v('fCh') !== undefined) st.ch = v('fCh');
      if (v('fTitle') !== undefined) st.title = v('fTitle');
      if (v('fUrl') !== undefined) st.url = v('fUrl');
      if (v('fMemo') !== undefined) st.body = v('fMemo');
    }

    function bindMemo(){
      const urlIn = $('fUrl');
      if (!urlIn) return;
      const sync = () => renderTwPreview();
      const run = async (manual) => {
        const raw = (urlIn.value || '').trim();
        const tid = tweetIdOf(raw);
        if (!tid) {
          if (st.tweet && st.tweet.id) { st.tweet = null; twState = ''; renderTwPreview(); }
          if (manual && raw) fillWebTitle(raw);
          return;
        }
        if (busy) return;
        busy = true;
        twState = 'loading'; renderTwPreview();
        const info = await fetchTweetInfo(raw);
        busy = false;
        if (!info) {
          twState = 'fail'; renderTwPreview();
          return;
        }
        st.tweet = info;
        if (!touched.title && info.author) { st.title = info.author; const t = $('fTitle'); if (t) t.value = info.author; }
        if (!touched.body && info.text) { st.body = info.text; const m = $('fMemo'); if (m) m.value = info.text; }
        if (!touched.date && info.date) { st.date = info.date; refreshChip(); }
        if (!imgs.length && info.photos && info.photos.length) { imgs = info.photos.slice(0, MAX_IMGS); }
        if (!imgs.length && !(info.photos && info.photos.length) && info.avatar) fallbackImg = String(info.avatar).replace(/_200x200/, '_400x400');
        refreshShots();
        const cid = channelByTweetAuthor(info.author);
        if (cid) { st.ch = cid; const s = $('fCh'); if (s) s.value = cid; }
        if (!st.url) st.url = info.url || raw;
        twState = 'done';
        renderTwPreview();
      };
      let timer = null;
      urlIn.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 450); });
      urlIn.addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 40); });
      urlIn.addEventListener('change', () => run(true));
      urlIn.addEventListener('blur', () => { if (tweetIdOf(urlIn.value) && !st.tweet) run(false); });
      if (st.url && tweetIdOf(st.url) && !st.tweet) run(false);
      sync();
    }

    async function fillWebTitle(raw){
      if (st.title) return;
      const info = await fetchClipMeta(raw);
      if (info && info.title && !touched.title) {
        st.title = info.title;
        const t = $('fTitle'); if (t) t.value = info.title;
      }
    }

    function renderTwPreview(){
      const el = $('fTwPrev');
      if (!el) return;
      const t = st.tweet;
      if (!t) {
        el.hidden = true;
        el.innerHTML = '';
        return;
      }
      el.hidden = false;
      const msg = twState === 'loading' ? 'X에서 가져오는 중…'
        : twState === 'fail' ? '링크를 읽지 못했어요 — 직접 적어 주세요.'
        : '자동으로 채웠어요. 고치고 싶으면 그냥 고치면 돼요.';
      el.innerHTML =
        `<div class="twp-head">` +
          (t.avatar ? `<img class="twp-av" src="${esc(safeImgUrl(t.avatar))}" alt="" referrerpolicy="no-referrer">` : '') +
          `<b>${esc(t.author || '')}</b><span class="twp-hd">@${esc(t.handle || '')}</span>` +
          `<span class="twp-d">${esc((t.date || '').replace(/-/g, '.'))}</span>` +
        `</div>` +
        (t.photos && t.photos.length
          ? `<div class="twp-imgs">` + t.photos.slice(0, 4).map((u, i) =>
              `<img src="${esc(safeImgUrl(u))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-full="${esc(safeImgUrl((t.photoFull || [])[i] || u))}">`).join('') + `</div>`
          : '') +
        (t.quote ? `<div class="twp-quote">${QUOTE_SVG}<b>@${esc(t.quote.handle || '')}</b> ${esc(tweetFirstLine(t.quote.text, 90))}</div>` : '') +
        `<div class="twp-msg${twState === 'fail' ? ' err' : ''}">${esc(msg)}</div>`;
      el.querySelectorAll('img[data-full]').forEach(im => {
        im.onclick = () => { const u = safeImgUrl(im.dataset.full); if (u) window.open(u, '_blank', 'noopener'); };
      });
    }

    render();
  }

async function saveCustomItem(obj){
    const key = 'custom_ev_' + obj.id;
    const imgs = Array.isArray(obj.imgs) ? obj.imgs.filter(Boolean) : [];
    if (!imgs.length) {

      forgetPhotos(obj.id);
      const plain = Object.assign({}, obj, {imgs: [], customImg: obj.customImg || ''});
      if (!store.setItem(key, JSON.stringify(plain))) return false;
      clearGone(key);
      return true;
    }
    const rec = {id: obj.id, imgs: imgs.slice(), updatedAt: new Date().toISOString()};
    const stored = await idbPhotoPut(rec);
    if (stored) {
      photoMap.set(obj.id, {imgs: rec.imgs, updatedAt: rec.updatedAt});
      if (store.setItem(key, JSON.stringify(stripCustomForLocal(obj)))) {
        clearGone(key);
        return true;
      }
      /* photo saved but metadata couldn't be stored — drop it and keep the images inline below */
      photoMap.delete(obj.id);
      forgetPhotos(obj.id);
    }

    if (store.setItem(key, JSON.stringify(Object.assign({}, obj, {imgs: imgs.slice(), customImg: obj.customImg || ''})))) {
      clearGone(key);
      return true;
    }
    const small = [];
    for (const src of imgs) small.push(await shrinkDataUrl(src, 640, 0.55));
    const saved = store.setItem(key, JSON.stringify(Object.assign({}, obj, {imgs: small, customImg: small[0] || ''})));
    if (saved) clearGone(key);
    return saved;
  }

function videoWatchUrl(vid){ return 'https://www.youtube.com/watch?v=' + encodeURIComponent(vid); }

function externalLinkUrl(raw){
    const s = String(raw || '').trim();
    if (!/^https?:\/\//i.test(s)) return '';
    const p = parseClipUrl(s);
    if (!p || !/^https?:\/\//i.test(p.url || '') || p.kind === 'youtube') return '';
    return p.url;
  }

export function openVideoAddForm(opts){
    const o = opts || {};
    const edit = o.editId ? customVideoById(o.editId) : null;
    const editIsExt = !!(edit && edit.url && !isYtUrl(edit.url));
    const st = {
      vid: edit ? (editIsExt ? '' : edit.id) : '',
      kind: edit ? (editIsExt ? 'ext' : 'yt') : '',
      url: edit ? (edit.url || (editIsExt ? '' : videoWatchUrl(edit.id))) : '',
      title: edit ? edit.title : '',
      date: edit ? edit.date : (o.date || S.selectedDay || TODAY),
      time: edit ? edit.time : '',
      targets: new Set(edit ? manualTargetsOf(edit) : (o.target ? [o.target] : (S.curCh !== 'all' ? [S.curCh] : []))),
      thumb: edit ? (edit.thumb || '') : '',
      duration: edit ? edit.duration : '',
      short: edit ? !!edit.short : false,
      state: edit ? 'ready' : '',
      note: ''
    };
    let touched = {title: !!st.title, date: !!edit, time: !!st.time};
    let busy = false;

    function targetList(){
      const out = [], seen = new Set();
      const push = c => {
        if (!c || !c.id || c.id === 'collab' || seen.has(c.id)) return;
        seen.add(c.id);
        out.push(c);
      };
      (S.fav || []).forEach(id => push(S.chMap[id]));
      S.channels.filter(c => isPersonal(c.id)).forEach(push);
      S.channels.filter(c => isSubChannel(c)).forEach(push);
      return out;
    }
    function targetsHtml(){
      const list = targetList();
      if (!list.length) return '<span class="cc-sub">먼저 채널을 추가해 주세요.</span>';
      return list.map(c => {
        const on = st.targets.has(c.id);
        return `<button type="button" class="cchip${on ? ' on' : ''}" data-cv-tg="${esc(c.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(chipName(c))}</button>`;
      }).join('');
    }
    function setMsg(t){
      st.note = t || '';
      const el = $('cvMsg');
      if (el) el.textContent = st.note;
    }
    function renderPrev(){
      const el = $('cvPrev');
      if (!el) return;
      if (st.kind === 'ext') {
        const title = (st.title || '').trim();
        const thumb = st.thumb ? safeImgUrl(st.thumb) : '';
        if (!title && !thumb) { el.hidden = true; el.innerHTML = ''; return; }
        el.hidden = false;
        el.innerHTML = (thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" data-fallback="${PLACEHOLDER}">` : '') +
          `<div class="cv-prev-t"><b>${esc(title || '제목 없음')}</b>` +
          `<small>외부 링크</small>` +
          `</div>`;
        return;
      }
      if (!st.vid) { el.hidden = true; el.innerHTML = ''; return; }
      const known = S.items.get(st.vid);
      const title = st.title || (known && (known.koTitle || known.title)) || '';
      const thumb = st.thumb || ('https://i.ytimg.com/vi/' + encodeURIComponent(st.vid) + '/mqdefault.jpg');
      const bits = [];
      if (known) bits.push(chLabel(known));
      if (st.duration) bits.push(fmtDur(st.duration) || st.duration);
      if (st.short) bits.push('쇼츠');
      el.hidden = false;
      el.innerHTML = `<img src="${esc(safeImgUrl(thumb))}" alt="" loading="lazy" data-fallback="${PLACEHOLDER}">` +
        `<div class="cv-prev-t"><b>${esc(title || '제목 없음')}</b>` +
        (bits.length ? `<small>${esc(bits.join(' · '))}</small>` : '') +
        (st.state === 'loading' ? `<small class="cv-wait">불러오는 중…</small>` : '') +
        `</div>`;
    }
    function syncKindUI(){
      const wrap = $('cvThumbWrap');
      if (wrap) wrap.hidden = st.kind !== 'ext';
      const ti = $('cvTitle');
      if (ti) ti.placeholder = st.kind === 'ext' ? '제목 (필수)' : '링크를 넣으면 자동으로 채워요';
    }
    function bindTargets(){
      const tg = $('cvTargets');
      if (!tg) return;
      tg.querySelectorAll('[data-cv-tg]').forEach(b => {
        b.onclick = () => {
          const id = b.dataset.cvTg;
          if (st.targets.has(id)) st.targets.delete(id); else st.targets.add(id);
          const on = st.targets.has(id);
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          setMsg('');
        };
      });
    }
    function render(){
      sheetBody.innerHTML =
        `<div class="sheet-head"><b style="font-size:15.5px">${edit ? '영상 수정' : '영상 링크 추가'}</b>` +
          `<span class="ss-headsub">${edit ? '날짜 · 달력' : '유튜브 · 외부 링크'}</span>` +
          `<button type="button" class="sheet-close" id="closeSheet" aria-label="닫기">${X_SVG}</button></div>` +
        `<div class="form-group"><label for="cvUrl">링크</label>` +
          `<input type="url" id="cvUrl" class="f-in" inputmode="url" autocomplete="off" spellcheck="false" placeholder="youtu.be/… · /watch · twitcasting.tv/…" value="${esc(st.url)}"${edit ? ' readonly' : ''}>` +
        `</div>` +
        `<div class="cv-prev" id="cvPrev" hidden></div>` +
        `<div class="form-row">` +
          `<div class="form-group"><label>날짜</label><input type="date" id="cvDate" class="f-in" value="${esc(st.date)}"></div>` +
          `<div class="form-group"><label>시간</label><input type="time" id="cvTime" class="f-in" value="${esc(st.time)}"></div>` +
        `</div>` +
        `<div class="form-group"><label for="cvTitle">제목</label><input type="text" id="cvTitle" class="f-in" value="${esc(st.title)}" placeholder="${st.kind === 'ext' ? '제목 (필수)' : '링크를 넣으면 자동으로 채워요'}"></div>` +
        `<div class="form-group" id="cvThumbWrap"${st.kind === 'ext' ? '' : ' hidden'}><label for="cvThumb">썸네일 <span class="fg-opt">선택</span></label><input type="url" id="cvThumb" class="f-in" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://… (비워 두면 채널 색 카드)" value="${esc(st.thumb)}"></div>` +
        `<div class="form-group"><label>달력에 넣기 <span class="fg-opt">여러 개 고를 수 있어요</span></label>` +
          `<div class="ed-grp-chips" id="cvTargets">${targetsHtml()}</div>` +
          `<div class="cc-msg" id="cvMsg">${esc(st.note)}</div>` +
        `</div>` +
        `<button type="button" class="btn-primary" id="cvSave">${edit ? '저장' : '달력에 추가'}</button>`;
      sheetBack.classList.add('open');
      $('closeSheet').onclick = closeSheet;

      const urlIn = $('cvUrl');
      let timer = null;
      const kick = () => { clearTimeout(timer); timer = setTimeout(() => lookup(false), 400); };
      if (urlIn && !edit) {
        urlIn.addEventListener('input', kick);
        urlIn.addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(() => lookup(false), 30); });
        urlIn.addEventListener('change', () => lookup(true));
      }
      const dateIn = $('cvDate'), timeIn = $('cvTime'), titleIn = $('cvTitle'), thumbIn = $('cvThumb');
      if (dateIn) dateIn.addEventListener('change', () => { st.date = dateIn.value; touched.date = true; });
      if (timeIn) timeIn.addEventListener('change', () => { st.time = timeIn.value; touched.time = true; });
      if (titleIn) titleIn.addEventListener('input', () => { st.title = titleIn.value; touched.title = true; renderPrev(); });
      if (thumbIn) thumbIn.addEventListener('input', () => { st.thumb = thumbIn.value; renderPrev(); });
      bindTargets();
      $('cvSave').onclick = save;
      syncKindUI();
      renderPrev();
      if (!edit && st.url) lookup(false);
      if (!edit && urlIn) setTimeout(() => { try { urlIn.focus(); } catch (e) {} }, 160);
    }

    async function lookup(manual){
      const urlIn = $('cvUrl');
      const raw = ((urlIn && urlIn.value) || '').trim();
      const p = parseClipUrl(raw);
      if (!raw) { st.kind = ''; st.vid = ''; st.state = ''; setMsg(''); syncKindUI(); renderPrev(); return; }
      if (!p || p.kind !== 'youtube' || !p.videoId) {
        const ext = externalLinkUrl(raw);
        if (ext) {
          if (st.kind !== 'ext') { st.thumb = ''; const ti = $('cvThumb'); if (ti) ti.value = ''; }
          st.kind = 'ext';
          st.vid = externalVideoId(ext);
          st.url = ext;
          st.duration = '';
          st.short = false;
          st.state = 'ready';
          setMsg('외부 링크예요 · 제목·날짜·채널을 적어 주세요');
          syncKindUI();
          renderPrev();
          return;
        }
        st.kind = '';
        st.vid = '';
        st.state = 'fail';
        if (manual) setMsg('유튜브 주소 또는 https:// 외부 링크를 넣어 주세요');
        syncKindUI();
        renderPrev();
        return;
      }
      if (st.kind === 'ext') { st.thumb = ''; const ti = $('cvThumb'); if (ti) ti.value = ''; }
      st.kind = 'yt';
      st.vid = p.videoId;
      st.url = videoWatchUrl(p.videoId);
      st.short = /\/shorts\//.test(p.url);
      syncKindUI();

      const prevRec = customVideoById(st.vid);
      if (prevRec) {
        let grew = false;
        manualTargetsOf(prevRec).forEach(id => {
          if (S.chMap[id] && !st.targets.has(id)) { st.targets.add(id); grew = true; }
        });
        if (grew) { const tg = $('cvTargets'); if (tg) tg.innerHTML = targetsHtml(); bindTargets(); }
        if (!touched.title && prevRec.title) { st.title = prevRec.title; if ($('cvTitle')) $('cvTitle').value = prevRec.title; }
      }
      const known = S.items.get(st.vid);
      if (known) {
        if (!touched.title && (known.koTitle || known.title)) { st.title = known.koTitle || known.title; if ($('cvTitle')) $('cvTitle').value = st.title; }
        if (!touched.date && known.date) { st.date = known.date; if ($('cvDate')) $('cvDate').value = known.date; }
        if (!touched.time && known.time) { st.time = known.time; if ($('cvTime')) $('cvTime').value = known.time; }
        if (known.duration) st.duration = known.duration;

        if (known.ch && !st.targets.size && S.chMap[known.ch]) {
          st.targets.add(known.ch);
          const tg = $('cvTargets'); if (tg) tg.innerHTML = targetsHtml();
          bindTargets();
        }
        st.state = 'ready';
        setMsg('아카이브에 있는 방송이에요 · 제목·시각을 그대로 채웠어요');
        renderPrev();
        return;
      }
      if (busy) return;
      busy = true;
      st.state = 'loading';
      setMsg('유튜브에서 정보를 가져오는 중…');
      renderPrev();
      const meta = await fetchClipMeta(videoWatchUrl(st.vid)).catch(() => null);
      busy = false;
      if (meta) {
        if (!touched.title && meta.title) { st.title = meta.title; if ($('cvTitle')) $('cvTitle').value = meta.title; }
        if (meta.thumb) st.thumb = meta.thumb;
        const cid = meta.author ? channelByTweetAuthor(meta.author) : '';
        if (cid && !st.targets.size) {
          st.targets.add(cid);
          const tg = $('cvTargets'); if (tg) tg.innerHTML = targetsHtml();
          bindTargets();
        }
        st.state = 'ready';
        setMsg('제목·채널을 채웠어요 · 날짜는 방송한 날로 맞춰 주세요');
      } else {
        st.state = 'fail';
        setMsg('링크 정보를 읽지 못했어요 — 제목과 날짜를 직접 적어 주세요');
      }
      renderPrev();
    }

    function readDom(){
      const v = id => { const el = $(id); return el ? el.value : undefined; };
      if (v('cvDate') !== undefined) st.date = v('cvDate');
      if (v('cvTime') !== undefined) st.time = v('cvTime');
      if (v('cvTitle') !== undefined) st.title = v('cvTitle');
      if (v('cvThumb') !== undefined) st.thumb = v('cvThumb');
    }

    function urlInfoOf(raw){
      const s = String(raw || '').trim();
      if (!s) return null;
      const p = parseClipUrl(s);
      if (!p) return null;
      if (p.kind === 'youtube' && p.videoId) return { kind: 'yt', vid: p.videoId, url: videoWatchUrl(p.videoId) };
      const ext = externalLinkUrl(s);
      if (ext) return { kind: 'ext', vid: externalVideoId(ext), url: ext };
      return null;
    }

    function save(){
      readDom();
      const info = urlInfoOf(($('cvUrl') && $('cvUrl').value) || '');
      if (!info) {
        setMsg('유튜브 주소 또는 https:// 외부 링크를 넣어 주세요');
        if ($('cvUrl')) $('cvUrl').focus();
        return;
      }
      if (!st.date) { setMsg('날짜를 정해 주세요'); if ($('cvDate')) $('cvDate').focus(); return; }
      const picked = targetList().map(c => c.id).filter(id => st.targets.has(id));
      if (!picked.length) { setMsg('넣을 달력을 하나 이상 골라 주세요'); return; }
      let rec;
      if (info.kind === 'ext') {
        const title = (st.title || '').trim();
        if (!title) { setMsg('제목을 적어 주세요'); if ($('cvTitle')) $('cvTitle').focus(); return; }
        const thumb = (st.thumb || '').trim();
        if (thumb && !safeImgUrl(thumb)) { setMsg('썸네일 주소를 확인해 주세요 (https://…)'); if ($('cvThumb')) $('cvThumb').focus(); return; }
        const id = (edit && editIsExt && info.url === edit.url && edit.id) ? edit.id : info.vid;
        rec = upsertCustomVideo({
          id,
          title,
          date: st.date,
          time: st.time || '',
          channelId: picked[0],
          targetChannels: picked,
          thumb,
          url: info.url,
          manual: true,
          manualUrl: info.url,
          duration: '',
          short: false
        }, true);
      } else {
        rec = upsertCustomVideo({
          id: info.vid,
          title: (st.title || '').trim(),
          date: st.date,
          time: st.time || '',
          channelId: picked[0],
          targetChannels: picked,
          thumb: st.thumb || '',
          url: info.url,
          duration: st.duration || '',
          short: !!st.short
        }, true);
      }
      if (!rec) { setMsg('저장하지 못했어요'); return; }
      closeSheet();
      S.curMonth = st.date.slice(0, 7); sessionStorage.setItem('bg_month', S.curMonth);
      S.selectedDay = st.date; sessionStorage.setItem('bg_day', S.selectedDay);
      if (S.tab !== 'cal') requestTab('cal');
      const shown = S.curCh === 'all' || picked.includes(S.curCh) || watchUnitIds(S.curCh).includes(picked[0]);
      const names = picked.map(id => {
        const c = S.chMap[id];
        return c ? chipName(c) : id;
      });
      toast((edit ? '영상을 수정했어요' : '달력에 넣었어요') + ' · ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ` 외 ${names.length - 2}` : ''));
      if (!shown && picked[0]) switchChannel(picked[0]);
      else requestRender();
    }

    render();
  }
