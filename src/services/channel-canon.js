/**
 * Channel id canonicalization.
 *
 * A channel added as a custom YouTube channel (`yt_<channelId>`) is stored under
 * that id, while the catalog (`data/channels.json`) knows the same YouTube
 * channel by an official slug (`reo`, `ryuichiro`, `tsubasa`, `lucakaneshiro`,
 * `isumi` …). Having both ids for one liver splits favourites, ledger rows,
 * custom events, memories and schedules.
 *
 * This module rewrites every stored reference to the official slug — keeping
 * order, dropping duplicates and never losing entries — and turns the mirror
 * record into the catalog channel. A genuinely external custom channel (no
 * catalog entry for its YouTube channel id) keeps its `yt_…` id.
 */

import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import {
  applyChannelOverrides, canonicalChannelId, canonicalChannelList, canonicalizeItemRefs,
  canonicalizeScheduleList, catalogChannelById, ensureCatalogChannel,
  loadChannelOverrides, officialCatalogIdForYt, sameIdList
} from './channels.js';
import { loadClips } from './clips.js';
import { loadCustomVideos } from './custom-videos.js';
import { LEDGER_KEY, LEDGER_META_KEY } from './ledger-store.js';
import { loadSummaries } from './summaries.js';

function parseJSON(raw, fallback){
  if (raw == null || raw === '') return fallback;
  try { return JSON.parse(raw); } catch (e) { return fallback; }
}

function setRaw(key, value){
  try { store.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
}

/* 오버라이드(bg_ch_override·bg_ch_ovr)는 채널 id 를 키로 쓴다 — 옛 커스텀 미러 키를
   공식 슬러그로 옮기고, 공식 키에 이미 값이 있으면 그 값을 우선한 채 빈 항목만 채운다. */
function mapOverrideKeys(src){
  if (!src || typeof src !== 'object' || Array.isArray(src)) return { obj: src, changed: false };
  let changed = false;
  const out = {};
  const moved = [];
  Object.keys(src).forEach(k => {
    const ck = canonicalChannelId(k);
    if (ck === k) out[k] = src[k];
    else { changed = true; moved.push([ck, src[k]]); }
  });
  moved.forEach(([ck, v]) => {
    if (!(ck in out)) { out[ck] = v; return; }
    if (v && typeof v === 'object' && out[ck] && typeof out[ck] === 'object') {
      out[ck] = Object.assign({}, v, out[ck]);
    }
  });
  return { obj: out, changed };
}

function canonicalizeLedgerEntry(e){
  if (!e || typeof e !== 'object') return false;
  let changed = false;
  if (Array.isArray(e.livers)) {
    const next = canonicalChannelList(e.livers);
    if (!sameIdList(e.livers, next)) { e.livers = next; changed = true; }
  }
  if (e.splits && typeof e.splits === 'object' && !Array.isArray(e.splits)) {
    const sp = {};
    let spChanged = false;
    Object.keys(e.splits).forEach(k => {
      const ck = canonicalChannelId(k);
      if (ck !== k) spChanged = true;
      const v = Number(e.splits[k]) || 0;
      sp[ck] = (sp[ck] || 0) + v;
    });
    if (spChanged) { e.splits = sp; changed = true; }
  }
  return changed;
}

function canonicalizeLedgerMeta(meta){
  if (!meta || typeof meta !== 'object') return false;
  let changed = false;
  if (meta.livers && typeof meta.livers === 'object' && !Array.isArray(meta.livers)) {
    const out = {};
    const moved = [];
    Object.keys(meta.livers).forEach(k => {
      const ck = canonicalChannelId(k);
      if (ck === k) out[k] = meta.livers[k];
      else moved.push([ck, meta.livers[k]]);
    });
    if (moved.length) {
      moved.forEach(([ck, v]) => {
        const cur = out[ck];
        if (!cur) { out[ck] = v; return; }
        if (String((v && v.updatedAt) || '') > String((cur && cur.updatedAt) || '')) out[ck] = v;
      });
      meta.livers = out;
      changed = true;
    }
  }
  if (Array.isArray(meta.deletedLedgerLivers)) {
    const next = canonicalChannelList(meta.deletedLedgerLivers);
    if (!sameIdList(meta.deletedLedgerLivers, next)) { meta.deletedLedgerLivers = next; changed = true; }
  }
  return changed;
}

/* 이 기기 저장소·메모리의 채널 참조를 전부 정식 슬러그로 통일한다. 바뀐 게 있으면 true.
   여러 번 불러도 안전(멱등). */
export function canonicalizeChannelIds(){
  let changed = false;
  const migratedTargets = new Set();

  /* 1. 커스텀 채널 목록 — 카탈로그 채널과 같은 유튜브 채널이면 미러 기록을 걷어낸다 */
  const customRaw = parseJSON(store.getItem('bg_custom_ch'), null);
  if (Array.isArray(customRaw)) {
    let customChanged = false;
    const keep = [];
    customRaw.forEach(c => {
      if (!c || !c.id) { keep.push(c); return; }
      const yt = c.channelId || c.ytChannelId || '';
      const id = String(c.id);
      const cat = (yt && officialCatalogIdForYt(yt))
        || (id.startsWith('yt_') ? officialCatalogIdForYt(id.slice(3)) : '');
      if (cat) {
        migratedTargets.add(cat);
        customChanged = true;
        return;
      }
      keep.push(c);
    });
    if (customChanged) {
      if (setRaw('bg_custom_ch', keep)) changed = true;
    }
  }

  /* 2. 즐겨찾기(순서 보존 · 중복 제거) */
  const favRaw = parseJSON(store.getItem('bg_fav_ch'), null);
  if (Array.isArray(favRaw)) {
    const next = canonicalChannelList(favRaw);
    if (!sameIdList(favRaw, next)) { if (setRaw('bg_fav_ch', next)) changed = true; }
    if (Array.isArray(S.fav)) {
      const mem = canonicalChannelList(S.fav);
      if (!sameIdList(S.fav, mem)) S.fav = mem;
    }
  }

  /* 지금 보던 채널(sessionStorage bg_ch) */
  try {
    if (typeof sessionStorage !== 'undefined') {
      const cur = sessionStorage.getItem('bg_ch');
      if (cur) {
        const c = canonicalChannelId(cur);
        if (c !== cur) { sessionStorage.setItem('bg_ch', c); if (S.curCh === cur) S.curCh = c; }
      }
    }
  } catch (e) {}

  /* 3. 채널 별칭·색 오버라이드 */
  let overridesChanged = false;
  ['bg_ch_override', 'bg_ch_ovr'].forEach(key => {
    const raw = parseJSON(store.getItem(key), null);
    if (!raw || typeof raw !== 'object') return;
    const mapped = mapOverrideKeys(raw);
    if (mapped.changed && setRaw(key, mapped.obj)) { changed = true; overridesChanged = true; }
  });

  /* 4. 생방 시트에서 숨긴 라이버 목록 */
  const blocked = parseJSON(store.getItem('bg_blocked_livers'), null);
  if (Array.isArray(blocked)) {
    const next = canonicalChannelList(blocked);
    if (!sameIdList(blocked, next)) {
      if (setRaw('bg_blocked_livers', next)) changed = true;
      if (Array.isArray(S.blockedLive)) S.blockedLive = canonicalChannelList(S.blockedLive);
    }
  }

  /* 5. 시리즈 고정 키 (`<채널 id>::<시리즈>`) */
  const favSeries = parseJSON(store.getItem('bg_fav_series'), null);
  if (Array.isArray(favSeries)) {
    const out = [];
    let fsChanged = false;
    favSeries.forEach(k => {
      if (typeof k !== 'string') return;
      const i = k.indexOf('::');
      const next = i >= 0 ? canonicalChannelId(k.slice(0, i)) + k.slice(i) : k;
      if (next !== k) fsChanged = true;
      if (!out.includes(next)) out.push(next); else fsChanged = true;
    });
    if (fsChanged && setRaw('bg_fav_series', out)) changed = true;
  }

  /* 6. 직접 넣은 영상 링크(bg_custom_vid) */
  const cvRaw = parseJSON(store.getItem('bg_custom_vid'), null);
  if (cvRaw != null) {
    const arr = Array.isArray(cvRaw) ? cvRaw : (cvRaw && Array.isArray(cvRaw.items) ? cvRaw.items : []);
    let cvChanged = false;
    arr.forEach(v => {
      if (!v || typeof v !== 'object') return;
      const t = Array.isArray(v.targetChannels) && v.targetChannels.length
        ? v.targetChannels
        : (v.channelId ? [String(v.channelId)] : []);
      const next = canonicalChannelList(t);
      if (next.length && (!Array.isArray(v.targetChannels) || !sameIdList(v.targetChannels, next))) {
        v.targetChannels = next;
        cvChanged = true;
      }
      const cid = next[0] || (v.channelId ? canonicalChannelId(v.channelId) : '');
      if (cid && v.channelId !== cid) { v.channelId = cid; cvChanged = true; }
    });
    if (cvChanged && setRaw('bg_custom_vid', cvRaw)) {
      changed = true;
      try { loadCustomVideos(); } catch (e) {}
    }
  }

  /* 7. 보관함 링크의 oshi 채널 id */
  const clipsRaw = parseJSON(store.getItem('bg_clips'), null);
  if (clipsRaw != null) {
    const items = Array.isArray(clipsRaw) ? clipsRaw : (Array.isArray(clipsRaw.items) ? clipsRaw.items : []);
    let clipsChanged = false;
    items.forEach(c => {
      if (!c || !Array.isArray(c.oshi)) return;
      const next = canonicalChannelList(c.oshi);
      if (!sameIdList(c.oshi, next)) { c.oshi = next; clipsChanged = true; }
    });
    if (clipsChanged && setRaw('bg_clips', clipsRaw)) {
      changed = true;
      try { loadClips(); } catch (e) {}
    }
  }

  /* 8. 직접 추가한 일정·스크랩(custom_ev_*) · 요약(summary_*) 레코드의 ch */
  let summaryChanged = false;
  for (const k of store.keys()) {
    if (!k) continue;
    if (k.indexOf('custom_ev_') === 0) {
      const o = parseJSON(store.getItem(k), null);
      if (o && typeof o === 'object' && canonicalizeItemRefs(o)) {
        if (setRaw(k, o)) changed = true;
      }
    } else if (k.indexOf('summary_') === 0) {
      const o = parseJSON(store.getItem(k), null);
      if (o && typeof o === 'object' && !Array.isArray(o) && typeof o.ch === 'string') {
        const c = canonicalChannelId(o.ch);
        if (c !== o.ch) {
          o.ch = c;
          if (setRaw(k, o)) { changed = true; summaryChanged = true; }
        }
      }
    }
  }
  if (summaryChanged) { try { loadSummaries(); } catch (e) {} }

  /* 9. 가계부(내역 livers·splits, 메타 livers) */
  let ledgerChanged = false;
  if (Array.isArray(S.ledgerEntries)) {
    S.ledgerEntries.forEach(e => { if (canonicalizeLedgerEntry(e)) ledgerChanged = true; });
  }
  if (canonicalizeLedgerMeta(S.ledgerMeta)) ledgerChanged = true;
  if (ledgerChanged) {
    try {
      store.setItem(LEDGER_KEY, JSON.stringify(S.ledgerEntries));
      store.setItem(LEDGER_META_KEY, JSON.stringify(S.ledgerMeta));
      changed = true;
    } catch (e) {}
  }

  /* 10. 옮겨진 카탈로그 채널을 이 기기 채널 목록에 올린다 */
  migratedTargets.forEach(id => {
    if (catalogChannelById(id)) ensureCatalogChannel(id);
  });
  if (overridesChanged || migratedTargets.size) {
    if (overridesChanged) loadChannelOverrides();
    applyChannelOverrides();
  }

  /* 공용 일정은 메모리 목록만 정식 id 로 맞춘다(data/schedules.json 파일은 그대로) */
  if (Array.isArray(S.schedules) && S.schedules.length) {
    const next = canonicalizeScheduleList(S.schedules);
    if (next !== S.schedules) S.schedules = next;
  }

  return changed;
}
