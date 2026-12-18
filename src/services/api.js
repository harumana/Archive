/**
 * Catalog loading: channel and guest JSON documents plus the in-memory item index.
 */

import { CATALOG_LIVER_IDS } from '../core/constants.js';
import { builtinEnabled } from '../core/presets.js';
import { S } from '../core/store.js';
import { customCache } from './custom-videos.js';
import { liveCache, registerLiveItems } from './live-cache.js';

export async function fetchJSON(url){
    const res = await fetch(url, {cache: 'no-cache'});
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  }

/* 한 영상은 여러 문서에 나뉘어 들어온다 — 커스텀 채널 캐시(customCache, 게스트 없음),
   게스트 인덱스(data/guests/*.json, 게스트 있음), 채널 JSON. 어느 쪽이 먼저 닿든 잃는
   정보가 없도록 나중 문서의 새 값은 받되 빈칸은 메우고 목록은 합집합으로 남긴다. */
function mergeItem(prev, it){
    const next = Object.assign({}, prev);
    Object.keys(it).forEach(k => {
      const v = it[k];
      if (v === undefined || v === null || v === '') return;
      if (Array.isArray(v)) {
        const cur = Array.isArray(next[k]) ? next[k] : [];
        next[k] = cur.concat(v.filter(x => cur.indexOf(x) < 0));
        return;
      }
      /* 커스텀 채널 캐시가 붙인 소속은 그 채널 것이 유지된다 — 게스트 인덱스의
         원 채널명(tsubasa 등)이 덮으면 커스텀 채널 화면에서 사라진다. */
      if (k === 'ch' && next.isCustomCh) return;
      next[k] = v;
    });
    return next;
  }

export function registerItems(items){
    (items || []).forEach(it => {
      if (!it || !it.id) return;
      const prev = S.items.get(it.id);
      S.items.set(it.id, prev ? mergeItem(prev, it) : it);
    });
  }

export function loadChannel(cid){
    if (!S.chMap[cid] || S.loadedCh.has(cid)) return Promise.resolve();
    if (S.inflight['c:' + cid]) return S.inflight['c:' + cid];
    const chMeta = S.chMap[cid];
    if (chMeta && chMeta.custom) {
      const cache = customCache(chMeta.channelId);
      if (cache) registerItems(cache.items);
      S.loadedCh.add(cid);
      return Promise.resolve();
    }
    const live = liveCache(cid);
    if (live) registerLiveItems(live.items);
    const p = fetchJSON(`data/channels/${encodeURIComponent(cid)}.json`)
      .then(doc => { registerItems(doc.items); S.loadedCh.add(cid); })
      .catch(err => { console.warn('channel load fail', cid, err); })
      .finally(() => { delete S.inflight['c:' + cid]; });
    S.inflight['c:' + cid] = p;
    return p;
  }

export function loadGuest(pid){
    if (!CATALOG_LIVER_IDS.has(pid) || S.loadedGuest.has(pid)) return Promise.resolve();
    if (!builtinEnabled()) { S.loadedGuest.add(pid); return Promise.resolve(); }
    if (S.inflight['g:' + pid]) return S.inflight['g:' + pid];
    const p = fetchJSON(`data/guests/${encodeURIComponent(pid)}.json`)
      .then(doc => { registerItems(doc.items); S.loadedGuest.add(pid); })
      .catch(() => { S.loadedGuest.add(pid); })
      .finally(() => { delete S.inflight['g:' + pid]; });
    S.inflight['g:' + pid] = p;
    return p;
  }
