/**
 * Formatting and date helpers: timestamps, durations, counts, and URL builders.
 * Pure functions with no dependency on application state.
 */

import { KIND_LABEL } from '../constants.js';
import { normHex, quoteEdgeColors } from './color.js';

export const pad2 = n => String(n).padStart(2, '0');

function todayStr(){
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

export const TODAY = todayStr();

export function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

export function fmtTime(t){
    if (!t) return '';
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return t;
    let h = Number(m[1]) % 24, minNum = Number(m[2]);
    if (minNum >= 58 && h < 23) { h += 1; minNum = 0; }
    else if (minNum <= 2) { minNum = 0; }
    const min = String(minNum).padStart(2, '0');
    const ap = h >= 12 ? 'PM' : 'AM';
    let h12 = h % 12;
    if (h12 === 0 && ap === 'PM') h12 = 12;
    if (h12 === 0 && ap === 'AM') h12 = 12;
    return `${ap} ${h12}:${min}`;
  }

export function chipDate(d){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    if (!m) return d || '';
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const dow = ['일','월','화','수','목','금','토'][dt.getDay()] || '';
    return `${Number(m[2])}/${Number(m[3])} (${dow})`;
  }

export function fmtDur(d){
    if (!d) return '';
    const p = d.trim().split(':').map(Number);
    if (p.some(isNaN)) return d;
    if (p.length === 3) return p[0] > 0 ? `${p[0]}h ${p[1]}m` : `${p[1]}m`;
    if (p.length === 2) return p[0] === 0 ? `${p[1]}s` : `${p[0]}m`;
    return d;
  }

export function fmtUpdated(iso){
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(iso);
    if (!m) return iso;
    return `${Number(m[2])}/${m[3]} ${m[4]}:${m[5]} 갱신`;
  }

function xmlEsc(s){
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

/**
 * Placeholder card for an entry with no picture (a schedule the collector found,
 * or a schedule the user typed in): a white diary card with the liver's own
 * colour down the left edge, a small label, and the time.
 * `color` is the liver colour; `dark` picks the night palette.
 */
export function customFallbackThumb(it, color, dark, live){
    const o = it || {};
    const raw = String(o.time || '').trim();
    const when = /^\d{1,2}:\d{2}$/.test(raw) ? fmtTime(raw) : '시간 미정';
    /* `live` 는 호출부가 넘기는 실시간 LIVE 상태(isItemLive). 정적 `o.isLive` 는 호환 유지. */
    const lbl = (o.isLive || live) ? 'LIVE' : (o.kind === 'memo' ? (KIND_LABEL.memo || '스크랩') : ((o.date && o.date < TODAY) ? (KIND_LABEL[o.kind] || '일정') : '예정'));
    const col = normHex(color) || '#9aa3b2';
    const edges = quoteEdgeColors(col) || {light: col, dark: col};
    const tint = dark ? edges.dark : edges.light;
    const bg = dark ? '#14171d' : '#ffffff';
    const line = dark ? '#252b35' : '#e5e7eb';
    const whenSize = when.length > 7 ? 34 : 40;
    const face = "-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',Helvetica,Arial,sans-serif";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">` +
      `<rect width="320" height="180" fill="${bg}"/>` +
      `<rect x="0" y="0" width="9" height="180" fill="${col}"/>` +
      `<rect x="26" y="24" width="58" height="30" rx="15" fill="${col}" fill-opacity="${dark ? '.22' : '.15'}"/>` +
      `<text x="55" y="44" text-anchor="middle" fill="${tint}" font-size="16" font-weight="800" font-family="${face}">${xmlEsc(lbl)}</text>` +
      `<text x="26" y="132" fill="${tint}" font-size="${whenSize}" font-weight="800" font-family="${face}">${xmlEsc(when)}</text>` +
      `<rect x="1.5" y="1.5" width="317" height="177" fill="none" stroke="${line}" stroke-width="1.5"/>` +
      `</svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

export function ytUrlOf(it){
    if (it.isCustom) return it.url || '';
    if (it.manual && it.manualUrl) return it.manualUrl;
    if (it.url) return it.url;
    return `https://www.youtube.com/watch?v=${encodeURIComponent(it.id)}`;
  }

export function parseTsSeconds(tok){
    const parts = tok.trim().split(':').map(Number);
    if (parts.some(isNaN)) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }

export function isYtUrl(u){ return /^https?:\/\/(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\//i.test(String(u || '')); }

/** 손으로 넣은, 유튜브가 아닌 외부 링크 항목(트위캐스 등). */
export function isExternalManual(it){
    return !!(it && it.manual && it.manualUrl && !isYtUrl(it.manualUrl));
  }

/** 외부 링크용 결정적 ID — 허용 문자만 쓰고 11자(유튜브 영상 ID 길이)가 되지 않게 20자로 만든다. */
export function externalVideoId(url){
    const s = String(url || '').trim();
    let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    }
    const hex = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    return 'ext_' + hex;
  }

export function playableVideoId(it){
    if (!it || it.isCustom || it.ph) return '';
    if (isExternalManual(it)) return '';
    const id = String(it.id || '');
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  }

export function fmtClock(sec){
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ':' + pad2(m) : String(m)) + ':' + pad2(ss);
  }

export function parseSegTime(txt){
    const s = String(txt || '').trim();
    if (!s) return null;
    if (s.indexOf(':') < 0) { const n = Number(s); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; }
    return parseTsSeconds(s);
  }
