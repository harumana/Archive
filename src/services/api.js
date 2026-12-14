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

export function registerItems(items){
    (items || []).forEach(it => {
      if (!it || !it.id) return;
      const prev = S.items.get(it.id);
      if (!prev) { S.items.set(it.id, it); return; }

      if (!prev.summary && it.summary) S.items.set(it.id, it);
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
