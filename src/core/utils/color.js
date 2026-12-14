/**
 * Colour utilities: hex/HSL conversion, palette derivation, and luminance picking
 * for readable text on generated quote cards.
 */

import { SHORT_NAMES } from '../constants.js';
import { S } from '../store.js';
import { KANA_RE } from './text.js';
import { registerItems } from '../../services/api.js';
import { dropChannelItems, storeCustomChannel } from '../../services/channels.js';
import { customCache, fetchAllCustom, fetchCustomChannel, proxyBase, toCustomItems } from '../../services/custom-videos.js';
import { dictLiverFor, dictUnitFor } from '../../services/liver-dict.js';
import { normName } from '../../services/x-post.js';

const CC_PALETTE = ['#64C8F0', '#9B8CFF', '#F6A96B', '#7FD1AE', '#E48FB7', '#F2D16B', '#8FB3FF', '#C79B6B', '#86D3C4', '#D79BE8'];

export function paletteColor(seed){
    let h = 0;
    const s = String(seed || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return CC_PALETTE[h % CC_PALETTE.length];
  }

const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');

export function normHex(v){
    const s = String(v == null ? '' : v).trim();
    if (s.startsWith('#')) {
      const b = s.slice(1);
      if (/^[0-9a-f]{3}$/i.test(b)) return '#' + b.split('').map(ch => ch + ch).join('').toUpperCase();
      return /^[0-9a-f]{6}$/i.test(b) ? '#' + b.toUpperCase() : '';
    }
    return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toUpperCase() : '';
  }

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

export function officialAvatarOf(...names){
    const l = dictLiverFor(...names);
    if (l) return {ja: l.ja, color: normHex(l.color) || '', avatar: l.avatar || '', channel: l.yt ? 'https://www.youtube.com/channel/' + l.yt : '', ko: l.aliases || []};
    const u = dictUnitFor(...names);
    if (u) return {ja: u.ja, color: normHex(u.color) || '', avatar: u.avatar || '', channel: u.yt ? 'https://www.youtube.com/channel/' + u.yt : '', ko: u.aliases || []};
    return null;
  }

function rgbToHslChannels(r, g, b){
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0; const l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

function adjustColor(r, g, b){
    let [h, s, l] = rgbToHslChannels(r, g, b);
    s = Math.max(0.45, Math.min(0.85, s + 0.15));
    l = Math.max(0.42, Math.min(0.68, l));

    const hue = h * 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let rr = 0, gg = 0, bb = 0;
    if (hue < 60) { rr = c; gg = x; }
    else if (hue < 120) { rr = x; gg = c; }
    else if (hue < 180) { gg = c; bb = x; }
    else if (hue < 240) { gg = x; bb = c; }
    else if (hue < 300) { rr = x; bb = c; }
    else { rr = c; bb = x; }
    return '#' + hex2((rr + m) * 255) + hex2((gg + m) * 255) + hex2((bb + m) * 255);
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

export async function refreshCustomChannel(c, full, onProgress){
    if (full) {
      const got = await fetchAllCustom(c, onProgress);
      const { items } = storeCustomChannel(c, got);
      dropChannelItems(c.id);
      registerItems(items);
      return { added: items.length, total: items.length };
    }

    const data = await fetchCustomChannel(c, '', null, { days: 3650, maxPages: 1 });
    const fresh = toCustomItems(c, data.videos);
    const prev = customCache(c.channelId);
    const prevItems = prev ? prev.items : [];
    const byId = new Map(prevItems.map(x => [x.id, x]));
    let added = 0;
    fresh.forEach(it => {
      const old = byId.get(it.id);
      if (!old) { byId.set(it.id, it); added++; return; }
      if (!old.time && it.time) old.time = it.time;
      if (!old.duration && it.duration) old.duration = it.duration;
    });
    const merged = Array.from(byId.values()).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))));
    try {
      localStorage.setItem('ytch_' + c.channelId, JSON.stringify({
        fetchedAt: new Date().toISOString(), name: c.name, count: merged.length, items: merged
      }));
    } catch (e) { console.warn('incremental save fail', e); }
    registerItems(merged);
    return { added, total: merged.length };
  }

function hexToRgb(hex){
    const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return null;
    let v = m[1];
    if (v.length === 3) v = v[0] + v[0] + v[1] + v[1] + v[2] + v[2];
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

function relLum(rgb){
    const c = rgb.map(x => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

function rgbToHsl(rgb){
    const r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h * 60, s, l];
  }

function hslToRgb(h, s, l){
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = l - c / 2;
    let p;
    if (h < 60) p = [c, x, 0];
    else if (h < 120) p = [x, c, 0];
    else if (h < 180) p = [0, c, x];
    else if (h < 240) p = [0, x, c];
    else if (h < 300) p = [x, 0, c];
    else p = [c, 0, x];
    return p.map(v => Math.round(Math.max(0, Math.min(1, v + m)) * 255));
  }

function hexOfRgb(rgb){
    return '#' + rgb.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  }

function fitEdgeLightness(rgb, target, dir){
    const hsl = rgbToHsl(rgb);
    let out = rgb;
    for (let i = 1; i <= 60; i++) {
      const l = Math.max(0.05, Math.min(0.95, hsl[2] + dir * i * 0.01));
      const c = hslToRgb(hsl[0], hsl[1], l);
      out = c;
      const lum = relLum(c);
      if (dir < 0 ? lum <= target : lum >= target) break;
      if (l <= 0.05 || l >= 0.95) break;
    }
    return out;
  }

export function quoteEdgeColors(color){
    const rgb = hexToRgb(color);
    if (!rgb) return null;
    const hex = hexOfRgb(rgb);
    const L = relLum(rgb);
    const light = L > 0.36 ? hexOfRgb(fitEdgeLightness(rgb, 0.29, -1)) : hex;
    const dark = L < 0.06 ? hexOfRgb(fitEdgeLightness(rgb, 0.13, 1)) : hex;
    return { light, dark };
  }

export function splitQuotePair(s){
    const m = s.match(/^(.+?)\s+[—–]\s+(.+)$/) || s.match(/^(.+?)\s+\/\s+(.+)$/);
    if (!m) return null;
    const a = m[1].trim(), b = m[2].trim();
    if (!a || !b) return null;
    if (KANA_RE.test(a) && !KANA_RE.test(b)) return [a, b];
    if (!KANA_RE.test(a) && KANA_RE.test(b)) return [b, a];
    return null;
  }
