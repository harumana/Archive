/**
 * Segment player: in-detail playback, the floating mini player, play queue, and
 * repeat controls.
 */

import { $, sheetBack, sheetBody, sheetEl } from '../core/dom.js';
import { BACK10_SVG, FWD10_SVG, LIKE_ON_SVG, LIKE_SVG, NEXT_SVG, PAUSE_SVG, PLAY_SVG, PLUS_SVG, PREV_SVG, QUEUE_SVG, REPEAT_SVG, SHUF_SVG, X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { toast } from '../core/ui.js';
import { requestRender } from '../core/bus.js';
import { esc, fmtClock, isYtUrl, playableVideoId } from '../core/utils/format.js';
import { safeImgUrl, safeUrl } from '../core/utils/url.js';
import { heroImgHtml, openDetail } from './detail.js';
import { setlistSyntheticItem, topChJaList } from './setlist.js';
import { closeSheet } from './sheet.js';
import { findItemById, isPrivateItem, thumbSrc } from '../services/library.js';
import { chLabel } from '../services/channel-model.js';
import { dictLiverFor } from '../services/liver-dict.js';
import { scheduleSync } from '../services/drive.js';
import { deleteUserSeg, ensureSetlists, isVideoUnplayable, markVideoUnplayable, setlistsOf, userSegsOf } from '../services/setlists.js';
import { itemTitle } from '../services/summaries.js';
import { loadYT, ytIfReady } from '../services/youtube.js';
import { store } from '../core/storage.js';

export const segState = {
    open: false, itemId: '', vid: '', item: null,
    items: [], idx: 0, repeat: 'off', shuffle: false,
    queue: null, queueIdx: 0, queueAuto: false,
    playing: false, ready: false, player: null, timer: null, time: 0, dragging: false,
    switching: false
  };

let mediaMetaSig = '';

function mediaArtworkOf(it){
    if (!it) return '';
    const src = safeImgUrl(thumbSrc(it));
    return /^https?:\/\//i.test(src) ? src : '';
  }

/* 가창자(한글 이름이 있으면 한글) → 없으면 채널 이름. */
function mediaArtistOf(it, seg){
    const singers = seg && seg.singers && !seg.user ? String(seg.singers).trim() : '';
    if (singers) {
      const names = singers.split(/\s*[,、/&]\s*|\s+&\s+/).map(x => x.trim()).filter(Boolean).slice(0, 2)
        .map(n => {
          const lv = dictLiverFor(n);
          return (lv && (lv.ko || lv.en || lv.ja)) || n;
        });
      if (names.length) return names.join(', ');
    }
    return chLabel(it) || '';
  }

function applyMediaMetadata(title, artist, artwork){
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) return;
    const ms = navigator.mediaSession;
    const sig = title ? JSON.stringify([title, artist || '', artwork || '']) : '';
    if (sig === mediaMetaSig) return;
    try {
      if (!title) {
        ms.metadata = null;
        if ('playbackState' in ms) ms.playbackState = 'none';
        mediaMetaSig = '';
      } else if (typeof MediaMetadata === 'function') {
        const md = {title: String(title), artist: String(artist || '')};
        if (artwork) md.artwork = [{src: artwork}];
        ms.metadata = new MediaMetadata(md);
        mediaMetaSig = sig;
      }
    } catch (e) {}
  }

export function clearMediaSession(){ applyMediaMetadata('', '', ''); }

/** 현재 곡(또는 방송 전체) 정보로 iOS 잠금화면 메타데이터를 맞춘다. */
export function setMediaSessionFor(it, seg){
    if (!it) { clearMediaSession(); return; }
    const s = seg || null;
    const songTitle = s && s.title ? String(s.title).trim() : '';
    const title = songTitle || itemTitle(it) || 'NIJI ARCHIVE';
    applyMediaMetadata(title, mediaArtistOf(it, s), mediaArtworkOf(it));
  }

function syncCurrentMediaSession(){
    const it = segState.item;
    if (!it) { clearMediaSession(); return; }
    const seg = segState.items && segState.items.length ? segState.items[segState.idx] : null;
    setMediaSessionFor(it, seg);
  }

function likedSongKey(vid, start){ return String(vid || '') + '@' + Math.floor(Number(start) || 0); }

export function loadLikedSongs(){
    try {
      const arr = JSON.parse(store.getItem('liked_songs_v1') || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

export function isLikedSong(vid, start){
    const k = likedSongKey(vid, start);
    return loadLikedSongs().some(x => likedSongKey(x.vid, x.start) === k);
  }

export function toggleLikedSong(song){
    if (!song || !song.vid) return false;
    const k = likedSongKey(song.vid, song.start);
    let arr = loadLikedSongs();
    const exists = arr.some(x => likedSongKey(x.vid, x.start) === k);
    if (exists) arr = arr.filter(x => likedSongKey(x.vid, x.start) !== k);
    else arr.unshift({
      vid: song.vid, start: Number(song.start) || 0,
      end: song.end == null ? null : Number(song.end),
      title: song.title || '', orig: song.orig || '',
      bt: song.bt || '', date: song.date || '',
      members: Array.isArray(song.members) ? song.members : [],
      ch: song.ch || ''
    });
    try { store.setItem('liked_songs_v1', JSON.stringify(arr)); } catch (e) {}
    scheduleSync();
    toast(exists ? '저장한 곡에서 뺐어요' : '저장한 곡에 담았어요');
    return !exists;
  }

export function segItemsFor(it){
    const vid = playableVideoId(it) || segState.vid;
    const out = [];
    (it && it.isCustom ? [] : setlistsOf(vid)).forEach(s => out.push({
      title: s.title || '', orig: s.orig || '',
      start: Number(s.start) || 0,
      end: (s.end === null || s.end === undefined) ? null : Number(s.end),
      singers: s.singers || '', user: false
    }));
    userSegsOf(vid).forEach(s => out.push({
      title: s.title || '내 구간', orig: '',
      start: Number(s.start) || 0,
      end: (s.end === null || s.end === undefined || s.end === '') ? null : Number(s.end),
      singers: '내 구간', user: true, id: s.id
    }));
    out.sort((a, b) => (a.start - b.start));
    return out;
  }

function fmtRange(s){
    if (!s) return '';
    const a = fmtClock(s.start || 0);
    if (s.end != null && s.end > s.start) return a + '–' + fmtClock(s.end);
    return a;
  }

export function segPanelHtml(){
    return `<div class="setlist-panel" id="setlistPanel" hidden>` +
      `<div class="sl-head"><span class="sl-title">Setlist</span><span class="sl-sub" id="slSub"></span></div>` +
      `<div class="sl-now" id="slNow"></div>` +
      `<div class="sl-seekwrap">` +
        `<input type="range" class="sl-seek" id="slSeek" min="0" max="1000" step="1" value="0" aria-label="구간 내 재생 위치">` +
        `<span class="sl-times"><span id="slCur">0:00</span><span id="slDur">0:00</span></span>` +
      `</div>` +
      `<div class="sl-ctrl">` +
        `<button type="button" class="sl-shuf" id="slShuffle" aria-label="셔플" title="셔플">${SHUF_SVG}</button>` +
        `<button type="button" id="slBack10" aria-label="10초 뒤로" title="10초 뒤로">${BACK10_SVG}</button>` +
        `<button type="button" id="slPrev" aria-label="이전 구간" title="이전 구간">${PREV_SVG}</button>` +
        `<button type="button" class="sl-play" id="slPlay" aria-label="재생" title="재생/일시정지">${PLAY_SVG}</button>` +
        `<button type="button" id="slNext" aria-label="다음 구간" title="다음 구간">${NEXT_SVG}</button>` +
        `<button type="button" id="slFwd10" aria-label="10초 앞으로" title="10초 앞으로">${FWD10_SVG}</button>` +
        `<button type="button" class="sl-rep" id="slRepeat" aria-label="반복" title="반복: 꺼짐">${REPEAT_SVG}<span class="sl-rep-one" id="slRepOne" hidden>1</span></button>` +
      `</div>` +
      `<div class="sl-note" id="slNote" hidden></div>` +
      `<div class="sl-list" id="slList"></div>` +
      `<button type="button" class="sl-add-btn" id="slAddBtn">${PLUS_SVG}<span>구간 추가</span></button>` +
      `<div class="sl-addform" id="slAddForm" hidden>` +
        `<div class="sl-f"><label for="slTitle">이름</label><input type="text" id="slTitle" placeholder="곡·구간 이름" enterkeyhint="done"></div>` +
        `<div class="sl-f"><label for="slStart">시작</label><div class="sl-timerow"><input type="text" id="slStart" placeholder="0:00" inputmode="numeric"><button type="button" class="sl-now-btn" id="slStartNow">지금 위치</button></div></div>` +
        `<div class="sl-f"><label for="slEnd">끝</label><div class="sl-timerow"><input type="text" id="slEnd" placeholder="0:00" inputmode="numeric"><button type="button" class="sl-now-btn" id="slEndNow">지금 위치</button></div></div>` +
        `<div class="sl-addact"><button type="button" class="primary" id="slSaveSeg">저장</button><button type="button" id="slCancelSeg">취소</button></div>` +
      `</div>` +
    `</div>`;
  }

let segYtSeq = 0;
let segWakeLock = null;
let segWakeWired = false;

async function syncWakeLock(){
    const want = !!(segState.playing && !document.hidden);
    if (!want) {
      if (segWakeLock) {
        const wl = segWakeLock;
        segWakeLock = null;
        try { await wl.release(); } catch (e) {}
      }
      return;
    }
    if (segWakeLock || !(navigator.wakeLock && navigator.wakeLock.request)) return;
    try {
      const wl = await navigator.wakeLock.request('screen');
      if (!segState.playing || document.hidden) { try { await wl.release(); } catch (e) {} return; }
      segWakeLock = wl;
      wl.addEventListener('release', () => { if (segWakeLock === wl) segWakeLock = null; });
    } catch (e) {}
    if (!segWakeWired) {
      segWakeWired = true;
      document.addEventListener('visibilitychange', syncWakeLock);
    }
  }

function segDetach(){
    segStopTick();
    const p = segState.player;
    segState.player = null;
    segState.ready = false;
    segState.playing = false;
    segState.switching = false;
    syncWakeLock();
    if (p) { try { p.stopVideo(); } catch (e) {} try { p.destroy(); } catch (e) {} }
    clearMediaSession();
    const dock = $('segYtDock');
    if (dock) { dock.innerHTML = ''; dock.hidden = true; }
    syncSegDockPos();
    syncDetailYtLink();
  }

function segStopTick(){ if (segState.timer) { clearInterval(segState.timer); segState.timer = null; } }

function segStartTick(){ segStopTick(); segState.timer = setInterval(segTick, 200); }

export function syncSegDockPos(){
    const dock = $('segYtDock');
    const mini = $('segMini');
    /* 플레이어 생성 중에도 도크를 먼저 보이게 둔다(iOS 는 display:none 안의 iframe 재생을 막는다). */
    const active = !!(segState.itemId && dock && dock.firstElementChild);
    if (!active) {
      if (dock) dock.hidden = true;
      if (mini) mini.hidden = true;
      document.body.classList.remove('has-seg-mini');
      return;
    }
    const inDetail = !!(sheetBack && sheetBack.classList.contains('open') && S.detailOpenId === segState.itemId && $('heroThumb'));
    const host = $('heroThumb');
    if (host) host.classList.toggle('has-seg-dock', inDetail);
    if (inDetail) {
      if (mini) mini.hidden = true;
      document.body.classList.remove('has-seg-mini');
      const r = host ? host.getBoundingClientRect() : null;
      const sr = sheetEl ? sheetEl.getBoundingClientRect() : null;
      if (r && r.width > 0 && r.height > 0) {
        dock.hidden = false;
        dock.style.opacity = '';
        dock.style.pointerEvents = '';
        dock.style.left = r.left + 'px';
        dock.style.top = r.top + 'px';
        dock.style.width = r.width + 'px';
        dock.style.height = r.height + 'px';
        dock.style.zIndex = '62';
        dock.style.borderRadius = '12px';
        if (sr) {
          const topC = Math.max(0, sr.top - r.top);
          const botC = Math.max(0, r.bottom - sr.bottom);
          dock.style.clipPath = (topC > 0 || botC > 0) ? `inset(${topC}px 0 ${botC}px 0 round 12px)` : '';
        } else {
          dock.style.clipPath = '';
        }
        return;
      }
    }
    if (mini) mini.hidden = false;
    document.body.classList.add('has-seg-mini');
    const slot = $('segMiniSlot');
    const mr = slot ? slot.getBoundingClientRect() : null;
    if (mr && mr.width > 0 && mr.height > 0) {
      dock.hidden = false;
      dock.style.opacity = '';
      dock.style.pointerEvents = '';
      dock.style.left = mr.left + 'px';
      dock.style.top = mr.top + 'px';
      dock.style.width = mr.width + 'px';
      dock.style.height = mr.height + 'px';
      dock.style.zIndex = '47';
      dock.style.borderRadius = '7px';
      dock.style.clipPath = '';
    } else {

      dock.hidden = false;
      dock.style.left = '-9999px';
      dock.style.top = '0px';
      dock.style.width = '1px';
      dock.style.height = '1px';
      dock.style.zIndex = '1';
      dock.style.borderRadius = '0';
      dock.style.clipPath = '';
      dock.style.opacity = '0';
      dock.style.pointerEvents = 'none';
    }
  }

export function wireSegMini(){
    const info = $('segMiniInfo'), play = $('segMiniPlay'), next = $('segMiniNext'), close = $('segMiniClose');
    if (info && !info.dataset.wired) {
      info.dataset.wired = '1';
      info.onclick = () => {
        if (!segState.item) return;
        segState.open = true;
        openDetail(segState.item);
      };
    }
    if (play && !play.dataset.wired) {
      play.dataset.wired = '1';
      play.onclick = segPlayPause;
    }
    if (next && !next.dataset.wired) {
      next.dataset.wired = '1';
      next.innerHTML = NEXT_SVG;
      next.onclick = () => segAdvance(1);
    }
    if (close && !close.dataset.wired) {
      close.dataset.wired = '1';
      close.onclick = () => { segReset(); };
    }
    const queueBtn = $('segMiniQueue');
    if (queueBtn && !queueBtn.dataset.wired) {
      queueBtn.dataset.wired = '1';
      queueBtn.innerHTML = QUEUE_SVG;
      queueBtn.onclick = openQueueSheet;
    }

    syncSegRepeatUI();
    if (sheetEl && !sheetEl.dataset.segScroll) {
      sheetEl.dataset.segScroll = '1';
      sheetEl.addEventListener('scroll', syncSegDockPos, {passive: true});
      window.addEventListener('resize', syncSegDockPos, {passive: true});
    }
  }

export function segNowTime(){
    const p = segState.player;
    if (p && segState.ready) { try { return Math.floor(p.getCurrentTime() || 0); } catch (e) {} }
    return Math.floor(segState.time || 0);
  }

function segPlayerError(ev){
    /* YouTube iframe 오류 5·100·101·150 은 플레이어에서 이 영상을 재생할 수 없는 상태다. */
    const code = Number(ev && ev.data);
    const unplayable = [5, 100, 101, 150].indexOf(code) >= 0;
    if (unplayable) {
      const vid = segState.vid;
      if (vid && markVideoUnplayable(vid)) {
        toast('재생 불가 영상이에요');
        requestRender();
      }
    }
    const note = $('slNote');
    if (note) {
      note.hidden = false;
      note.innerHTML = (unplayable ? '이 영상은 재생 불가 상태예요.' : '유튜브 재생기를 불러오지 못했어요.')
        + ` <a href="https://www.youtube.com/watch?v=${encodeURIComponent(segState.vid)}" target="_blank" rel="noopener">유튜브에서 열기</a>`;
    }
    if (unplayable && segState.queueAuto) {
      segState.queueAuto = false;
      segAdvance(1);
    }
  }

function perfIsUnplayable(p){
    return !!(p && (p.unplayable === true || isVideoUnplayable(p.vid)));
  }

export function mountSegPlayer(opts){
    const dock = $('segYtDock');
    if (!dock || !segState.vid) return;
    wireSegMini();
    const o = opts || {};
    const cur = segState.items[segState.idx] || {start: 0};
    const start = Math.max(0, Math.floor(o.time != null ? o.time : (cur.start || 0)));
    segState.time = start;

    /* 살아 있는 플레이어는 새로 만들지 않고 이 탭 제스처 안에서 바로 불러와 재생한다.
       iOS Safari/PWA 는 제스처 밖(비동기 onReady)에서 부른 loadVideoById/playVideo 를 막고 일시정지 상태로 둔다. */
    const live = segState.player;
    if (live && segState.ready) {
      try {
        if (o.play) {
          segState.switching = true;
          live.loadVideoById({ videoId: segState.vid, startSeconds: start });
        } else {
          segState.switching = false;
          live.cueVideoById({ videoId: segState.vid, startSeconds: start });
        }
        segState.playing = !!o.play;
        if (o.play) syncCurrentMediaSession(); else clearMediaSession();
        segStartTick();
        updateSegUI();
        syncSegDockPos();
        return;
      } catch (e) { segState.switching = false; }
    }

    segDetach();
    if (o.play) syncCurrentMediaSession(); else clearMediaSession();
    const host = $('heroThumb');
    if (host) host.classList.add('playing', 'seg');
    segYtSeq += 1;
    const ytId = 'slYt' + segYtSeq;
    dock.innerHTML = `<div id="${ytId}" class="sl-yt"></div>`;
    /* 도크를 먼저 보이고 자리를 잡은 뒤 플레이어를 만든다 — display:none 이면 iOS 가 자동재생을 막는다. */
    syncSegDockPos();
    const note = $('slNote');
    if (note) { note.hidden = true; note.textContent = ''; }
    const build = YT => {
      if (!document.getElementById(ytId)) return;
      try {
        segState.player = new YT.Player(ytId, {
          videoId: segState.vid,
          playerVars: {
            autoplay: o.play ? 1 : 0,
            playsinline: 1, rel: 0, modestbranding: 1,
            start: start,
            origin: (typeof location !== 'undefined' && location.origin) ? location.origin : undefined
          },
          events: {
            onReady: ev => {
              if (!document.getElementById(ytId)) return;
              segState.ready = true;
              try {
                /* autoplay:1 로 이미 재생 중이면 건드리지 않는다 — 중복 loadVideoById 가 iOS 재생을 끊는다. */
                if (o.play) {
                  const st = ev.target.getPlayerState ? ev.target.getPlayerState() : -1;
                  if (st !== 1 && st !== 3) ev.target.playVideo();
                }
              } catch (e) {}
              segStartTick();
              updateSegUI();
              syncSegDockPos();
              if (o.play) syncCurrentMediaSession();
            },
            onStateChange: ev => {
              if (!document.getElementById(ytId)) return;
              onSegState(ev);
            },
            onError: ev => {
              if (!document.getElementById(ytId)) return;
              segState.switching = false;
              segPlayerError(ev);
            }
          }
        });
      } catch (e) {
        segDetach();
        segPlayerError();
        return;
      }
      syncSegDockPos();
    };
    /* API 가 이미 로드돼 있으면 탭 제스처가 살아 있는 지금 동기적으로 만든다. */
    const YT = ytIfReady();
    if (YT) build(YT);
    else loadYT().then(build).catch(() => { segDetach(); segPlayerError(); });
  }

function onSegState(e){
    if (!e) return;
    /* 곡을 바꾸는 중에는 새 영상의 시간이 잡히기 전까지 구간 끝 판정을 미룬다. */
    if (e.data !== -1) segState.switching = false;
    if (e.data === 1) { segState.playing = true; updateSegPlayIcon(); syncCurrentMediaSession(); }
    else if (e.data === 2) { segState.playing = false; updateSegPlayIcon(); }
    else if (e.data === 0) {

      const cur = segState.items[segState.idx];
      if (segState.repeat === 'one' && cur) {
        try { e.target.seekTo(Math.max(0, Math.floor(cur.start || 0)), true); e.target.playVideo(); } catch (err) {}
      } else if (segState.repeat === 'all' || segState.idx < segState.items.length - 1) {
        segAdvance(1);
      } else {
        segState.playing = false; updateSegPlayIcon();
        clearMediaSession();
      }
    }
  }

function segTick(){
    const p = segState.player;
    if (!p || !segState.ready) return;
    if (segState.switching) return;
    let t = 0;
    try { t = p.getCurrentTime() || 0; } catch (e) { return; }
    segState.time = t;
    const cur = segState.items[segState.idx] || null;
    const s0 = cur ? (cur.start || 0) : 0;
    const e0 = (cur && cur.end != null && cur.end > s0) ? cur.end : null;
    if (e0 != null && t >= e0 - 0.12) {
      if (segState.repeat === 'one') {
        try { p.seekTo(s0, true); } catch (err) {}
        if (!segState.playing) { segState.playing = true; try { p.playVideo(); } catch (err) {} }
        updateSegPlayIcon();
      } else if (segState.repeat === 'all' || segState.idx < segState.items.length - 1) {
        segAdvance(1);
        return;
      } else if (segState.playing) {
        try { p.pauseVideo(); p.seekTo(e0, true); } catch (err) {}
        segState.playing = false;
        updateSegPlayIcon();
      }
    }
    updateSegUI(t);
  }

export function segDurationOf(cur){
    const s0 = cur ? (cur.start || 0) : 0;
    if (cur && cur.end != null && cur.end > s0) return cur.end - s0;
    if (segState.player && segState.ready) { try { return Math.max(0, (segState.player.getDuration() || 0) - s0); } catch (e) {} }
    return 0;
  }

export function updateSegUI(t){
    const cur = segState.items[segState.idx] || null;
    const nowEl = $('slNow');
    if (nowEl) {
      nowEl.innerHTML = cur
        ? `<b>${esc(cur.title || '구간')}</b>${cur.orig ? `<span class="sl-orig">${esc(cur.orig)}</span>` : ''}`
        : `<b>방송 전체</b>`;
    }
    const s0 = cur ? (cur.start || 0) : 0;
    const total = segDurationOf(cur);
    const curT = (t != null ? t : segState.time) || 0;
    const pos = total > 0 ? Math.max(0, Math.min(1, (curT - s0) / total)) : 0;
    const seek = $('slSeek');
    if (seek && !segState.dragging) {
      seek.value = String(Math.round(pos * 1000));
      seek.style.setProperty('--p', (pos * 100).toFixed(2) + '%');
    }
    const curEl = $('slCur'), durEl = $('slDur');
    if (curEl) curEl.textContent = fmtClock(Math.max(0, curT - s0));
    if (durEl) durEl.textContent = total > 0 ? fmtClock(total) : '0:00';
    const mt = $('segMiniTitle'), ms = $('segMiniSub'), mn = $('segMiniNextInfo');
    if (mt) mt.textContent = cur ? (cur.title || '구간') : '방송 전체';
    if (ms) ms.textContent = (cur && cur.orig) ? cur.orig : (segState.item ? itemTitle(segState.item) : '');
    if (mn) {
      let nextItem = null;
      if (segState.queue && segState.queue.length > 1) {
        const ni = (segState.queueIdx + 1) % segState.queue.length;
        nextItem = segState.queue[ni];
      } else if (segState.items.length > 1 && segState.idx + 1 < segState.items.length) {
        nextItem = segState.items[segState.idx + 1];
      }
      if (nextItem && nextItem.title) { mn.textContent = '다음: ' + nextItem.title; mn.hidden = false; }
      else { mn.textContent = ''; mn.hidden = true; }
    }
    if (S.sheetMode === 'queue') {
      const list = $('qsList');
      if (list) {
        const curIdx = queueSheetRows().cur;
        list.querySelectorAll('[data-qrow]').forEach(r => r.classList.toggle('on', Number(r.dataset.qrow) === curIdx));
      }
    }
    updateSegPlayIcon();
    syncDetailYtLink();
  }

function updateSegPlayIcon(){
    const html = segState.playing ? PAUSE_SVG : PLAY_SVG;
    const lbl = segState.playing ? '일시정지' : '재생';
    const b = $('slPlay');
    if (b) { b.innerHTML = html; b.setAttribute('aria-label', lbl); }
    const mb = $('segMiniPlay');
    if (mb) { mb.innerHTML = html; mb.setAttribute('aria-label', lbl); }
    syncWakeLock();
  }

export function renderSegList(){
    const box = $('slList');
    if (!box) return;
    const sub = $('slSub');
    if (sub) sub.textContent = segState.items.length ? segState.items.length + '개 구간' : '';
    if (!segState.items.length) {
      box.innerHTML = `<div class="sl-empty">${S.setlistMap ? '이 방송의 자동 Setlist 가 없어요.' : 'Setlist 를 불러오는 중…'}<br>아래 <b>구간 추가</b>로 직접 만들 수 있어요.</div>`;
      return;
    }
    const hlJas = topChJaList();
    const hlRe = hlJas.length ? new RegExp('(' + hlJas.map(j => j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g') : null;
    box.innerHTML = segState.items.map((s, i) => {
      const parts = [];
      if (s.orig) parts.push(esc(s.orig));
      if (!s.user && s.singers) {
        let sg = esc(s.singers);
        if (hlRe) sg = sg.replace(hlRe, '<strong style="color:var(--ink);font-weight:700">$1</strong>');
        parts.push(sg);
      }
      const metaHtml = parts.join(' · ');
      return `<div class="sl-row${i === segState.idx ? ' on' : ''}">` +
        `<button type="button" class="sl-row-main" data-i="${i}" aria-label="${esc(s.title || '구간')} 듣기">` +
          `<span class="sl-n">${i + 1}</span>` +
          `<span class="sl-meta"><b>${esc(s.title || '구간 ' + (i + 1))}</b>${metaHtml ? `<span>${metaHtml}</span>` : ''}</span>` +
          `<span class="sl-t">${esc(fmtRange(s))}</span>` +
        `</button>` +
        `<button type="button" class="sl-like-btn${isLikedSong(segState.vid, s.start) ? ' on' : ''}" data-like-seg="${i}" aria-label="저장한 곡" aria-pressed="${isLikedSong(segState.vid, s.start) ? 'true' : 'false'}">${isLikedSong(segState.vid, s.start) ? LIKE_ON_SVG : LIKE_SVG}</button>` +
        (s.user ? `<button type="button" class="sl-row-del" data-del="${esc(s.id || '')}" aria-label="구간 삭제" title="삭제">${X_SVG}</button>` : '') +
      `</div>`;
    }).join('');
    box.querySelectorAll('.sl-row-main').forEach(b => {
      b.onclick = () => segSelect(Number(b.dataset.i), true);
    });
    box.querySelectorAll('[data-like-seg]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        const s = segState.items[Number(b.dataset.likeSeg)];
        if (!s || !segState.vid) return;
        const it = segState.item || {};
        toggleLikedSong({
          vid: segState.vid, start: s.start, end: s.end, title: s.title, orig: s.orig || '',
          bt: itemTitle(it), date: it.date || '', ch: it.ch || ''
        });
        renderSegList();
      };
    });
    box.querySelectorAll('.sl-row-del').forEach(b => {
      b.onclick = () => {
        if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = '삭제?'; b.classList.add('armed'); return; }
        deleteUserSeg(segState.vid, b.dataset.del);
        segState.items = segItemsFor(segState.item || {id: segState.vid});
        if (segState.idx >= segState.items.length) segState.idx = Math.max(0, segState.items.length - 1);
        renderSegList();
        updateSegUI();
        toast('구간을 지웠어요');
      };
    });
    const onRow = box.querySelector('.sl-row.on');
    if (onRow) box.scrollTop = Math.max(0, onRow.offsetTop - box.offsetTop);
  }

function segSelect(i, play){
    const s = segState.items[i];
    if (!s) return;
    segState.queueAuto = false;
    segState.idx = i;
    const start = Math.max(0, Math.floor(s.start || 0));
    segState.time = start;
    if (segState.player && segState.ready) {
      try { segState.player.seekTo(start, true); } catch (e) {}
      if (play !== false) { try { segState.player.playVideo(); } catch (e) {} }
    } else {
      mountSegPlayer({time: start, play: play !== false});
    }
    renderSegList();
    if (play !== false || segState.playing) syncCurrentMediaSession();
    updateSegUI();
  }

function segPlayQueueAt(qi){
    const q = segState.queue;
    if (!q || !q.length) return false;
    const next = q[qi];
    if (!next || !next.vid) return false;
    segState.queueIdx = qi;
    if (next.vid === segState.vid) {
      const k = segState.items.findIndex(s => Math.floor(s.start) === Math.floor(next.start));
      if (k >= 0) { segSelect(k, true); return true; }
    }
    const it = findItemById(next.vid) || setlistSyntheticItem(next.vid);
    segState.itemId = it.id;
    segState.item = it;
    segState.vid = playableVideoId(it) || next.vid;
    segState.items = segItemsFor(it);
    const k = segState.items.findIndex(s => Math.floor(s.start) === Math.floor(next.start));
    segState.idx = k >= 0 ? k : 0;
    const start = Math.max(0, Math.floor(next.start || 0));
    segState.time = start;
    mountSegPlayer({time: start, play: true});
    renderSegList();
    updateSegUI();
    return true;
  }

export function segAdvance(dir){
    if (segState.queue && segState.queue.length) {
      const q = segState.queue;
      const qn = q.length;
      let qi = segState.queueIdx;
      const tried = new Set();
      let guard = 0;
      while (guard++ <= qn + 2) {
        let ni;
        if (segState.shuffle && qn > 1) {
          let g2 = 0;
          do { ni = Math.floor(Math.random() * qn); } while (ni === segState.queueIdx && g2++ < 24);
        } else {
          ni = qi + dir;
          if (ni >= qn) ni = segState.repeat === 'all' ? 0 : qn - 1;
          if (ni < 0) ni = segState.repeat === 'all' ? qn - 1 : 0;
        }
        if (tried.has(ni)) break;
        tried.add(ni);
        if (perfIsUnplayable(q[ni])) { qi = ni; continue; }   /* 재생 불가 영상은 자동으로 건너뛴다 */
        segState.queueAuto = true;
        if (segPlayQueueAt(ni)) return;
        break;
      }
      if (perfIsUnplayable(q[qi])) return;
    }

    const n = segState.items.length;
    if (!n) return;
    let i;
    if (segState.shuffle && n > 1) {
      i = segState.idx;
      let guard = 0;
      while (i === segState.idx && guard++ < 24) i = Math.floor(Math.random() * n);
    } else {
      i = segState.idx + dir;
      if (i >= n) i = segState.repeat === 'all' ? 0 : n - 1;
      if (i < 0) i = segState.repeat === 'all' ? n - 1 : 0;
    }
    segSelect(i, true);
  }

function queueSheetRows(){
    const usingQueue = !!(segState.queue && segState.queue.length);
    const rows = (usingQueue ? segState.queue : segState.items) || [];
    const cur = usingQueue ? segState.queueIdx : segState.idx;
    return {usingQueue: usingQueue, rows: rows, cur: cur};
  }

function segQueueTitle(s, i){
    return (s && s.title) ? s.title : ('구간 ' + (i + 1));
  }

function renderQueueSheet(){
    if (!sheetBody) return;
    S.sheetMode = 'queue';
    const q = queueSheetRows();
    const rows = q.rows, cur = q.cur;
    const listHtml = rows.length
      ? `<div class="qs-list" id="qsList">` + rows.map((s, i) => {
          const sub = s.orig || (s.user ? '내 구간' : (s.bt || ''));
          return `<div class="qs-row${i === cur ? ' on' : ''}" data-qrow="${i}">` +
            `<button type="button" class="qs-main" data-qgo="${i}" aria-label="${esc(segQueueTitle(s, i))} 재생">` +
              `<span class="qs-n">${i + 1}</span>` +
              `<span class="qs-meta"><b>${esc(segQueueTitle(s, i))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>` +
              `<span class="qs-t">${esc(fmtClock(s.start || 0))}</span>` +
            `</button>` +
            `<button type="button" class="qs-x" data-qdel="${i}" aria-label="대기열에서 빼기">${X_SVG}</button>` +
          `</div>`;
        }).join('') + `</div>`
      : `<div class="page-empty">지금 재생 중인 곡이 대기열에 없어요.</div>`;
    sheetBody.innerHTML =
      `<div class="sheet-head"><b style="font-size:15.5px">재생 대기열</b>` +
        `<span class="ss-headsub">${rows.length}곡</span>` +
        `<button type="button" class="sheet-close" id="qsClose" aria-label="닫기">${X_SVG}</button></div>` +
      `<div class="qs-tools">` +
        `<button type="button" class="qs-tool qs-rep${segState.repeat !== 'off' ? ' on' : ''}" id="qsRepeat" aria-pressed="${segState.repeat !== 'off' ? 'true' : 'false'}">${REPEAT_SVG}<span id="qsRepTxt">반복</span></button>` +
        `<button type="button" class="qs-tool${segState.shuffle ? ' on' : ''}" id="qsShuffle" aria-pressed="${segState.shuffle ? 'true' : 'false'}">${SHUF_SVG}<span>셔플</span></button>` +
        (rows.length > 1 ? `<button type="button" class="qs-tool" id="qsClear">비우기</button>` : '') +
      `</div>` +
      listHtml;
    if (sheetEl) sheetEl.scrollTop = 0;
    syncSegRepeatUI();
    const cl = $('qsClose');
    if (cl) cl.onclick = closeSheet;
    const rp = $('qsRepeat');
    if (rp) rp.onclick = cycleSegRepeat;
    const sh = $('qsShuffle');
    if (sh) sh.onclick = () => {
      segState.shuffle = !segState.shuffle;
      const panelShuf = $('slShuffle');
      if (panelShuf) panelShuf.classList.toggle('is-on', segState.shuffle);
      toast(segState.shuffle ? '셔플 켜짐' : '셔플 꺼짐');
      renderQueueSheet();
    };
    const clr = $('qsClear');
    if (clr) clr.onclick = segQueueClear;
    sheetBody.querySelectorAll('[data-qgo]').forEach(b => {
      b.onclick = () => {
        const i = Number(b.dataset.qgo);
        const now = queueSheetRows();
        segState.queueAuto = false;
        if (now.usingQueue) segPlayQueueAt(i);
        else segSelect(i, true);
        renderQueueSheet();
        syncSegDockPos();
      };
    });
    sheetBody.querySelectorAll('[data-qdel]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        segQueueRemove(Number(b.dataset.qdel));
      };
    });
  }

function openQueueSheet(){
    if (!segState.player) { toast('지금 재생 중인 대기열이 없어요'); return; }

    if (sheetBack.classList.contains('open') && S.sheetMode !== 'queue') return;
    if (sheetEl) { sheetEl.style.transition = ''; sheetEl.style.transform = ''; sheetEl.scrollTop = 0; }
    sheetBack.style.backgroundColor = '';
    renderQueueSheet();
    sheetBack.classList.add('open');
    syncSegDockPos();
  }

function queueFromCurrentItems(){
    if (!segState.items.length) return null;
    const bt = segState.item ? itemTitle(segState.item) : '';
    const date = (segState.item && segState.item.date) || '';
    return segState.items.map(s => ({
      vid: segState.vid, start: s.start, end: s.end == null ? null : s.end,
      title: s.title || '', orig: s.orig || '', singers: s.singers || '',
      bt: bt, date: date, members: [], user: !!s.user
    }));
  }

function segQueueRemove(i){
    if (!(segState.queue && segState.queue.length)) {
      const copy = queueFromCurrentItems();
      if (!copy) return;
      segState.queue = copy;
      segState.queueIdx = segState.idx;
    }
    const q = segState.queue;
    if (!q || i < 0 || i >= q.length) return;
    const wasCur = i === segState.queueIdx;
    q.splice(i, 1);
    if (!q.length) {
      segState.queue = null;
      segState.queueIdx = 0;
      toast('대기열을 다 비웠어요');
      renderQueueSheet();
      updateSegUI();
      return;
    }
    if (i < segState.queueIdx) segState.queueIdx -= 1;
    if (wasCur) {
      segState.queueIdx = Math.min(i, q.length - 1);
      segPlayQueueAt(segState.queueIdx);
    } else if (segState.queueIdx >= q.length) {
      segState.queueIdx = q.length - 1;
    }
    toast('대기열에서 뺐어요');
    renderQueueSheet();
    updateSegUI();
  }

function segQueueClear(){
    const now = queueSheetRows();
    const cur = now.rows[now.cur];
    if (!cur) { toast('비울 대기열이 없어요'); return; }
    segState.queue = [Object.assign({}, cur, {vid: cur.vid || segState.vid})];
    segState.queueIdx = 0;
    toast('지금 곡만 남기고 대기열을 비웠어요');
    renderQueueSheet();
    updateSegUI();
  }

export function segPlayPause(){
    const p = segState.player;
    if (!p || !segState.ready) {
      const cur = segState.items[segState.idx];
      mountSegPlayer({time: segState.time || (cur ? cur.start : 0), play: true});
      return;
    }
    segState.playing = !segState.playing;
    try { segState.playing ? p.playVideo() : p.pauseVideo(); } catch (e) {}
    if (segState.playing) syncCurrentMediaSession();
    updateSegPlayIcon();
  }

export function segNudge(delta){
    const p = segState.player;
    if (!p || !segState.ready) return;
    let t = 0;
    try { t = p.getCurrentTime() || 0; } catch (e) { return; }
    const cur = segState.items[segState.idx] || null;
    const s0 = cur ? (cur.start || 0) : 0;
    const e0 = (cur && cur.end != null && cur.end > s0) ? cur.end : null;
    let nt = t + delta;
    if (nt < s0) nt = s0;
    if (e0 != null && nt > e0 - 0.5) nt = Math.max(s0, e0 - 0.5);
    try { p.seekTo(nt, true); } catch (e) {}
    segState.time = nt;
    updateSegUI(nt);
  }

export function syncSegRepeatUI(){
    const rep = segState.repeat;
    const on = rep !== 'off';
    const label = rep === 'off' ? '반복: 꺼짐' : (rep === 'all' ? '반복: 전체' : '반복: 한 구간');
    const b = $('slRepeat');
    if (b) { b.classList.toggle('is-on', on); b.title = label; }
    const one = $('slRepOne');
    if (one) one.hidden = rep !== 'one';
    const q = $('qsRepeat');
    if (q) {
      q.classList.toggle('on', on);
      q.classList.toggle('is-one', rep === 'one');
      q.title = label;
      q.setAttribute('aria-label', label);
      q.setAttribute('aria-pressed', on ? 'true' : 'false');
      const t = $('qsRepTxt');
      if (t) t.textContent = rep === 'off' ? '반복' : (rep === 'all' ? '전체 반복' : '한 곡 반복');
    }
  }

export function cycleSegRepeat(){
    segState.repeat = segState.repeat === 'off' ? 'all' : (segState.repeat === 'all' ? 'one' : 'off');
    syncSegRepeatUI();
    toast(segState.repeat === 'off' ? '반복 꺼짐' : (segState.repeat === 'all' ? '전체 반복' : '한 구간 반복'));
  }

export function ytLinkHref(base, playId){
    base = String(base || '');
    if (!base) return '';
    if (!playId || !isYtUrl(base)) return base;
    if (segState.vid !== playId || !segState.player) return base;
    const cur = segState.items[segState.idx];
    const start = cur ? Math.floor(Number(cur.start) || 0) : 0;
    if (!(start > 0)) return base;
    return base + (base.includes('?') ? '&' : '?') + 't=' + start + 's';
  }

function syncDetailYtLink(){
    const a = $('linkYtBtn');
    if (!a || !S.detailYtBase) return;
    const href = ytLinkHref(S.detailYtBase, S.detailYtId);
    const safe = safeUrl(href) || '#';
    if (a.getAttribute('href') !== safe) a.setAttribute('href', safe);
  }

export function openSegPanel(it, opt){
    const panel = $('setlistPanel');
    if (!panel) return;
    const o = opt || {};
    const reuse = !!(segState.player && segState.ready && segState.itemId === it.id);
    segState.open = true;
    segState.itemId = it.id;
    segState.item = it;
    segState.vid = playableVideoId(it);
    segState.items = segItemsFor(it);
    if (!reuse) segState.idx = 0;

    if (o.target && segState.items.length) {
      const t = o.target;
      const k = segState.items.findIndex(s => Number(s.start) === Number(t.start)
        && (s.end == null ? null : Number(s.end)) === (t.end == null ? null : Number(t.end))
        && (!t.title || s.title === t.title));
      if (k >= 0) segState.idx = k;
    }
    if (!reuse) {
      segState.repeat = 'off';
      segState.shuffle = false;
      segState.queueAuto = false;
      segState.playing = false;
      segState.time = 0;
    }
    panel.hidden = false;
    const btn = $('setlistBtn');
    if (btn) { btn.classList.add('is-on'); btn.setAttribute('aria-expanded', 'true'); }
    const shuf = $('slShuffle'); if (shuf) shuf.classList.toggle('is-on', segState.shuffle);
    syncSegRepeatUI();
    renderSegList();
    updateSegUI();
    const cur = segState.items[segState.idx];
    if (reuse) {
      if (o.target) segSelect(segState.idx, o.play !== false);
      syncSegDockPos();
    } else {
      mountSegPlayer({time: cur ? cur.start : 0, play: !!o.play});
    }
    if (!S.setlistMap) {
      ensureSetlists().then(() => {
        if (!segState.open) return;
        segState.items = segItemsFor(segState.item || it);
        if (segState.idx >= segState.items.length) segState.idx = 0;
        renderSegList();
        updateSegUI();
        if (segState.playing) syncCurrentMediaSession();
      });
    }
  }

function restoreHeroThumb(){
    const host = $('heroThumb');
    if (!host) return;
    host.classList.remove('playing', 'seg', 'has-seg-dock');
    const it = segState.item || findItemById(S.detailOpenId);
    host.classList.toggle('is-private', isPrivateItem(it));
    host.innerHTML = it ? heroImgHtml(it) : '';
  }

export function closeSegPanel(){
    segState.open = false;
    const panel = $('setlistPanel');
    if (panel) panel.hidden = true;
    const btn = $('setlistBtn');
    if (btn) { btn.classList.remove('is-on'); btn.setAttribute('aria-expanded', 'false'); }

    if (segState.player && segState.playing) {
      syncSegDockPos();
      return;
    }
    segDetach();
    restoreHeroThumb();
    syncSegDockPos();
  }

export function segReset(){
    segDetach();
    segState.open = false;
    segState.itemId = '';
    segState.vid = '';
    segState.item = null;
    segState.items = [];
    segState.idx = 0;
    segState.repeat = 'off';
    segState.shuffle = false;
    segState.playing = false;
    segState.time = 0;
    const panel = $('setlistPanel');
    if (panel) panel.hidden = true;
    const host = $('heroThumb');
    if (host) { host.innerHTML = ''; host.classList.remove('playing', 'seg'); }
  }
