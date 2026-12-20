/**
 * Live/upcoming cache per channel, refreshed through the YouTube proxy.
 */

import { S } from '../core/store.js';
import { loadChannel } from './api.js';
import { shortName, unitOf } from './channel-model.js';
import { customChannels, refreshCustomChannel } from './channels.js';
import { fetchCustomChannel } from './custom-videos.js';
import { store } from '../core/storage.js';

const LIVE_KEY = 'ytlive_';

export function liveCache(cid){
    try {
      const o = JSON.parse(store.getItem(LIVE_KEY + cid) || 'null');
      return o && Array.isArray(o.items) ? o : null;
    } catch (e) { return null; }
  }

function saveLiveCache(cid, items){
    try {
      store.setItem(LIVE_KEY + cid, JSON.stringify({
        fetchedAt: new Date().toISOString(),
        count: items.length,
        items: items.slice(0, 300)
      }));
    } catch (e) { console.warn('live cache save fail', cid, e); }
  }

function toLiveItems(c, videos){
    return (videos || []).map(v => ({
      id: v.id,
      ch: c.id,
      date: v.date || v.publishedDate || '',
      time: v.time || '',
      title: v.title || '',
      duration: v.duration || '',
      liveRecent: true
    })).filter(it => it.id && it.date);
  }

/* 생방·최근 캐시는 얇은 항목(게스트·요약 없음)이다. 이미 있는 항목은 손대지 않는다 —
   여기서 덮으면 채널·게스트 문서가 채운 게스트·요약이 날아간다. */
export function registerLiveItems(items){
    let added = 0;
    (items || []).forEach(it => {
      if (!it || !it.id) return;
      if (S.items.has(it.id)) return;
      S.items.set(it.id, it);
      added++;
    });
    return added;
  }

async function refreshChannelRecent(c){
    const data = await fetchCustomChannel({ channelId: c.ytChannelId }, '', null, { days: 30, maxPages: 1 });
    const items = toLiveItems(c, data.videos);
    const prev = liveCache(c.id);
    const byId = new Map((prev ? prev.items : []).map(x => [x.id, x]));
    items.forEach(x => byId.set(x.id, x));
    const merged = Array.from(byId.values()).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))));
    saveLiveCache(c.id, merged);
    return registerLiveItems(items);
  }

export function refreshTargets(){
    const customs = new Map(customChannels().map(c => [c.id, c]));
    const out = [];
    const seen = new Set();
    const push = id => {
      if (!id || seen.has(id)) return;
      const mine = customs.get(id);
      if (mine) { seen.add(id); out.push({ id, custom: mine }); return; }
      const c = S.chMap[id] || S.channels.find(x => x.id === id);
      if (!c || !c.ytChannelId) return;
      seen.add(id);
      out.push({ id, ch: c });
    };
    (S.fav || []).forEach(id => {
      push(id);
      if (customs.has(id)) return;
      (unitOf(id) || []).forEach(uid => { if (uid !== id) push(uid); });
    });
    return out;
  }

export const targetName = t => shortName(t.custom || t.ch) || t.id;

export async function refreshTarget(t){
    if (t.custom) {
      const res = await refreshCustomChannel(t.custom, false);
      return (res && res.added) || 0;
    }

    if (!S.loadedCh.has(t.ch.id)) await loadChannel(t.ch.id).catch(() => {});
    return await refreshChannelRecent(t.ch);
  }
