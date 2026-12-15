/**
 * Formatting and date helpers: timestamps, durations, counts, and URL builders.
 * Pure functions with no dependency on application state.
 */

import { KIND_COLOR, KIND_LABEL } from '../constants.js';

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

export function customFallbackThumb(it){
    const lbl = KIND_LABEL[it.kind] || '일정';
    const col = KIND_COLOR[it.kind] || '#64C8F0';
    const raw = String((it && (it.title || it.koTitle)) || '').trim();
    const cut = raw.length > 15 ? raw.slice(0, 14) + '…' : raw;
    const main = xmlEsc(cut || lbl);
    const mainSize = main.length > 11 ? 19 : 24;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="#181c24"/><rect x="0" y="0" width="320" height="6" fill="${col}"/><text x="160" y="94" text-anchor="middle" fill="${col}" font-size="${mainSize}" font-weight="800" font-family="sans-serif">${main}</text><text x="160" y="124" text-anchor="middle" fill="#8b93a3" font-size="14" font-weight="600" font-family="sans-serif">${xmlEsc(lbl)}</text></svg>`;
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

export function playableVideoId(it){
    if (!it || it.isCustom || it.ph) return '';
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
