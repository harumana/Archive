/** services/liver-colors */

import { SHORT_NAMES } from '../core/constants.js';
import { S } from '../core/store.js';
import { adjustColor, normHex, paletteColor } from '../core/utils/color.js';
import { proxyBase } from './custom-videos.js';
import { dictLabel, dictLiverFor, dictUnitFor } from './liver-dict.js';
import { normName } from './x-post.js';

export function officialColorFor(...names){
    const list = names.filter(Boolean).map(normName).filter(Boolean);
    if (!list.length) return '';
    for (const n of names) {
      if (!n) continue;
      const l = dictLiverFor(n);
      if (l && normHex(l.color)) return normHex(l.color);
      const u = dictUnitFor(n);
      if (u && normHex(u.color)) return normHex(u.color);
    }
    for (const k of list) {
      const mine = (S.channels || []).find(c => {
        if (!c || !c.color) return false;
        return [c.ja, c.name, c.alias, SHORT_NAMES[c.id]].filter(Boolean).map(normName).includes(k);
      });
      if (mine) return mine.color;
    }
    return '';
  }

export function getLiverLabel(key, name){
    const l = dictLiverFor(key, name);
    if (l) return l.ko || l.en || l.ja || l.key;
    const u = dictUnitFor(key, name);
    if (u) return dictLabel(u, true);
    return String(name || key || '').replace(/^(off|c|unit|yt_):/, '');
  }

export function getLiverColor(key, name){
    const l = dictLiverFor(key, name);
    if (l && normHex(l.color)) return normHex(l.color);
    const u = dictUnitFor(key, name);
    if (u && normHex(u.color)) return normHex(u.color);
    return '';
  }

export function getLiverAvatar(key, name){
    const l = dictLiverFor(key, name);
    if (l && l.avatar) return l.avatar;
    const u = dictUnitFor(key, name);
    if (u && u.avatar) return u.avatar;
    return '';
  }

export function officialAvatarOf(...names){
    const l = dictLiverFor(...names);
    if (l) return {ja: l.ja, color: normHex(l.color) || '', avatar: l.avatar || '', channel: l.yt ? 'https://www.youtube.com/channel/' + l.yt : '', ko: l.aliases || []};
    const u = dictUnitFor(...names);
    if (u) return {ja: u.ja, color: normHex(u.color) || '', avatar: u.avatar || '', channel: u.yt ? 'https://www.youtube.com/channel/' + u.yt : '', ko: u.aliases || []};
    return null;
  }

export async function pickChannelColor(thumbUrl, seed){
    const fallback = paletteColor(seed);
    if (!thumbUrl) return fallback;
    try {
      const small = `${proxyBase()}/?img=${encodeURIComponent(String(thumbUrl).replace(/=s\d+.*$/, '=s88'))}`;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('timeout')), 8000);
        img.onload = () => { clearTimeout(t); res(); };
        img.onerror = () => { clearTimeout(t); rej(new Error('load fail')); };
        img.src = small;
      });
      const c = document.createElement('canvas');
      c.width = 36; c.height = 36;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, 36, 36);
      const d = ctx.getImageData(0, 0, 36, 36).data;
      const buckets = new Map();
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx > 235 && mn > 195) continue;
        if (mx < 45) continue;
        const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
        const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
        e.n++; e.r += r; e.g += g; e.b += b;
        buckets.set(key, e);
      }
      let best = null;
      buckets.forEach(e => { if (!best || e.n > best.n) best = e; });
      if (!best) return fallback;
      return adjustColor(best.r / best.n, best.g / best.n, best.b / best.n);
    } catch (e) {
      return fallback;
    }
  }
