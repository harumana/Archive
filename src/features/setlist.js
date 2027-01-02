/**
 * Setlist browser: per-song performance groups, liver filters, and card rendering.
 */

import { $, seriesBox, sheetEl } from '../core/dom.js';
import { closeFloating, openFloating } from '../core/floating.js';
import { CHEV_D_SVG, LIKE_ON_SVG, LIKE_SVG, PLAY_SVG, SEARCH_SVG, SHUF_SVG, X_SVG } from '../core/icons.js';
import { rollDigits } from '../core/roll-digits.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { esc, fmtClock, playableVideoId } from '../core/utils/format.js';
import { kanaToHangul, ytVideoIdOf } from '../core/utils/text.js';
import { openDetail } from './detail.js';
import { isLikedSong, loadLikedSongs, mountSegPlayer, openSegPanel, segItemsFor, segState, syncSegDockPos, toggleLikedSong, updateSegUI } from './player.js';
import { MECHA_CH, MECHA_KO, MECHA_KO_FULL } from './series.js';
import { isMyChannelOn, isShortOrClip, shortName, tabName } from '../services/channel-model.js';
import { findItemById } from '../services/library.js';
import { LIVER_DICT, dictLiverFor } from '../services/liver-dict.js';
import { officialColorFor } from '../services/liver-colors.js';
import { hitSearch, searchTermsCached, songTitlesMatching } from '../services/search.js';
import { SEG_PREFIX, isVideoUnplayable, mechaMembers, segRecOf, setlistsOf } from '../services/setlists.js';
import { itemTitle } from '../services/summaries.js';
import { normName } from '../services/x-post.js';
import { loadYT, ytIfReady } from '../services/youtube.js';
import { store } from '../core/storage.js';

function setlistPerf(vid, s, user){
    const it = S.items.get(vid) || null;
    const meta = S.setlistMeta[vid] || {};
    const names = Array.isArray(s.m) ? s.m.map(i => mechaMembers[i]).filter(Boolean) : [];
    return {
      vid: vid,
      title: String(s.title || s.t || '').trim(),
      orig: String(s.orig || s.o || '').trim(),
      start: Number(s.start != null ? s.start : s.s) || 0,
      end: (s.end != null && s.end !== '') ? Number(s.end) : ((s.e != null && s.e !== '') ? Number(s.e) : null),
      singers: String(s.singers || ''),
      members: names,
      date: (it && it.date) || meta.d || '',
      bt: it ? itemTitle(it) : String(meta.t || ''),
      ch: (it && it.ch) || '',
      unplayable: isVideoUnplayable(vid),
      user: !!user
    };
  }

function collectSetlistPerfs(){
    const out = [];
    if (S.setlistMap) {
      Object.keys(S.setlistMap).forEach(vid => {
        (S.setlistMap[vid] || []).forEach(s => out.push(setlistPerf(vid, s, false)));
      });
    }
    try {
      for (const k of store.keys()) {
        if (!k || k.indexOf(SEG_PREFIX) !== 0) continue;
        const vid = k.slice(SEG_PREFIX.length);
        if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
        segRecOf(vid).items.filter(s => s && s.id && !s.deletedAt).forEach(s => {
          out.push(setlistPerf(vid, {title: s.title || '내 구간', orig: '', start: s.start, end: s.end, singers: '', m: []}, true));
        });
      }
    } catch (e) {}
    return out;
  }

function slgPerfIsShortOrClip(p){
    const it = (S.items && S.items.get) ? S.items.get(p.vid) : null;
    if (it) return isShortOrClip(it);
    const t = [p.bt, p.title].filter(Boolean).join(' ');
    if (/#shorts?\b/i.test(t)) return true;

    if (/切り抜き|きりぬき|切りぬき/i.test(t) && !/演奏切り抜き/.test(t)) return true;
    return false;
  }

/* 歌 상단 카운트의 마지막 문구 — 페이지를 다시 그려 #slgCount 가 새로 만들어져도
   이전 숫자에서 새 숫자로 굴러가게 한다. */
let slgCountShown = '';

/* 내 채널(왼쪽 레일) 순서 — 유튜브 채널 ID → 레일 위치.
   커스텀 채널은 channelId 가 라이버 본인의 유튜브 채널 ID 라 그대로 맞는다. */
let slgMineYtCache = null;

function slgMineYtOrder(){
    const key = (S.fav || []).join(',') + '::' + (S.channels || []).length;
    if (slgMineYtCache && slgMineYtCache.key === key) return slgMineYtCache.map;
    const map = new Map();
    (S.fav || []).forEach((id, idx) => {
      const c = S.chMap[id];
      if (!c) return;
      const yt = c.channelId || c.ytChannelId || '';
      if (yt && !map.has(yt)) map.set(yt, idx);
    });
    slgMineYtCache = {key: key, map: map};
    return map;
  }

/* 이름이 내 채널 목록의 라이버인지 — 레일에서의 위치(없으면 -1). */
function slgSingerRank(name, order){
    const lv = dictLiverFor(name);
    const yt = lv && lv.yt;
    if (yt && order && order.has(yt)) return order.get(yt);
    return -1;
  }

function slgMemberIsMine(name, order){
    if (slgSingerRank(name, order) >= 0) return true;
    const c = MECHA_CH[name];
    return !!(c && isMyChannelOn(c));
  }

/* 노래 탭 `전체`의 기준 — 내 라이버가 실제로 부른 곡만. 가창자(p.members)가 있으면 방송 채널과 무관하게 내 레일 라이버가 한 명 이상 있어야 하고, 가창자 정보가 비어 있을 때만 방송 채널(isMyChannelOn)로 폴백한다. S.chMap 은 프리셋 전체라 쓰지 않는다. */
function setlistPerfIsMine(p){
    if (p.user) return true;
    const members = Array.isArray(p.members) ? p.members.filter(Boolean) : [];
    if (members.length) {
      const order = slgMineYtOrder();
      return members.some(n => slgMemberIsMine(n, order));
    }
    const it = S.items.get(p.vid);
    return !!(it && it.ch && isMyChannelOn(it.ch));
  }

function perfMatchesLiver(p, liver){
    if (!liver || liver === 'all') return true;
    if (liver === 'mine') return setlistPerfIsMine(p);
    return p.members.indexOf(liver) >= 0;
  }

function setlistGroups(perfs){
    const map = new Map();
    perfs.forEach(p => {
      if (!p.title) return;
      const key = p.title.toLowerCase();
      let g = map.get(key);
      if (!g) { g = {key: key, title: p.title, orig: '', members: new Set(), perfs: []}; map.set(key, g); }
      if (!g.orig && p.orig) g.orig = p.orig;
      p.members.forEach(n => g.members.add(n));
      g.perfs.push(p);
    });
    return Array.from(map.values());
  }

function slgLatest(g){ return g.perfs.reduce((m, p) => ((p.date || '') > m ? (p.date || '') : m), ''); }

export function renderSetlistBrowse(){
    const box = seriesBox;
    if (!box) return;
    closeFloating($('slgSortMenu'));
    /* 곡 목록에 들어오면 YouTube IFrame API 를 미리 로드해 둔다 — 외부 ▶ 를 누를 때
       탭 제스처 안에서 바로 플레이어를 만들 수 있어야 iOS 자동재생이 막히지 않는다. */
    if (!ytIfReady()) loadYT().catch(() => {});
    const sort = S.slSort || (S.slSort = (() => { try { return store.getItem('bg_sl_sort') || 'recent'; } catch (e) { return 'recent'; } })());
    const sortLabel = sort === 'name' ? '가나다순' : (sort === 'count' ? '많이 부른 순' : '최신순');
    /* 곡 탭 상단은 딱 2줄 — 1줄: 100% 폭 검색창 / 2줄: 왼쪽 N종·M곡, 오른쪽 ♡ ▶ 🔀 최신순 ⌄
       (♡ 는 반드시 ▶ 바로 왼쪽). */
    box.innerHTML =
        `<div class="slg-top">` +
          `<div class="slg-search"><span class="slg-search-ic" aria-hidden="true">${SEARCH_SVG}</span>` +
            `<input type="text" id="slgQ" placeholder="곡 · 원곡 · 라이버" autocomplete="off" enterkeyhint="search" value="${esc(S.slq || '')}">` +
          `</div>` +
          `<div class="slg-count-row">` +
            `<span class="slg-count" id="slgCount"></span>` +
            `<div class="slg-acts">` +
              `<button type="button" class="like-tool" id="toggleLikeSongsBtn" aria-label="저장한 곡만 보기" title="저장한 곡" aria-pressed="false">${LIKE_SVG}</button>` +
              `<button type="button" class="tool-btn" id="slgPlayBtn" aria-label="전체 재생" title="지금 결과 전체 재생">${PLAY_SVG}</button>` +
              `<button type="button" class="tool-btn" id="slgShufBtn" aria-label="셔플 재생" title="지금 결과 셔플 재생">${SHUF_SVG}</button>` +
              `<span class="slg-sort-wrap" id="slgSortWrap">` +
                `<button type="button" id="slgSortBtn" class="sr-sort-sel" aria-haspopup="listbox" aria-expanded="false">${sortLabel}<i class="sort-ar" aria-hidden="true">${CHEV_D_SVG}</i></button>` +
                `<div class="sr-sort-menu" id="slgSortMenu" role="listbox" hidden>` +
                  `<button type="button" class="sr-sort-opt${sort === 'recent' ? ' on' : ''}" data-slsort="recent">최신순</button>` +
                  `<button type="button" class="sr-sort-opt${sort === 'name' ? ' on' : ''}" data-slsort="name">가나다순</button>` +
                  `<button type="button" class="sr-sort-opt${sort === 'count' ? ' on' : ''}" data-slsort="count">많이 부른 순</button>` +
                `</div>` +
              `</span>` +
            `</div>` +
          `</div>` +
        `</div>` +
      `<div class="slg-list" id="slgList"></div>`;
    const inp = $('slgQ');
    if (inp) {
      inp.oninput = () => { S.slq = inp.value; renderSlgList(); };
      inp.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); S.slq = inp.value; inp.blur(); }
      };
    }
    const sBtn = $('slgSortBtn'), sMenu = $('slgSortMenu');
    if (sBtn && sMenu) {
      sBtn.onclick = ev => {
        ev.stopPropagation();
        const open = sMenu.hidden;
        sMenu.hidden = !open;
        sBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) openFloating(sBtn, sMenu, { align: 'end', offset: 6 });
        else closeFloating(sMenu);
      };
      document.addEventListener('click', function closeSlgSort(ev){
        if (!sMenu.isConnected) { document.removeEventListener('click', closeSlgSort); return; }
        if (!sMenu.hidden && !sMenu.contains(ev.target) && ev.target !== sBtn) {
          sMenu.hidden = true;
          sBtn.setAttribute('aria-expanded', 'false');
          closeFloating(sMenu);
        }
      });
    }
    box.querySelectorAll('[data-slsort]').forEach(b => {
      b.onclick = () => {
        S.slSort = b.dataset.slsort;
        try { store.setItem('bg_sl_sort', S.slSort); } catch (e) {}
        renderSetlistBrowse();
      };
    });
    renderSlgList();
  }

function slgLiverSearchText(n){
    const it = LIVER_DICT.liverByName.get(normName(n));
    const full = MECHA_KO_FULL[n] || '';
    const short = MECHA_KO[n] || '';
    const base = [it && it.ja, it && it.ko, it && it.en].concat((it && it.aliases) || []).filter(Boolean).join(' ');
    return [base, full, short, n, kanaToHangul(n || '')].filter(Boolean).join(' ');
  }

function slgLiverLabel(n){
    const it = LIVER_DICT.liverByName.get(normName(n));
    return (it && it.ko) || MECHA_KO[n] || n;
  }

export function topChJaList(){
    if (!S.curCh || S.curCh === 'all') return [];
    const ch = S.chMap[S.curCh];
    const it = LIVER_DICT.liverByKey.get(S.curCh) || (ch && LIVER_DICT.liverByName.get(normName(ch.name)));
    if (it && it.ja) return [it.ja];
    const u = LIVER_DICT.unitByKey.get(S.curCh) || (ch && LIVER_DICT.unitByName.get(normName(ch.name)));
    if (u && Array.isArray(u.members)) {
      return u.members.map(k => { const m = LIVER_DICT.liverByKey.get(k); return m && m.ja; }).filter(Boolean);
    }
    return [];
  }

function setSlgHeaderQueue(queue){
    const arr = Array.isArray(queue) ? queue : [];
    const pb = $('slgPlayBtn'), sb = $('slgShufBtn');
    if (pb) {
      pb.innerHTML = PLAY_SVG;
      pb.disabled = !arr.length;
      pb.classList.toggle('is-off', !arr.length);
      pb.onclick = () => { if (arr.length) playQueueFromList(arr, 0, false); };
    }
    if (sb) {
      sb.innerHTML = SHUF_SVG;
      sb.disabled = !arr.length;
      sb.classList.toggle('is-off', !arr.length);
      sb.onclick = () => { if (arr.length) playQueueFromList(arr, Math.floor(Math.random() * arr.length), true); };
    }
  }

function renderSlgList(){
    const listEl = $('slgList'), cntEl = $('slgCount');
    if (!listEl) return;
    const all = collectSetlistPerfs();
    const hasTopCh = !!(S.curCh && S.curCh !== 'all');
    const tJas = topChJaList();
    const qVidScoped = ytVideoIdOf((S.slq || '').trim());
    const scoped = qVidScoped
      ? all
      : hasTopCh
        ? all.filter(p => p.ch === S.curCh || (tJas.length && tJas.some(j => p.members.indexOf(j) >= 0)))
        : all.filter(setlistPerfIsMine);

    const likedList = loadLikedSongs();
    const likedOn = S.slLiver === 'liked';
    const likeBtn = $('toggleLikeSongsBtn');
    if (likeBtn) {
      likeBtn.innerHTML = likedOn ? LIKE_ON_SVG : LIKE_SVG;
      likeBtn.classList.toggle('on', likedOn);
      likeBtn.setAttribute('aria-pressed', likedOn ? 'true' : 'false');
      likeBtn.setAttribute('aria-label', likedOn ? '전체 곡 보기' : '저장한 곡만 보기');
      likeBtn.onclick = () => {
        S.slLiver = likedOn ? 'all' : 'liked';
        likeBtn.classList.remove('is-pop', 'is-unpop');
        void likeBtn.offsetWidth;
        likeBtn.classList.add(S.slLiver === 'liked' ? 'is-pop' : 'is-unpop');
        likeBtn.addEventListener('animationend', () => likeBtn.classList.remove('is-pop', 'is-unpop'), { once: true });
        renderSlgList();
      };
    }
    const basePerfs0 = likedOn
      ? (hasTopCh ? likedList.filter(p => p.ch === S.curCh || (tJas.length && tJas.some(j => (p.members || []).indexOf(j) >= 0))) : likedList)
      : scoped;

    const basePerfs = basePerfs0.filter(p => !slgPerfIsShortOrClip(p) || (qVidScoped && p.vid === qVidScoped));
    const q = (S.slq || '').trim().toLowerCase();
    const qVid = ytVideoIdOf((S.slq || '').trim());
    const qParts = q ? q.split(/\s+/).filter(Boolean) : [];
    const perfMatchesQ = p => {
      if (!qParts.length) return true;
      if (qVid) return p.vid === qVid;
      const memArr = p.members || [];
      const memText = memArr.map(slgLiverSearchText).join(' ');
      const hay = [p.title, p.orig, memText, p.bt, p.singers].join(' ');
      // 곡명·원곡 한자는 한글 읽기·독음으로도 걸린다(짧은 hay 로 따로 비교).
      const needReadings = /[가-힣]/.test(q) || /[\u3040-\u30ff]/.test(q);
      return qParts.every(pt => {
        if (pt === '솔로' || pt === '1인') return memArr.length === 1;
        if (pt === '듀엣' || pt === '2인') return memArr.length === 2;
        if (pt === '3인') return memArr.length === 3;
        if (pt === '4인') return memArr.length === 4;
        if (pt === '단체') return memArr.length >= 4;
        if (hitSearch(hay, searchTermsCached(pt))) return true;
        if (!needReadings) return false;
        // 한자 곡명은 한글 읽기·독음으로도 — 곡별 짧은 hay 대신 검색어에 걸린 곡명 집합으로 본다.
        const songHits = songTitlesMatching(pt);
        return songHits.has(p.title) || songHits.has(p.orig);
      });
    };
    const perfs = qParts.length ? basePerfs.filter(perfMatchesQ) : basePerfs;
    let groups = setlistGroups(perfs);
    const sort = S.slSort || 'recent';
    groups.sort((a, b) => {
      if (sort === 'name') return a.title.localeCompare(b.title, 'ja');
      if (sort === 'count') return (b.perfs.length - a.perfs.length) || slgLatest(b).localeCompare(slgLatest(a));
      return slgLatest(b).localeCompare(slgLatest(a)) || a.title.localeCompare(b.title, 'ja');
    });
    if (!groups.length) {
      slgCountShown = '';
      if (cntEl) rollDigits(cntEl, '');
      listEl.innerHTML = `<div class="empty-state">${q || likedOn
        ? '이 조건에 맞는 곡이 없어요.'
        : (S.setlistMap ? 'Setlist 곡이 아직 없어요.' : 'Setlist 를 불러오는 중…')}</div>`;
      setSlgHeaderQueue([]);
      return;
    }
    const MAX = 500;
    const shown = groups.slice(0, MAX);
    const perfCnt = groups.reduce((n, g) => n + g.perfs.length, 0);
    const cntText = `${groups.length}종 · ${perfCnt}곡`;
    if (cntEl) rollDigits(cntEl, cntText, slgCountShown);
    slgCountShown = cntText;
    const flatQueue = [];
    shown.forEach(g => g.perfs.slice().sort((a, b) => (String(b.date).localeCompare(String(a.date))) || (a.start - b.start)).forEach(p => flatQueue.push(p)));
    /* 연속 재생·셔플 큐에는 재생 불가 영상을 넣지 않는다. */
    setSlgHeaderQueue(flatQueue.filter(p => !p.unplayable));
    const ctx = {tJas: tJas, order: slgMineYtOrder()};
    listEl.innerHTML = shown.map(g => slgCardHtml(g, ctx)).join('') +
      (groups.length > MAX ? `<div class="slg-more">${groups.length - MAX}곡 더 있어요 · 검색으로 좁혀 보세요</div>` : '');
    listEl.querySelectorAll('[data-g]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.g;
        S.slgOpen = S.slgOpen || {};
        const open = !S.slgOpen[k];
        S.slgOpen[k] = open;
        const card = b.closest('.slg-card');
        const g = groups.find(x => x.key === k);
        if (!card || !g || slgPrefersReducedMotion()) { renderSlgList(); return; }
        const wrap = slgToggleCardMotion(card, g, ctx, open, b);
        if (wrap) bindSlgRows(wrap);
      };
    });
    listEl.querySelectorAll('[data-gplay]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        const g = groups.find(x => x.key === b.dataset.gplay);
        if (!g) return;
        const q = g.perfs.slice().sort((a, x) => (String(x.date).localeCompare(String(a.date))) || (a.start - x.start)).filter(p => !p.unplayable);
        if (!q.length) { toast('재생 가능한 공연이 없어요'); return; }
        playQueueFromList(q, 0, false);
      };
    });
    /* 펼친 카드의 공연 행에도 같은 핸들러를 붙인다(카드를 새로 열 때마다 재사용) */
    const bindSlgRows = root => {
      root.querySelectorAll('[data-perf]').forEach(b => {
        b.onclick = () => {
          const vid = b.dataset.vid, start = Number(b.dataset.start) || 0;
          const idx = flatQueue.findIndex(x => x.vid === vid && Math.floor(x.start) === Math.floor(start));
          if (isVideoUnplayable(vid)) toast('재생 불가 영상이에요');
          openSetlistPerf({
            vid: vid,
            start: start,
            end: b.dataset.end === '' ? null : Number(b.dataset.end),
            title: b.dataset.title || ''
          }, flatQueue, idx >= 0 ? idx : 0);
        };
      });
      root.querySelectorAll('[data-like-perf]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          const vid = b.dataset.vid, start = Number(b.dataset.start) || 0;
          const found = flatQueue.find(x => x.vid === vid && Math.floor(x.start) === Math.floor(start)) || {
            vid, start, end: b.dataset.end === '' ? null : Number(b.dataset.end), title: b.dataset.title || '', orig: b.dataset.orig || '', bt: b.dataset.bt || '', date: b.dataset.date || ''
          };
          const likedNow = toggleLikedSong(found);
          /* 저장한 곡만 보기 중이면 고른 곡이 목록에서 빠지므로 다시 그린다 */
          if (likedOn) { renderSlgList(); return; }
          b.classList.toggle('on', likedNow);
          b.innerHTML = likedNow ? LIKE_ON_SVG : LIKE_SVG;
          b.setAttribute('aria-pressed', likedNow ? 'true' : 'false');
          b.classList.remove('is-pop', 'is-unpop');
          void b.offsetWidth;
          b.classList.add(likedNow ? 'is-pop' : 'is-unpop');
          b.addEventListener('animationend', () => b.classList.remove('is-pop', 'is-unpop'), { once: true });
        };
      });
    };
    bindSlgRows(listEl);
  }

function slgSingerLabel(name, lv){
    if (MECHA_KO[name]) return MECHA_KO[name];
    const l = lv || dictLiverFor(name);
    if (!l) return name;
    if (l.ja && MECHA_KO[l.ja]) return MECHA_KO[l.ja];
    return l.ko || l.en || l.ja || name;
  }

/* 공연 행 가창자 — 레일 순서(내 라이버 먼저, 외부 게스트는 뒤)로 정렬.
   특정 채널을 보고 있으면 이미 아는 현재 라이버는 빼고 같이 부른 사람만 남긴다. */
function slgPerfSingers(p, ctx){
    const tJas = (ctx && ctx.tJas) || [];
    const order = (ctx && ctx.order) || slgMineYtOrder();
    const curOn = !!(S.curCh && S.curCh !== 'all');
    const curCh = curOn ? S.chMap[S.curCh] : null;
    const curYts = curCh ? [curCh.channelId, curCh.ytChannelId].filter(Boolean) : [];
    let names = Array.isArray(p.members) ? p.members.filter(Boolean) : [];
    if (!names.length && p.singers) {
      names = String(p.singers).split(/\s*[,、]\s*|\s+&\s+/).map(s => s.trim()).filter(Boolean);
    }
    const rows = [];
    const seen = new Set();
    names.forEach((n, i) => {
      if (seen.has(n)) return;
      seen.add(n);
      const lv = dictLiverFor(n);
      if (curOn && ((lv && lv.yt && curYts.indexOf(lv.yt) >= 0) || tJas.indexOf(n) >= 0)) return;
      const rank = slgSingerRank(n, order);
      rows.push({
        label: slgSingerLabel(n, lv),
        color: (lv && /^#[0-9a-f]{6}$/i.test(lv.color || '') && lv.color) || officialColorFor(n) || '',
        rank: rank >= 0 ? rank : 1000 + i,
        i: i
      });
    });
    rows.sort((a, b) => (a.rank - b.rank) || (a.i - b.i));
    if (rows.length) return rows;
    if (names.length || curOn) return [];
    /* 가창자 정보가 없는 곡(내 구간·저장한 곡 등)은 방송 채널명으로 대신한다 */
    const ch = p.ch && S.chMap[p.ch];
    const label = ch ? (tabName(ch) || shortName(ch) || ch.name || '') : '';
    return label ? [{label: label, color: ch.color || '', rank: 1000, i: 0}] : [];
  }

function slgPerfRowHtml(p, ctx){
    const d = p.date ? p.date.slice(2).replace(/-/g, '') : '';
    const bt = p.bt || (p.user ? '내 구간' : '유튜브');
    const liked = isLikedSong(p.vid, p.start);
    const unplay = p.unplayable === true;
    const singers = slgPerfSingers(p, ctx);
    const shown = singers.slice(0, 2);
    const more = singers.length - shown.length;
    const singHtml = shown.map(s =>
        `<span class="slg-sg"><i class="slg-dot" style="--c:${esc(s.color || '')}" aria-hidden="true"></i><span class="slg-sgn">${esc(s.label)}</span></span>`
      ).join('') + (more > 0 ? `<span class="slg-sgm">외 ${more}</span>` : '');
    const badgeHtml = unplay ? `<span class="slg-badge-unplay">재생불가</span>` : '';
    const dur = (p.end != null && p.end > p.start) ? fmtClock(p.end - p.start) : '';
    const timeHtml = `<span class="slg-pt">${dur ? esc(dur) : ''}</span>`;
    return `<div class="slg-perf-wrap${unplay ? ' is-unplayable' : ''}">` +
      `<button type="button" class="slg-perf" data-perf="1" data-vid="${esc(p.vid)}" data-start="${p.start}" data-end="${p.end == null ? '' : p.end}" data-title="${esc(p.title)}" title="${esc(bt)}${unplay ? ' · 재생 불가' : ''}">` +
        `<span class="slg-pd">${esc(d)}</span>` +
        `<span class="slg-pm">` +
          `<span class="slg-singers">${singHtml}${badgeHtml}${timeHtml}</span>` +
          `<span class="slg-pb">${esc(bt)}</span>` +
        `</span>` +
      `</button>` +
      `<button type="button" class="sl-like-btn${liked ? ' on' : ''}" data-like-perf="1" data-vid="${esc(p.vid)}" data-start="${p.start}" data-end="${p.end == null ? '' : p.end}" data-title="${esc(p.title)}" data-orig="${esc(p.orig || '')}" data-bt="${esc(bt)}" data-date="${esc(p.date || '')}" aria-label="저장한 곡" aria-pressed="${liked ? 'true' : 'false'}">${liked ? LIKE_ON_SVG : LIKE_SVG}</button>` +
    `</div>`;
  }

function slgCardHtml(g, ctx){
    const open = !!(S.slgOpen && S.slgOpen[g.key]);
    const perfs = g.perfs.slice().sort((a, b) => (String(b.date).localeCompare(String(a.date))) || (a.start - b.start));
    const memAll = Array.from(g.members).map(slgLiverLabel);
    const mem = memAll.slice(0, 3).join(' · ') + (memAll.length > 3 ? ` 외 ${memAll.length - 3}` : '');
    const sub = [g.orig, mem].filter(Boolean).join(' · ');
    const canPlay = perfs.some(p => !p.unplayable);
    let h = `<div class="slg-card${open ? ' open' : ''}">` +
      `<div class="slg-head">` +
        `<button type="button" class="slg-head-main" data-g="${esc(g.key)}" aria-expanded="${open}">` +
          `<span class="slg-t">` +
            `<span class="slg-tt"><b>${esc(g.title)}</b><span class="slg-c">${perfs.length}회</span></span>` +
            `${sub ? `<small>${esc(sub)}</small>` : ''}` +
          `</span>` +
        `</button>` +
        `<button type="button" class="slg-gplay${canPlay ? '' : ' is-off'}" data-gplay="${esc(g.key)}" aria-label="${esc(g.title)} 전체 재생" title="${canPlay ? '이 곡 전체 재생' : '재생 가능한 공연이 없어요'}"${canPlay ? '' : ' disabled'}>${PLAY_SVG}</button>` +
      `</div>`;
    if (open) {
      h += `<div class="slg-perfs-wrap"><div class="slg-perfs-in"><div class="slg-perfs">` + perfs.map(p => slgPerfRowHtml(p, ctx)).join('') + `</div></div></div>`;
    }
    return h + `</div>`;
  }

function slgPrefersReducedMotion(){
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }

/* 곡 카드 펼침·접힘을 카드 안에서 .slg-perfs-wrap 의 grid-template-rows(0fr→1fr)
   로 여닫는다. 펼칠 때는 새로 붙인 공연 행을 caller 가 이벤트 연결하고, 접힐 때는
   transition 이 끝난 뒤 DOM 에서 걷어 낸다. */
function slgToggleCardMotion(card, g, ctx, open, btn){
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    let wrap = null;
    Array.prototype.forEach.call(card.children, ch => {
      if (ch.classList && ch.classList.contains('slg-perfs-wrap')) wrap = ch;
    });
    if (open) {
      if (wrap) {
        if (wrap._closeTimer) { clearTimeout(wrap._closeTimer); wrap._closeTimer = 0; }
        card.classList.add('open');
        return null;
      }
      const perfs = g.perfs.slice().sort((a, b) => (String(b.date).localeCompare(String(a.date))) || (a.start - b.start));
      wrap = document.createElement('div');
      wrap.className = 'slg-perfs-wrap';
      wrap.innerHTML = `<div class="slg-perfs-in"><div class="slg-perfs">${perfs.map(p => slgPerfRowHtml(p, ctx)).join('')}</div></div>`;
      card.appendChild(wrap);
      /* 0fr 시작 상태를 먼저 그린 뒤 다음 프레임에 연다 */
      void wrap.offsetHeight;
      requestAnimationFrame(() => { if (S.slgOpen && S.slgOpen[g.key]) card.classList.add('open'); });
      return wrap;
    }
    card.classList.remove('open');
    if (!wrap) return null;
    const finish = () => {
      if (card.classList.contains('open')) return;
      if (wrap.parentNode) wrap.remove();
    };
    wrap.addEventListener('transitionend', finish, {once: true});
    wrap._closeTimer = setTimeout(finish, 480);
    return null;
  }

export function setlistSyntheticItem(vid){
    const meta = S.setlistMeta[vid] || {};
    const songs = setlistsOf(vid);
    const names = [];
    songs.forEach(s => (s.m || []).forEach(i => { const n = mechaMembers[i]; if (n && names.indexOf(n) < 0) names.push(n); }));
    let ch = '';
    for (const n of names) { const c = MECHA_CH[n]; if (c && S.chMap[c]) { ch = c; break; } }
    return {
      id: vid, ch: ch, chName: ch ? '' : '유튜브',
      date: meta.d || '', title: meta.t || '', duration: '', status: '', src: 'setlist'
    };
  }

function openSetlistPerf(p, queue, qIdx){
    if (!p || !p.vid) return;
    segState.queueAuto = false;
    segState.queue = (Array.isArray(queue) && queue.length) ? queue : null;
    segState.queueIdx = typeof qIdx === 'number' ? qIdx : 0;
    const it = findItemById(p.vid) || setlistSyntheticItem(p.vid);
    openDetail(it);
    openSegPanel(it, {target: {start: p.start, end: p.end, title: p.title}, play: true});
    if (sheetEl) sheetEl.scrollTop = 0;
  }

function playQueueFromList(queue, startIdx, shuffle){
    if (!Array.isArray(queue) || !queue.length) return;
    const firstAt = queue[Math.max(0, Math.min(startIdx || 0, queue.length - 1))];
    const list = queue.filter(p => p && p.vid && p.unplayable !== true && !isVideoUnplayable(p.vid));
    if (!list.length) { toast('재생 가능한 곡이 없어요'); return; }
    let idx = list.indexOf(firstAt);
    if (idx < 0) idx = 0;
    const p = list[idx];
    if (!p || !p.vid) return;
    const it = findItemById(p.vid) || setlistSyntheticItem(p.vid);
    segState.queue = list;
    segState.queueIdx = idx;
    segState.queueAuto = true;
    segState.shuffle = !!shuffle;
    segState.repeat = 'all';
    segState.open = false;
    segState.itemId = it.id;
    segState.item = it;
    segState.vid = playableVideoId(it) || p.vid;
    segState.items = segItemsFor(it);
    const k = segState.items.findIndex(s => Math.floor(s.start) === Math.floor(p.start));
    segState.idx = k >= 0 ? k : 0;
    const start = Math.max(0, Math.floor(p.start || 0));
    segState.time = start;
    segState.playing = true;
    const mini = $('segMini');
    if (mini) mini.hidden = false;
    document.body.classList.add('has-seg-mini');
    updateSegUI();
    /* 살아 있는 플레이어가 있으면 mountSegPlayer 가 이 탭 제스처 안에서 동기적으로 loadVideoById 를 부른다. */
    mountSegPlayer({time: start, play: true});
    requestAnimationFrame(syncSegDockPos);
  }
