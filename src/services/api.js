/**
 * Catalog loading: channel and guest JSON documents plus the in-memory item index.
 */

import { CATALOG_LIVER_IDS, PRESET_CATALOG_IDS } from '../core/constants.js';
import { requestRender } from '../core/bus.js';
import { builtinEnabled } from '../core/presets.js';
import { S } from '../core/store.js';
import { catalogIdForYt } from './channels.js';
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
    let liveFlag = false;
    (items || []).forEach(it => {
      if (!it || !it.id) return;
      /* `isLive: true` 외부 생방(트위캐스 등)이 들어오거나 false 로 내려가면
         부팅 뒤 상단 LIVE 바·레일 점을 다시 그린다. */
      if ('isLive' in it) liveFlag = true;
      const prev = S.items.get(it.id);
      S.items.set(it.id, prev ? mergeItem(prev, it) : it);
    });
    if (liveFlag && S.subsBooted) requestRender();
  }

/* 카탈로그 채널 문서(data/channels/<id>.json) 읽기 — 같은 채널을 이미 읽었거나
   읽는 중이면 그대로 돌려준다. 실패해도 다음 기회에 다시 시도할 수 있게 loadedCh 에는
   성공했을 때만 넣는다. */
function fetchChannelDoc(cat){
    if (S.loadedCh.has(cat)) return Promise.resolve();
    if (S.inflight['c:' + cat]) return S.inflight['c:' + cat];
    const p = fetchJSON(`data/channels/${encodeURIComponent(cat)}.json`)
      .then(doc => { registerItems(doc.items); S.loadedCh.add(cat); })
      .catch(err => { console.warn('channel load fail', cat, err); })
      .finally(() => { delete S.inflight['c:' + cat]; });
    S.inflight['c:' + cat] = p;
    return p;
  }

export function loadChannel(cid){
    if (!S.chMap[cid] || S.loadedCh.has(cid)) return Promise.resolve();
    if (S.inflight['c:' + cid]) return S.inflight['c:' + cid];
    const chMeta = S.chMap[cid];
    if (chMeta && chMeta.custom) {
      const p = (async () => {
        const cache = customCache(chMeta.channelId);
        if (cache) registerItems(cache.items);
        /* 커스텀 채널(yt_…)이 프리셋 라이버를 다시 추가한 채널이면 그 기본 채널 문서도
           읽는다 — 트위캐스처럼 data/channels/<cat>.json 에만 있는 항목이 이 채널 화면과
           ‘전체’에 뜨도록. 실패해도 커스텀 캐시 항목은 그대로 보인다. */
        const cat = catalogIdForYt(chMeta.channelId || chMeta.ytChannelId || '');
        if (builtinEnabled() && cat && cat !== cid && PRESET_CATALOG_IDS.has(cat)) await fetchChannelDoc(cat);
      })().catch(err => { console.warn('custom channel load fail', cid, err); })
        .finally(() => { S.loadedCh.add(cid); delete S.inflight['c:' + cid]; });
      S.inflight['c:' + cid] = p;
      return p;
    }
    const live = liveCache(cid);
    if (live) registerLiveItems(live.items);
    return fetchChannelDoc(cid);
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
