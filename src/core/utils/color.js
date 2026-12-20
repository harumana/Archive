/**
 * Colour utilities: hex/HSL conversion, palette derivation, and luminance picking
 * for readable text on generated quote cards.
 */

import { KANA_RE } from './text.js';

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

export function adjustColor(r, g, b){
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
    for (let i = 1; i <= 100; i++) {
      const l = Math.max(0, Math.min(1, hsl[2] + dir * i * 0.01));
      const c = hslToRgb(hsl[0], hsl[1], l);
      out = c;
      const lum = relLum(c);
      if (dir < 0 ? lum <= target : lum >= target) break;
      if (l <= 0 || l >= 1) break;
    }
    return out;
  }

export function quoteEdgeColors(color){
    const rgb = hexToRgb(color);
    if (!rgb) return null;
    const hex = hexOfRgb(rgb);
    const L = relLum(rgb);
    /* Aim for ~3:1 against the sheet background (#f6f7f9 light, #161920 dark):
       darken colours that are too pale for white, lift ones too dim for the
       night sheet — keeping hue and saturation from the channel colour. */
    const light = L > 0.28 ? hexOfRgb(fitEdgeLightness(rgb, 0.27, -1)) : hex;
    const dark = L < 0.14 ? hexOfRgb(fitEdgeLightness(rgb, 0.15, 1)) : hex;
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
