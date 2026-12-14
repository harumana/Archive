/**
 * X/Twitter link resolution: URL parsing and oEmbed metadata for scrap cards.
 */

import { S } from '../core/store.js';
import { proxyBase } from './custom-videos.js';

export function parseClipUrl(raw){
    const str = String(raw || '').trim();
    if (!str) return null;
    let u;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(str) ? str : 'https://' + str); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    let kind = 'web';
    let videoId = '';
    if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) {
      kind = 'youtube';
      if (host === 'youtu.be') videoId = (u.pathname.split('/')[1] || '');
      else if (u.pathname === '/watch') videoId = u.searchParams.get('v') || '';
      else {
        const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/);
        if (m) videoId = m[1];
      }
      videoId = videoId.replace(/[^A-Za-z0-9_-]/g, '');
    } else if (/(^|\.)(x|twitter)\.com$/.test(host)) {
      kind = 'x';
    }
    return { url: u.toString(), kind, videoId };
  }

const CLIP_META_CACHE = new Map();

export async function fetchClipMeta(url){
    const hit = CLIP_META_CACHE.get(url);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.info;
    let info = null;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 7000) : 0;
      const res = await fetch('https://noembed.com/embed?url=' + encodeURIComponent(url), ctrl ? {signal: ctrl.signal} : {});
      if (timer) clearTimeout(timer);
      if (res.ok) {
        const d = await res.json();
        if (d && !d.error && (d.title || d.author_name)) {
          let title = String(d.title || '').trim();

          if (/^https?:\/\//i.test(title)) title = '';
          info = {
            title,
            author: String(d.author_name || ''),
            thumb: String(d.thumbnail_url || '')
          };
        }
      }
    } catch (e) { info = null; }
    CLIP_META_CACHE.set(url, {at: Date.now(), info});
    return info;
  }

export function clipSrcLabel(c){
    if (!c) return '링크';
    if (c.kind === 'youtube') return 'YouTube';
    if (c.kind === 'x') return 'X';
    return '링크';
  }

export function tweetIdOf(raw){
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^\d{6,25}$/.test(s)) return s;
    const m = s.match(/\/status(?:es)?\/(\d{6,25})/);
    return m ? m[1] : '';
  }

const TWEET_CACHE = new Map();

export async function fetchTweetInfo(raw){
    const id = tweetIdOf(raw);
    if (!id) return null;
    const hit = TWEET_CACHE.get(id);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.info;
    let info = null;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : 0;
      const res = await fetch(proxyBase() + '/x/tweet?id=' + encodeURIComponent(id), ctrl ? {signal: ctrl.signal} : {});
      if (timer) clearTimeout(timer);
      const d = await res.json();
      if (res.ok && d && d.ok && d.id) info = d;
    } catch (e) { info = null; }
    TWEET_CACHE.set(id, {at: Date.now(), info});
    return info;
  }

export function normName(s){
    return String(s || '').toLowerCase()
      .replace(/[【】\[\](){}<>「」『』]/g, '')
      .replace(/[\s\u3000]+/g, '');
  }

export function channelByTweetAuthor(author){
    const a = normName(author);
    if (!a) return '';
    let best = null;
    (S.channels || []).forEach(c => {
      ['ja', 'name', 'en'].forEach(k => {
        const n = normName(c[k]);
        if (n && n.length >= 2 && a.includes(n) && (!best || n.length > best.len)) best = {id: c.id, len: n.length};
      });
    });
    return best ? best.id : '';
  }

export function tweetFirstLine(t, n){
    const s = String(t || '').trim();
    const line = s.split(/\n/).map(x => x.trim()).filter(Boolean)[0] || s;
    return line.length > (n || 80) ? line.slice(0, n || 80) + '…' : line;
  }

export function isTweetImg(src){ return /^https?:\/\/(pbs\.twimg\.com|video\.twimg\.com)\//.test(String(src || '')); }
